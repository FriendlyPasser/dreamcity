import { occOf, uses, WEALTH_TIERS, ZONE_OF, type Building, type City } from './core';
import { readAge } from './age';
import { healthOf } from './health';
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
export function stationAccess(city: City, b: Pick<Building, 'x' | 'y' | 'w' | 'd'>, access: Int32Array) {
 const n = city.size;
 let fallback = -1;
 for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) {
  const road = access[y*n+x];
  if (road < 0) continue;
  if (Math.abs(road%n-x)+Math.abs(Math.floor(road/n)-y) <= 1) return road;
  if (fallback < 0) fallback = road;
 }
 return fallback;
}

// Point estimates do not reserve a vehicle. A dispatcher can replace the callback for actual incidents.
export type IncidentDispatch = (kind: IncidentKind, building: Building, estimated: number | null) => number | null;
export const estimateDispatch: IncidentDispatch = (_kind, _building, estimated) => estimated;
export type ResponseTimes = Record<IncidentKind, Float32Array>;
export function responseScore(kind: IncidentKind, minutes: number) {
 return Math.max(0, Math.min(1, (INCIDENT.slow[kind]-minutes)/(INCIDENT.slow[kind]-INCIDENT.prompt[kind])));
}

type RoadResponses = { roots: number[]; stations: number[]; minutes: Float32Array; scores?: Float32Array; day?: number };
export type ResponseCache = { graph?: ReturnType<typeof roadAdjacency>; cost?: Float32Array; roads?: Partial<Record<IncidentKind, RoadResponses>> };

const BUCKETS = 64, BUCKETS_PER_MINUTE = 4;

function responseRoads({ levels, edges, offsets }: ReturnType<typeof roadAdjacency>, roots: number[], cost: Float32Array, minutes: Float32Array, useBuckets: boolean) {
 if (!useBuckets) {
  const heap = new MinHeap();
  for (const road of roots) if (minutes[road] === Infinity) {
   minutes[road] = INCIDENT.dispatchMinutes;
   heap.push(minutes[road], road);
  }
  while (heap.size) {
   const from = heap.pop(), before = minutes[from];
   if (heap.key !== before) continue;
   for (let e = offsets[from]; e < offsets[from+1]; e++) {
    const to = edges[e];
    if (levels[to] === 4) continue;
    const next = Math.fround(before+(cost[to] || 1)*MINUTES_PER_TILE);
    if (next >= minutes[to]) continue;
    minutes[to] = next;
    heap.push(next, to);
   }
  }
  return;
 }
 // Edges advance 1–32 buckets, so future entries never alias the bucket being processed.
 // Distances remain exact, and decreases within a pending bucket keep its existing entry.
 const buckets = Array.from({ length: BUCKETS }, (): number[] => []);
 const first = INCIDENT.dispatchMinutes*BUCKETS_PER_MINUTE;
 for (const road of roots) if (minutes[road] === Infinity) {
  minutes[road] = INCIDENT.dispatchMinutes;
  buckets[first].push(road);
 }
 let pending = buckets[first].length;
 for (let at = first; pending; at++) {
  const bucket = buckets[at&(BUCKETS-1)];
  pending -= bucket.length;
  for (const from of bucket) {
   const before = minutes[from];
   if (Math.floor(before*BUCKETS_PER_MINUTE) !== at) continue;
   for (let e = offsets[from]; e < offsets[from+1]; e++) {
    const to = edges[e];
    if (levels[to] === 4) continue;
    const next = Math.fround(before+(cost[to] || 1)*MINUTES_PER_TILE), old = minutes[to];
    if (next >= old) continue;
    minutes[to] = next;
    const bin = Math.floor(next*BUCKETS_PER_MINUTE);
    if (bin === Math.floor(old*BUCKETS_PER_MINUTE)) continue;
    buckets[bin&(BUCKETS-1)].push(to);
    pending++;
   }
  }
  bucket.length = 0;
 }
}

export function responseTimes(city: City, access: Int32Array, cost: Float32Array, extras: readonly { kind: IncidentKind; road: number; x: number; y: number; w: number; d: number }[] = [], coverage?: Record<IncidentKind, Float32Array>, cache?: ResponseCache, day?: number): ResponseTimes {
 const roots: Record<IncidentKind, number[]> = { fire: [], police: [], clinic: [] };
 const stations: Record<IncidentKind, number[]> = { fire: [], police: [], clinic: [] };
 for (const extra of extras) if (extra.road >= 0) roots[extra.kind].push(extra.road);
 for (const b of city.buildings.values()) {
  const kind = stationService(b.kind);
  if (!kind || b.damagedDays) continue;
  const road = stationAccess(city, b, access);
  if (road >= 0) { roots[kind].push(road); stations[kind].push(b.id); }
 }
 const result = {} as ResponseTimes;
 const n = city.size, len = access.length;
 const graph = INCIDENT_KINDS.some(kind => roots[kind].length) ? roadAdjacency(city) : undefined;
 let match = day === undefined && cache?.graph === graph && cache?.cost?.length === cost.length;
 if (match) for (let i = 0; i < cost.length; i++) if (cache!.cost![i] !== cost[i]) { match = false; break; }
 const previous = match || (day !== undefined && cache?.graph === graph) ? cache?.roads : undefined;
 const roads: Partial<Record<IncidentKind, RoadResponses>> = {};
 let frontage: Int32Array | undefined;
 let useBuckets: boolean | undefined;
 for (const kind of INCIDENT_KINDS) {
  const mins = new Float32Array(len).fill(Infinity);
  result[kind] = mins;
  const scores = coverage && (coverage[kind] = new Float32Array(len));
  if (!roots[kind].length) continue;
  const saved = previous?.[kind];
  let roadMins: Float32Array, roadScores: Float32Array | undefined;
  const age = day !== undefined && saved?.day !== undefined ? day-saved.day : Infinity;
  const refresh = day !== undefined && (age < 0 || age >= INCIDENT_KINDS.length || (age > 0 && INCIDENT_KINDS[day%INCIDENT_KINDS.length] === kind));
  if (saved && !refresh && (!scores || saved.scores) && saved.roots.length === roots[kind].length && saved.roots.every((road, i) => road === roots[kind][i])
      && saved.stations.length === stations[kind].length && saved.stations.every((id, i) => id === stations[kind][i])) {
   roads[kind] = saved;
   roadMins = saved.minutes;
   roadScores = saved.scores;
  } else {
   roadMins = new Float32Array(len).fill(Infinity);
   if (useBuckets === undefined) {
    // At higher distances Float32 rounding can make a quarter-minute edge stay in the same bucket.
    useBuckets = INCIDENT.dispatchMinutes+len*8 < 2**22;
    for (let i = 0; useBuckets && i < cost.length; i++) if (graph!.levels[i] && graph!.levels[i] !== 4) {
     const c = cost[i] || 1;
     if (c < .5 || c > 16) useBuckets = false;
    }
   }
   responseRoads(graph!, roots[kind], cost, roadMins, useBuckets);
   if (scores) {
    roadScores = new Float32Array(len);
    for (let i = 0; i < len; i++) if (roadMins[i] < INCIDENT.slow[kind]) roadScores[i] = responseScore(kind, roadMins[i]);
   }
   roads[kind] = { roots: roots[kind], stations: stations[kind], minutes: roadMins, scores: roadScores, day };
  }
  if (!frontage) {
   frontage = access.slice();
   for (const b of city.buildings.values()) fillFrontage(frontage, n, b, stationService(b.kind) ? stationAccess(city, b, access) : buildingAccess(city, b, access));
   for (const b of extras) fillFrontage(frontage, n, b, b.road);
  }
  if (scores && roadScores) {
   for (let i = 0; i < len; i++) {
    const road = frontage[i];
    if (road < 0) continue;
    mins[i] = roadMins[road];
    scores[i] = roadScores[road];
   }
  } else {
   for (let i = 0; i < len; i++) if (frontage[i] >= 0) mins[i] = roadMins[frontage[i]];
  }
 }
 if (cache) {
  if (day !== undefined) cache.cost = undefined;
  else if (!match) cache.cost = cost.slice();
  cache.graph = graph;
  cache.roads = roads;
 }
 return result;
}

function fillFrontage(frontage: Int32Array, n: number, b: Pick<Building, 'x' | 'y' | 'w' | 'd'>, road: number) {
 for (let y = b.y; y < b.y+b.d; y++) {
  const start = y*n+b.x;
  frontage.fill(road, start, start+b.w);
 }
}

export function sampleIncidents(city: City, day: number, seed: number, land: Float32Array, times: ResponseTimes, dispatch = estimateDispatch): Incident[] {
 let rng = seed ^ Math.imul(day+1, 0x9e3779b1);
 const rand = () => { rng = Math.imul(1664525, rng)+1013904223|0; return (rng>>>0)/4294967296; };
 const out: Incident[] = [];
 for (const b of city.buildings.values()) {
  if (b.wild || b.damagedDays) continue;
  const z = ZONE_OF[b.kind];
  if (!z && b.kind !== 'incinerator') continue;
  const i = b.y*city.size+b.x;
  const fireRisk = b.kind === 'factory' || b.kind === 'incinerator' ? 3 : z === 4 ? 1.4 : b.kind === 'lab' ? .45 : 1;
  if (rand() < INCIDENT.base.fire*fireRisk && add('fire', b, i)) break;
  const o = occOf(b);
  if (!o) continue;
  const u = uses(b), people = Math.round(u.r*o), workers = Math.round(u.c*o)+Math.round(u.i*o);
  if (people+workers > 0) {
   const draw = rand(), wealth = b.wealth ? WEALTH_TIERS.indexOf(b.wealth) : 1;
   const risk = Math.sqrt(people+workers)/4*(1+.35*(1-land[i])+.15*(2-wealth));
   if (draw < INCIDENT.base.police*risk && add('police', b, i)) break;
  }
  if (people > 0) {
   const risk = people*readAge(b)[2]*(1.35-healthOf(b));
   if (risk > 0 && rand() < INCIDENT.base.clinic*risk && add('clinic', b, i)) break;
  }
 }
 return out;

 function add(kind: IncidentKind, b: Building, i: number) {
  const minutes = times[kind][i];
  out.push({ kind, day, id: b.id, x: b.x, y: b.y, minutes: dispatch(kind, b, Number.isFinite(minutes) ? minutes : null) });
  return out.length === INCIDENT.dailyCap;
 }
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
