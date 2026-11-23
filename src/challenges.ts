// Challenge maps (#84). Pure and deterministic: a challenge is a fixed map (preset, seed and the edits below), a fixed start
// (money, open blocks) and one goal, so everyone who picks it starts from the same city and can compare months with friends.
// The rules are checked in applyEdit (edits.ts), which the worker runs too: a patched front end cannot get round them.
import { zh, LOCALE } from './i18n';
import { BLOCK, WATER, MAP_SIZE, type City, type Zone, type Land } from './core';
import { createBareCity, noise1 } from './terrain';
import type { RoadLevel } from './roads';
import type { SimState } from './sim';
import { RIDER_DAYS } from './transit';

export type ChallengeId = 'island' | 'nosmoke' | 'shoestring' | 'coast' | 'buses';
// A tile rectangle, inclusive.
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Limits = {
 zones?: Zone[];        // zones that may not be drawn
 roads?: RoadLevel[];   // the only road levels allowed (missing: all)
 fords?: Box[];         // bridges only inside these boxes (missing: anywhere)
 noExpand?: boolean;    // no buying land
 noRewards?: boolean;   // milestones pay nothing
};
export type Challenge = {
 id: ChallengeId; name: string; line: string; goal: string; rules: string[];
 land: Land; money: number; limits: Limits;
 // Blocks open at the start (block indices); missing: the usual middle 2×2.
 open?: (city: City) => number[];
 // Edits to the generated terrain, after createBareCity.
 shape?: (city: City) => void;
 ready: (city: City, s: SimState) => boolean;
 // A short progress line for the panel, e.g. 「1,240 / 2,000 人」.
 progress: (city: City, s: SimState) => string;
};
const people = (s: SimState, n: number) => zh`${s.pop.toLocaleString(LOCALE)} / ${n.toLocaleString(LOCALE)} 人`;
const minutes = (s: SimState) => zh`通勤 ${s.employed > 0 && s.commute > 0 ? s.commute.toFixed(1) : '—'} / 12 分`;
// Months in a row, counted back from the newest, whose income covered upkeep.
export const balancedRun = (s: Pick<SimState, 'history'>) => { let k = 0; for (let i = s.history.length-1; i >= 0 && s.history[i].income >= s.history[i].upkeep; i--) k++; return k; };
// Lines with at least three standing stops (公交之城).
const longLines = (c: City, s: SimState) => s.lines.filter(l => l.stops.filter(id => c.buildings.get(id)?.kind === 'stop').length >= 3).length;
const riddenLines = (c: City, s: SimState) => s.lines.filter(l => !l.mode && new Set(l.stops.filter(id => c.buildings.get(id)?.kind === 'stop')).size >= 3 && (l.riderDays ?? 0) >= RIDER_DAYS).length;
const blocksIn = (city: City, b0: number, b1: number, c0 = b0, c1 = b1) => { const out: number[] = []; for (let by = b0; by <= b1; by++) for (let bx = c0; bx <= c1; bx++) out.push(by*city.blocks+bx); return out; };

const ISLAND: Box = { x0: 148, y0: 124, x1: 153, y1: 129 };
const ISLAND_GATE_ROW = 127;
const ISLAND_EAST_BANK = 160;
export const ISLAND_FORDS: Box[] = [{ x0: 148, y0: 119, x1: 153, y1: 123 }, { x0: 142, y0: 124, x1: 147, y1: 129 }];
const LEGACY_ISLAND_FORDS: Box[] = [{ x0: 118, y0: 84, x1: 122, y1: 90 }, { x0: 84, y0: 100, x1: 90, y1: 104 }];
function islandShape(city: City) {
 const n = city.size, wob = noise1(8401, 11);
 city.terrain.fill(0);
 city.roads.fill(0);
 for (let x = 132; x < ISLAND_EAST_BANK; x++) {
  const north = 119;
  const south = 137+Math.round(wob(x+50)*2);
  for (let y = north; y < south; y++) {
   if (inBox(ISLAND, x, y) || (x < 142 && y >= ISLAND.y0 && y <= ISLAND.y1)) continue;
   city.terrain[y*n+x] = WATER;
  }
 }
 // The outgoing road reaches the locked eastern bank, but no new lots on either open shore.
 for (let x = ISLAND.x0; x < n; x++) city.roads[ISLAND_GATE_ROW*n+x] = 1;
}
// 窄长海岸: the sea along the south; only the one row of blocks on the coast is open, and no more can be bought.
export const COAST_ROW = 4;
function coastShape(city: City) {
 const n = city.size, big = noise1(5517, 37), small = noise1(5518, 7);
 city.terrain.fill(0);
 for (let x = 0; x < n; x++) { const shore = 150+Math.round(big(x)*3+small(x)); for (let y = shore; y < n; y++) city.terrain[y*n+x] = WATER; }
 for (let y = COAST_ROW*BLOCK; y < n; y++) for (let x = 89; x <= 93; x++) city.terrain[y*n+x] = WATER;
}

export const CHALLENGES: Challenge[] = [
 {
  id: 'island', name: zh('河心岛'), line: zh('岛上只有一小片地。经北边或西边的渡口架桥，才能到对岸建城。'),
  goal: zh('做到 2,000 人。'), rules: [zh('桥只能架在北、西两处渡口')],
  land: { preset: 'valley', seed: 8401 }, money: 20000, limits: { fords: ISLAND_FORDS },
  open: c => blocksIn(c, 2, 5, 1, 4), shape: islandShape,
  ready: (_c, s) => s.pop >= 2000, progress: (_c, s) => people(s, 2000),
 },
 {
  id: 'nosmoke', name: zh('没有烟囱'), line: zh('这座城不要工坊。岗位靠科技园、农田和商店，吃的靠进口。'),
  goal: zh('做到 1,000 人。'), rules: [zh('不能划工业区（工坊）')],
  land: { preset: 'valley', seed: 2408 }, money: 20000, limits: { zones: [3] },
  ready: (_c, s) => s.pop >= 1000, progress: (_c, s) => people(s, 1000),
 },
 {
  id: 'shoestring', name: zh('小本经营'), line: zh('只有 ¥8,000 起步，里程碑也不发奖励。一笔一笔算着花。'),
  goal: zh('做到小镇（150 人），且连续 3 个月收支相抵。'), rules: [zh('¥8,000 起步'), zh('里程碑不发奖励')],
  land: { preset: 'plain', seed: 1207 }, money: 8000, limits: { noRewards: true },
  ready: (_c, s) => s.milestone >= 2 && balancedRun(s) >= 3, progress: (_c, s) => zh`${people(s, 150)} · 收支相抵 ${Math.min(3, balancedRun(s))} / 3 个月`,
 },
 {
  id: 'coast', name: zh('窄长海岸'), line: zh('南边是海。只开放沿海的一排地块，也不能再买地。'),
  goal: zh('做到 1,500 人，且平均通勤不超过 12 分钟。'), rules: [zh('只开放沿海一排地块'), zh('不能扩张地图')],
  land: { preset: 'bay', seed: 5517 }, money: 20000, limits: { noExpand: true },
  open: c => blocksIn(c, COAST_ROW, COAST_ROW, 0, c.blocks-1), shape: coastShape,
  ready: (_c, s) => s.pop >= 1500 && s.employed > 0 && s.commute > 0 && s.commute <= 12, progress: (_c, s) => `${people(s, 1500)} · ${minutes(s)}`,
 },
 {
  id: 'buses', name: zh('公交之城'), line: zh('路只能修小路和街道，没有大道。早点把公交线开起来。'),
  goal: zh('做到 1,000 人，开通 2 条公交线，每条至少 3 站，连续 7 天每天至少 1 人次，月末达标。'), rules: [zh('不能修大道')],
  land: { preset: 'bay', seed: 2408 }, money: 20000, limits: { roads: [1, 2] },
  ready: (c, s) => s.pop >= 1000 && riddenLines(c, s) >= 2,
  progress: (c, s) => zh`${people(s, 1000)} · 线路 ${Math.min(2, longLines(c, s))} / 2 · 有客流的线路 ${Math.min(2, riddenLines(c, s))}/2（连续 7 天 ≥1 人次/天）`,
 },
];
export const challengeById = (id: string) => CHALLENGES.find(c => c.id === id);
export const isChallengeId = (id: unknown): id is ChallengeId => typeof id === 'string' && !!challengeById(id);
// The limits a city plays under: none for a usual or free-build city.
export const limitsOf = (s: Pick<SimState, 'challenge'>): Limits => challengeById(s.challenge)?.limits ?? {};

// The challenge's map: the same every time for the same id.
export function createChallenge(id: ChallengeId, size = MAP_SIZE) {
 const ch = challengeById(id)!, city = createBareCity(size, ch.land);
 ch.shape?.(city);
 if (ch.open) { city.open.fill(0); for (const k of ch.open(city)) city.open[k] = 1; }
 return city;
}
// Turn a fresh sim into the challenge's start (called once, on the day the city is made).
export function startChallenge(s: SimState, id: ChallengeId) {
 const ch = challengeById(id)!;
 s.challenge = id; s.chMonths = 0; s.chDone = 0; s.money = ch.money;
}
// Month end (sim.ts): one more month on the clock until the goal is met, then the stamp. Returns the challenge when it is
// stamped this month. A stamp stays: nothing clears chDone.
export function stepChallenge(city: City, s: SimState): Challenge | null {
 const ch = challengeById(s.challenge);
 if (!ch || s.chDone) return null;
 s.chMonths++;
 if (!ch.ready(city, s)) return null;
 s.chDone = 1; return ch;
}

// Why a challenge rule stops this edit, or '' (edits.ts calls these; the worker runs the same code).
export function zoneRule(s: Pick<SimState, 'challenge'>, z: Zone) {
 return limitsOf(s).zones?.includes(z) ? zh`「${challengeById(s.challenge)!.name}」不能划这种区。` : '';
}
export function roadRule(s: Pick<SimState, 'challenge'>, level: RoadLevel) {
 const ok = limitsOf(s).roads; return ok && !ok.includes(level) ? zh`「${challengeById(s.challenge)!.name}」不能修这种路。` : '';
}
export const inBox = (b: Box, x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
export function bridgeRule(city: City, s: Pick<SimState, 'challenge'>, tiles: { x: number; y: number }[]) {
 let f = limitsOf(s).fords; if (!f) return '';
 const newIsland = s.challenge === 'island' && city.water(ISLAND.x1+1, ISLAND_GATE_ROW);
 if (s.challenge === 'island' && !newIsland) f = LEGACY_ISLAND_FORDS;
 const startingCrossing = ({ x, y }: { x: number; y: number }) => newIsland && y === ISLAND_GATE_ROW && x > ISLAND.x1 && x < ISLAND_EAST_BANK;
 return tiles.some(p => city.water(p.x, p.y) && !startingCrossing(p) && !f.some(b => inBox(b, p.x, p.y))) ? zh`「${challengeById(s.challenge)!.name}」只能在渡口架桥。` : '';
}
// The rule a road drag breaks, or '': the preview and applyEdit ask the same question.
export function roadPlanRule(city: City, s: Pick<SimState, 'challenge'>, plan: { fresh: { x: number; y: number }[]; changed: unknown[] }, level: RoadLevel) {
 return (plan.changed.length || plan.fresh.length ? roadRule(s, level) : '') || bridgeRule(city, s, plan.fresh);
}
export function expandRule(s: Pick<SimState, 'challenge'>) {
 return limitsOf(s).noExpand ? zh`「${challengeById(s.challenge)!.name}」不能扩张地图。` : '';
}
// Cells an undo would put back (undo records come from the front end): none may break a rule the edit itself would have.
export function cellsRule(city: City, s: Pick<SimState, 'challenge'>, cells: number[], roads: number[], zones: number[]) {
 const l = limitsOf(s), n = city.size; if (!l.zones && !l.roads && !l.fords) return '';
 for (let k = 0; k < cells.length; k++) {
  const i = cells[k], x = i%n, y = (i/n)|0;
  if (zones[k] !== city.zones[i] && zoneRule(s, zones[k] as Zone)) return zoneRule(s, zones[k] as Zone);
  if (roads[k] && roads[k] !== city.roads[i]) { const r = roadRule(s, roads[k] as RoadLevel) || bridgeRule(city, s, [{ x, y }]); if (r) return r; }
 }
 return '';
}
