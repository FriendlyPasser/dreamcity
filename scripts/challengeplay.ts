// Challenge balance (#84): a scripted player builds each challenge map from its start, under its rules, through applyEdit
// (the same checks the worker runs), until the map stamps it. Pure and deterministic; `npm run balance:challenges` prints
// the table (docs/challenges.md), and tests/challenges.test.ts checks the quick maps stamp.
import { createChallenge, startChallenge, challengeById, type ChallengeId } from '../src/challenges';
import { newState, step, census, computeDemand, utilitySupply } from '../src/sim';
import { applyEdit, serviceSpot, type Edit } from '../src/edits';
import { levelFor, MILESTONES } from '../src/progress';
import { ZONE_OF, housesPeople, lPath, specs, type Zone, type Point } from '../src/core';
import { GARBAGE, WASTE } from '../src/garbage';
import type { RoadLevel } from '../src/roads';

// One step of a plan: an edit, done once the city has `pop` people (default 0) and the money for it. Steps run in order,
// skipping those still waiting for people; a step the city cannot afford yet waits and holds the ones after it; a step refused
// for another reason is dropped and logged.
type Step = { pop?: number; e: Edit; why?: string };
type ChallengeMonth = { month: number; pop: number; money: number; milestone: string; commute: number; riders: number; bridges: number; lines: number; balanced: boolean; progress: string };
const P = (x: number, y: number): Point => ({ x, y });
const road = (x0: number, y0: number, x1: number, y1: number, level: RoadLevel = 1, pop = 0): Step => ({ pop, e: { t: 'road', a: P(x0, y0), b: P(x1, y1), level } });
const zone = (x0: number, y0: number, x1: number, y1: number, z: Zone, pop = 0): Step => ({ pop, e: { t: 'zone', a: P(x0, y0), b: P(x1, y1), z } });
const build = (kind: Extract<Edit, { t: 'service' }>['kind'], x: number, y: number, pop = 0): Step => ({ pop, e: { t: 'service', kind, p: P(x, y) } });
// A street grid: lines every `pitch` tiles from (x0, y0), cols × rows cells; zones[j][i] paints cell (i, j) (0: none).
function grid(x0: number, y0: number, cols: number, rows: number, zones: (Zone | 0)[][], o: { pitch?: number; level?: RoadLevel; pop?: number } = {}): Step[] {
 const p = o.pitch ?? 9, lv = o.level ?? 1, pop = o.pop ?? 0, out: Step[] = [], x1 = x0+cols*p, y1 = y0+rows*p;
 for (let j = 0; j <= rows; j++) out.push(road(x0, y0+j*p, x1, y0+j*p, lv, pop));
 for (let i = 0; i <= cols; i++) out.push(road(x0+i*p, y0, x0+i*p, y1, lv, pop));
 for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const z = zones[j]?.[i]; if (z) out.push(zone(x0+i*p+1, y0+j*p+1, x0+(i+1)*p-1, y0+(j+1)*p-1, z, pop)); }
 return out;
}
const isMoney = (msg = '') => msg.startsWith('资金不够');

const clear = (x: number, y: number, pop = 0): Step => ({ pop, e: { t: 'clear', a: P(x, y), b: P(x, y) } });
export type Play = { steps: Step[]; plants: Point[]; taxes?: { r: number; c: number; i: number }; budget?: number; lines?: { pop: number; stops: Point[]; vehicles?: number }[] };
export function playChallenge(id: ChallengeId, play: Play, maxMonths = 60, log: string[] = []) {
 const city = createChallenge(id), ch = challengeById(id)!, s = newState(7), k = census(city);
 s.demand = computeDemand(k, s.taxes, s.happiness); s.milestone = levelFor(k.pop); s.cityName = ch.name;
 startChallenge(s, id);
 if (play.taxes) applyEdit(city, s, { t: 'taxes', taxes: play.taxes });
 if (play.budget) applyEdit(city, s, { t: 'budget', budget: play.budget });
 const queue = [...play.steps], plants = [...play.plants], lines = [...(play.lines ?? [])], rows: ChallengeMonth[] = [];
 const reserved = new Uint8Array(city.size*city.size);
 const reserve = (p: Point, w: number, d = w) => { for (let y = p.y; y < p.y+d; y++) for (let x = p.x; x < p.x+w; x++) reserved[y*city.size+x] = 1; };
 for (const { e } of queue) {
  if (e.t === 'road') for (const p of lPath(e.a, e.b)) reserve(p, 1);
  else if (e.t === 'zone') reserve({ x: Math.min(e.a.x, e.b.x), y: Math.min(e.a.y, e.b.y) }, Math.abs(e.a.x-e.b.x)+1, Math.abs(e.a.y-e.b.y)+1);
  else if (e.t === 'service') reserve(e.p, specs[e.kind].w, specs[e.kind].d);
 }
 for (const p of plants) reserve(p, 2);
 for (const l of lines) for (const p of l.stops) reserve(p, 1);
 let bridges = 0;
 const act = (e: Edit) => {
  const bridge = e.t === 'road' && lPath(e.a, e.b).some(p => city.water(p.x, p.y) && !city.road(p.x, p.y));
  const result = applyEdit(city, s, e);
  if (result.ok && bridge) bridges++;
  return result;
 };
 const wasteService = () => {
  if (s.milestone < levelFor(150)) return;
  const homes = [...city.buildings.values()].filter(b => housesPeople(ZONE_OF[b.kind]));
  const stations = [...city.buildings.values()].filter(b => b.kind === 'garbage');
  const landfills = [...city.buildings.values()].filter(b => b.kind === 'landfill' && (b.fill ?? 0) < GARBAGE.landfillCap);
  const kind = landfills.length < Math.ceil(s.pop/1000) ? 'landfill' : stations.length < Math.ceil(s.pop/500) ? 'garbage' : null;
  if (!kind || s.money < WASTE[kind].cost+1000) return;
  let best: Point | null = null, score = -Infinity;
  for (let y = 1; y < city.size-3; y++) for (let x = 1; x < city.size-3; x++) {
   const p = { x, y }, n = city.size;
   if (!(city.roads[(y-1)*n+x] || city.roads[y*n+x-1] || city.roads[(y+2)*n+x] || city.roads[y*n+x+2] || city.roads[(y+3)*n+x] || city.roads[y*n+x+3])) continue;
   if (!serviceSpot(city, s, kind, p).ok) continue;
   const w = kind === 'garbage' ? 2 : 3;
   let zoned = false; for (let yy = y; yy < y+w; yy++) for (let xx = x; xx < x+w; xx++) if (city.zones[yy*city.size+xx] || reserved[yy*city.size+xx]) zoned = true;
   if (zoned) continue;
   const distance = (b: Point) => Math.abs(b.x-x)+Math.abs(b.y-y);
   const nearest = homes.reduce((m, b) => Math.min(m, distance(b)), Infinity);
   const value = kind === 'landfill' ? -Math.abs(nearest-14) : homes.reduce((sum, b) => {
    const old = stations.reduce((m, st) => Math.min(m, Math.abs(st.x-b.x)+Math.abs(st.y-b.y)), Infinity);
    return sum+Math.max(0, Math.min(old, GARBAGE.radius)-distance(b));
   }, 0);
   if (value > score) { score = value; best = p; }
  }
  if (best) act({ t: 'service', kind, p: best });
 };
 const tick = () => {
  // Water and power: one more plant when demand passes 85% of what the plants give.
  const u = utilitySupply(city, s.budget);
  if (plants.length && u.demand > u.capacity*.85) { const r = act({ t: 'service', kind: 'utility', p: plants[0] }); if (r.ok || !isMoney(r.msg)) { if (!r.ok) log.push(`day ${s.day}: plant ${JSON.stringify(plants[0])}: ${r.msg}`); plants.shift(); } }
  for (let q = 0; q < queue.length;) {
   if (s.pop < (queue[q].pop ?? 0)) { q++; continue; }
   const r = act(queue[q].e);
   if (!r.ok && isMoney(r.msg)) break;
   if (!r.ok && !/已经是|^没有可以划区的空地。$|^这里没有可以拆除的东西。$/.test(r.msg ?? '')) log.push(`day ${s.day}: ${JSON.stringify(queue[q].e)}: ${r.msg}`);
   queue.splice(q, 1);
  }
  while (lines.length && s.pop >= lines[0].pop) {
   const ids: number[] = [];
   for (const p of lines[0].stops) { const r = act({ t: 'stop', p }); const b = city.at(p.x, p.y); if (b?.kind === 'stop') ids.push(b.id); else if (!r.ok && isMoney(r.msg)) break; else log.push(`day ${s.day}: stop ${JSON.stringify(p)}: ${r.msg}`); }
   if (ids.length < lines[0].stops.length) break;
   const r = act({ t: 'line', line: { id: 0, name: '', color: 0, stops: ids, vehicles: lines[0].vehicles } }); if (!r.ok) { if (isMoney(r.msg)) break; log.push(`day ${s.day}: line: ${r.msg}`); }
   lines.shift();
  }
  wasteService();
 };
 let stamped = 0;
 for (let m = 1; m <= maxMonths && !stamped; m++) {
  for (let d = 0; d < 30; d++) { if (d%5 === 0) tick(); const r = step(city, s); if (r.challenge) stamped = s.chMonths; }
  const last = s.history[s.history.length-1];
  rows.push({ month: m, pop: s.pop, money: Math.round(s.money), milestone: MILESTONES[s.milestone].name, commute: s.commute, riders: s.riders, bridges, lines: s.lines.length, balanced: !!last && last.income >= last.upkeep, progress: ch.progress(city, s) });
 }
 return { stamped, rows, city, sim: s, left: queue.length };
}

// The usual first town on a plain start (blocks 3–4): a plant on the avenue, a 4×2 grid of homes north of it with one civic
// cell, shops and jobs south of it; then the full 6×3 grids north and south once people come. jobs: the job zone south.
type Z = Zone | 0;
const CIVIC = (): Step[] => [build('park', 127, 122, 100), build('police', 127, 119, 400), build('fire', 127, 125, 400), build('school', 133, 119, 600), build('clinic', 133, 125, 600)];
function plainTown(jobs: Zone, o: { north?: Z[][]; south?: Z[][]; first?: Z[][]; firstSouth?: Z[][]; level?: RoadLevel } = {}): Step[] {
 const lv = o.level ?? 1, j = jobs;
 return [
  build('utility', 96, 125),
  ...grid(99, 109, 4, 2, o.first ?? [[1, 1, 1, 1], [1, 1, 1, 0]], { level: lv }), ...grid(99, 128, 4, 1, o.firstSouth ?? [[2, 2, j, j]], { level: lv }),
  ...grid(99, 100, 6, 3, o.north ?? [[1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1], [1, 1, 1, 0, 1, 1]], { level: lv, pop: 200 }),
  ...grid(99, 128, 6, 3, o.south ?? [[2, 2, j, j, 2, 2], [j, j, j, j, j, j], [8, 8, j, j, 8, 8]], { level: lv, pop: 300 }),
  ...CIVIC(),
 ];
}
// Both lines run beside a homes-to-industry corridor (roads at x=117 and x=126), same stop rows.
const BUS_STOPS: Point[][] = [[119, 129, 138].map(y => P(118, y)), [119, 129, 138].map(y => P(127, y))];
// Each zone step followed (same tick) by clearing the given tiles, so nothing grows where a stop will stand.
const withClear = (steps: Step[], tiles: Point[]) => steps.flatMap(st => st.e.t === 'zone' ? [st, ...tiles.map(p => clear(p.x, p.y, st.pop))] : [st]);
// Coast cells, columns from (from) on: two rows alternating mixed-use homes (shops downstairs) with shops and tech parks;
// columns 4 and 12 are civic, column 8 keeps room for plants.
const coastCells = (from: number, cols: number): Z[][] => [0, 1].map(r => Array.from({ length: cols }, (_, k) => { const i = from+k; return i === 4 || i === 8 || i === 12 ? 0 : (r ? [2, 6, 7, 6] : [6, 2, 6, 7])[((i%4)+4)%4] as Z; }));
const PLANT_SPOTS: Point[] = [P(96, 129), P(156, 125), P(156, 129), P(160, 125)];
export const PLAYS: Record<ChallengeId, Play> = {
 nosmoke: {
  plants: PLANT_SPOTS, budget: .92, taxes: { r: 10, c: 10, i: 9 },
  steps: plainTown(7, { firstSouth: [[2, 2, 7, 8]], south: [[2, 2, 7, 8, 2, 2], [7, 7, 7, 7, 7, 7], [8, 8, 7, 7, 8, 8]] }),
 },
 shoestring: { plants: PLANT_SPOTS, steps: [build('utility', 96, 125), build('park', 127, 122, 30), ...grid(99, 109, 3, 2, [[1, 1, 1], [1, 1, 1]], { level: 2 }), ...grid(99, 128, 3, 1, [[2, 2, 3]], { level: 2 })] },
 // Short walks to homes and workplaces, with frequent buses to reduce waiting.
 buses: { plants: PLANT_SPOTS, lines: BUS_STOPS.map(stops => ({ pop: 1000, stops, vehicles: 8 })), steps: withClear(plainTown(3).map(st => st.e.t === 'service' && st.e.kind === 'police' ? build('police', 130, 119, st.pop) : st), BUS_STOPS.flat()) },
 island: { plants: [P(151, 108), P(151, 104), P(87, 101), P(87, 112)], steps: [
  road(150, 127, 150, 109), build('utility', 151, 112),
  ...grid(114, 91, 4, 2, [[1, 1, 1, 1], [1, 0, 1, 1]]), ...grid(114, 109, 4, 1, [[2, 3, 3, 2]]),
  ...grid(96, 82, 6, 3, [[1, 1, 1, 1, 1, 1], [5, 5, 1, 1, 1, 1], [5, 5, 1, 0, 1, 1]], { pop: 200 }),
  ...grid(87, 109, 3, 1, [[3, 3, 2]], { pop: 300 }),
  ...grid(69, 82, 3, 3, [[5, 1, 5], [1, 5, 5], [2, 7, 5]], { pop: 750 }),
  build('park', 124, 104, 100), build('police', 124, 101, 400), build('fire', 130, 101, 400), build('school', 124, 107, 600), build('clinic', 130, 107, 600),
 ] },
 // The coast strip: streets on rows 128 (the avenue), 137 and 146, a cross street every 9 tiles; homes and jobs alternate cell
 // by cell so no one goes far to work. Two civic cells. Built from the avenue outwards: east first, then west.
 coast: { plants: [P(168, 129), P(174, 129), P(168, 134), P(174, 134)], steps: [
  build('utility', 96, 129), ...grid(95, 128, 4, 2, coastCells(0, 4)),
  ...grid(95, 128, 17, 2, coastCells(0, 17), { pop: 250 }), ...grid(5, 128, 10, 2, coastCells(-10, 10), { pop: 700 }),
  build('park', 132, 133, 100), build('police', 132, 129, 300), build('fire', 138, 129, 300), build('school', 138, 133, 500), build('clinic', 204, 129, 500), build('school', 210, 129, 900), build('clinic', 204, 133, 900),
 ] },
};
