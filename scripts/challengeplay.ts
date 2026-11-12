// Challenge balance (#84): a scripted player builds each challenge map from its start, under its rules, through applyEdit
// (the same checks the worker runs), until the map stamps it. Pure and deterministic; `npm run balance:challenges` prints
// the table (docs/challenges.md), and tests/challenges.test.ts checks the quick maps stamp.
import { createChallenge, startChallenge, challengeById, type ChallengeId } from '../src/challenges';
import { newState, step, census, computeDemand, utilitySupply, type SimState } from '../src/sim';
import { applyEdit, type Edit } from '../src/edits';
import { levelFor, MILESTONES } from '../src/progress';
import { primeMailbox } from '../src/letters';
import type { City, Zone, Point } from '../src/core';
import type { RoadLevel } from '../src/roads';

// One step of a plan: an edit, done once the city has `pop` people (default 0) and the money for it. Steps run in order,
// skipping those still waiting for people; a step the city cannot afford yet waits and holds the ones after it; a step refused
// for another reason is dropped and logged.
export type Step = { pop?: number; e: Edit; why?: string };
export type ChallengeMonth = { month: number; pop: number; money: number; milestone: string; commute: number; riders: number; lines: number; balanced: boolean; progress: string };
const P = (x: number, y: number): Point => ({ x, y });
export const road = (x0: number, y0: number, x1: number, y1: number, level: RoadLevel = 1, pop = 0): Step => ({ pop, e: { t: 'road', a: P(x0, y0), b: P(x1, y1), level } });
export const zone = (x0: number, y0: number, x1: number, y1: number, z: Zone, pop = 0): Step => ({ pop, e: { t: 'zone', a: P(x0, y0), b: P(x1, y1), z } });
export const build = (kind: Extract<Edit, { t: 'service' }>['kind'], x: number, y: number, pop = 0): Step => ({ pop, e: { t: 'service', kind, p: P(x, y) } });
// A street grid: lines every `pitch` tiles from (x0, y0), cols × rows cells; zones[j][i] paints cell (i, j) (0: none).
export function grid(x0: number, y0: number, cols: number, rows: number, zones: (Zone | 0)[][], o: { pitch?: number; level?: RoadLevel; pop?: number } = {}): Step[] {
 const p = o.pitch ?? 9, lv = o.level ?? 1, pop = o.pop ?? 0, out: Step[] = [], x1 = x0+cols*p, y1 = y0+rows*p;
 for (let j = 0; j <= rows; j++) out.push(road(x0, y0+j*p, x1, y0+j*p, lv, pop));
 for (let i = 0; i <= cols; i++) out.push(road(x0+i*p, y0, x0+i*p, y1, lv, pop));
 for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const z = zones[j]?.[i]; if (z) out.push(zone(x0+i*p+1, y0+j*p+1, x0+(i+1)*p-1, y0+(j+1)*p-1, z, pop)); }
 return out;
}
const isMoney = (msg = '') => msg.startsWith('资金不够');

export const clear = (x: number, y: number, pop = 0): Step => ({ pop, e: { t: 'clear', a: P(x, y), b: P(x, y) } });
export type Play = { steps: Step[]; plants: Point[]; taxes?: { r: number; c: number; i: number }; lines?: { pop: number; stops: Point[] }[] };
export function playChallenge(id: ChallengeId, play: Play, maxMonths = 60, log: string[] = []) {
 const city = createChallenge(id), ch = challengeById(id)!, s = newState(7), k = census(city);
 s.demand = computeDemand(k, s.taxes, s.happiness); s.milestone = levelFor(k.pop); primeMailbox(city, s); s.cityName = ch.name;
 startChallenge(s, id);
 if (play.taxes) applyEdit(city, s, { t: 'taxes', taxes: play.taxes });
 const queue = [...play.steps], plants = [...play.plants], lines = [...(play.lines ?? [])], rows: ChallengeMonth[] = [];
 const act = (e: Edit) => applyEdit(city, s, e);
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
   const r = act({ t: 'line', line: { id: 0, name: '', color: 0, stops: ids } }); if (!r.ok) { if (isMoney(r.msg)) break; log.push(`day ${s.day}: line: ${r.msg}`); }
   lines.shift();
  }
 };
 let stamped = 0;
 for (let m = 1; m <= maxMonths && !stamped; m++) {
  for (let d = 0; d < 30; d++) { if (d%5 === 0) tick(); const r = step(city, s); if (r.challenge) stamped = s.chMonths; }
  const last = s.history[s.history.length-1];
  rows.push({ month: m, pop: s.pop, money: Math.round(s.money), milestone: MILESTONES[s.milestone].name, commute: s.commute, riders: s.riders, lines: s.lines.length, balanced: !!last && last.income >= last.upkeep, progress: ch.progress(city, s) });
 }
 return { stamped, rows, city, sim: s, left: queue.length };
}

// The usual first town on a plain start (blocks 3–4): a plant on the avenue, a 4×2 grid of homes north of it with one civic
// cell, shops and jobs south of it; then the full 6×3 grids north and south once people come. jobs: the job zone south.
type Z = Zone | 0;
const CIVIC = (): Step[] => [build('park', 127, 122, 100), build('police', 127, 119, 400), build('fire', 127, 125, 400), build('school', 133, 119, 600), build('clinic', 133, 125, 600)];
function plainTown(jobs: Zone, o: { north?: Z[][]; south?: Z[][]; level?: RoadLevel } = {}): Step[] {
 const lv = o.level ?? 1, j = jobs;
 return [
  build('utility', 96, 125),
  ...grid(99, 109, 4, 2, [[1, 1, 1, 1], [1, 1, 1, 0]], { level: lv }), ...grid(99, 128, 4, 1, [[2, 2, j, j]], { level: lv }),
  ...grid(99, 100, 6, 3, o.north ?? [[1, 1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1], [1, 1, 1, 0, 1, 1]], { level: lv, pop: 200 }),
  ...grid(99, 128, 6, 3, o.south ?? [[2, 2, j, j, 2, 2], [j, j, j, j, j, j], [8, 8, j, j, 8, 8]], { level: lv, pop: 300 }),
  ...CIVIC(),
 ];
}
const BUS_STOPS: Point[][] = [118, 145].map(x => [110, 119, 129, 138, 147].map(y => P(x, y)));
// Each zone step followed (same tick) by clearing the given tiles, so nothing grows where a stop will stand.
const withClear = (steps: Step[], tiles: Point[]) => steps.flatMap(st => st.e.t === 'zone' ? [st, ...tiles.map(p => clear(p.x, p.y, st.pop))] : [st]);
const PLANT_SPOTS: Point[] = [P(96, 129), P(156, 125), P(156, 129), P(160, 125)];
export const PLAYS: Record<ChallengeId, Play> = {
 nosmoke: { plants: PLANT_SPOTS, steps: plainTown(7) },
 shoestring: { plants: PLANT_SPOTS, steps: [build('utility', 96, 125), build('park', 127, 122, 30), ...grid(99, 109, 3, 2, [[1, 1, 1], [1, 1, 1]], { level: 2 }), ...grid(99, 128, 3, 1, [[2, 2, 3]], { level: 2 })] },
 // Two north–south lines (x 118 and x 145), five stops each from the homes down to the jobs. Their tiles are kept clear of zones.
 buses: { plants: PLANT_SPOTS, steps: withClear(plainTown(3), BUS_STOPS.flat()), lines: BUS_STOPS.map(stops => ({ pop: 150, stops })) },
 // The plain town fits inside the island; then a strip north and south of it and a column east, up to the ring.
 island: { plants: PLANT_SPOTS, steps: [...plainTown(3, { north: [[1, 1, 1, 1, 1, 1], [5, 5, 5, 5, 5, 5], [5, 5, 5, 0, 5, 5]] }),
  ...grid(99, 91, 6, 1, [[1, 1, 1, 1, 1, 1]], { pop: 900 }), ...grid(99, 155, 6, 1, [[2, 3, 3, 3, 3, 2]], { pop: 900 }),
  ...grid(153, 100, 1, 6, [[1], [1], [1], [2], [3], [3]], { pop: 1200 })] },
 coast: { plants: [], steps: [] },
};
