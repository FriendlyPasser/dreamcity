import { housesPeople, jobsOf, residentsOf, WEALTH_TIERS, ZONE_OF, type Building, type City } from './core';
import { readAge } from './age';
import { healthOf } from './health';
import { motorRoad } from './roads';
import { buildingAccess, MinHeap, MINUTES_PER_TILE, roadAdjacency } from './traffic';

export const INCIDENT_KINDS = ['fire', 'police', 'clinic'] as const;
export type IncidentKind = typeof INCIDENT_KINDS[number];
export const isIncidentKind = (k: string): k is IncidentKind => INCIDENT_KINDS.some(kind => kind === k);
export const INCIDENT = {
 dailyCap: 8, historyDays: 24, repairDays: 12, safetyRadius: 4, safetyDip: .22, healthDrop: .08, shopTurnover: .8,
 base: { fire: .00008, police: .00015, clinic: .0003 },
 prompt: { fire: 7, police: 10, clinic: 8 }, slow: { fire: 19, police: 27, clinic: 22 },
 dispatchMinutes: 2,
} as const;

export type Incident = { kind: IncidentKind; day: number; id: number; x: number; y: number; minutes: number | null };
export type IncidentOutcome = 'resolved' | 'damage' | 'burned' | 'disturbance' | 'illness';
export type IncidentTotal = { count: number; answered: number; minutes: number };
export type IncidentStats = Record<IncidentKind, IncidentTotal> & { burned: number };
export const noIncidentStats = (): IncidentStats => ({
 fire: { count: 0, answered: 0, minutes: 0 }, police: { count: 0, answered: 0, minutes: 0 },
 clinic: { count: 0, answered: 0, minutes: 0 }, burned: 0,
});
export function stationService(kind: string): IncidentKind | undefined {
 switch (kind) {
  case 'fire': case 'firehq': return 'fire';
  case 'police': case 'policehq': return 'police';
  case 'clinic': case 'hospital': return 'clinic';
 }
}

// Point estimates do not reserve a vehicle. A dispatcher can replace the callback for actual incidents.
export type IncidentDispatch = (kind: IncidentKind, building: Building, estimated: number | null) => number | null;
export const estimateDispatch: IncidentDispatch = (_kind, _building, estimated) => estimated;
export type ResponseTimes = Record<IncidentKind, Float32Array>;
export function responseScore(kind: IncidentKind, minutes: number) {
 return Math.max(0, Math.min(1, (INCIDENT.slow[kind]-minutes)/(INCIDENT.slow[kind]-INCIDENT.prompt[kind])));
}

type RoadResponses = { roots: number[]; minutes: Float32Array; scores?: Float32Array };
export type ResponseCache = { cost?: Float32Array; roads?: Partial<Record<IncidentKind, RoadResponses>> };

export function responseTimes(city: City, access: Int32Array, cost: Float32Array, extras: readonly { kind: IncidentKind; road: number; x: number; y: number; w: number; d: number }[] = [], coverage?: Record<IncidentKind, Float32Array>, cache?: ResponseCache): ResponseTimes {
 const roots: Record<IncidentKind, number[]> = { fire: [], police: [], clinic: [] };
 for (const extra of extras) if (extra.road >= 0) roots[extra.kind].push(extra.road);
 for (const b of city.buildings.values()) {
  const kind = stationService(b.kind);
  if (!kind || b.damagedDays) continue;
  const road = buildingAccess(city, b, access);
  if (road >= 0) roots[kind].push(road);
 }
 const result = {} as ResponseTimes;
 const n = city.size, len = access.length;
 let match = cache?.cost?.length === cost.length;
 if (match) for (let i = 0; i < cost.length; i++) if (cache!.cost![i] !== cost[i]) { match = false; break; }
 const previous = match ? cache?.roads : undefined;
 const roads: Partial<Record<IncidentKind, RoadResponses>> = {};
 const heap = new MinHeap();
 for (const kind of INCIDENT_KINDS) {
  const mins = new Float32Array(len).fill(Infinity);
  result[kind] = mins;
  const scores = coverage && (coverage[kind] = new Float32Array(len));
  if (!roots[kind].length) continue;
  const saved = previous?.[kind];
  let roadMins: Float32Array, roadScores: Float32Array | undefined;
  if (saved && (!scores || saved.scores) && saved.roots.length === roots[kind].length && saved.roots.every((road, i) => road === roots[kind][i])) {
   roads[kind] = saved;
   roadMins = saved.minutes;
   roadScores = saved.scores;
  } else {
   roadMins = new Float32Array(len).fill(Infinity);
   roadScores = scores && new Float32Array(len);
   const graph = roadAdjacency(city);
   for (const road of roots[kind]) if (roadMins[road] === Infinity) {
    roadMins[road] = INCIDENT.dispatchMinutes;
    heap.push(roadMins[road], road);
   }
   while (heap.size) {
    const from = heap.pop(), before = roadMins[from];
    if (heap.key !== before) continue;
    if (roadScores) roadScores[from] = responseScore(kind, before);
    for (let e = graph.offsets[from]; e < graph.offsets[from+1]; e++) {
     const to = graph.edges[e];
     if (!motorRoad(city.roads[to])) continue;
     const next = Math.fround(before+(cost[to] || 1)*MINUTES_PER_TILE);
     if (next >= roadMins[to]) continue;
     roadMins[to] = next; heap.push(next, to);
    }
   }
   roads[kind] = { roots: roots[kind], minutes: roadMins, scores: roadScores };
  }
  for (let i = 0; i < len; i++) if (access[i] >= 0) {
   mins[i] = roadMins[access[i]];
   if (scores && roadScores) scores[i] = roadScores[access[i]];
  }
  for (const b of city.buildings.values()) fillBuilding(b, buildingAccess(city, b, access));
  for (const b of extras) fillBuilding(b, b.road);

  function fillBuilding(b: Pick<Building, 'x' | 'y' | 'w' | 'd'>, road: number) {
   const at = road >= 0 ? roadMins[road] : Infinity, score = roadScores && road >= 0 ? roadScores[road] : 0;
   for (let y = b.y; y < b.y+b.d; y++) {
    const start = y*n+b.x;
    mins.fill(at, start, start+b.w);
    scores?.fill(score, start, start+b.w);
   }
  }
 }
 if (cache) {
  if (!match) cache.cost = cost.slice();
  cache.roads = roads;
 }
 return result;
}

export function sampleIncidents(city: City, day: number, seed: number, land: Float32Array, times: ResponseTimes, dispatch = estimateDispatch): Incident[] {
 let rng = seed ^ Math.imul(day+1, 0x9e3779b1);
 const rand = () => { rng = Math.imul(1664525, rng)+1013904223|0; return (rng>>>0)/4294967296; };
 const out: Incident[] = [];
 for (const b of city.buildings.values()) {
  if (b.wild || b.damagedDays) continue;
  const z = ZONE_OF[b.kind];
  if (!z && b.kind !== 'incinerator') continue;
  const i = b.y*city.size+b.x, people = residentsOf(b), workers = jobsOf(b);
  const fireRisk = b.kind === 'factory' || b.kind === 'incinerator' ? 3 : z === 4 ? 1.4 : b.kind === 'lab' ? .45 : 1;
  const wealth = b.wealth ? WEALTH_TIERS.indexOf(b.wealth) : 1;
  const policeRisk = Math.sqrt(people + workers)/4*(1+.35*(1-land[i])+.15*(2-wealth));
  const medicalRisk = housesPeople(z) ? people*readAge(b)[2]*(1.35-healthOf(b)) : 0;
  const risk = { fire: fireRisk, police: policeRisk, clinic: medicalRisk };
  for (const kind of INCIDENT_KINDS) {
   if (risk[kind] <= 0 || rand() >= INCIDENT.base[kind]*risk[kind]) continue;
   const minutes = times[kind][i];
   out.push({ kind, day, id: b.id, x: b.x, y: b.y, minutes: dispatch(kind, b, Number.isFinite(minutes) ? minutes : null) });
   if (out.length === INCIDENT.dailyCap) return out;
  }
 }
 return out;
}

export function incidentOutcome(event: Pick<Incident, 'kind' | 'minutes'>): IncidentOutcome {
 const { kind, minutes } = event, m = minutes ?? Infinity;
 if (m <= INCIDENT.prompt[kind]) return 'resolved';
 if (kind === 'fire') return m <= INCIDENT.slow.fire ? 'damage' : 'burned';
 return kind === 'police' ? 'disturbance' : 'illness';
}

export function incidentSafety(n: number, day: number, history: readonly Incident[]): Float32Array | undefined {
 let safety: Float32Array | undefined;
 const r = INCIDENT.safetyRadius;
 for (const event of history) {
  if (event.kind !== 'police' || incidentOutcome(event) !== 'disturbance') continue;
  const age = Math.max(0, day-event.day);
  if (age >= INCIDENT.historyDays) continue;
  safety ??= new Float32Array(n*n);
  const dip = INCIDENT.safetyDip*(1-age/INCIDENT.historyDays);
  for (let y = Math.max(0, event.y-r); y <= Math.min(n-1, event.y+r); y++) for (let x = Math.max(0, event.x-r); x <= Math.min(n-1, event.x+r); x++) {
   const distance = Math.abs(x-event.x)+Math.abs(y-event.y);
   if (distance <= r) safety[y*n+x] += dip*(1-distance/(r+1));
  }
 }
 return safety;
}

export function recordIncidents(stats: IncidentStats, events: readonly Incident[]) {
 for (const e of events) {
  const total = stats[e.kind]; total.count++;
  if (e.minutes !== null) { total.answered++; total.minutes += e.minutes; }
  if (incidentOutcome(e) === 'burned') stats.burned++;
 }
}

export function settleIncident(b: Building, event: Incident) {
 const outcome = incidentOutcome(event);
 if (outcome === 'damage') b.damagedDays = INCIDENT.repairDays;
 else if (outcome === 'illness') b.health = Math.max(0, healthOf(b)-INCIDENT.healthDrop);
 return outcome;
}
