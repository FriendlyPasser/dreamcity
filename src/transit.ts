// Public transit (#57, #108). Pure and deterministic, like traffic.ts. Each mode is a row of MODES; bus is the first.
// A stop is a 1×1 building ('stop') beside a road; a line is an ordered list of stop ids kept in the sim state (sim.lines).
// Buses run the line's road path out and back.
//
// Mode choice: a commuter whose home access road and job access road are both within WALK_REACH road steps of stops on the same
// line may ride. The share taking the bus falls off smoothly (logit) as the bus trip gets slower than the car: walk to the stop,
// wait half a headway, ride, walk again, versus the congested car route. Each line carries at most its capacity a day; riders who
// do not fit drive. Riders leave the road flow; each bus run adds BUS_PCU car equivalents on every tile of the line's path.
import { City } from './core';
import { findPath, MINUTES_PER_TILE, BASE_COMMUTE } from './traffic';
import { roadSpec } from './roads';
// vehicles (#108): the line's own vehicle count at budget 1; absent means the mode's default (every line before #108).
export type BusLine = { id: number; name: string; color: number; stops: number[]; vehicles?: number };
// Transit modes (#108 step 1): every number a mode needs, so later modes (tram, metro, ferry) are new rows, not new code.
// Bus is the first, and its numbers are exactly the ones #57 shipped.
export type ModeKind = 'bus';
export type TransitMode = {
 name: string;                      // 公交
 stopCost: number; stopUpkeep: number; // per stop: build price and monthly upkeep
 vehicleUpkeep: number;             // per vehicle a month at budget 1 (scales with the budget, like the vehicle count)
 fare: number;                      // money per daily rider a month
 walkReach: number; walkMinutes: number; // road steps a rider walks to a stop, and minutes per step
 tileMinutes: number; dwell: number; // minutes per tile of the path, and per stop served on the way
 capacity: number; peak: number;    // riders per run; minutes of peak service each way
 maxShare: number; scale: number;   // most riders that switch on an equal trip; logit scale in minutes
 vehicles: number;                  // vehicles a line runs at budget 1
 usesRoad: boolean; pcu: number;    // whether it runs in road traffic, and the car equivalents a run puts on each tile of its path
};
export const MODES: Record<ModeKind, TransitMode> = {
 bus: { name: '公交', stopCost: 300, stopUpkeep: 5, vehicleUpkeep: 40, fare: 1, walkReach: 4, walkMinutes: 1.5, tileMinutes: .4, dwell: .5,
  capacity: 40, peak: 90, maxShare: .7, scale: 3, vehicles: 2, usesRoad: true, pcu: 2 },
};
const BUS = MODES.bus;
// The bus row under the names #57 used (shell, edits, inspect and tests read these).
export const TRANSIT = {
 stopCost: BUS.stopCost, stopUpkeep: BUS.stopUpkeep, busUpkeep: BUS.vehicleUpkeep, fare: BUS.fare,
 walkReach: BUS.walkReach, walkMinutes: BUS.walkMinutes, busMinutes: BUS.tileMinutes, dwell: BUS.dwell,
 capacity: BUS.capacity, peak: BUS.peak, maxShare: BUS.maxShare, scale: BUS.scale, pcu: BUS.pcu,
} as const;
export const LINE_COLORS = [0xe0735f, 0x4f8fd6, 0x58b27b, 0xe8b23d, 0x9b7ad0, 0x46b5b8];
export const MAX_LINES = 12, MAX_LINE_STOPS = 24, MAX_VEHICLES = 8;
// A line's vehicle count at budget 1: its own (#108), or the mode's default.
export const lineVehicles = (l: Pick<BusLine, 'vehicles'>, mode: TransitMode = BUS) => l.vehicles ?? mode.vehicles;
// One line, planned on today's map. ok false (with why) when it has fewer than two standing stops or they are not connected.
export type LinePlan = {
 id: number; name: string; color: number; ok: boolean; why: string;
 mode: TransitMode;    // the mode's numbers (bus for every line so far)
 stops: number[];      // standing stop ids, in order
 stopRoad: number[];   // each stop's road tile
 at: number[];         // each stop's index along path
 path: number[];       // road tiles from the first stop to the last
 buses: number; runs: number; capacity: number; headway: number; roundTrip: number;
 // road tile -> [stop index, walking steps] for the nearest stop of this line within walkReach.
 near: Map<number, [number, number]>;
};
export type TransitPlan = { lines: LinePlan[] };
const neighbours = (i: number, n: number) => { const x = i%n, y = (i/n)|0; return [x>0?i-1:-1, x<n-1?i+1:-1, y>0?i-n:-1, y<n-1?i+n:-1]; };
// The road tile a stop stands beside (first in a fixed order), -1 when none.
export function stopRoad(city: City, id: number) {
 const b = city.buildings.get(id); if (!b || b.kind!=='stop') return -1;
 const n = city.size; for (const j of neighbours(b.y*n+b.x, n)) if (j>=0 && city.roads[j]) return j;
 return -1;
}
// A spot for a stop: an empty 1×1 tile, not a road, with a road beside it (four-neighbour).
export function stopSpot(city: City, p: { x: number; y: number }) {
 const n = city.size, free = city.canPlace(p.x, p.y, 1, 1);
 const road = free && neighbours(p.y*n+p.x, n).some(j => j>=0 && city.roads[j] !== 0);
 return { free, road, ok: free && road };
}
// Vehicles a line runs: the mode's count scaled by the service budget, at least one.
// The service budget stays a city-wide multiplier on every line's own count (#108).
export const vehiclesFor = (mode: TransitMode, budget: number, base = mode.vehicles) => Math.max(1, Math.round(base*budget));
export const busesFor = (budget: number) => vehiclesFor(BUS, budget);
export function planLine(city: City, line: BusLine, budget: number): LinePlan {
 const mode = BUS, n = city.size, stops: number[] = [], stopRoadTiles: number[] = [];
 for (const id of line.stops) { const r = stopRoad(city, id); if (r >= 0 && !stops.includes(id)) { stops.push(id); stopRoadTiles.push(r); } }
 const base: LinePlan = { id: line.id, name: line.name, color: line.color, ok: false, why: '', mode, stops, stopRoad: stopRoadTiles, at: [], path: [], buses: 0, runs: 0, capacity: 0, headway: 0, roundTrip: 0, near: new Map() };
 if (stops.length < 2) return { ...base, why: '至少要两个临街的站' };
 const free = new Float32Array(n*n); for (let i = 0; i < n*n; i++) if (city.roads[i]) free[i] = roadSpec(city.roads[i]).time;
 const path: number[] = [stopRoadTiles[0]], at = [0];
 for (let k = 1; k < stops.length; k++) {
  const seg = findPath(city, free, stopRoadTiles[k-1], stopRoadTiles[k]);
  if (!seg) return { ...base, why: '有两站之间没有道路相连' };
  path.push(...seg.slice(1)); at.push(path.length-1);
 }
 const buses = vehiclesFor(mode, budget, lineVehicles(line, mode)), roundTrip = 2*(path.length*mode.tileMinutes+stops.length*mode.dwell);
 const runs = buses*Math.max(1, Math.floor(mode.peak/roundTrip)), headway = roundTrip/buses;
 const near = new Map<number, [number, number]>();
 stopRoadTiles.forEach((s, k) => {
  const dist = new Map<number, number>([[s, 0]]), q = [s];
  for (let h = 0; h < q.length; h++) { const i = q[h], d = dist.get(i)!; if (d >= mode.walkReach) continue;
   for (const j of neighbours(i, n)) if (j>=0 && city.roads[j] && !dist.has(j)) { dist.set(j, d+1); q.push(j); } }
  for (const [i, d] of dist) { const was = near.get(i); if (!was || d < was[1]) near.set(i, [k, d]); }
 });
 return { ...base, ok: true, at, path, buses, runs, capacity: runs*mode.capacity, headway, roundTrip, near };
}
export const planTransit = (city: City, lines: BusLine[] | undefined, budget = 1): TransitPlan => ({ lines: (lines ?? []).map(l => planLine(city, l, budget)) });
// Minutes of the best bus trip between two road tiles, and which line; null when no line serves both ends.
export function busTrip(plan: TransitPlan, from: number, to: number) {
 let best: { line: number; minutes: number } | null = null;
 plan.lines.forEach((l, k) => {
  if (!l.ok) return; const a = l.near.get(from), b = l.near.get(to); if (!a || !b || a[0]===b[0]) return;
  const m = l.mode, ride = Math.abs(l.at[b[0]]-l.at[a[0]])*m.tileMinutes+Math.abs(b[0]-a[0])*m.dwell;
  const minutes = BASE_COMMUTE+(a[1]+b[1])*m.walkMinutes+l.headway/2+ride;
  if (!best || minutes < best.minutes) best = { line: k, minutes };
 });
 return best as { line: number; minutes: number } | null;
}
// Share of a commute that would take the bus, given both trip times.
export const busShare = (bus: number, car: number, mode: TransitMode = BUS) => mode.maxShare/(1+Math.exp((bus-car)/mode.scale));
// Per-allocation seat counter: each line's capacity, used up as riders board; reset for every allocation pass.
export class Seats {
 left: number[]; riders: number[];
 constructor(readonly plan: TransitPlan) { this.left = plan.lines.map(l => l.ok ? l.capacity : 0); this.riders = plan.lines.map(() => 0); }
 // Of t commuters from road tile a to s (car route cost dist), how many ride and at what minutes. The rest drive.
 board(a: number, s: number, t: number, dist: number) {
  const trip = busTrip(this.plan, a, s); if (!trip) return null;
  const car = BASE_COMMUTE+dist*MINUTES_PER_TILE, want = Math.floor(t*busShare(trip.minutes, car, this.plan.lines[trip.line].mode));
  const n = Math.min(want, this.left[trip.line]); if (n <= 0) return null;
  this.left[trip.line] -= n; this.riders[trip.line] += n;
  return { n, minutes: trip.minutes, line: trip.line };
 }
}
// Car equivalents the buses add along their paths (both directions on the same tiles).
export function busFlow(plan: TransitPlan, flow: Float32Array) {
 for (const l of plan.lines) if (l.ok && l.mode.usesRoad) for (const i of l.path) flow[i] += l.runs*l.mode.pcu;
}
// Walking catchment for the 公共交通 layer: 1 on a stop's road tile, fading to 0 at walkReach; only lines that run.
export function transitCover(city: City, plan: TransitPlan, reach: number) {
 const n = city.size, N = n*n, cover = new Float32Array(N).fill(-1), access = new Int32Array(N).fill(-1);
 // Lots take the catchment of their nearest road tile within reach (as homes and jobs do).
 const q: number[] = [], d = new Uint8Array(N).fill(255);
 for (let i = 0; i < N; i++) if (city.roads[i]) { access[i] = i; d[i] = 0; q.push(i); }
 for (let h = 0; h < q.length; h++) { const i = q[h], k = d[i]+1; if (k > reach) continue; for (const j of neighbours(i, n)) if (j>=0 && d[j]===255) { d[j] = k; access[j] = access[i]; q.push(j); } }
 const road = new Float32Array(N);
 for (const l of plan.lines) if (l.ok) for (const [i, [, w]] of l.near) road[i] = Math.max(road[i], 1-w/(l.mode.walkReach+1));
 for (let i = 0; i < N; i++) if (access[i] >= 0 && (city.roads[i] || city.zones[i] || city.cells[i])) cover[i] = road[access[i]];
 return cover;
}
