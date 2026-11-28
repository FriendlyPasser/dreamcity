// Auto build's transit planner (#262, #264): at most one edit a day that opens, extends and tunes bus, tram, metro and ferry lines.
// Pure and deterministic. Everything is read back from the city each day (stops no line serves, track or tunnel no line runs
// on), so a line built over several days needs no memory between calls.
import { lPath, roadConnected, type City, type Point } from './core';
import { landReason, type Edit } from './edits';
import { canUse } from './progress';
import { canInstall } from './installments';
import { austerityBuildRefusal } from './loans';
import { LONG_COMMUTE } from './workaccess';
import { motorRoad } from './roads';
import { neighbours } from './traffic';
import type { Analysis, SimState } from './sim';
import { MODES, STOP_KIND, MAX_LINES, MAX_LINE_STOPS, MAX_VEHICLES, LANE_LEVEL, LANE_COST, TRACK, TUNNEL, RIDER_DAYS, isTrackRoad, lineMode, lineVehicles, stopSpot, tramStopSpot, metroStopSpot, lanePlan, trackPlan, tunnelPlan, planLine, type ModeKind, type BusLine, type LinePlan } from './transit';
import { recordSkip } from './autobuildneeds';
import { activeStoryIds, clearRectCheck, isRemovableForSpace } from './autobuildremodel';

const ORDER: ModeKind[] = ['bus', 'tram', 'metro', 'ferry'];
const BUS_LINES = 4, RIDDEN = 20, LONG_HOMES = 10, LANE_MIN = 3, TRACK_MIN = 12, TRACK_MAX = 60, TUNNEL_MIN = 12, TUNNEL_MAX = 48, TRIES = 24, LOAD = .8, PIERS = 6;

type Line = { line: BusLine; plan: LinePlan; riders: number; path: Set<number> };
type Ctx = {
 city: City; sim: SimState; a: Analysis; spare: number; surplus: number; n: number;
 tracks: Set<number>; tunnels: Set<number>;
 stops: Record<ModeKind, number[]>;   // standing stops of each mode that a line serves, in building order
 orphans: Record<ModeKind, number[]>; // and the ones no line serves
 lines: Record<ModeKind, Line[]>;     // the mode's lines that run today
 count: Record<ModeKind, number>;     // the mode's lines, running or not
 busy: Set<ModeKind>;                 // modes with a stop still to add on a line they have
};
// Where stops can stand: the spots that would attach to a way tile, whether the stop edit there succeeds (money aside), and
// the way tiles planLine reads for a stop standing there.
type Sites = { around: (c: Ctx, w: number) => Point[]; fits: (c: Ctx, p: Point) => boolean; attach: (c: Ctx, p: Point) => number[] };
// A new line's two ends (way tiles a stop attaches to), or the way that has to be laid before its stops can stand.
type Corridor = { ends: [number, number] } | { edit: Edit };
type ModeRow = Sites & {
 build: boolean;   // false: ferry, whose stops (piers) the caller builds
 spacing: number;  // path tiles between two stops before another fits in between
 reach: number;    // way steps from a corridor end a stop may stand
 way: (c: Ctx, i: number) => boolean; // tiles the mode's stops attach to
 minSurplus: (c: Ctx) => number;      // monthly surplus needed to open a new corridor of this mode
 wanted: (c: Ctx) => number;          // lines of this mode worth having
 corridor: (c: Ctx) => Corridor | undefined;
};

const pt = (i: number, n: number): Point => ({ x: i%n, y: (i/n)|0 });
const dist = (i: number, j: number, n: number) => Math.abs(i%n-j%n)+Math.abs(((i/n)|0)-((j/n)|0));
const side = (c: Ctx, w: number) => neighbours(w, c.n).filter(j => j >= 0).map(j => pt(j, c.n));
const cover = (p: Point) => [p, { x: p.x-1, y: p.y }, { x: p.x, y: p.y-1 }, { x: p.x-1, y: p.y-1 }].filter(q => q.x >= 0 && q.y >= 0);
const firstSide = (c: Ctx, p: Point, ok: (j: number) => boolean) => { const j = neighbours(p.y*c.n+p.x, c.n).find(j => j >= 0 && ok(j)); return j === undefined ? [] : [j]; };
const newLine = (mode: ModeKind, stops: number[]): BusLine => ({ id: 0, name: '', color: 0, stops, ...(mode === 'bus' ? {} : { mode }) });
const runs = (c: Ctx, line: BusLine) => planLine(c.city, line, c.sim.budget, c.tracks, c.tunnels).ok;
const metroInstallment = (c: Ctx) =>
 c.spare < MODES.metro.stopCost && canInstall(c.sim, MODES.metro.stopCost) && c.spare >= 0 && c.sim.installments.length < 2 && c.sim.money >= 2000;
const stopEdit = (c: Ctx, m: ModeKind, p: Point): Edit =>
 m === 'metro' ? { t: 'stop', p, mode: 'metro', ...(metroInstallment(c) ? { installments: true } : {}) }
  : m === 'tram' ? { t: 'stop', p, mode: 'tram' } : { t: 'stop', p };
const served = (lines: Line[]) => (from: number, to: number) => lines.some(l => l.plan.near.has(from) && l.plan.near.has(to));

// Breadth-first from start over tiles way() accepts, up to depth steps: the first site that fits and attaches where keep() says.
function siteNear(c: Ctx, s: Sites, start: number, depth: number, way: (i: number) => boolean, keep: (att: number[]) => boolean) {
 const seen = new Map<number, number>([[start, 0]]), q = [start];
 for (let h = 0; h < q.length; h++) { const w = q[h], d = seen.get(w)!;
  for (const p of s.around(c, w)) if (s.fits(c, p) && keep(s.attach(c, p))) return p;
  if (d < depth) for (const j of neighbours(w, c.n)) if (j >= 0 && !seen.has(j) && way(j)) { seen.set(j, d+1); q.push(j); }
 }
}
// Home→work road trips between min and max tiles long that no line of mode m carries yet, best first.
// Metro ignores whether a bus already covers the corridor so it targets the busiest trunk lines.
function commutes(c: Ctx, m: ModeKind, min: number, max: number, riders: number) {
 const own = served(c.lines[m]), any = served(ORDER.flatMap(k => c.lines[k])), out: { from: number; to: number; score: number; fresh: boolean }[] = [];
 const preferFresh = m !== 'metro';
 for (const t of c.a.traffic.trips) {
  const d = dist(t.from, t.to, c.n); if (t.n < riders || d < min || d > max || own(t.from, t.to)) continue;
  out.push({ from: t.from, to: t.to, score: t.n*Math.min(d, 40), fresh: preferFresh && !any(t.from, t.to) });
 }
 return out.sort((x, y) => +y.fresh - +x.fresh || y.score-x.score || x.from-y.from || x.to-y.to);
}
// The two ends of a way no line runs on yet: its first dead end and the dead end farthest from it.
function wayEnds(c: Ctx, tiles: number[]): Corridor | undefined {
 const set = new Set(tiles), ends = tiles.filter(i => neighbours(i, c.n).filter(j => set.has(j)).length <= 1).sort((x, y) => x-y);
 if (!ends.length) return;
 const far = ends.reduce((b, i) => dist(i, ends[0], c.n) > dist(b, ends[0], c.n) ? i : b, ends[0]);
 return far === ends[0] ? undefined : { ends: [ends[0], far] };
}
const loose = (c: Ctx, m: ModeKind, way: number[]) => { const on = new Set(c.lines[m].flatMap(l => l.plan.path)); return way.filter(i => !on.has(i)); };

const roomBy = (c: Ctx, tiles: number[]) => tiles.some(w => side(c, w).some(p => c.city.canPlace(p.x, p.y, 1, 1, true) && !landReason(c.city, p)));
const roomAtEnds = (c: Ctx, tiles: number[]) => roomBy(c, tiles.slice(0, 3)) && roomBy(c, tiles.slice(-3));
// Track road tiles within reach steps of a trip end, nearest first.
function trackRoadsNear(c: Ctx, from: number, reach: number) {
 const seen = new Map<number, number>([[from, 0]]), q = [from];
 for (let h = 0; h < q.length; h++) { const i = q[h], d = seen.get(i)!; if (d >= reach) continue;
  for (const j of neighbours(i, c.n)) if (j >= 0 && !seen.has(j) && isTrackRoad(c.city.roads[j]) && roadConnected(c.city, i, j)) { seen.set(j, d+1); q.push(j); } }
 return q.filter(i => isTrackRoad(c.city.roads[i]));
}
// Tram track (#108 step 2) goes down first, in one L-shaped drag along a commute: from a 街道, 大道 or 步行商店街 tile within walking
// reach of the home end to one by the job end, every tile of the drag track road, and room for a tram stop by both ends.
function trackLine(c: Ctx): Edit | undefined {
 const { city, n } = c, cap = Math.min(TRACK_MAX, Math.floor(c.spare/TRACK.cost)), reach = MODE_PLAN.tram.reach;
 if (cap < TRACK_MIN) return;
 for (const t of commutes(c, 'tram', TRACK_MIN, cap, 6).slice(0, TRIES)) {
  const near = trackRoadsNear(c, t.to, reach);
  for (const p of trackRoadsNear(c, t.from, reach)) for (const q of near) for (const [u, v] of [[p, q], [q, p]]) {
   const a = pt(u, n), b = pt(v, n), tiles = lPath(a, b).map(s => s.y*n+s.x);
   if (tiles.length <= cap && tiles.every((i, k) => isTrackRoad(city.roads[i]) && (!k || roadConnected(city, tiles[k-1], i))) && roomAtEnds(c, tiles) && trackPlan(city, c.sim.tracks, a, b).add.length) return { t: 'track', a, b };
  }
 }
}

function clearable2x2(c: Ctx, q: Point): boolean {
 const { city, sim, n } = c;
 if (q.x < 0 || q.y < 0 || q.x + 2 > n || q.y + 2 > n) return false;
 let hasRoad = false;
 for (let y = q.y; y < q.y + 2 && !hasRoad; y++) for (let x = q.x; x < q.x + 2; x++) {
  if (neighbours(y * n + x, n).some(j => j >= 0 && city.roads[j] !== 0)) { hasRoad = true; break; }
 }
 if (!hasRoad) return false;
 const stories = activeStoryIds(sim);
 return clearRectCheck(city, sim, stories, q.x, q.y, 2, 2, {
  flat: true,
  allow: b => isRemovableForSpace(b, stories),
  allowEmptyZones: true,
 }).ok;
}

// Empty 2×2 land beside a road: where a metro station can go once a tunnel runs under it.
const OPEN_SITE: Sites = {
 around: (c, w) => side(c, w).flatMap(cover),
 fits: (c, q) => c.city.canPlace(q.x, q.y, 2, 2, true) && !landReason(c.city, q, 2, 2),
 attach: () => [],
};
const CLEAR_SITE: Sites = {
 around: (c, w) => side(c, w).flatMap(cover),
 fits: (c, q) => (c.city.canPlace(q.x, q.y, 2, 2, true) && !landReason(c.city, q, 2, 2)) || clearable2x2(c, q),
 attach: () => [],
};

// A metro starts as a tunnel between two station sites by the ends of a long commute.
function metroTunnel(c: Ctx): Edit | undefined {
 const maxTiles = Math.min(TUNNEL_MAX, Math.floor(c.spare / TUNNEL.cost));
 if (maxTiles < TUNNEL_MIN) return;
 const trips = commutes(c, 'metro', TUNNEL_MIN, maxTiles, 4);
 const list = trips.length ? trips : commutes(c, 'metro', TUNNEL_MIN, maxTiles, 2);
 const reach = MODE_PLAN.metro.reach;
 for (const sites of [OPEN_SITE, CLEAR_SITE]) {
  for (const t of list.slice(0, TRIES)) {
   const [a, b] = [t.from, t.to].map(e => siteNear(c, sites, e, reach, j => motorRoad(c.city.roads[j]), () => true));
   if (!a || !b) continue;
   const plan = tunnelPlan(c.city, c.sim.tunnels, a, b);
   if (!plan.closed && plan.add.length && plan.add.length * TUNNEL.cost <= c.spare) return { t: 'tunnel', a, b };
  }
 }
}

function clearMetroEnd(c: Ctx, end: number): Edit | undefined {
 const { city, sim, n } = c, stories = activeStoryIds(sim);
 const seen = new Map<number, number>([[end, 0]]), q = [end];
 let bestScore = Infinity, bestPoint: Point | undefined;
 for (let h = 0; h < q.length; h++) {
  const w = q[h], d = seen.get(w)!;
  for (const p of cover(pt(w, n))) {
   if (p.x + 2 > n || p.y + 2 > n) continue;
   const hasTunnel = [p.y*n+p.x, p.y*n+p.x+1, (p.y+1)*n+p.x, (p.y+1)*n+p.x+1].some(i => c.tunnels.has(i));
   if (!hasTunnel) continue;
   let hasRoad = false;
   for (let y = p.y; y < p.y + 2 && !hasRoad; y++) for (let x = p.x; x < p.x + 2; x++) {
    if (neighbours(y * n + x, n).some(j => j >= 0 && city.roads[j] !== 0)) { hasRoad = true; break; }
   }
   if (!hasRoad) continue;
   const check = clearRectCheck(city, sim, stories, p.x, p.y, 2, 2, {
    flat: true,
    allow: b => isRemovableForSpace(b, stories),
    allowEmptyZones: true,
   });
   if (check.ok && check.score < bestScore) {
    bestScore = check.score; bestPoint = p;
   }
  }
  if (d < MODE_PLAN.metro.reach) {
   for (const j of neighbours(w, n)) if (j >= 0 && !seen.has(j) && c.tunnels.has(j)) { seen.set(j, d + 1); q.push(j); }
  }
 }
 return bestPoint ? { t: 'clear', a: bestPoint, b: { x: bestPoint.x + 1, y: bestPoint.y + 1 } } : undefined;
}

function longHomes(c: Ctx) { let k = 0; for (const m of c.a.traffic.commute.values()) if (Number.isFinite(m) && m > LONG_COMMUTE) k++; return k; }

function waitingForHigherMode(c: Ctx): boolean {
 if (canUse(c.sim, 'tram') && !c.count.tram) return true;
 if (canUse(c.sim, 'metro') && !c.count.metro) return true;
 if (canUse(c.sim, 'ferry') && !c.count.ferry && c.orphans.ferry.length >= 2) return true;
 return false;
}

const MODE_PLAN: Record<ModeKind, ModeRow> = {
 bus: {
  build: true, spacing: 8, reach: 4,
  way: (c, j) => motorRoad(c.city.roads[j]),
  around: side,
  fits: (c, p) => stopSpot(c.city, p).ok && !landReason(c.city, p),
  attach: (c, p) => firstSide(c, p, j => motorRoad(c.city.roads[j])),
  minSurplus: c => !c.count.bus ? 100 : 260,
  // Another bus line once every line carries riders and commutes run long (#262), yielding to unlocked higher modes first.
  wanted: c => {
   if (!c.count.bus) return 1;
   if (waitingForHigherMode(c)) return c.count.bus;
   return c.lines.bus.every(l => l.riders >= RIDDEN) && longHomes(c) >= LONG_HOMES ? Math.min(BUS_LINES, c.count.bus+1) : c.count.bus;
  },
  // A stop already standing for a new line anchors it; the other end is the best trip from near it.
  corridor: c => {
   const reach = MODE_PLAN.bus.reach, anchor = c.orphans.bus.map(id => MODE_PLAN.bus.attach(c, c.city.buildings.get(id)!)[0]).find(r => r !== undefined);
   const best = commutes(c, 'bus', 12, Infinity, 6)[0];
   if (anchor === undefined) return best && { ends: [best.from, best.to] };
   const near = commutes(c, 'bus', 12, Infinity, 1).find(t => dist(t.from, anchor, c.n) <= reach || dist(t.to, anchor, c.n) <= reach);
   const far = near ? (dist(near.from, anchor, c.n) <= reach ? near.to : near.from) : best && (dist(best.from, anchor, c.n) >= dist(best.to, anchor, c.n) ? best.from : best.to);
   return far === undefined ? undefined : { ends: [anchor, far] };
  },
 },
 tram: {
  build: true, spacing: 8, reach: 4, wanted: () => 1,
  minSurplus: () => 200,
  way: (c, j) => c.tracks.has(j),
  around: side,
  fits: (c, p) => tramStopSpot(c.city, c.sim.tracks, p).ok && !landReason(c.city, p),
  attach: (c, p) => firstSide(c, p, j => isTrackRoad(c.city.roads[j]) && c.tracks.has(j)),
  corridor: c => {
   const way = loose(c, 'tram', c.sim.tracks.filter(i => isTrackRoad(c.city.roads[i])));
   if (way.length) return wayEnds(c, way);
   const edit = trackLine(c); return edit && { edit };
  },
 },
 metro: {
  build: true, spacing: 14, reach: 7, wanted: () => 1,
  minSurplus: c => c.sim.money >= 10000 ? 140 : 220,
  way: (c, j) => c.tunnels.has(j),
  around: (c, w) => cover(pt(w, c.n)),
  fits: (c, p) => metroStopSpot(c.city, c.sim.tunnels, p).ok && !landReason(c.city, p, 2, 2),
  attach: (c, p) => p.x+1 < c.n && p.y+1 < c.n ? [p.y*c.n+p.x, p.y*c.n+p.x+1, (p.y+1)*c.n+p.x, (p.y+1)*c.n+p.x+1].filter(i => c.tunnels.has(i)) : [],
  corridor: c => {
   const way = loose(c, 'metro', c.sim.tunnels);
   if (way.length) return wayEnds(c, way);
   const edit = metroTunnel(c); return edit && { edit };
  },
 },
 ferry: {
  build: false, spacing: Infinity, reach: 0, wanted: () => 1,
  minSurplus: c => c.orphans.ferry.length >= 2 && c.sim.money >= 4000 ? 80 : 180,
  way: () => false, around: () => [], fits: () => false, attach: () => [],
  corridor: c => {
   const piers = c.orphans.ferry.slice(0, PIERS), at = (id: number) => { const b = c.city.buildings.get(id)!; return b.y*c.n+b.x; };
   for (let i = 0; i < piers.length; i++) for (let j = i+1; j < piers.length; j++) if (runs(c, newLine('ferry', [piers[i], piers[j]]))) return { ends: [at(piers[i]), at(piers[j])] };
  },
 },
};

function finishingCorridor(c: Ctx, m: ModeKind): boolean {
 if (c.orphans[m].length > 0) return true;
 if (m === 'tram') return loose(c, 'tram', c.sim.tracks.filter(i => isTrackRoad(c.city.roads[i]))).length > 0;
 if (m === 'metro') return loose(c, 'metro', c.sim.tunnels).length > 0;
 return false;
}

// The longest straight run of 大道 tiles along a path, as [first, last] path indices, at least LANE_MIN long.
function laneRun(c: Ctx, path: number[]): [number, number] | undefined {
 let best: [number, number] | undefined, s = -1;
 for (let k = 0; k <= path.length; k++) {
  const on = k < path.length && c.city.roads[path[k]] === LANE_LEVEL;
  const bend = on && s >= 0 && k-s >= 2 && path[k]-path[k-1] !== path[k-1]-path[k-2];
  if (on && s >= 0 && !bend) continue;
  if (s >= 0 && k-s >= LANE_MIN && (!best || k-s > best[1]-best[0]+1)) best = [s, k-1];
  s = !on ? -1 : bend ? k-1 : k;
 }
 return best;
}

// The stages, in the order a day tries them. Each returns the mode's edit for today, or nothing.
const STAGES: { modes: (c: Ctx, list: readonly ModeKind[]) => readonly ModeKind[]; run: (c: Ctx, m: ModeKind, row: ModeRow, recorded: Set<string>) => Edit | undefined }[] = [
 // join: a stop that stands on a line's path but is not on the line yet goes in between the stops around it.
 {
  modes: (_c, list) => list,
  run: (c, m, row) => {
   for (const id of c.orphans[m]) { const att = row.attach(c, c.city.buildings.get(id)!);
    for (const l of c.lines[m]) {
     const k = l.plan.path.findIndex(i => att.includes(i)); if (k < 0 || l.plan.stops.length >= MAX_LINE_STOPS) continue;
     const at = l.plan.at.findIndex(x => x > k), stops = [...l.plan.stops];
     stops.splice(at < 0 ? stops.length : at, 0, id);
     return { t: 'line', line: { ...l.line, stops } };
    }
   }
  },
 },
 // fill: a stop by the middle of the longest stretch between two stops.
 {
  modes: (_c, list) => list,
  run: (c, m, row) => {
   if (!row.build) return;
   for (const l of c.lines[m]) {
    if (l.plan.stops.length >= MAX_LINE_STOPS) continue;
    const gaps = l.plan.at.slice(1).map((x, k) => [x-l.plan.at[k], k] as const).filter(([g]) => g > row.spacing).sort((x, y) => y[0]-x[0] || x[1]-y[1]);
    for (const [g, k] of gaps) {
     const mid = l.plan.path[(l.plan.at[k]+l.plan.at[k+1]) >> 1];
     const p = siteNear(c, row, mid, Math.max(1, g >> 2), i => l.path.has(i), att => att.some(i => l.path.has(i)));
     if (p) { c.busy.add(m); return stopEdit(c, m, p); }
    }
   }
  },
 },
 // found: a new line, built over a few days: its way, a stop by each end, then the line itself.
 // In-progress corridors finish first, then unstarted modes, then additional lines of existing modes.
 {
  modes: (c, list) => [
   ...list.filter(m => !c.count[m] && finishingCorridor(c, m)),
   ...list.filter(m => !c.count[m] && !finishingCorridor(c, m)),
   ...list.filter(m => c.count[m] > 0),
  ],
  run: (c, m, row, recorded) => {
   if (c.busy.has(m) || c.count[m] >= row.wanted(c) || c.sim.lines.length >= MAX_LINES) return;
   const inProgress = finishingCorridor(c, m);
   const minS = row.minSurplus(c);
   if (!c.sim.free && !inProgress && c.surplus < minS) {
    recordSkip(c.city, m, { kind: 'surplus', have: Math.round(c.surplus), need: minS });
    recorded.add(m);
    return;
   }
   const corridor = row.corridor(c); if (!corridor) return;
   if ('edit' in corridor) return corridor.edit;
   // A stop another line already serves may be an end too (lines share stops; riders change there).
   const by = (e: number) => (id: number) => { const b = c.city.buildings.get(id)!; return dist(b.y*c.n+b.x, e, c.n) <= row.reach+1; };
   const ends = corridor.ends.map(e => c.orphans[m].find(by(e)) ?? c.stops[m].find(by(e)));
   for (let k = 0; k < 2; k++) if (ends[k] === undefined) {
    const p = row.build ? siteNear(c, row, corridor.ends[k], row.reach, j => row.way(c, j), att => att.length > 0) : undefined;
    if (p) return stopEdit(c, m, p);
    if (m === 'metro' && (c.spare >= MODES.metro.stopCost || metroInstallment(c))) {
     const clear = clearMetroEnd(c, corridor.ends[k]);
     if (clear) return clear;
    }
    return;
   }
   const line = newLine(m, [ends[0]!, ends[1]!]);
   return ends[0] !== ends[1] && runs(c, line) ? { t: 'line', line } : undefined;
  },
 },
 // vehicles: one more vehicle on the city's first line to carry riders for a week, then on any line that runs near full.
 {
  modes: (_c, list) => list,
  run: (c, m, _row, recorded) => {
   const first = c.sim.lines.every(l => l.vehicles === undefined);
   const minS = MODES[m].vehicleUpkeep + 30;
   for (const l of c.lines[m]) {
    const v = lineVehicles(l.line); if (v >= MAX_VEHICLES || !l.riders) continue;
    if (l.riders >= LOAD*l.plan.capacity || (first && (l.line.riderDays ?? 0) >= RIDER_DAYS)) {
     if (!c.sim.free && c.surplus < minS) {
      recordSkip(c.city, 'vehicles', { kind: 'surplus', have: Math.round(c.surplus), need: minS });
      recorded.add('vehicles');
      continue;
     }
     return { t: 'vehicles', id: l.line.id, n: v+1 };
    }
   }
  },
 },
 // lane: a bus lane on the longest straight 大道 stretch of a bus line that carries riders and has no lane yet.
 {
  modes: (_c, list) => list,
  run: (c, m) => {
   if (m !== 'bus') return;
   const lanes = new Set(c.sim.lanes);
   for (const l of c.lines.bus) {
    if (!l.riders || l.plan.path.some(i => lanes.has(i))) continue;
    const run = laneRun(c, l.plan.path); if (!run) continue;
    const a = pt(l.plan.path[run[0]], c.n), b = pt(l.plan.path[run[1]], c.n);
    if (lanePlan(c.city, c.sim.lanes, a, b).add.length) return { t: 'lane', a, b };
   }
  },
 },
];

// Money an edit commits: its build price, or a month of the upkeep it adds (a new line's vehicles, one more vehicle).
function price(c: Ctx, e: Edit) {
 switch (e.t) {
  case 'clear': return 0;
  case 'stop': return e.installments ? 0 : MODES[e.mode ?? 'bus'].stopCost;
  case 'track': return trackPlan(c.city, c.sim.tracks, e.a, e.b).add.length*TRACK.cost;
  case 'tunnel': return tunnelPlan(c.city, c.sim.tunnels, e.a, e.b).add.length*TUNNEL.cost;
  case 'lane': return lanePlan(c.city, c.sim.lanes, e.a, e.b).add.length*LANE_COST;
  case 'line': { const m = MODES[lineMode(e.line)]; return e.line.id ? 0 : m.vehicleUpkeep*m.vehicles; }
  case 'vehicles': { const l = c.sim.lines.find(x => x.id === e.id); return l ? MODES[lineMode(l)].vehicleUpkeep : Infinity; }
  default: return Infinity;
 }
}

function context(city: City, sim: SimState, a: Analysis, spare: number, surplus: number, modes: ModeKind[]): Ctx {
 const kinds = new Map<string, ModeKind>(modes.map(m => [STOP_KIND[m], m])), on = new Set(sim.lines.flatMap(l => l.stops));
 const stops: Record<ModeKind, number[]> = { bus: [], tram: [], metro: [], ferry: [] }, orphans: Record<ModeKind, number[]> = { bus: [], tram: [], metro: [], ferry: [] };
 for (const b of city.buildings.values()) { const m = kinds.get(b.kind); if (m) (on.has(b.id) ? stops : orphans)[m].push(b.id); }
 const plans = new Map(a.transit.plan.lines.map((p, k) => [p.id, { p, r: a.transit.riders[k] ?? 0 }]));
 const lines: Record<ModeKind, Line[]> = { bus: [], tram: [], metro: [], ferry: [] }, count: Record<ModeKind, number> = { bus: 0, tram: 0, metro: 0, ferry: 0 };
 for (const line of sim.lines) { const m = lineMode(line), got = plans.get(line.id); count[m]++;
  if (got?.p.ok && got.p.kind === m) lines[m].push({ line, plan: got.p, riders: got.r, path: new Set(got.p.path) }); }
 return { city, sim, a, spare, surplus, n: city.size, tracks: new Set(sim.tracks), tunnels: new Set(sim.tunnels), stops, orphans, lines, count, busy: new Set() };
}

function diagnoseTransit(c: Ctx, modes: readonly ModeKind[], recorded: ReadonlySet<string>) {
 const { city, a, spare } = c;
 for (const m of modes) {
  if (c.count[m] > 0 || recorded.has(m)) continue;
  if (m === 'ferry') {
   const piers = c.orphans.ferry.length + c.stops.ferry.length;
   recordSkip(city, 'ferry', piers < 2
    ? { kind: 'condition', code: 'needPiers', have: piers, need: 2 }
    : { kind: 'site', detail: 'noWaterPair' });
   continue;
  }
  const [minD, maxD, minR] = m === 'metro'
   ? [TUNNEL_MIN, Math.min(TUNNEL_MAX, Math.floor(spare / TUNNEL.cost)), 2]
   : m === 'tram'
    ? [TRACK_MIN, Math.min(TRACK_MAX, Math.floor(spare / TRACK.cost)), 6]
    : [12, Infinity, 6];
  if (m === 'metro' && maxD < TUNNEL_MIN) {
   recordSkip(city, 'metro', { kind: 'cash', have: Math.round(spare), need: TUNNEL_MIN * TUNNEL.cost });
   continue;
  }
  if (m === 'tram' && maxD < TRACK_MIN) {
   recordSkip(city, 'tram', { kind: 'cash', have: Math.round(spare), need: TRACK_MIN * TRACK.cost });
   continue;
  }
  let maxDist = 0, maxRiders = 0;
  for (const t of a.traffic.trips) {
   const d = dist(t.from, t.to, c.n);
   if (d > maxDist) maxDist = d;
   if (d >= minD && d <= maxD && t.n > maxRiders) maxRiders = t.n;
  }
  if (maxDist < minD) recordSkip(city, m, { kind: 'condition', code: 'commuteDist', have: maxDist, need: minD });
  else if (maxRiders < minR) recordSkip(city, m, { kind: 'condition', code: 'commuteRiders', have: Math.round(maxRiders), need: minR });
  else recordSkip(city, m, { kind: 'site' });
 }
 if (modes.includes('bus')) {
  if (!recorded.has('lane')) {
   if (!c.lines.bus.length) recordSkip(city, 'lane', { kind: 'condition', code: 'noBusLine' });
   else if (!city.roads.includes(LANE_LEVEL)) recordSkip(city, 'lane', { kind: 'condition', code: 'noAvenue' });
   else recordSkip(city, 'lane', { kind: 'condition', code: 'noAvenueRun' });
  }
  if (!recorded.has('vehicles')) {
   const allLines = ORDER.flatMap(k => c.lines[k]);
   if (!allLines.length) {
    recordSkip(city, 'vehicles', { kind: 'condition', code: 'noTransitLine' });
   } else {
    let peakPct = 0;
    for (const l of allLines) {
     if (l.plan.capacity > 0) peakPct = Math.max(peakPct, Math.round((l.riders / l.plan.capacity) * 100));
    }
    recordSkip(city, 'vehicles', { kind: 'condition', code: 'transitLoad', have: peakPct, need: Math.round(LOAD * 100) });
   }
  }
 }
}

// Today's transit edit for auto build, or undefined. spare: what the caller lets this spend today, net of its reserves.
export function transitStep(city: City, sim: SimState, a: Analysis, spare: number, surplus = Infinity): Edit | undefined {
 if (austerityBuildRefusal(sim)) return;
 const modes = ORDER.filter(m => canUse(sim, m)); if (!modes.length) return;
 const c = context(city, sim, a, spare, surplus, modes);
 const recorded = new Set<string>();
 for (const stage of STAGES) for (const m of stage.modes(c, modes)) {
  const e = stage.run(c, m, MODE_PLAN[m], recorded);
  if (e) {
   const cost = price(c, e);
   if (cost <= spare) return e;
   const key = e.t === 'lane' ? 'lane' : e.t === 'vehicles' ? 'vehicles' : m;
   recordSkip(city, key, { kind: 'cash', have: Math.round(spare), need: Math.round(cost) });
   recorded.add(key);
  }
 }
 diagnoseTransit(c, modes, recorded);
}
