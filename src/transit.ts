// Public transit (#57, #108). Pure and deterministic, like traffic.ts. Each mode is a row of MODES; bus is the first.
// A stop is a 1×1 building ('stop') beside a road; a line is an ordered list of stop ids kept in the sim state (sim.lines).
// Buses run the line's road path out and back. Trams (#108 step 2) are the second mode: their stops are 'tramstop' buildings
// beside a road tile with track (sim.tracks, laid on 街道 and 大道 only), and they run on the track alone.
//
// Mode choice: a commuter whose home access road and job access road are both within WALK_REACH road steps of stops on the same
// line may ride. The share taking the bus falls off smoothly (logit) as the bus trip gets slower than the car: walk to the stop,
// wait half a headway, ride, walk again, versus the congested car route. Each line carries at most its capacity a day; riders who
// do not fit drive. Riders leave the road flow; each bus run adds BUS_PCU car equivalents on every tile of the line's path.
import { zh } from './i18n';
import { City, WATER, lPath, roadConnected, isRoadRamp, type Point, type WealthTier } from './core';
import { findPath, neighbours, MINUTES_PER_TILE, BASE_COMMUTE } from './traffic';
import { motorRoad, roadSpec } from './roads';
import { WEALTH_EFFECTS } from './wealth';
import { FARE, type Funding } from './funding';
// vehicles (#108): the line's own vehicle count at budget 1; absent means the mode's default (every line before #108).
// mode (#108 step 2): 'tram' for a tram line; absent is a bus line (every line before step 2).
export type BusLine = { id: number; name: string; color: number; stops: number[]; vehicles?: number; mode?: 'tram' | 'ferry' | 'metro'; riderDays?: number; stopEditDay?: number };
export const RIDER_DAYS = 7;
export function recordLineRiders(lines: BusLine[], ids: readonly number[], riders: readonly number[]) {
 return lines.map(l => ({ ...l, riderDays: riders[ids.indexOf(l.id)] >= 1 ? Math.min(RIDER_DAYS, (l.riderDays ?? 0)+1) : 0 }));
}
// Transit modes (#108 step 1): every number a mode needs, so later modes (tram, metro, ferry) are new rows, not new code.
// Bus is the first, and its numbers are exactly the ones #57 shipped.
export type ModeKind = 'bus' | 'tram' | 'ferry' | 'metro';
export type TransitMode = {
 name: string;                      // 公交
 stopCost: number; stopUpkeep: number; // per stop: build price and monthly upkeep
 vehicleUpkeep: number;             // per vehicle a month at budget 1 (scales with the budget, like the vehicle count)
 fare: number;                      // monthly surcharge per daily boarding, on top of the journey base
 walkReach: number; walkMinutes: number; // road steps a rider walks to a stop, and minutes per step
 tileMinutes: number; dwell: number; // minutes per tile of the path, and per stop served on the way
 capacity: number; peak: number;    // riders per run; minutes of peak service each way
 maxShare: number; scale: number;   // most riders that switch on an equal trip; logit scale in minutes
 vehicles: number;                  // vehicles a line runs at budget 1
 usesRoad: boolean; pcu: number;    // whether it runs in road traffic, and the car equivalents a run puts on each tile of its path
 jam: number;                       // share of a car's slowdown it feels in a jam (#108): 0 never slowed, 1 slowed like a car
};
export const MODES: Record<ModeKind, TransitMode> = {
 bus: { name: zh('公交'), stopCost: 300, stopUpkeep: 5, vehicleUpkeep: 40, fare: 0, walkReach: 4, walkMinutes: 1.5, tileMinutes: .4, dwell: .5,
  capacity: 40, peak: 90, maxShare: .7, scale: 3, vehicles: 2, usesRoad: true, pcu: 2, jam: .5 },
 // Tram (#108 step 2): three buses' worth a run, a little faster, never slowed by cars (it keeps to its rails), but each run
 // still takes PCU of the street it shares. Dearer stops and cars; the track itself costs TRACK.
 tram: { name: zh('电车'), stopCost: 800, stopUpkeep: 12, vehicleUpkeep: 100, fare: 5, walkReach: 4, walkMinutes: 1.5, tileMinutes: .32, dwell: .5,
  capacity: 120, peak: 90, maxShare: .75, scale: 3, vehicles: 2, usesRoad: true, pcu: 3, jam: 0 },
 metro: { name: zh('地铁'), stopCost: 6000, stopUpkeep: 120, vehicleUpkeep: 250, fare: 33, walkReach: 7, walkMinutes: 1.5, tileMinutes: .2, dwell: .5,
  capacity: 320, peak: 90, maxShare: .8, scale: 3, vehicles: 2, usesRoad: false, pcu: 0, jam: 0 },
 ferry: { name: zh('渡轮'), stopCost: 9000, stopUpkeep: 220, vehicleUpkeep: 120, fare: 0, walkReach: 4, walkMinutes: 1.5, tileMinutes: .6, dwell: 1,
  capacity: 80, peak: 90, maxShare: .7, scale: 3, vehicles: 2, usesRoad: false, pcu: 0, jam: 0 },
};
// The building each mode's stops are, and a line's mode.
export const STOP_KIND = { bus: 'stop', tram: 'tramstop', ferry: 'pier', metro: 'metrostation' } as const satisfies Record<ModeKind, string>;
export const lineMode = (l: Pick<BusLine, 'mode'>): ModeKind => l.mode === 'metro' ? 'metro' : l.mode === 'ferry' ? 'ferry' : l.mode === 'tram' ? 'tram' : 'bus';
export const modeOf = (l: Pick<BusLine, 'mode'>) => MODES[lineMode(l)];
/** Stop ids on the line that still stand as that mode's stop. */
export const liveStops = (city: City, line: BusLine) =>
 line.stops.filter(id => city.buildings.get(id)?.kind === STOP_KIND[lineMode(line)]);
/** Drop missing stops after a demolition; drop a line that no longer has two standing stops. */
export function pruneLines(city: City, lines: readonly BusLine[]): BusLine[] {
 const out: BusLine[] = [];
 for (const l of lines) {
  const stops = liveStops(city, l);
  if (stops.length === l.stops.length && stops.every((id, i) => id === l.stops[i])) out.push(l);
  else if (stops.length >= 2) out.push({ ...l, stops });
 }
 return out;
}
// Tram track (#108 step 2), per road tile: laid on 街道 (1) and 大道 (3), never on a 小路 (too narrow). value: land value it
// adds to each lot beside a running tram line (quiet, and the shops near a stop do well).
export const TRACK = { cost: 40, upkeep: .4, value: .03 };
export const TRAM_QUIET_CAP = .3;
export const TRAM_SHOP_BONUS = .08;
export const TRAM_SHOP_REACH = 4;
export const TRAM_SHOP_MIN_RIDERS = 25;
export const TRAM_SHOP_FULL_RIDERS = 85;

export function tramShopRoads(plan?: TransitPlan, boardings?: readonly number[]): Map<number, number> {
 const out = new Map<number, number>();
 if (!plan) return out;
 for (let k = 0; k < plan.lines.length; k++) {
  const l = plan.lines[k];
  if (!l.ok || l.kind !== 'tram') continue;
  const scale = boardings
   ? Math.max(0, Math.min(1, ((boardings[k] ?? 0)-TRAM_SHOP_MIN_RIDERS)/(TRAM_SHOP_FULL_RIDERS-TRAM_SHOP_MIN_RIDERS)))
   : 1;
  if (scale <= 0) continue;
  for (const [tile, [, steps]] of l.near) if (steps <= TRAM_SHOP_REACH) {
   const prev = out.get(tile) ?? 0;
   if (scale > prev) out.set(tile, scale);
  }
 }
 return out;
}

export const CAPTIVE_TRANSIT = {
 depWeight: .18,
 poorBonus: .10,
 richScale: .35,
 toleranceMin: 32,
 maxCaptive: .25,
} as const;

export function captiveTransitShare(age: readonly [number, number, number], tier: WealthTier): number {
 const dependents = Math.max(0, Math.min(1, age[0]+age[2]));
 const base = dependents*CAPTIVE_TRANSIT.depWeight*(tier === 'rich' ? CAPTIVE_TRANSIT.richScale : 1);
 return Math.min(CAPTIVE_TRANSIT.maxCaptive, base+(tier === 'poor' ? CAPTIVE_TRANSIT.poorBonus : 0));
}

// Ridden trams replace noisier bus-equivalent road space; discount raw stamped noise before clamping.
export function tramQuiet(city: City, plan: TransitPlan, boardings: readonly number[], noise: Float32Array) {
 if (!plan.lines.some(l => l.ok && l.kind === 'tram')) return;
 const saved = new Map<number, number>();
 for (let k = 0; k < plan.lines.length; k++) {
  const l = plan.lines[k];
  if (!l.ok || l.kind !== 'tram' || !(boardings[k] > 0)) continue;
  const pcu = boardings[k]*Math.max(0, MODES.bus.pcu/MODES.bus.capacity-l.mode.pcu/l.mode.capacity);
  for (const i of new Set(l.path)) saved.set(i, (saved.get(i) ?? 0)+pcu);
 }
 for (const [i, pcu] of saved) {
  if (!city.roads[i]) continue;
  const r = roadSpec(city.roads[i]), share = r.capacity ? Math.min(TRAM_QUIET_CAP, pcu/r.capacity) : 0;
  noise[i] = Math.max(0, noise[i]-r.noise*share);
  for (const j of neighbours(i, city.size)) if (j >= 0 && !city.roads[j]) noise[j] = Math.max(0, noise[j]-r.side*share);
 }
}
export const TUNNEL = { cost: 250, upkeep: 6 };
export const isTrackRoad = (v: number) => v === 1 || v === 3 || v === 4;
const BUS = MODES.bus;
// The bus row under the names #57 used (shell, edits, inspect and tests read these).
export const TRANSIT = {
 stopCost: BUS.stopCost, stopUpkeep: BUS.stopUpkeep, busUpkeep: BUS.vehicleUpkeep, fare: 1,
 walkReach: BUS.walkReach, walkMinutes: BUS.walkMinutes, busMinutes: BUS.tileMinutes, dwell: BUS.dwell,
 capacity: BUS.capacity, peak: BUS.peak, maxShare: BUS.maxShare, scale: BUS.scale, pcu: BUS.pcu,
} as const;
export const LINE_COLORS = [0xe0735f, 0x4f8fd6, 0x58b27b, 0xe8b23d, 0x9b7ad0, 0x46b5b8];
// Tram lines draw from their own palette (#108 step 2), deeper tones, so the 公共交通 layer tells the modes apart.
export const TRAM_COLORS = [0x2f8f83, 0xc9733a, 0x7c5fa8, 0x3b6fb0, 0xb8506a, 0x6f9a3a];
export const FERRY_COLORS = [0x287ca6, 0x347c91, 0x526db4, 0x288b9e, 0x637dba, 0x397eaa];
export const METRO_COLORS = [0x7056b8, 0xb14c92, 0x425bb0, 0x9955b3, 0x5651a2, 0xa24f75];
export const colorsOf = (mode: ModeKind) => mode === 'metro' ? METRO_COLORS : mode === 'ferry' ? FERRY_COLORS : mode === 'tram' ? TRAM_COLORS : LINE_COLORS;
export const MAX_LINES = 12, MAX_LINE_STOPS = 24, MAX_VEHICLES = 8;
export const journeyFare = (modes: readonly ModeKind[], policy: Funding['fare'] = 'full') =>
 modes.length ? TRANSIT.fare*FARE[policy].multiplier+modes.reduce((sum, mode) => sum+MODES[mode].fare, 0) : 0;

export function fareRidership(price: number) {
 if (!Number.isFinite(price) || price < 0) throw new RangeError('fare must be finite and nonnegative');
 const anchors = [FARE.free, FARE.half, FARE.full, FARE.raised];
 for (let i = 0; i < anchors.length; i++) {
  const a = anchors[i], cost = a.multiplier*TRANSIT.fare;
  if (price === cost) return a.ridership;
  if (price < cost && i > 0) {
   const prev = anchors[i-1], from = prev.multiplier*TRANSIT.fare;
   return prev.ridership+(a.ridership-prev.ridership)*(price-from)/(cost-from);
  }
 }
 return FARE.raised.ridership/(1+.01*(price-TRANSIT.fare*FARE.raised.multiplier));
}

type FarePlan = { lines: readonly Pick<LinePlan, 'ok' | 'mode'>[] };
function fareAmounts(plan: FarePlan, riders: number, boardings: readonly number[], policy: Funding['fare']) {
 const base = riders*TRANSIT.fare, multiplier = FARE[policy].multiplier;
 const surcharge = plan.lines.reduce((sum, l, i) => sum+(l.ok ? (boardings[i] ?? 0)*l.mode.fare : 0), 0);
 return { income: base*multiplier+surcharge, subsidy: base*Math.max(0, 1-multiplier) };
}
const roundFares = ({ income, subsidy }: ReturnType<typeof fareAmounts>) => ({ income: Math.round(income), subsidy: Math.round(subsidy) });
export const transitFares = (plan: FarePlan, riders: number, boardings: readonly number[], policy: Funding['fare']) =>
 roundFares(fareAmounts(plan, riders, boardings, policy));

export type TransitBook = { transitDays: number; ridersSum: number; boardingsSum: Record<string, number>; fareIncomeSum: number; fareSubsidySum: number };
export const noTransitBook = (): TransitBook => ({ transitDays: 0, ridersSum: 0, boardingsSum: {}, fareIncomeSum: 0, fareSubsidySum: 0 });

export function countTransitDay(book: TransitBook, plan: TransitPlan, riders: number, boardings: readonly number[], policy: Funding['fare']): TransitBook {
 const boardingsSum = { ...book.boardingsSum };
 plan.lines.forEach((line, i) => {
  if (!line.ok || !boardings[i]) return;
  const key = `${line.kind}:${line.id}`;
  boardingsSum[key] = (boardingsSum[key] ?? 0)+boardings[i];
 });
 const { income, subsidy } = fareAmounts(plan, riders, boardings, policy);
 return { transitDays: book.transitDays+1, ridersSum: book.ridersSum+riders, boardingsSum,
  fareIncomeSum: book.fareIncomeSum+income, fareSubsidySum: book.fareSubsidySum+subsidy };
}

export function legacyFareBook(book: Pick<TransitBook, 'ridersSum' | 'boardingsSum'>, policy: Funding['fare']) {
 const lines: Pick<LinePlan, 'ok' | 'mode'>[] = [], boardings: number[] = [];
 for (const [key, sum] of Object.entries(book.boardingsSum)) {
  const kind = key.split(':', 1)[0] as ModeKind;
  if (!Object.hasOwn(MODES, kind)) continue;
  lines.push({ ok: true, mode: MODES[kind] });
  boardings.push(sum);
 }
 const { income, subsidy } = fareAmounts({ lines }, book.ridersSum, boardings, policy);
 return { fareIncomeSum: income, fareSubsidySum: subsidy };
}
export const settledTransitFares = (book: TransitBook) => roundFares({ income: book.fareIncomeSum/30, subsidy: book.fareSubsidySum/30 });
export function projectedTransitFares(book: TransitBook, remaining: number, plan: FarePlan, riders: number, boardings: readonly number[], policy: Funding['fare']) {
 const { income, subsidy } = fareAmounts(plan, riders, boardings, policy);
 return roundFares({ income: (book.fareIncomeSum+income*remaining)/30, subsidy: (book.fareSubsidySum+subsidy*remaining)/30 });
}
// A line's vehicle count at budget 1: its own (#108), or the mode's default.
export const lineVehicles = (l: Pick<BusLine, 'vehicles' | 'mode'>, mode: TransitMode = modeOf(l)) => l.vehicles ?? mode.vehicles;
// One line, planned on today's map. ok false (with why) when it has fewer than two standing stops or they are not connected.
export type LinePlan = {
 id: number; name: string; color: number; ok: boolean; why: string;
 mode: TransitMode;    // the mode's numbers
 kind: ModeKind;       // which mode (#108 step 2)
 stops: number[];      // standing stop ids, in order
 stopRoad: number[];   // each stop's road tile
 at: number[];         // each stop's index along path
 path: number[];       // road tiles from the first stop to the last
 buses: number; roster?: number; runs: number; capacity: number; headway: number; roundTrip: number;
 // road tile -> [stop index, walking steps] for the nearest stop of this line within walkReach.
 near: Map<number, [number, number]>;
};
// The road tile a stop stands beside (first in a fixed order), -1 when none. A tram stop (#108 step 2) needs a road tile with
// track (tracks: valid track tiles).
export function stopRoad(city: City, id: number, tracks?: ReadonlySet<number>) {
 const b = city.buildings.get(id); if (!b || (b.kind!=='stop' && b.kind!=='tramstop' && b.kind!=='pier' && b.kind!=='metrostation')) return -1;
 const n = city.size, tram = b.kind==='tramstop';
 if (b.kind === 'pier' || b.kind === 'metrostation') {
  for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) for (const j of neighbours(y*n+x, n)) if (j >= 0 && city.roads[j]) return j;
  return -1;
 }
 for (const j of neighbours(b.y*n+b.x, n)) if (j>=0 && (tram ? isTrackRoad(city.roads[j]) && tracks?.has(j) : motorRoad(city.roads[j]))) return j;
 return -1;
}
export function tunnelPlan(city: City, tunnels: readonly number[], a: Point, b: Point) {
 const path = lPath(a, b), tiles = path.map(p => p.y*city.size+p.x), have = new Set(tunnels);
 const add = tiles.filter(i => !have.has(i)), closed = path.some(p => !city.inside(p.x, p.y) || !city.openRect(p.x, p.y, p.x, p.y));
 return { tiles, add, off: tiles.length > 0 && !add.length, closed };
}
export function stationTunnels(city: City, id: number, tunnels: ReadonlySet<number>) {
 const b = city.buildings.get(id), out: number[] = []; if (!b) return out;
 for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) if (tunnels.has(y*city.size+x)) out.push(y*city.size+x);
 return out;
}
// Shortest tunnel run from any of `from` to any of `to` (breadth-first, fixed neighbour order), null when none.
function tunnelPath(n: number, tunnels: ReadonlySet<number>, from: readonly number[], to: readonly number[]) {
 const goal = new Set(to), prev = new Map<number, number>(from.map(i => [i, -1])), q = [...from];
 for (let h = 0; h < q.length; h++) { const i = q[h];
  if (goal.has(i)) { const path = [i]; for (let p = prev.get(i)!; p >= 0; p = prev.get(p)!) path.push(p); return path.reverse(); }
  for (const j of neighbours(i, n)) if (j>=0 && tunnels.has(j) && !prev.has(j)) { prev.set(j, i); q.push(j); } }
 return null;
}
export function metroStopSpot(city: City, tunnels: readonly number[], p: Point) {
 const free = city.canPlace(p.x, p.y, 2, 2, true), have = new Set(tunnels), n = city.size;
 let road = false, tunnel = false;
 for (let y = p.y; y < p.y+2; y++) for (let x = p.x; x < p.x+2; x++) {
  if (have.has(y*n+x)) tunnel = true;
  if (x >= 0 && y >= 0 && x < n && y < n && neighbours(y*n+x, n).some(j => j >= 0 && city.roads[j])) road = true;
 }
 return { free, road, tunnel, ok: free && road && tunnel };
}
// A spot for a tram stop: an empty 1×1 tile with a tracked road tile beside it.
export function tramStopSpot(city: City, tracks: readonly number[], p: { x: number; y: number }) {
 const n = city.size, free = city.canPlace(p.x, p.y, 1, 1, true), have = new Set(tracks);
 const road = free && neighbours(p.y*n+p.x, n).some(j => j>=0 && city.roads[j] !== 0);
 const track = free && neighbours(p.y*n+p.x, n).some(j => j>=0 && isTrackRoad(city.roads[j]) && have.has(j));
 return { free, road, track, ok: free && track };
}
// Shortest run along the track between two tracked road tiles (breadth-first, fixed neighbour order), null when none.
function trackPath(n: number, tracks: ReadonlySet<number>, from: number, to: number, city?: City) {
 if (!tracks.has(from) || !tracks.has(to)) return null;
 const prev = new Map<number, number>([[from, -1]]), q = [from];
 for (let h = 0; h < q.length; h++) { const i = q[h];
  if (i === to) { const path = [i]; for (let p = prev.get(i)!; p >= 0; p = prev.get(p)!) path.push(p); return path.reverse(); }
  for (const j of neighbours(i, n)) if (j>=0 && tracks.has(j) && !prev.has(j) && (!city || roadConnected(city, i, j))) { prev.set(j, i); q.push(j); } }
 return null;
}
// A spot for a stop: an empty 1×1 tile, not a road, with a road beside it (four-neighbour).
export function stopSpot(city: City, p: { x: number; y: number }) {
 const n = city.size, free = city.canPlace(p.x, p.y, 1, 1, true);
 const road = free && neighbours(p.y*n+p.x, n).some(j => j>=0 && motorRoad(city.roads[j]));
 return { free, road, ok: free && road };
}
// Vehicles a line runs: the mode's count scaled by the service budget, at least one.
// The service budget stays a city-wide multiplier on every line's own count (#108).
export const vehiclesFor = (mode: TransitMode, budget: number, base = mode.vehicles) => Math.max(1, Math.round(base*budget));
// tracks (#108 step 2): valid track tiles (planTransit filters them); only tram lines read them.
function pierWater(city: City, id: number) {
 const b = city.buildings.get(id)!, n = city.size, out = new Set<number>();
 for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) for (const j of neighbours(y*n+x, n)) if (j >= 0 && city.terrain[j] === WATER) out.add(j);
 return [...out].sort((a, b) => a-b);
}
function waterTree(city: City, from: number) {
 const prev = new Int32Array(city.size*city.size).fill(-2), order = [from]; prev[from] = -1;
 for (let h = 0; h < order.length; h++) for (const j of neighbours(order[h], city.size)) if (j >= 0 && city.terrain[j] === WATER && prev[j] === -2) { prev[j] = order[h]; order.push(j); }
 return { prev, order };
}
function ferryPath(city: City, stops: number[]) {
 const shores = stops.map(id => pierWater(city, id));
 for (const start of shores[0]) {
  const first = waterTree(city, start);
  if (!shores.every(shore => shore.some(i => first.prev[i] !== -2))) continue;
  const path = [start], at = [0];
  for (let k = 1; k < shores.length; k++) {
   const tree = waterTree(city, path[path.length-1]), targets = new Set(shores[k]), end = tree.order.find(i => targets.has(i))!;
   const segment = [end]; for (let p = tree.prev[end]; p >= 0; p = tree.prev[p]) segment.push(p);
   path.push(...segment.reverse().slice(1)); at.push(path.length-1);
  }
  return { path, at };
 }
 return null;
}
export function planLine(city: City, line: BusLine, budget: number, tracks: ReadonlySet<number> = new Set(), tunnels: ReadonlySet<number> = new Set()): LinePlan {
 const kind = lineMode(line), mode = MODES[kind], metro = kind === 'metro', tram = kind === 'tram', ferry = kind === 'ferry', n = city.size, stops: number[] = [], stopRoadTiles: number[] = [];
 for (const id of line.stops) { if (city.buildings.get(id)?.kind !== STOP_KIND[kind]) continue; const r = stopRoad(city, id, tracks); if (r >= 0 && !stops.includes(id)) { stops.push(id); stopRoadTiles.push(r); } }
 const base: LinePlan = { id: line.id, name: line.name, color: line.color, ok: false, why: '', mode, kind, stops, stopRoad: stopRoadTiles, at: [], path: [], buses: 0, runs: 0, capacity: 0, headway: 0, roundTrip: 0, near: new Map() };
 if (stops.length < 2) return { ...base, why: metro ? zh('至少要两个地铁站') : ferry ? zh('至少要两个客运码头') : tram ? zh('至少要两个挨着轨道的电车站') : zh('至少要两个临街的站') };
 let free: Float32Array | null = null;
 if (!metro && !tram && !ferry) { free = new Float32Array(n*n); for (let i = 0; i < n*n; i++) if (motorRoad(city.roads[i])) free[i] = roadSpec(city.roads[i]).time; }
 const water = ferry ? ferryPath(city, stops) : null;
 if (ferry && !water) return { ...base, why: zh('有两个码头之间没有水路相连') };
 const under = metro ? stops.map(id => stationTunnels(city, id, tunnels)) : [];
 if (under.some(t => !t.length)) return { ...base, why: zh('地铁站下方需要先铺隧道') };
 const path: number[] = water?.path ?? (metro ? [] : [stopRoadTiles[0]]), at = water?.at ?? [0];
 for (let k = 1; !ferry && k < stops.length; k++) {
  const seg = free ? findPath(city, free, stopRoadTiles[k-1], stopRoadTiles[k], motorRoad)
   : metro ? tunnelPath(n, tunnels, under[k-1], under[k]) : trackPath(n, tracks, stopRoadTiles[k-1], stopRoadTiles[k], city);
  if (!seg) return { ...base, why: metro ? zh('有两站之间没有隧道相连') : tram ? zh('有两站之间没有轨道相连') : zh('有两站之间没有道路相连') };
  path.push(...(path[path.length-1] === seg[0] ? seg.slice(1) : seg)); at.push(path.length-1);
 }
 const rampTiles = !metro && !ferry ? path.filter(i => isRoadRamp(city, i)).length : 0;
 const buses = vehiclesFor(mode, budget, lineVehicles(line, mode)), roundTrip = 2*((path.length+rampTiles*.15)*mode.tileMinutes+stops.length*mode.dwell);
 const runs = buses*Math.max(1, Math.floor(mode.peak/roundTrip)), headway = roundTrip/buses;
 const near = new Map<number, [number, number]>();
 stopRoadTiles.forEach((s, k) => {
  const dist = new Map<number, number>([[s, 0]]), q = [s];
  for (let h = 0; h < q.length; h++) { const i = q[h], d = dist.get(i)!; if (d >= mode.walkReach) continue;
   for (const j of neighbours(i, n)) if (j>=0 && city.roads[j] && !dist.has(j) && roadConnected(city, i, j)) { dist.set(j, d+1); q.push(j); } }
  for (const [i, d] of dist) { const was = near.get(i); if (!was || d < was[1]) near.set(i, [k, d]); }
 });
 return { ...base, ok: true, at, path, buses, runs, capacity: runs*mode.capacity, headway, roundTrip, near };
}
// lanes (#108): bus-lane road tiles, only those on a 大道 count. xfer: for lines A and B (index A*L+B), the stops where a rider
// can change from A to B, as flat triples [stop index on A, stop index on B, walking steps between them].
// tracks (#108 step 2): tram-track road tiles that count (on a 街道 or 大道), ascending.
export type TransitPlan = { lines: LinePlan[]; lanes: number[]; xfer: number[][]; tracks: number[]; tunnels: number[] };
export const LANE_LEVEL = 3; // 大道
export const LANE_COST = 15; // per tile of bus lane painted (no upkeep of its own)
export function planTransit(city: City, lines: BusLine[] | undefined, budget = 1, lanes: readonly number[] = [], tracks: readonly number[] = [], tunnels: readonly number[] = []): TransitPlan {
 const track = tracks.filter(i => isTrackRoad(city.roads[i])), set = new Set(track), underground = new Set(tunnels);
 const ls = (lines ?? []).map(l => planLine(city, l, budget, set, underground)), L = ls.length, xfer: number[][] = [];
 for (let A = 0; A < L; A++) for (let B = 0; B < L; B++) {
  const out: number[] = []; xfer.push(out);
  if (A === B || !ls[A].ok || !ls[B].ok) continue;
  ls[A].stopRoad.forEach((r, k) => { const e = ls[B].near.get(r); if (e) out.push(k, e[0], e[1]); });
 }
 return { lines: ls, lanes: lanes.filter(i => city.roads[i] === LANE_LEVEL), xfer, tracks: track, tunnels: [...tunnels] };
}
// A track drag (#108 step 2), like a bus lane: the L-shaped path, its 街道 / 大道 tiles, the ones without track yet (add), and
// whether it takes track up instead (off: every such tile already has track). lanes: 小路 tiles on the path (refused).
export type TrackPlan = LanePlan & { lanes: number };
export function trackPlan(city: City, tracks: readonly number[], a: Point, b: Point): TrackPlan {
 const n = city.size, path = lPath(a, b), idx = path.map(p => p.y*n+p.x), tiles = idx.filter(i => isTrackRoad(city.roads[i])), have = new Set(tracks);
 const add = tiles.filter(i => !have.has(i));
 return { path, tiles, add, off: tiles.length > 0 && !add.length, skipped: path.length-tiles.length, lanes: idx.filter(i => city.roads[i] === 2).length };
}
// Why a track drag lays nothing ('' when it does).
export const trackRefusal = (p: TrackPlan) => p.tiles.length ? '' : p.lanes ? zh('小路太窄，铺不了电车轨道。轨道只能铺在街道、大道和步行商店街上。') : zh('电车轨道要铺在已有的街道、大道或步行商店街上。');
// A bus-lane drag (#108): the L-shaped path, its 大道 tiles, and whether it paints (add: tiles without a lane yet) or takes
// lanes off (off: every 大道 tile on it already has one). Points are clamped by the caller.
export type LanePlan = { path: Point[]; tiles: number[]; add: number[]; off: boolean; skipped: number };
export function lanePlan(city: City, lanes: readonly number[], a: Point, b: Point): LanePlan {
 const n = city.size, path = lPath(a, b), tiles = path.map(p => p.y*n+p.x).filter(i => city.roads[i] === LANE_LEVEL), have = new Set(lanes);
 const add = tiles.filter(i => !have.has(i));
 return { path, tiles, add, off: tiles.length > 0 && !add.length, skipped: path.length-tiles.length };
}
// The longest a commuter waits on a change (#108) beyond half the second line's headway: getting off, finding the stop.
export const TRANSFER_MINUTES = 1;
export type TransitTrip = { line: number; next: number; minutes: number; legs?: [number, number, number, number] }; // next: the line changed to, -1 for none; legs: stop indices on each line
// Per-allocation seat counter: each line's capacity, used up as riders board; reset for every allocation pass.
// cost / roads (#108): today's congested cost per road tile; a vehicle that runs in traffic takes each tile of its path at
// tileMinutes times the mode's share (jam) of that tile's slowdown (1 at free flow): a bus keeps to the curb lane and pulls in
// at stops, so a jam costs it about half what it costs a car. On a bus lane it is never slowed. Without them every tile is free flow.
export class Seats {
 left: number[]; riders: number[];  // per line: seats left, and riders who boarded it (a change boards two lines)
 total = 0; transfers = 0;          // commuters who rode, and how many of them changed lines once
 busRiders = 0;
 private cum: Float64Array[]; private trips = new Map<number, TransitTrip | null>();
 private segmentDeltas: Float64Array[];
 private rem: Float64Array;
 constructor(readonly plan: TransitPlan, cost?: Float32Array, roads?: Uint8Array, private fare: Funding['fare'] = 'full', recordSegments = true) {
  this.left = plan.lines.map(l => l.ok ? l.capacity : 0); this.riders = plan.lines.map(() => 0);
  this.segmentDeltas = recordSegments ? plan.lines.map(l => new Float64Array(l.path.length)) : [];
  this.rem = new Float64Array(plan.lines.length);
  this.cum = this.lineTimes(cost, roads);
 }
 private lineTimes(cost?: Float32Array, roads?: Uint8Array) {
  const lane = new Set(this.plan.lanes);
  return this.plan.lines.map(l => {
   const c = new Float64Array(l.path.length);
   for (let p = 1; p < l.path.length; p++) { const i = l.path[p], slow = cost && roads?.[i] && l.mode.usesRoad && !lane.has(i) ? 1+l.mode.jam*(cost[i]/roadSpec(roads[i]).time-1) : 1; c[p] = c[p-1]+l.mode.tileMinutes*slow; }
   return c;
  });
 }
 reprice(cost: Float32Array, roads: Uint8Array, trips: Iterable<TransitTrip | null> = this.trips.values()) {
  const previous = this.cum, updated = this.lineTimes(cost, roads);
  const delta = (k: number, from: number, to: number) => {
   const line = this.plan.lines[k], a = line.at[from], b = line.at[to];
   return Math.abs(updated[k][b]-updated[k][a])-Math.abs(previous[k][b]-previous[k][a]);
  };
  for (const trip of trips) if (trip?.legs) {
   const [a, b, c, d] = trip.legs;
   trip.minutes += delta(trip.line, a, b);
   if (trip.next >= 0) trip.minutes += delta(trip.next, c, d);
  }
  this.cum = updated;
  this.trips.clear();
 }
 // Minutes riding line k from its stop i to its stop j, with the stops served on the way.
 ride(k: number, i: number, j: number) { const l = this.plan.lines[k], c = this.cum[k]; return Math.abs(c[l.at[j]]-c[l.at[i]])+Math.abs(j-i)*l.mode.dwell; }
 directMinutes(k: number, a: readonly [number, number], b: readonly [number, number]) {
  const l = this.plan.lines[k];
  return BASE_COMMUTE+(a[1]+b[1])*l.mode.walkMinutes+l.headway/2+this.ride(k, a[0], b[0]);
 }
 // The best trip between two road tiles: one line, or two with one change (#108). null when no line serves both ends.
 trip(from: number, to: number): TransitTrip | null {
  const key = from*(1 << 20)+to; if (this.trips.has(key)) return this.trips.get(key)!;
  const ls = this.plan.lines, L = ls.length, starts: [number, [number, number]][] = [], ends: [number, [number, number]][] = [];
  ls.forEach((l, k) => { if (!l.ok) return; const a = l.near.get(from), b = l.near.get(to); if (a) starts.push([k, a]); if (b) ends.push([k, b]); });
  let best: TransitTrip | null = null, boardFrom = -1, boardTo = -1, nextFrom = -1, nextTo = -1;
  for (const [k, a] of starts) { const l = ls[k], b = l.near.get(to); if (!b || a[0]===b[0]) continue;
   const minutes = this.directMinutes(k, a, b);
   if (!best || minutes < best.minutes) {
    best = { line: k, next: -1, minutes };
    if (this.segmentDeltas.length) { boardFrom = a[0]; boardTo = b[0]; nextFrom = nextTo = -1; }
   } }
  for (const [A, a] of starts) for (const [B, b] of ends) {
   if (A === B) continue; const x = this.plan.xfer[A*L+B], la = ls[A], lb = ls[B];
   const fixed = BASE_COMMUTE+a[1]*la.mode.walkMinutes+b[1]*lb.mode.walkMinutes+la.headway/2+lb.headway/2+TRANSFER_MINUTES;
   for (let t = 0; t < x.length; t += 3) { const k = x[t], m = x[t+1]; if (k===a[0] || m===b[0]) continue;
    const minutes = fixed+x[t+2]*la.mode.walkMinutes+this.ride(A, a[0], k)+this.ride(B, m, b[0]);
    if (!best || minutes < best.minutes) {
     best = { line: A, next: B, minutes };
     if (this.segmentDeltas.length) { boardFrom = a[0]; boardTo = k; nextFrom = m; nextTo = b[0]; }
    } }
  }
  if (best && this.segmentDeltas.length) best.legs = [boardFrom, boardTo, nextFrom, nextTo];
  this.trips.set(key, best); return best;
 }
 // Of t commuters from road tile a to s (car route cost dist), how many ride and at what minutes. The rest drive: a change
 // needs a seat on both lines, so riders who do not fit on either stay in their cars, never vanish.
 board(a: number, s: number, t: number, dist: number, tier?: WealthTier, captive = 0, parkingMin = 0) {
  const trip = this.trip(a, s); if (!trip) return null;
  const eff = WEALTH_EFFECTS[tier ?? 'mid'];
  const byBus = this.plan.lines[trip.line].kind === 'bus' || (trip.next >= 0 && this.plan.lines[trip.next].kind === 'bus');
  const car = BASE_COMMUTE+dist*MINUTES_PER_TILE+parkingMin;
  const modes = [this.plan.lines[trip.line].kind]; if (trip.next >= 0) modes.push(this.plan.lines[trip.next].kind);
  const price = journeyFare(modes, this.fare);
  const effCaptive = captive > 0 ? captive*Math.min(1, TRANSIT.fare/Math.max(TRANSIT.fare, price)) : 0;
  const share = busShare(trip.minutes, car, this.plan.lines[trip.line].mode, eff.busBiasMin, eff.busMaxShareDelta, effCaptive);
  const prob = Math.min(1, share*fareRidership(price));
  const exact = t*prob+this.rem[trip.line];
  const want = Math.min(Math.max(0, Math.floor(t)), Math.floor(exact));
  const cap = Math.min(this.left[trip.line], trip.next >= 0 ? this.left[trip.next] : Infinity);
  const n = Math.min(want, cap);
  this.rem[trip.line] = cap > 0 && n === want ? Math.max(0, Math.min(1-1e-12, exact-want)) : 0;
  if (n <= 0) return null;
  this.left[trip.line] -= n; this.riders[trip.line] += n; this.total += n;
  if (byBus) this.busRiders += n;
  if (trip.next >= 0) { this.left[trip.next] -= n; this.riders[trip.next] += n; this.transfers += n; }
  if (trip.legs) {
   this.loadLeg(trip.line, trip.legs[0], trip.legs[1], n);
   if (trip.next >= 0) this.loadLeg(trip.next, trip.legs[2], trip.legs[3], n);
  }
  return { n, minutes: trip.minutes, line: trip.line, next: trip.next, fare: price };
 }
 private loadLeg(line: number, from: number, to: number, n: number) {
  const d = this.segmentDeltas[line], at = this.plan.lines[line].at, a = at[from], b = at[to];
  d[Math.min(a, b)] += n; d[Math.max(a, b)] -= n;
 }
 // Edge p joins path[p] to path[p+1]; both directions and visitor boardings count, without counting intermediate assignment rounds.
 get segments() {
  const data = new Uint32Array(this.plan.lines.reduce((sum, l) => sum+Math.max(0, l.path.length-1), 0));
  let offset = 0;
  return this.plan.lines.map((l, k) => {
   const length = Math.max(0, l.path.length-1), out = data.subarray(offset, offset+length), d = this.segmentDeltas[k]; offset += length;
   if (d) { let n = 0; for (let p = 0; p < out.length; p++) { n += d[p]; out[p] = n; } }
   return out;
  });
 }
}
// Share of a commute that would take the bus, given both trip times.
export const busShare = (bus: number, car: number, mode: TransitMode = BUS, biasMinutes = 0, maxShareDelta = 0, captive = 0) => {
 const cap = Math.max(0.1, Math.min(0.92, mode.maxShare+maxShareDelta));
 const choice = cap/(1+Math.exp((bus-biasMinutes-car)/mode.scale));
 if (captive <= 0) return choice;
 const c = Math.min(cap, captive)/(1+Math.exp((bus-car-CAPTIVE_TRANSIT.toleranceMin)/(mode.scale*3)));
 return Math.min(cap, choice+(1-choice/cap)*c);
};
// Car equivalents the buses add along their paths (both directions on the same tiles). A bus in its own lane (#108) leaves
// the car lanes alone.
export function busFlow(plan: TransitPlan, flow: Float32Array) {
 const lane = new Set(plan.lanes);
 // A tram (#108 step 2) is not a bus: it takes its share of the street even where a bus lane is painted.
 for (const l of plan.lines) if (l.ok && l.mode.usesRoad) for (const i of l.path) if (!lane.has(i) || l.kind !== 'bus') flow[i] += l.runs*l.mode.pcu;
}
// Walking catchment for the 公共交通 layer: 1 on a stop's road tile, fading to 0 at walkReach; only lines that run.
export function transitCover(city: City, plan: TransitPlan, reach: number) {
 const N = city.size*city.size, cover = new Float32Array(N).fill(-1), access = catchmentAccess(city, reach);
 const road = new Float32Array(N);
 for (const l of plan.lines) if (l.ok) for (const [i, [, w]] of l.near) road[i] = Math.max(road[i], 1-w/(l.mode.walkReach+1));
 for (let i = 0; i < N; i++) if (access[i] >= 0 && (city.roads[i] || city.zones[i] || city.cells[i])) cover[i] = road[access[i]];
 return cover;
}
function catchmentAccess(city: City, reach: number) {
 const n = city.size, N = n*n, access = new Int32Array(N).fill(-1);
 // Lots take the catchment of their nearest road tile within reach (as homes and jobs do).
 const q = new Int32Array(N), d = new Uint8Array(N).fill(255); let tail = 0;
 for (let i = 0; i < N; i++) if (city.roads[i]) { access[i] = i; d[i] = 0; q[tail++] = i; }
 for (let h = 0; h < tail; h++) { const i = q[h], k = d[i]+1; if (k > reach) continue; for (const j of neighbours(i, n)) if (j>=0 && d[j]===255) { d[j] = k; access[j] = access[i]; q[tail++] = j; } }
 return access;
}
export function transitModeCover(city: City, plan: TransitPlan, reach: number) {
 const out: Partial<Record<ModeKind, Float32Array>> = {}, N = city.size*city.size;
 for (const l of plan.lines) if (l.ok) {
  const road = out[l.kind] ??= new Float32Array(N).fill(-1);
  for (const [i, [, w]] of l.near) road[i] = Math.max(road[i], 1-w/(l.mode.walkReach+1));
 }
 if (!Object.keys(out).length) return out;
 const access = catchmentAccess(city, reach);
 for (const cover of Object.values(out)) for (let i = 0; i < N; i++) if (access[i] >= 0 && (city.roads[i] || city.zones[i] || city.cells[i])) cover[i] = Math.max(0, cover[access[i]]);
 return out;
}
