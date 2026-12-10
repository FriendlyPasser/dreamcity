// Commute traffic on the road network. Pure and deterministic; the renderer samples vehicles from the result.
import type { Workplace } from './core';
export type { Workplace };
import { City, ZONE_OF, TERRACE1, housesPeople, offersJobs, residentsOf, jobsOf, roadConnected, isRoadRamp, type Building, type WealthTier } from './core';
import { readAge, workforceShareOf } from './age';
import { ROAD_LEVELS, roadSpec } from './roads';
import { Seats, busFlow, captiveTransitShare, type TransitPlan, type TransitTrip } from './transit';
import type { Funding } from './funding';
import { wealthTierOf } from './wealth';
import { educationOf, techWorkers } from './education';
import { nurseryCoverage } from './neighborhood';
import { fitsCommutePaths } from './commutesave';
import { JOB_BUCKETS, PUBLIC_JOB, QUALIFIED_PUBLIC_JOB, qualifiedJob, type PublicWork } from './publicwork';
export const LANE_CAPACITY = ROAD_LEVELS[1].capacity; // 街道: commuters per road tile before it starts to slow down (levels: roads.ts)
export const MINUTES_PER_TILE = .5, BASE_COMMUTE = 5, MAX_SLOWDOWN = 5, PARKING_PENALTY = 1.8, RAMP_PENALTY = 1.15;
export const parkingPenalty = (b: Pick<Building, 'kind' | 'floors' | 'occ'>) => {
 const z = ZONE_OF[b.kind];
 if (b.floors < 3 || (z !== 1 && z !== 2 && z !== 5 && z !== 6)) return 0;
 const occ = b.occ ?? 1;
 return occ > .5 ? PARKING_PENALTY*Math.min(1, (occ-.5)*2) : 0;
};
export type Trip = { from: number; to: number; n: number };
export type StreetTrips = { visitorCars: Trip[]; homeToStop: Trip[] };
const streetTrips = new WeakMap<Traffic, StreetTrips>();
export const streetTripsOf = (traffic: Traffic) => streetTrips.get(traffic);
export function copyStreetTrips(from: Traffic, to: Traffic) {
 const trips = streetTripsOf(from);
 if (trips) streetTrips.set(to, trips);
 return to;
}
export type TrafficReprice = ((base: Float32Array, cached: Traffic) => Traffic) & { fitsSave: boolean; snapshot: () => CommutePricing };
export type Traffic = {
 flow: Float32Array;   // commuters crossing each road tile, plus the day's trucks in passenger cars (#103 step 4)
 cost: Float32Array;   // congested travel cost per road tile (1 = free flow)
 commute: Map<number, number>; // housing building id -> average minutes of its employed workers, Infinity when none has a job
 trips: (Trip & { minutes?: number })[]; // aggregated home→work road trips, with final modeled travel time when measured
 walks: Trip[]; // home→work trips that use a promenade rather than add car traffic
 // commuters: workers travelling to a job elsewhere; stranded: jobless because no road or no workplace on their network.
 avgCommute: number; commuters: number; stranded: number;
 employment: Employment;
 // Riders count all passengers; residentRiders and transfers describe resident commuters.
 // A transfer counts on both lines; each passenger counts once in riders.
 transit: { riders: number; busRiders: number; residentRiders: number; transfers: number; lines: number[]; segments: Uint32Array[] };
};
// BPR volume-delay: free flow until near capacity, then steeply slower, capped at stop-and-go. level: the tile's road level
// (#57) — its capacity sets where the slowdown starts, its free-flow time scales the whole curve (街道 = 1).
// lane (#108): a bus lane takes one of the avenue's lanes from cars, so cars there get half its capacity.
export const carCapacity = (level: number, lane = false) => roadSpec(level).capacity*(lane ? .5 : 1);
export const congestedCost = (flow: number, level = 1, lane = false) => { const r = roadSpec(level); return r.capacity ? r.time*Math.min(MAX_SLOWDOWN, 1+.15*(flow/carCapacity(level, lane))**4) : r.time; };
// How full a road tile is relative to its own level's capacity (1 = at capacity).
export const loadOf = (roads: Uint8Array, flow: Float32Array, i: number, lane = false) => flow[i]/(carCapacity(roads[i], lane) || 1);
export const neighbours = (i: number, n: number) => { const x = i%n, y = (i/n)|0; return [x>0?i-1:-1, x<n-1?i+1:-1, y>0?i-n:-1, y<n-1?i+n:-1]; };
type RoutingGraph = { offsets: Uint32Array; edges: Uint32Array; levels: Uint8Array; tiles?: Uint32Array; index?: Int32Array };
type RoadAdjacency = RoutingGraph & { compact?: RoutingGraph };
const ROAD_ADJACENCY = new WeakMap<City, RoadAdjacency & { roads: Uint8Array; terrain: Uint8Array }>();
function sameRoadBytes(a: Uint8Array, b: Uint8Array) {
 const words = a.length >>> 2, av = new Uint32Array(a.buffer, a.byteOffset, words), bv = new Uint32Array(b.buffer, b.byteOffset, words);
 for (let i = 0; i < words; i++) if (av[i] !== bv[i]) return false;
 for (let i = words*4; i < a.length; i++) if (a[i] !== b[i]) return false;
 return true;
}
export function roadAdjacency(city: City): RoadAdjacency {
 // City arrays are edited in place (including by the renderer), so exact snapshots identify the road revision.
 const { roads, terrain, size } = city, cached = ROAD_ADJACENCY.get(city);
 if (cached && sameRoadBytes(roads, cached.roads) && sameRoadBytes(terrain, cached.terrain)) return cached;
 const offsets = new Uint32Array(roads.length+1), edges: number[] = [];
 for (let i = 0; i < roads.length; i++) {
  if (roads[i]) for (const j of neighbours(i, size)) if (j >= 0 && roads[j] && roadConnected(city, i, j)) edges.push(j);
  offsets[i+1] = edges.length;
 }
 const snapshot = roads.slice();
 const graph = { offsets, edges: Uint32Array.from(edges), levels: snapshot, roads: snapshot, terrain: terrain.slice() };
 ROAD_ADJACENCY.set(city, graph);
 return graph;
}
function compactRoads(graph: RoadAdjacency): RoutingGraph {
 if (graph.compact) return graph.compact;
 const { levels, offsets, edges } = graph;
 const index = new Int32Array(levels.length).fill(-1), tiles: number[] = [], roads: number[] = [], starts: number[] = [];
 for (let i = 0; i < levels.length; i++) if (levels[i]) {
  index[i] = tiles.length;
  tiles.push(i); roads.push(levels[i]); starts.push(offsets[i]);
 }
 starts.push(edges.length);
 return graph.compact = { offsets: Uint32Array.from(starts), edges: edges.map(i => index[i]), levels: Uint8Array.from(roads), tiles: Uint32Array.from(tiles), index };
}
// Binary min-heap used by road searches. The last popped cost is stored in key.
export class MinHeap {
 private k = new Float64Array(256); private v = new Int32Array(256);
 size = 0;
 key = 0;
 reset() { this.size = 0; }
 push(key: number, val: number) {
  let i = this.size++;
  if (i === this.k.length) {
   const k = new Float64Array(i*2), v = new Int32Array(i*2);
   k.set(this.k); v.set(this.v); this.k = k; this.v = v;
  }
  const k = this.k, v = this.v;
  while (i > 0) { const p = (i-1)>>1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
 pop() { const k = this.k, v = this.v, top = v[0], size = --this.size;
  this.key = k[0];
  if (size) {
   const lk = k[size], lv = v[size], parents = size>>>1;
   k[size] = Infinity;
   let i = 0;
   while (i < parents) {
    let c = 2*i+1, key = k[c];
    const right = k[c+1];
    if (right < key) { c++; key = right; }
    if (key >= lk) break;
    k[i] = key; v[i] = v[c]; i = c;
   }
   k[i] = lk; v[i] = lv;
  }
  return top; }
}
// Quantized weights fit a circular queue wider than the most expensive single road step.
const ROUTE_COST_SCALE = 64;
const MAX_ROUTE_STEP = Math.max(...Object.values(ROAD_LEVELS).map(r => r.time*(r.capacity ? MAX_SLOWDOWN : 1)))*RAMP_PENALTY;
const ROUTE_COST_BUCKETS = 2**Math.ceil(Math.log2(1+Math.round(MAX_ROUTE_STEP*ROUTE_COST_SCALE)));
const ROUTE_COST_MASK = ROUTE_COST_BUCKETS-1;
class CostBuckets {
 private readonly heads = new Int32Array(ROUTE_COST_BUCKETS).fill(-1);
 private values: Int32Array;
 private next: Int32Array;
 private write = 0;
 private cursor = 0;
 size = 0;
 key = 0;
 constructor(size: number) { this.values = new Int32Array(size || 1); this.next = new Int32Array(size || 1); }
 reset() { this.heads.fill(-1); this.cursor = this.write = this.size = 0; }
 push(key: number, value: number) {
  const i = this.write++, bucket = (key*ROUTE_COST_SCALE)&ROUTE_COST_MASK;
  if (i === this.values.length) {
   const values = new Int32Array(i*2), next = new Int32Array(i*2);
   values.set(this.values); next.set(this.next);
   this.values = values; this.next = next;
  }
  this.size++;
  this.values[i] = value;
  this.next[i] = this.heads[bucket];
  this.heads[bucket] = i;
 }
 pop() {
  let bucket = this.cursor&ROUTE_COST_MASK, i = this.heads[bucket];
  while (i < 0) { bucket = ++this.cursor&ROUTE_COST_MASK; i = this.heads[bucket]; }
  this.key = this.cursor/ROUTE_COST_SCALE;
  this.heads[bucket] = this.next[i];
  this.size--;
  return this.values[i];
 }
}
// Nearest road tile for every tile within reach (grid BFS), -1 otherwise.
export function roadAccess(city: City, reach: number, passable = (level: number) => !!level) {
 const n = city.size, access = new Int32Array(n*n).fill(-1), dist = new Uint8Array(n*n).fill(255), q: number[] = [];
 for (let i = 0; i < n*n; i++) if (passable(city.roads[i])) { access[i] = i; dist[i] = 0; q.push(i); }
 for (let h = 0; h < q.length; h++) { const i = q[h], d = dist[i]+1; if (d > reach) continue;
  for (const j of neighbours(i, n)) if (j>=0 && dist[j]===255 && roadConnected(city, i, j)) { dist[j] = d; access[j] = access[i]; q.push(j); } }
 return access;
}
// Best access road for a building: the nearest road tile reachable from any of its footprint tiles.
export function buildingAccess(city: City, b: Pick<Building, 'x' | 'y' | 'w' | 'd'>, access: Int32Array) {
 for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) { const a = access[y*city.size+x]; if (a >= 0) return a; }
 return -1;
}
// A* between two road tiles over per-tile costs; returns the tile path or null when disconnected.
export function findPath(city: City, cost: Float32Array, from: number, to: number, passable = (level: number) => !!level, minCost = 1) {
 const n = city.size; if (!passable(city.roads[from]) || !passable(city.roads[to])) return null;
 const graph = passable(0) ? null : roadAdjacency(city);
 const g = new Float64Array(n*n).fill(Infinity), prev = new Int32Array(n*n).fill(-1), done = new Uint8Array(n*n), heap = new MinHeap();
 const tx = to%n, ty = (to/n)|0, h = (i: number) => minCost*(Math.abs(i%n-tx)+Math.abs(((i/n)|0)-ty));
 g[from] = 0; heap.push(h(from), from);
 while (heap.size) {
  const i = heap.pop(); if (done[i]) continue; done[i] = 1;
  if (i===to) { const path = [i]; for (let p = prev[i]; p >= 0; p = prev[p]) path.push(p); return path.reverse(); }
  const edges = graph?.edges ?? neighbours(i, n).filter(j => j >= 0 && roadConnected(city, i, j));
  const start = graph ? graph.offsets[i] : 0, end = graph ? graph.offsets[i+1] : edges.length;
  for (let k = start; k < end; k++) { const j = edges[k]; if (done[j] || !passable(city.roads[j])) continue;
   const c = g[i]+(cost[j] || 1); if (c < g[j]) { g[j] = c; prev[j] = i; heap.push(c+h(j), j); } }
 }
 return null;
}
// Multi-source Dijkstra from every workplace: each road tile learns its cheapest way to the nearest job, and which source
// (workplace access tile) that is.
// With targets, stops once every target tile is settled (their dist/next/src are final; others may be partial).
export function towardJobs(city: City, cost: Float32Array, sources: number[], targets?: Set<number>) {
 const scratch = routeScratch(city.roads.length);
 if (targets) for (const i of targets) scratch.wanted[i] = 1;
 towardJobsOn(city, roadAdjacency(city), cost, sources, scratch.wanted, targets?.size ?? -1, scratch);
 const { dist, next, src, walk } = scratch;
 return { dist, next, src, walk };
}
function routeScratch(size: number, bucketed = false) {
 return { dist: new Float64Array(size), next: new Int32Array(size).fill(-1), src: new Int32Array(size).fill(-1), walk: new Uint8Array(size), wanted: new Uint8Array(size), heap: bucketed ? new CostBuckets(size) : new MinHeap() };
}
type RouteScratch = ReturnType<typeof routeScratch>;
type Route = Pick<RouteScratch, 'dist' | 'next' | 'walk'>;
type KeepScratch = Route & { wanted: Uint8Array; heap: MinHeap; touched: number[] };
const keepScratch = (size: number): KeepScratch => ({ dist: new Float64Array(size).fill(Infinity), next: new Int32Array(size).fill(-1), walk: new Uint8Array(size), wanted: new Uint8Array(size), heap: new MinHeap(), touched: [] });
// Shortest routes from one workplace's road to the homes that kept jobs there; only touched tiles are reset between calls.
function towardWorkplace(city: City, { offsets, edges, levels: roads, index }: RoutingGraph, cost: Float32Array, source: number, keeps: readonly Keep[], scratch: KeepScratch) {
 const { dist, next, walk, wanted, heap, touched } = scratch, n = city.size;
 for (const i of touched) dist[i] = Infinity;
 touched.length = 0; heap.reset();
 let pending = 0;
 for (const k of keeps) if (!wanted[k.h.routeAt]) { wanted[k.h.routeAt] = 1; pending++; }
 const s = index ? index[source] : source;
 dist[s] = 0; next[s] = -1; walk[s] = Number(roads[s] === 4); touched.push(s); heap.push(0, s);
 const reach = (i: number, j: number, c: number) => {
  if (dist[j] === Infinity) touched.push(j);
  dist[j] = c; next[j] = i; walk[j] = walk[i] || Number(roads[j] === 4); heap.push(c, j);
 };
 while (heap.size) {
  const i = heap.pop(), d = heap.key; if (d > dist[i]) continue;
  if (wanted[i]) { wanted[i] = 0; if (--pending === 0) break; }
  const c = d+cost[i], start = offsets[i], end = offsets[i+1];
  if (start === end && !roads[i]) {
   for (const j of neighbours(i, n)) if (j >= 0 && roads[j] && roadConnected(city, i, j) && c < dist[j]) reach(i, j, c);
   continue;
  }
  for (let k = start; k < end; k++) { const j = edges[k]; if (c < dist[j]) reach(i, j, c); }
 }
 for (const k of keeps) wanted[k.h.routeAt] = 0;
 return scratch;
}
function routeCosts(graph: RoutingGraph, cost: Float32Array, bucketed: boolean) {
 const tiles = graph.tiles; if (!tiles) return cost;
 const out = new Float32Array(tiles.length);
 for (let i = 0; i < tiles.length; i++) out[i] = bucketed ? Math.round(cost[tiles[i]]*ROUTE_COST_SCALE)/ROUTE_COST_SCALE : cost[tiles[i]];
 return out;
}
// In reused scratch, path metadata is valid only where distance is finite.
function towardJobsOn(city: City, { offsets, edges, levels: roads, index }: RoutingGraph, cost: Float32Array, sources: number[], wanted: Uint8Array, pending: number, scratch: RouteScratch) {
 const { dist, next, src, walk, heap } = scratch;
 const n = city.size;
 dist.fill(Infinity); heap.reset();
 for (const tile of sources) {
  const s = index ? index[tile] : tile;
  if (dist[s] > 0) { dist[s] = 0; next[s] = -1; src[s] = s; walk[s] = Number(roads[s] === 4); heap.push(0, s); }
 }
 while (heap.size) {
  const i = heap.pop(), d = heap.key; if (d > dist[i]) continue;
  if (wanted[i] && --pending === 0) break;
  const c = d+cost[i];
  const start = offsets[i], end = offsets[i+1];
  const source = src[i], walking = walk[i];
  if (start === end && !roads[i]) {
   for (const j of neighbours(i, n)) if (j >= 0 && roads[j] && roadConnected(city, i, j) && c < dist[j]) {
    dist[j] = c; next[j] = i; src[j] = source; walk[j] = walking || Number(roads[j] === 4); heap.push(c, j);
   }
   continue;
  }
  for (let k = start; k < end; k++) {
   const j = edges[k];
   if (c < dist[j]) { dist[j] = c; next[j] = i; src[j] = source; walk[j] = walking || Number(roads[j] === 4); heap.push(c, j); }
  }
 }
 return scratch;
}
export function visitorPaths(city: City, cost: Float32Array, trips: readonly Trip[]) {
 return visitorPathsOn(city, roadAdjacency(city), cost, trips);
}
function visitorPathsOn(city: City, graph: RoadAdjacency, cost: Float32Array, trips: readonly Trip[], scratch = routeScratch(city.roads.length)) {
 const groups = new Map<number, { starts: Set<number>; indices: number[] }>();
 trips.forEach((t, i) => {
  let group = groups.get(t.to);
  if (!group) { group = { starts: new Set(), indices: [] }; groups.set(t.to, group); }
  group.starts.add(t.from); group.indices.push(i);
 });
 const paths: { distance: number; tiles: number[] }[] = new Array(trips.length);
 for (const [to, group] of groups) {
  scratch.wanted.fill(0);
  for (const i of group.starts) scratch.wanted[i] = 1;
  const route = towardJobsOn(city, graph, cost, [to], scratch.wanted, group.starts.size, scratch);
  for (const i of group.indices) {
   const distance = route.dist[trips[i].from], tiles: number[] = [];
   if (isFinite(distance)) for (let j = trips[i].from; j >= 0; j = route.next[j]) tiles.push(j);
   paths[i] = { distance, tiles };
  }
 }
 return paths;
}
// Road network components (4-neighbour), -1 off-road. Two road tiles connect iff they share a label.
export function roadComponents(city: City, passable = (level: number) => !!level) {
 const n = city.size, label = new Int32Array(n*n).fill(-1); let next = 0;
 for (let s = 0; s < n*n; s++) {
  if (!passable(city.roads[s]) || label[s] >= 0) continue;
  const q = [s]; label[s] = next;
  for (let h = 0; h < q.length; h++) for (const j of neighbours(q[h], n)) if (j>=0 && passable(city.roads[j]) && label[j] < 0 && roadConnected(city, q[h], j)) { label[j] = next; q.push(j); }
  next++;
 }
 return label;
}
// City gates (#53): every road tile on the map edge leads out of town. dist: road steps from the nearest gate for every road
// tile on a network that reaches one, -1 elsewhere (off-road or a network cut off from the outside); gates: edge road tiles.
export function gateRoutes(city: City, sources: number[] = []) {
 const n = city.size, dist = new Int32Array(n*n).fill(-1), q: number[] = [];
 for (let i = 0; i < n*n; i++) { const x = i%n, y = (i/n)|0; if (city.roads[i] && (x===0 || y===0 || x===n-1 || y===n-1)) { dist[i] = 0; q.push(i); } }
 const gates = q.length;
 for (const i of sources) if (dist[i] < 0) { dist[i] = 0; q.push(i); }
 for (let h = 0; h < q.length; h++) for (const j of neighbours(q[h], n)) if (j>=0 && city.roads[j] && dist[j] < 0 && roadConnected(city, q[h], j)) { dist[j] = dist[q[h]]+1; q.push(j); }
 return { dist, gates };
}
// The gate a road tile is reached from, walking down the gate distances (dist as from gateRoutes); -1 when cut off.
export function gateOf(city: City, dist: Int32Array, from: number) {
 const n = city.size; let i = from;
 if (dist[i] < 0) return -1;
 while (dist[i] > 0) { const d = dist[i]; let next = -1; for (const j of neighbours(i, n)) if (j>=0 && dist[j]===d-1 && roadConnected(city, i, j)) { next = j; break; } if (next < 0) return -1; i = next; }
 return i;
}
// Old saves (#53): a city whose roads never touch the map edge would stop growing, so one free road is laid from its largest
// road network to the nearest edge, around buildings (trees make way). Returns the tiles laid; 0 when nothing was needed or possible.
export function connectToEdge(city: City) {
 const n = city.size, N = n*n, comp = roadComponents(city), edge = (i: number) => { const x = i%n, y = (i/n)|0; return x===0 || y===0 || x===n-1 || y===n-1; };
 const sizes: number[] = []; let any = false;
 for (let i = 0; i < N; i++) if (comp[i] >= 0) { sizes[comp[i]] = (sizes[comp[i]] ?? 0)+1; if (edge(i)) any = true; }
 if (any || !sizes.length) return 0;
 const big = sizes.indexOf(Math.max(...sizes)), open = (i: number) => !city.roads[i] && (!city.cells[i] || city.buildings.get(city.cells[i])!.kind==='tree');
 const prev = new Int32Array(N).fill(-2), q: number[] = [];
 for (let i = 0; i < N; i++) if (edge(i) && open(i)) { prev[i] = -1; q.push(i); }
 for (let h = 0; h < q.length; h++) {
  const i = q[h];
  if (neighbours(i, n).some(j => j>=0 && comp[j]===big)) {
   let k = 0;
   for (let t = i; t >= 0; t = prev[t]) { const o = city.at(t%n, (t/n)|0); if (o) city.remove(o.id); city.roads[t] = 1; city.zones[t] = 0; k++; }
   return k;
  }
  for (const j of neighbours(i, n)) if (j>=0 && prev[j]===-2 && open(j)) { prev[j] = i; q.push(j); }
 }
 return 0;
}
// Why a home's workers have no job: no road next to the home, no workplace on its road network, or every reachable job is taken.
export type JobGap = 'noRoad' | 'noRoute' | 'noJob';
// by (#103 step 3): employed workers per job zone (index = zone; mixed-use residents working downstairs count under 6), so the
// home's income can follow which kind of job each worker holds.
export type HomeJobs = { workers: number; internal: number; commuting: number; minutes: number; gap: JobGap | null; jobless: number; bus: number; by: number[]; transitFare?: number; places?: Workplace[] };
// prior: yesterday's workplaces per home. day: when given, a few workers may change jobs today; wage: daily pay per job zone.
export type FixedJobs = { prior: ReadonlyMap<number, readonly Workplace[]>; day?: number; wage?: Readonly<Record<number, number>> };
// Each day at most `share` of the workers who kept a job change it: first those commuting over `long` minutes, to an open
// job at least `closer` minutes nearer or better paid and no farther; then workers with schooling to spare, to an open
// technology job no farther away.
export const JOB_SWITCH = { share: .03, long: 20, closer: 5 };
export type Employment = {
 workers: number;   // residents looking for a job (adult workforce share of residents)
 jobs: number;      // job supply: every workplace's jobs, reachable or not
 employed: number;  // workers who got a job (internal + commuters)
 internal: number;  // mixed-use residents working in their own building's ground-floor shops
 noJob: number; noRoute: number; noRoad: number; // jobless workers by cause
 homes: Map<number, HomeJobs>;  // per housing building
 filled: Map<number, number>;   // per workplace: jobs taken
             // workers who changed jobs today for a shorter or better-paid one (#355)
};
// Bound the cost of estimating congestion. The final job allocation is still exhaustive.
const FLOW_ALLOC_ROUNDS = 24;
const DENSE_COMMUTE_SITES = 4_000;
const commuteWorkers = (b: Building, residents: number, nursery?: number) => Math.round(residents*workforceShareOf(b, nursery));

export function hasDenseCommuteSites(city: City, access: Int32Array, residents: (b: Building) => number, publicWorks?: ReadonlyMap<number, PublicWork>, nursery?: ReadonlyMap<number, number>) {
 if (city.buildings.size*2+(publicWorks?.size ?? 0) < DENSE_COMMUTE_SITES) return false;
 nursery ??= nurseryCoverage(city);
 let count = 0;
 if (publicWorks) for (const w of publicWorks.values()) if (w.jobs && w.road >= 0) count++;
 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind];
  if (!z || buildingAccess(city, b, access) < 0) continue;
  if (housesPeople(z) && commuteWorkers(b, residents(b), nursery.get(b.y*city.size+b.x)) > 0) count++;
  if (offersJobs(z) && Math.round(jobsOf(b)) > 0) count++;
  if (count >= DENSE_COMMUTE_SITES) return true;
 }
 return false;
}
type Home = { id: number; a: number; routeAt: number; workers: number; left: number; comp: number; minutes: number; commuting: number; internal: number; bus: number; by: number[]; wealth: WealthTier; edu: number; tech: number; captive: number; parking: number; transitFare: number; places?: Map<number, Workplace> };
const qualifiedCount = (h: Home) => h.by[7]+h.by[QUALIFIED_PUBLIC_JOB];
type Keep = { h: Home; w: Work; n: number };
type Work = { id: number; a: number; jobs: number; left: number; z: number; parking: number };
function siftClaims(homes: Home[], i: number, compare: (a: Home, b: Home) => number) {
 const home = homes[i];
 for (let child = i*2+1; child < homes.length; child = i*2+1) {
  if (child+1 < homes.length && compare(homes[child+1], homes[child]) < 0) child++;
  if (compare(home, homes[child]) <= 0) break;
  homes[i] = homes[child]; i = child;
 }
 homes[i] = home;
}
type PricedHome = { id: number; minutes: number };
type PathPrice = { tiles: number[]; home: PricedHome; people: number; trip?: Trip & { minutes: number }; workplace?: Workplace };
type RidePrice = { home: PricedHome; people: number; trip: TransitTrip; workplace?: Workplace };
export type CommutePricing = {
 flow: Float32Array; rideCost?: Float32Array;
 paths: [home: number, people: number, trip: number, tiles: number[]][];
 rides: [home: number, people: number, trip: TransitTrip][];
};
class FinalCommutes {
 private readonly paths: PathPrice[] = [];
 private pathTiles = 0;
 constructor(readonly modeledFlow: Float32Array, private readonly rides: RidePrice[] = []) {}
 add(home: Home, people: number, route: Route, tiles?: Uint32Array, trip?: Trip & { minutes: number }, workplace?: Workplace, load?: Float32Array) {
  const path: number[] = [];
  for (let i = home.routeAt; i >= 0; i = route.next[i]) {
   const tile = tiles ? tiles[i] : i;
   path.push(tile);
   if (load) load[tile] += people;
  }
  this.addPath({ tiles: path, home, people, trip, workplace });
 }
 private addPath(path: PathPrice) {
  this.paths.push(path);
  this.pathTiles += path.tiles.length;
 }
 fitsSave(size: number) { return fitsCommutePaths(size, this.paths.length, this.pathTiles); }
 snapshot(trips: (Trip & { minutes: number })[], rideCost?: Float32Array): CommutePricing {
  const indices = new Map(trips.map((t, i) => [t, i]));
  return { flow: this.modeledFlow, rideCost,
   paths: this.paths.map(p => [p.home.id, p.people, p.trip ? indices.get(p.trip)! : -1, p.tiles]),
   rides: this.rides.map(r => [r.home.id, r.people, r.trip]),
  };
 }
 restore(saved: CommutePricing, homes: Map<number, PricedHome>, trips: (Trip & { minutes: number })[]) {
  for (const [id, people, index, tiles] of saved.paths) this.addPath({ tiles, home: homes.get(id)!, people, trip: trips[index] });
  for (const [id, people, trip] of saved.rides) this.rides.push({ home: homes.get(id)!, people, trip });
 }
 boardedTrips() { return new Set(this.rides.map(r => r.trip)); }
 adjust(costDelta: Float32Array) {
  for (const { tiles, home, people, trip, workplace } of this.paths) {
   let distance = 0;
   for (let i = 1; i < tiles.length; i++) distance += costDelta[tiles[i]];
   const minutes = distance*MINUTES_PER_TILE;
   home.minutes += minutes*people;
   if (workplace) workplace.minutes += minutes*people;
   if (trip) trip.minutes += minutes*people/trip.n;
  }
 }
 settle(cost: Float32Array) {
  for (const { tiles, home, people, trip } of this.paths) {
   let distance = 0;
   for (let i = 1; i < tiles.length; i++) distance += cost[tiles[i]];
   const minutes = (BASE_COMMUTE+distance*MINUTES_PER_TILE)*people;
   home.minutes += minutes;
   if (trip) trip.minutes += minutes;
  }
  for (const { home, people, trip } of this.rides) home.minutes += people*trip.minutes;
 }
}

class UnmodeledCommutes {
 private readonly missing = new Map<number, number>();
 private readonly charges: PathPrice[] = [];
 constructor(private readonly modeledCars: Uint8Array, private readonly modeledFlow: Float32Array, private readonly cost: Float32Array) {}
 add(home: Home, people: number, route: Route, tiles?: Uint32Array, trip?: Trip & { minutes: number }) {
  let charge: number[] | undefined;
  for (let x = home.routeAt; x >= 0; x = route.next[x]) {
   const i = tiles ? tiles[x] : x;
   if (this.modeledCars[i]) continue;
   if (trip) this.missing.set(i, (this.missing.get(i) ?? 0)+people);
   if (x !== home.routeAt) (charge ??= []).push(i);
  }
  if (charge) this.charges.push({ home, trip, people, tiles: charge });
 }
 settle(city: City, lane: Uint8Array, ramp: Uint8Array | null, base?: Float32Array, pricing?: FinalCommutes) {
  if (!this.missing.size) return false;
  const delta = new Map<number, number>();
  for (const [i, people] of this.missing) {
   this.modeledFlow[i] += people;
   if (pricing) pricing.modeledFlow[i] = this.modeledFlow[i];
   const c = congestedCost(this.modeledFlow[i]+(base?.[i] ?? 0), city.roads[i], lane[i] === 1);
   const old = this.cost[i];
   this.cost[i] = ramp?.[i] ? c*RAMP_PENALTY : c;
   if (this.cost[i] !== old) delta.set(i, (this.cost[i]-old)*MINUTES_PER_TILE);
  }
  for (const { home, trip, people, tiles } of this.charges) {
   let extra = 0;
   for (const i of tiles) extra += delta.get(i) ?? 0;
   home.minutes += extra*people;
   if (trip) trip.minutes += extra*people/trip.n;
  }
  return delta.size > 0;
 }
}

function pricingRoads(city: City, transit?: TransitPlan) {
 const lane = new Uint8Array(city.roads.length);
 for (const i of transit?.lanes ?? []) lane[i] = 1;
 const ramp = city.terrain.some(v => v >= TERRACE1) ? new Uint8Array(city.roads.length) : null;
 if (ramp) for (let i = 0; i < ramp.length; i++) if (city.roads[i] && isRoadRamp(city, i)) ramp[i] = 1;
 return { lane, ramp };
}

function priceFlow(city: City, lane: Uint8Array, ramp: Uint8Array | null, assigned: Float32Array, base: Float32Array | undefined, flow: Float32Array, cost: Float32Array, oldCost?: Float32Array) {
 let changed = false;
 for (let i = 0; i < flow.length; i++) {
  flow[i] = assigned[i]+(base?.[i] ?? 0);
  if (!city.roads[i]) continue;
  const c = congestedCost(flow[i], city.roads[i], lane[i] === 1);
  cost[i] = ramp?.[i] ? c*RAMP_PENALTY : c;
  if (oldCost && cost[i] !== oldCost[i]) changed = true;
 }
 return changed;
}

function commuteRepricer(city: City, lane: Uint8Array, ramp: Uint8Array | null, actual: FinalCommutes, homes: PricedHome[], trips: (Trip & { minutes: number })[], seats?: Seats, initialRideCost?: Float32Array): TrafficReprice {
 const boarded = seats ? actual.boardedTrips() : undefined;
 let rideCost = boarded?.size ? initialRideCost?.slice() : undefined;
 const reprice = (base: Float32Array, cached: Traffic): Traffic => {
  const flow = new Float32Array(base.length), cost = new Float32Array(base.length);
  const changed = priceFlow(city, lane, ramp, actual.modeledFlow, base, flow, cost, cached.cost);
  if (!changed || !cached.commuters) return { ...cached, flow, cost };
  for (const h of homes) h.minutes = 0;
  for (const trip of trips) trip.minutes = 0;
  if (seats && boarded?.size) { seats.reprice(cost, city.roads, boarded); rideCost = cost.slice(); }
  actual.settle(cost);
  for (const trip of trips) trip.minutes /= trip.n;
  const commute = new Map(cached.commute), employment = { ...cached.employment, homes: new Map(cached.employment.homes) };
  let total = 0;
  for (const h of homes) {
   const home = employment.homes.get(h.id)!;
   if (!home.commuting) continue;
   const minutes = (h.minutes+home.internal*BASE_COMMUTE)/(home.commuting+home.internal);
   commute.set(h.id, minutes);
   employment.homes.set(h.id, { ...home, minutes });
   total += h.minutes;
  }
  return { ...cached, flow, cost, commute, employment, trips: trips.map(t => ({ ...t })), avgCommute: total/cached.commuters };
 };
 return Object.assign(reprice, { fitsSave: actual.fitsSave(city.size), snapshot: () => actual.snapshot(trips, rideCost) });
}

export function restoreCommutePricing(city: City, plan: TransitPlan, traffic: Traffic, saved: CommutePricing): TrafficReprice | undefined {
 const validLeg = (line: number, a: number, b: number) => plan.lines[line]?.ok && a >= 0 && b >= 0 && a < plan.lines[line].stops.length && b < plan.lines[line].stops.length;
 if (saved.rides.some(([, , t]) => !saved.rideCost || !t.legs || !validLeg(t.line, t.legs[0], t.legs[1]) || (t.next >= 0 && !validLeg(t.next, t.legs[2], t.legs[3])))) return;
 const homes = new Map([...traffic.employment.homes.keys()].map(id => [id, { id, minutes: 0 }]));
 const trips = traffic.trips.map(t => ({ ...t, minutes: 0 }));
 const actual = new FinalCommutes(saved.flow);
 actual.restore(saved, homes, trips);
 const { lane, ramp } = pricingRoads(city, plan);
 const seats = saved.rideCost ? new Seats(plan, saved.rideCost, city.roads, undefined, false) : undefined;
 return commuteRepricer(city, lane, ramp, actual, [...homes.values()], trips, seats, saved.rideCost);
}
function groupWorkplaces(works: Work[], includePublic = false) {
 const mixed = new Map<number, Work>(), byTile = new Map<number, Work[]>(),
  privateOnly = new Map<number, Work[]>(), publicOnly = new Map<number, Work[]>();
 let hasTech = false;
 for (const w of works) {
  if (w.z === 6) mixed.set(w.id, w);
  if (w.a < 0) continue;
  if (qualifiedJob(w.z)) hasTech = true;
  const l = byTile.get(w.a); if (l) l.push(w); else byTile.set(w.a, [w]);
  if (includePublic) {
   const group = w.z < PUBLIC_JOB ? privateOnly : publicOnly;
   const entries = group.get(w.a); if (entries) entries.push(w); else group.set(w.a, [w]);
  }
 }
 return { mixed, byTile, privateOnly, publicOnly, hasTech };
}

function vacancyFrontier(graph: RoutingGraph, cost: Float32Array, from: number, bucketed: boolean, sites: ReadonlyMap<number, Work[]>) {
 const { levels, offsets, edges, tiles } = graph;
 const route = routeScratch(levels.length, bucketed), prev = new Int32Array(levels.length);
 const { dist, next, src, walk, heap } = route;
 const result = { ...route, dist: new Float64Array(levels.length) };
 const tied = new Uint8Array(levels.length);
 const vacancies: number[] = [];
 dist.fill(Infinity); dist[from] = 0; prev[from] = -1;
 heap.push(0, from);
 return (open: ReadonlySet<number>) => {
  let at = vacancies.find(i => open.has(tiles![i]));
  while (heap.size) {
   const i = heap.pop(), d = heap.key;
   if (at !== undefined && d > dist[at]) {
    heap.push(d, i);
    break;
   }
   if (d > dist[i]) continue;
   for (let k = offsets[i]; k < offsets[i+1]; k++) {
    const j = edges[k], c = d+cost[j];
    if (c < dist[j]) { dist[j] = c; prev[j] = i; tied[j] = tied[i]; heap.push(c, j); }
    else if (c === dist[j]) tied[j] = 1;
   }
   if (sites.has(tiles![i])) {
    vacancies.push(i);
    if (at === undefined && open.has(tiles![i])) at = i;
   }
  }
  if (at === undefined) return;
  if (tied[at] || vacancies.some(i => i !== at && dist[i] === dist[at] && open.has(tiles![i]))) return null;
  src[from] = at;
  let walking = Number(levels[at] === 4);
  next[at] = -1;
  for (let i = at; prev[i] >= 0; i = prev[i]) {
   next[prev[i]] = i;
   walking ||= Number(levels[prev[i]] === 4);
  }
  walk[from] = walking;
  result.dist[from] = dist[at];
  return result;
 };
}

// Fill jobs on the given travel costs. Deterministic: homes are visited by building id; each round every unfilled workplace
// pulls the homes whose nearest open workplace it is, closest first (ties by id), until its jobs run out; full workplaces drop
// out and the rest look again. Mixed-use residents first take their own building's shop jobs (no commute).
// A home claims one workplace per round, so a big home among many small shops needs many rounds: maxRounds caps that only for
// the approximate congestion rounds, never for the final count (a cap there would call reachable open jobs "no job").
// seats: bus lines with room (#57); commuters who board leave the road flow and the vehicle trips.
function allocate(city: City, graph: RoutingGraph, cost: Float32Array, homes: Home[], works: Work[], { mixed, byTile, privateOnly, publicOnly, hasTech }: ReturnType<typeof groupWorkplaces>, comp: Int32Array, pass: { flow: Float32Array; modeledCars: Uint8Array; retainedPublic: readonly Keep[] } | null, scratch: RouteScratch, altScratch: () => RouteScratch, maxRounds = Infinity, seats: Seats | null = null, actual?: FinalCommutes, unmodeled?: UnmodeledCommutes, rides?: RidePrice[], stopWalks?: Map<number, Trip>, keeps?: ReadonlyMap<number, Keep[]>, keepRoutes?: KeepScratch, publicFlow?: Float32Array) {
 const tiles = graph.tiles, bucketed = scratch.heap instanceof CostBuckets;
 const routeCost = routeCosts(graph, cost, bucketed);
 for (const h of homes) {
  h.left = h.workers; h.by.fill(0);
  if (!pass) { h.minutes = 0; h.commuting = 0; h.internal = 0; h.bus = 0; h.transitFare = 0; }
 }
 // The final pass records each home's workplaces with the minutes they took.
 const note = (h: Home, id: number, z: number, people: number, minutes: number) => {
  const p = h.places?.get(id);
  if (p) { p.n += people; p.minutes += minutes; return p; }
  const place = { id, z, n: people, minutes };
  (h.places ??= new Map()).set(id, place);
  return place;
 };
 const boardHome = (h: Home, to: number, ride: NonNullable<ReturnType<Seats['board']>>, w: Work) => {
  if (pass) return;
  const workplace = note(h, w.id, w.z, ride.n, ride.minutes*ride.n);
  const trip = rides || stopWalks ? seats!.trip(h.a, to)! : undefined;
  if (trip) rides?.push({ home: h, people: ride.n, trip, workplace });
  if (stopWalks && trip?.legs) {
   const stop = seats!.plan.lines[ride.line].stopRoad[trip.legs[0]];
   addStopWalk(stopWalks, city.roads.length, h.a, stop, ride.n);
  }
  h.minutes += ride.minutes*ride.n;
  h.bus += ride.n; h.transitFare += ride.fare*ride.n;
 };
 const trips = new Map<number, Trip & { minutes: number }>(), walks = new Map<number, Trip>();
 for (const w of works) w.left = w.jobs;
 if (mixed.size) for (const h of homes) { const own = mixed.get(h.id); if (own && h.left) { const t = Math.min(own.left, h.left); h.left -= t; h.by[6] += t; own.left -= t; if (!pass) { h.internal = t; note(h, h.id, 6, t, t*BASE_COMMUTE); } } }
 if (pass) for (const { h, w, n } of pass.retainedPublic) {
  h.left -= n;
  h.by[w.z] += n;
 }
 const commit = (h: Home, w: Work, s: number, r: Route, t: number) => {
  w.left -= t; h.left -= t; h.by[w.z] += t;
  const parking = Math.max(h.parking, w.parking);
  const distance = r.dist[h.routeAt], bus = seats?.board(h.a, s, t, distance, h.wealth, h.captive, parking), drive = t-(bus?.n ?? 0);
  if (pass) {
   if (drive && !r.walk[h.routeAt]) {
    for (let x = h.routeAt; x >= 0; x = r.next[x]) {
     const i = tiles ? tiles[x] : x;
     pass.flow[i] += drive;
     pass.modeledCars[i] = 1;
    }
   }
   return;
  }
  h.commuting += t;
  let pricedDistance = distance;
  if (bucketed && drive) {
   pricedDistance = 0;
   for (let x = r.next[h.routeAt]; x >= 0; x = r.next[x]) pricedDistance += cost[tiles![x]];
  }
  const minutes = BASE_COMMUTE+pricedDistance*MINUTES_PER_TILE;
  h.minutes += minutes*drive;
  if (bus) boardHome(h, s, bus, w);
  if (!drive) return;
  const workplace = note(h, w.id, w.z, drive, minutes*drive);
  if (r.walk[h.routeAt]) {
   const key = h.a*city.roads.length+s, walk = walks.get(key);
   if (walk) walk.n += drive; else walks.set(key, { from: h.a, to: s, n: drive });
   actual?.add(h, drive, r, tiles, undefined, workplace);
   if (w.z < PUBLIC_JOB) unmodeled?.add(h, drive, r, tiles);
   return;
  }
  const key = h.a*city.roads.length+s;
  let trip = trips.get(key);
  if (trip) trip.n += drive;
  else trips.set(key, trip = { from: h.a, to: s, n: drive, minutes });
  actual?.add(h, drive, r, tiles, trip, workplace, w.z >= PUBLIC_JOB ? publicFlow : undefined);
  if (w.z < PUBLIC_JOB) unmodeled?.add(h, drive, r, tiles, trip);
 };
 // Workers keep yesterday's workplaces first (#355); only the rest look for the nearest open job below.
 if (keeps && keepRoutes) for (const [s, list] of keeps) {
  const r = towardWorkplace(city, graph, routeCost, s, list, keepRoutes);
  for (const { h, w, n } of list) {
   if (!isFinite(r.dist[h.routeAt])) continue;
   const t = Math.min(n, w.left, h.left, qualifiedJob(w.z) ? h.tech-qualifiedCount(h) : Infinity);
   if (t > 0) commit(h, w, s, r, t);
  }
 }
 const tileLeft = (entries: Work[]) => entries.some(w => w.left > 0);
 const activeHomes = homes.filter(h => h.left > 0 && h.a >= 0);
 let activeTiles = [...byTile.keys()], sources: number[] = [];
 const privateNetworks = new Set<number>(), ordinaryNetworks = new Set<number>();
 const openWorks = new Map<number, Work[]>();
 const frontiers = new Map<number, ReturnType<typeof vacancyFrontier>>();
 const publicJobs = publicOnly.size > 0;
 const connectedByTransit = seats?.plan.lines.some(l => l.ok && (l.kind === 'ferry' || l.kind === 'metro')) &&
  seats.plan.lines.some(l => l.ok && l.stopRoad.some(a => comp[a] !== comp[l.stopRoad[0]]));
 const fill = (phase: 'road' | 'private' | 'public') => {
 const wanted = scratch.wanted;
 let round = 0;
 for (; round < maxRounds; round++) {
  if (!activeHomes.length) break;
  sources.length = 0;
  for (const a of activeTiles) if (tileLeft(byTile.get(a)!)) sources.push(a);
  if (!sources.length) break;
  [activeTiles, sources] = [sources, activeTiles];
  wanted.fill(0);
  let pending = 0, limited = false, eligible = false;
  for (const h of activeHomes) {
   if (!wanted[h.routeAt]) { wanted[h.routeAt] = 1; pending++; }
   if (hasTech && qualifiedCount(h) >= h.tech) limited = true;
   else eligible = true;
  }
  privateNetworks.clear(); ordinaryNetworks.clear(); openWorks.clear();
  let selected = activeTiles, ordinary = activeTiles;
  if (publicJobs && phase !== 'public') for (const a of activeTiles) {
   const entries = privateOnly.get(a);
   if (!entries) continue;
   if (tileLeft(entries)) privateNetworks.add(comp[a]);
   if (limited && entries.some(w => !qualifiedJob(w.z) && w.left > 0)) ordinaryNetworks.add(comp[a]);
  }
  if (publicJobs) {
   selected = []; ordinary = [];
   for (const a of activeTiles) {
    const entries = byTile.get(a)!;
    const priv = phase === 'private' || (phase === 'road' && privateNetworks.has(comp[a]));
    const ordinaryPriv = phase === 'private' || (phase === 'road' && ordinaryNetworks.has(comp[a]));
    const open = (priv ? privateOnly : publicOnly).get(a);
    if (open && tileLeft(open)) { selected.push(a); openWorks.set(a, open); }
    if (limited && entries.some(w => (w.z < PUBLIC_JOB) === ordinaryPriv && !qualifiedJob(w.z) && w.left > 0)) ordinary.push(a);
   }
  } else if (limited) ordinary = activeTiles.filter(a => byTile.get(a)!.some(w => !qualifiedJob(w.z) && w.left > 0));
  if (!selected.length && !ordinary.length) break;
  let cached = !!tiles && publicJobs && pending <= 12 && (phase === 'public' || (phase === 'road' && !privateNetworks.size));
  const cachedRoutes = new Map<Home, RouteScratch>();
  const useOrdinary = (h: Home) => limited && qualifiedCount(h) >= h.tech;
  if (cached) {
   const open = new Set(selected), openOrdinary = new Set(ordinary);
   for (const h of activeHomes) {
    const key = h.routeAt*2+Number(useOrdinary(h));
    let search = frontiers.get(key);
    if (!search) { search = vacancyFrontier(graph, routeCost, h.routeAt, bucketed, publicOnly); frontiers.set(key, search); }
    const r = search(useOrdinary(h) ? openOrdinary : open);
    if (r === null) { cached = false; break; }
    if (r) cachedRoutes.set(h, r);
   }
  }
  const route = cached ? scratch : towardJobsOn(city, graph, routeCost, eligible ? selected : ordinary, wanted, pending, scratch);
  const otherRoute = cached || !eligible || !limited || (!publicJobs && ordinary.length === selected.length) ||
   (ordinary.length === selected.length && ordinary.every((a, i) => a === selected[i] && (ordinaryNetworks.has(comp[a]) === privateNetworks.has(comp[a]) || phase !== 'road'))) ? route :
   towardJobsOn(city, graph, routeCost, ordinary, wanted, pending, altScratch());
  const claims = new Map<number, Home[]>(), otherClaims = new Map<number, Home[]>();
  const routeOf = (h: Home) => cached ? cachedRoutes.get(h) : useOrdinary(h) ? otherRoute : route;
  for (const h of activeHomes) {
   const r = routeOf(h);
   if (r && isFinite(r.dist[h.routeAt])) {
    const src = r.src[h.routeAt], s = tiles ? tiles[src] : src;
    const split = publicJobs && phase === 'road' && privateNetworks.has(comp[s]) !== ordinaryNetworks.has(comp[s]);
    const group = split && useOrdinary(h) ? otherClaims : claims, l = group.get(s);
    if (l) l.push(h); else group.set(s, [h]);
   }
  }
  if (!claims.size && !otherClaims.size) break;
  let filledNow = 0;
  const hiringPrivate = otherClaims.size ? new Set<number>() : undefined;
  for (const group of [claims, otherClaims]) for (const [s, list] of group) {
   if (group === otherClaims && hiringPrivate?.has(comp[s])) continue;
   const worksHere = !publicJobs ? byTile.get(s)! : group === claims ? openWorks.get(s)! :
    (ordinaryNetworks.has(comp[s]) ? privateOnly : publicOnly).get(s)!;
   const routes = otherRoute === route && !cached ? null : new Map(list.map(h => [h, routeOf(h)]));
   const byDistance = (p: Home, q: Home) => (routes?.get(p) ?? route).dist[p.routeAt]-(routes?.get(q) ?? route).dist[q.routeAt] || p.id-q.id;
   const educated = hasTech && worksHere.some(w => qualifiedJob(w.z) && w.left > 0) ? [...list].sort((p, q) => Math.floor(q.edu*10)-Math.floor(p.edu*10) || byDistance(p, q)) : null;
   const assign = (h: Home, w: Work) => {
     const room = w.left; if (!room || !h.left) return;
     const t = Math.min(room, h.left, qualifiedJob(w.z) ? h.tech-qualifiedCount(h) : Infinity); if (t <= 0) return;
     commit(h, w, s, routes?.get(h) ?? route, t); filledNow += t;
     if (hiringPrivate && w.z < PUBLIC_JOB) hiringPrivate.add(comp[s]);
   };
   if (worksHere.length === 1 && !qualifiedJob(worksHere[0].z) && list.length >= 16) {
    const work = worksHere[0];
    for (let i = (list.length>>1)-1; i >= 0; i--) siftClaims(list, i, byDistance);
    while (work.left > 0 && list.length) {
     assign(list[0], work);
     if (!work.left) break;
     const last = list.pop()!;
     if (list.length) { list[0] = last; siftClaims(list, 0, byDistance); }
    }
   } else {
    list.sort(byDistance);
    if (educated) for (const w of worksHere) if (qualifiedJob(w.z)) for (const h of educated) assign(h, w);
    for (const h of list) for (const w of worksHere) if (!qualifiedJob(w.z)) assign(h, w);
   }
  }
  if (!filledNow) break;
  let keep = 0;
  for (const h of activeHomes) if (h.left > 0) activeHomes[keep++] = h;
  activeHomes.length = keep;
 }
 return round === maxRounds && activeHomes.length > 0 && activeTiles.some(a => tileLeft(byTile.get(a)!));
 };
 const cross = (byTile: ReadonlyMap<number, Work[]>) => {
 if (seats && connectedByTransit) {
  const claims: { h: Home; a: number; minutes: number }[] = [];
  for (const h of homes) {
   if (h.a < 0 || !h.left || qualifiedCount(h) >= h.tech) continue;
   const targets = [...byTile.keys()].filter(a => comp[a] !== h.comp && byTile.get(a)!.some(w => qualifiedJob(w.z) && w.left > 0))
    .map(a => ({ a, trip: seats.trip(h.a, a) })).filter(t => t.trip)
    .sort((a, b) => a.trip!.minutes-b.trip!.minutes || a.a-b.a);
   for (const target of targets) {
    claims.push({ h, a: target.a, minutes: target.trip!.minutes });
   }
  }
  claims.sort((p, q) => Math.floor(q.h.edu*10)-Math.floor(p.h.edu*10) || p.minutes-q.minutes || p.h.id-q.h.id || p.a-q.a);
  for (const { h, a } of claims) for (const w of byTile.get(a)!) {
   if (!qualifiedJob(w.z)) continue;
   while (true) {
    const count = Math.min(w.left, h.left, h.tech-qualifiedCount(h)); if (count <= 0) break;
    const bus = seats.board(h.a, a, count, Infinity, h.wealth, h.captive); if (!bus) break;
    w.left -= bus.n; h.left -= bus.n; h.commuting += bus.n; h.by[w.z] += bus.n;
    boardHome(h, a, bus, w);
   }
  }
  for (const h of homes) {
   if (h.a < 0 || !h.left) continue;
   const targets = [...byTile.keys()].filter(a => comp[a] !== h.comp && tileLeft(byTile.get(a)!))
    .map(a => ({ a, trip: seats.trip(h.a, a) })).filter(t => t.trip)
    .sort((a, b) => a.trip!.minutes-b.trip!.minutes || a.a-b.a);
   for (const { a } of targets) for (const w of byTile.get(a)!) {
    if (qualifiedJob(w.z)) continue;
    const room = w.left; if (!room || !h.left) continue;
    const bus = seats.board(h.a, a, Math.min(room, h.left), Infinity, h.wealth, h.captive); if (!bus) continue;
    w.left -= bus.n; h.left -= bus.n; h.commuting += bus.n; h.by[w.z] += bus.n;
    boardHome(h, a, bus, w);
   }
  }
 }
 };
 let capped = fill(publicJobs && connectedByTransit ? 'private' : 'road');
 if (connectedByTransit) {
  cross(publicJobs ? privateOnly : byTile);
  if (publicJobs && !capped) {
   let left = 0;
   for (const h of activeHomes) if (h.left > 0) activeHomes[left++] = h;
   activeHomes.length = left;
   capped = fill('public');
   cross(publicOnly);
  }
 }
 const filled = new Map<number, number>();
 // Which road networks have any workplace on them at all (open or full): without one, jobless workers are cut off, not short of jobs.
 const served = new Set<number>();
 if (!pass) for (const w of works) {
  filled.set(w.id, w.jobs-w.left);
  if (w.a >= 0) served.add(comp[w.a]);
 }
 return { trips: [...trips.values()], walks: [...walks.values()], filled, served, capped };
}
// Residents per building and job supply per workplace are passed in so the sim's occupancy drives the volumes.
// comp: the road components, when the caller already has them (roadComponents). transit: planned bus lines (transit.ts).
// base (#103 step 4): traffic already on the roads before anyone commutes, per road tile in passenger cars (the day's trucks,
// freight.ts). Commuters route around it, and it is part of the flow and cost returned.
function addStopWalk(walks: Map<number, Trip>, size: number, from: number, to: number, n: number) {
 if (from < 0 || to < 0 || from === to) return;
 const key = from*size+to, prior = walks.get(key);
 if (prior) prior.n += n; else walks.set(key, { from, to, n });
}

// Which of yesterday's jobs still stand (#355): the workplace is there with the same kind of jobs on the same road network,
// it still has the jobs and the home still has the workers. Shorter kept commutes win when a workplace has lost jobs. With a
// day, a few long commuters let go of their job when an open one is clearly nearer or pays more; they look again with the
// workers who have none.
function keptJobs(homes: Home[], works: Work[], fixed: FixedJobs, comp: Int32Array, city: City, graph: RoutingGraph, cost: Float32Array, scratch: RouteScratch) {
 if (!fixed.prior.size) return new Map<number, Keep[]>();
 const byId = new Map<number, Work>(), room = new Map<number, number>();
 for (const w of works) { byId.set(w.id, w); room.set(w.id, w.jobs); }
 const free = new Map<Home, number>(), tech = new Map<Home, number>(), claims: (Keep & { minutes: number })[] = [];
 for (const h of homes) {
  let left = h.workers;
  const own = byId.get(h.id);
  if (own?.z === 6) { const t = Math.min(room.get(own.id)!, left); left -= t; room.set(own.id, room.get(own.id)!-t); }
  const prior = fixed.prior.get(h.id);
  if (h.a < 0 || !prior?.length) continue;
  free.set(h, left);
  for (const p of prior) {
   const w = byId.get(p.id);
   if (p.id !== h.id && w && w.z === p.z && w.a >= 0 && comp[w.a] === h.comp) claims.push({ h, w, n: p.n, minutes: p.minutes });
  }
 }
 claims.sort((p, q) => p.minutes-q.minutes || p.h.id-q.h.id || p.w.id-q.w.id);
 const kept: typeof claims = [];
 for (const c of claims) {
  const t = Math.min(c.n, free.get(c.h)!, room.get(c.w.id)!, qualifiedJob(c.w.z) ? c.h.tech-(tech.get(c.h) ?? 0) : Infinity);
  if (t <= 0) continue;
  free.set(c.h, free.get(c.h)!-t); room.set(c.w.id, room.get(c.w.id)!-t);
  if (qualifiedJob(c.w.z)) tech.set(c.h, (tech.get(c.h) ?? 0)+t);
  kept.push({ ...c, n: t });
 }
 const total = kept.reduce((sum, k) => sum+k.n, 0);
 let quota = fixed.day === undefined ? 0 : Math.floor(total*JOB_SWITCH.share+(Math.imul(fixed.day+1, 2654435761) >>> 0)/2**32);
 if (quota > 0) {
  const wage = fixed.wage ?? {}, pay = (z: number) => wage[z] ?? 0, costs = routeCosts(graph, cost, scratch.heap instanceof CostBuckets);
  // Routes from the open jobs that pass `fits` to the homes of `who`; per reached tile, its open workplaces.
  const search = (fits: (w: Work) => boolean, who: readonly typeof kept[number][]) => {
   const open = new Map<number, Work[]>();
   for (const w of works) if (w.a >= 0 && room.get(w.id)! > 0 && fits(w)) { const l = open.get(w.a); if (l) l.push(w); else open.set(w.a, [w]); }
   if (!open.size || !who.length) return null;
   const wanted = scratch.wanted;
   wanted.fill(0);
   let pending = 0;
   for (const k of who) if (!wanted[k.h.routeAt]) { wanted[k.h.routeAt] = 1; pending++; }
   return { r: towardJobsOn(city, graph, costs, [...open.keys()], wanted, pending, scratch), open };
  };
  // Move up to the quota of k's workers to the best-paid open job they may take at the tile the route reached.
  const change = (k: typeof kept[number], found: NonNullable<ReturnType<typeof search>>, ok: (w: Work, minutes: number) => boolean) => {
   const { r, open } = found, d = r.dist[k.h.routeAt];
   if (!isFinite(d) || k.n <= 0) return;
   const minutes = BASE_COMMUTE+d*MINUTES_PER_TILE, at = graph.tiles ? graph.tiles[r.src[k.h.routeAt]] : r.src[k.h.routeAt];
   const headroom = k.h.tech-(tech.get(k.h) ?? 0)+(qualifiedJob(k.w.z) ? k.n : 0);
   const w = open.get(at)!.filter(w => w !== k.w && room.get(w.id)! > 0 && (!qualifiedJob(w.z) || headroom > 0) && ok(w, minutes))
    .sort((p, q) => pay(q.z)-pay(p.z) || p.id-q.id)[0];
   if (!w) return;
   const t = Math.min(k.n, quota, room.get(w.id)!, qualifiedJob(w.z) ? headroom : Infinity);
   if (t <= 0) return;
   k.n -= t; quota -= t;
   room.set(k.w.id, room.get(k.w.id)!+t); room.set(w.id, room.get(w.id)!-t);
   if (qualifiedJob(k.w.z)) tech.set(k.h, tech.get(k.h)!-t);
   if (qualifiedJob(w.z)) tech.set(k.h, (tech.get(k.h) ?? 0)+t);
   kept.push({ h: k.h, w, n: t, minutes });
  };
  // Long commuters first, longest first: a job clearly nearer, or one that pays more without being farther.
  const long = kept.filter(k => k.minutes > JOB_SWITCH.long).sort((p, q) => q.minutes-p.minutes || p.h.id-q.h.id || p.w.id-q.w.id);
  const near = search(w => w.z < PUBLIC_JOB, long);
  if (near) for (const k of long) {
   if (quota <= 0) break;
   change(k, near, (w, minutes) => minutes <= k.minutes-JOB_SWITCH.closer || (pay(w.z) > pay(k.w.z) && minutes <= k.minutes));
  }
  // Then workers with schooling to spare move up to an open technology job no farther away.
  const who = kept.filter(k => k.n > 0 && !qualifiedJob(k.w.z) && pay(k.w.z) < pay(7) && k.h.tech > (tech.get(k.h) ?? 0));
  const found = quota > 0 ? search(w => w.z === 7, who) : null;
  if (found) for (const k of who) {
   if (quota <= 0) break;
   change(k, found, (_w, minutes) => minutes <= k.minutes);
  }
 }
 const byTile = new Map<number, Keep[]>();
 for (const { h, w, n } of kept) if (n > 0) { const l = byTile.get(w.a); if (l) l.push({ h, w, n }); else byTile.set(w.a, [{ h, w, n }]); }
 return byTile;
}

export const sameTrips = (a: Trip[], b: Trip[]) => a.length === b.length &&
 a.every((t, i) => t.from === b[i].from && t.to === b[i].to && t.n === b[i].n);

export function computeTraffic(city: City, access: Int32Array, residents: (b: Building) => number = residentsOf, rounds = 3, jobs: (b: Building) => number = jobsOf, comp = roadComponents(city), transit?: TransitPlan, base?: Float32Array, visitors: Trip[] = [], fare?: Funding['fare'], reuse?: { reprice?: TrafficReprice }, dense?: boolean, fixed?: FixedJobs, publicWorks?: ReadonlyMap<number, PublicWork>, nursery = nurseryCoverage(city), settleVisitors?: (filled: ReadonlyMap<number, number>) => Trip[]): Traffic {
 const n = city.size, N = n*n, homes: Home[] = [], works: Work[] = [];
 const ids = [...city.buildings.keys()].sort((a, b) => a-b);
 let supply = 0, roadOnly = true, commuteSites = 0;
 for (const id of ids) {
  const b = city.buildings.get(id)!, z = ZONE_OF[b.kind]; if (!z) continue;
  const a = buildingAccess(city, b, access);
  if (a >= 0 && !city.roads[a]) roadOnly = false;
  const p = parkingPenalty(b);
  if (housesPeople(z)) { const w = commuteWorkers(b, residents(b), nursery.get(b.y*n+b.x)), tier = wealthTierOf(b); if (w > 0) { const edu = educationOf(b); homes.push({ id, a, routeAt: a, workers: w, left: w, comp: a >= 0 ? comp[a] : -1, minutes: 0, commuting: 0, internal: 0, bus: 0, by: new Array(JOB_BUCKETS).fill(0), wealth: tier, edu, tech: techWorkers(w, edu), captive: captiveTransitShare(readAge(b), tier), parking: p, transitFare: 0 }); if (a >= 0) commuteSites++; } }
  if (offersJobs(z)) { const j = Math.max(0, Math.round(jobs(b))); supply += j; if (j > 0) { works.push({ id, a, jobs: j, left: j, z, parking: p }); if (a >= 0) commuteSites++; } }
 }
 if (publicWorks?.size) {
  for (const { id, z, jobs, road: a } of publicWorks.values()) {
   if (!jobs) continue;
   supply += jobs; works.push({ id, z, jobs, a, left: jobs, parking: 0 });
   if (a >= 0) { commuteSites++; if (!city.roads[a]) roadOnly = false; }
  }
  works.sort((a, b) => a.id-b.id);
 }
 const workplaces = groupWorkplaces(works, !!publicWorks?.size);
 const grid = roadAdjacency(city), graph = roadOnly ? compactRoads(grid) : grid;
 if (graph.index) for (const h of homes) if (h.a >= 0) h.routeAt = graph.index[h.a];
 const bucketed = (dense ?? commuteSites >= DENSE_COMMUTE_SITES) && !!graph.tiles;
 const scratch = routeScratch(graph.levels.length, bucketed);
 let alt: RouteScratch | undefined, localVisitors: RouteScratch | undefined;
 const altScratch = () => alt ??= routeScratch(graph.levels.length, bucketed);
 const visitorCars: Trip[] = [];
 const carryVisitors = (trips: Trip[], seats: Seats | null, cost: Float32Array, flow: Float32Array | null, capture = false) => {
  if (!trips.length || (!seats && !flow && !capture)) return;
  const paths = visitorPathsOn(city, grid, cost, trips, graph === grid ? scratch : (localVisitors ??= routeScratch(N)));
  for (let k = 0; k < trips.length; k++) {
   const t = trips[k], route = paths[k];
   if (!isFinite(route.distance)) continue;
   const boarded = seats?.board(t.from, t.to, t.n, route.distance)?.n ?? 0;
   const cars = t.n-boarded;
   if (cars <= 0 || route.tiles.some(i => city.roads[i] === 4)) continue;
   if (capture) visitorCars.push({ ...t, n: cars });
   if (flow) for (const i of route.tiles) flow[i] += cars;
  }
 };
 const cost = new Float32Array(N), flow = new Float32Array(N), bus = transit?.lines.some(l => l.ok) ? transit : null;
 const modeledCars = new Uint8Array(N);
 const publicFlow = workplaces.publicOnly.size ? new Float32Array(N) : undefined;
 const estimateWorks = publicFlow ? works.filter(w => w.z < PUBLIC_JOB) : works;
 const estimateSites = publicFlow ? groupWorkplaces(estimateWorks) : workplaces;
 const visitorFlow = settleVisitors && visitors.length ? new Float32Array(N) : undefined;
 const visitorRound = visitorFlow && new Float32Array(N);
 const { lane, ramp } = pricingRoads(city, transit);
 for (let i = 0; i < N; i++) if (city.roads[i]) { const c = base?.[i] ? congestedCost(base[i], city.roads[i], lane[i]===1) : roadSpec(city.roads[i]).time; cost[i] = ramp?.[i] ? c*RAMP_PENALTY : c; }
 let capped = false;
 const keep = fixed ? keptJobs(homes, works, fixed, comp, city, graph, cost, scratch) : undefined, keepRoutes = keep?.size ? keepScratch(graph.levels.length) : undefined;
 // Price yesterday's retained public staff at the workplace access tile until final routes are known.
 const publicAccessLoad = new Map<number, number>();
 const retainedPublic: Keep[] = [];
 if (publicFlow && keep) for (const [a, list] of keep) {
  for (const k of list) if (k.w.z >= PUBLIC_JOB) {
   retainedPublic.push(k);
   if (city.roads[a] && city.roads[a] !== 4) publicAccessLoad.set(a, (publicAccessLoad.get(a) ?? 0)+k.n);
  }
 }
 // Method of successive averages: reassign on congested costs and blend, so traffic spreads over parallel routes.
 for (let r = 1; r <= rounds; r++) {
  const round = new Float32Array(N);
  const seats = bus ? new Seats(bus, cost, city.roads, fare, false) : null;
  const pass = allocate(city, graph, cost, homes, estimateWorks, estimateSites, comp, { flow: round, modeledCars, retainedPublic }, scratch, altScratch, FLOW_ALLOC_ROUNDS, seats);
  capped ||= pass.capped;
  if (visitorRound && visitorFlow) {
   visitorRound.fill(0);
   carryVisitors(visitors, seats, cost, visitorRound);
   for (let i = 0; i < N; i++) if (visitorRound[i] || visitorFlow[i]) {
    round[i] += visitorRound[i];
    visitorFlow[i] += (visitorRound[i]-visitorFlow[i])/r;
   }
  } else carryVisitors(visitors, seats, cost, round);
  if (bus) busFlow(bus, round);
  for (const [a, load] of publicAccessLoad) round[a] += load;
  for (let i = 0; i < N; i++) { flow[i] += (round[i]-flow[i])/r; if (city.roads[i]) { const c = congestedCost(base?.[i] ? flow[i]+base[i] : flow[i], city.roads[i], lane[i]===1); cost[i] = ramp?.[i] ? c*RAMP_PENALTY : c; } }
 }
 const rides: RidePrice[] | undefined = bus && (reuse || capped || settleVisitors || publicFlow) ? [] : undefined;
 const actual = reuse || settleVisitors || publicFlow ? new FinalCommutes(reuse && base ? flow.slice() : flow, rides) : undefined;
 // A capped pass may miss whole approaches. Keep the MSA on links it did model.
 const unmodeled = capped ? new UnmodeledCommutes(modeledCars, flow, cost) : undefined, seats = bus ? new Seats(bus, cost, city.roads, fare) : null;
 const stopWalks = new Map<number, Trip>();
 const final = allocate(city, graph, cost, homes, works, workplaces, comp, null, scratch, altScratch, Infinity, seats, actual, unmodeled, rides, stopWalks, keep, keepRoutes, publicFlow);
 const residentRiders = seats?.total ?? 0, residentTransfers = seats?.transfers ?? 0;
 if (unmodeled?.settle(city, lane, ramp, base, actual) && seats && rides) {
  const prior = new Map(rides.map(({ trip }) => [trip, trip.minutes]));
  seats.reprice(cost, city.roads, prior.keys());
  for (const { home, people, trip } of rides) home.minutes += people*(trip.minutes-prior.get(trip)!);
 }
 // Settle visitor demand once employers are staffed, without reopening resident job assignments.
 const settledVisitors = settleVisitors?.(final.filled) ?? visitors;
 const corrected = !sameTrips(visitors, settledVisitors) ? (visitorRound ?? new Float32Array(N)) : undefined;
 corrected?.fill(0);
 carryVisitors(settledVisitors, seats, cost, corrected ?? null, true);
 const adjustment = publicFlow ?? corrected;
 if (adjustment) {
  // Replace the estimate with final public car paths, including where private cars already contribute flow.
  if (publicFlow && rounds) for (const [a, load] of publicAccessLoad) publicFlow[a] -= load;
  let repriced = false;
  const tiles = corrected ? undefined : graph.tiles;
  for (let k = 0, end = tiles?.length ?? N; k < end; k++) {
   const i = tiles ? tiles[k] : k;
   const delta = (publicFlow?.[i] ?? 0)+(corrected ? corrected[i]-(visitorFlow?.[i] ?? 0) : 0);
   adjustment[i] = 0;
   if (!delta) continue;
   flow[i] = Math.max(0, flow[i]+delta);
   actual!.modeledFlow[i] = flow[i];
   const c = congestedCost(flow[i]+(base?.[i] ?? 0), city.roads[i], lane[i] === 1), prior = cost[i];
   cost[i] = ramp?.[i] ? c*RAMP_PENALTY : c;
   adjustment[i] = cost[i]-prior;
   repriced ||= adjustment[i] !== 0;
  }
  if (repriced) {
   actual!.adjust(adjustment);
   if (seats && rides?.length) {
    const prior = new Map(rides.map(({ trip }) => [trip, trip.minutes]));
    seats.reprice(cost, city.roads, prior.keys());
    for (const { home, people, trip, workplace } of rides) {
     const minutes = people*(trip.minutes-prior.get(trip)!);
     home.minutes += minutes;
     if (workplace) workplace.minutes += minutes;
    }
   }
  }
 }
 if (base) for (let i = 0; i < N; i++) if (base[i]) flow[i] += base[i];
 const commute = new Map<number, number>(), homeJobs = new Map<number, HomeJobs>();
 let total = 0, people = 0, internal = 0, noJob = 0, noRoute = 0, noRoad = 0, workers = 0;
 for (const h of homes) {
  workers += h.workers; internal += h.internal; people += h.commuting; total += h.minutes;
  const gap: JobGap | null = !h.left ? null : h.a < 0 ? 'noRoad' : !final.served.has(h.comp) ? 'noRoute' : 'noJob';
  if (gap === 'noRoad') noRoad += h.left; else if (gap === 'noRoute') noRoute += h.left; else if (gap) noJob += h.left;
  const employed = h.commuting+h.internal;
  // Average minutes of the workers who have a job; mixed-use residents working downstairs count as the base commute.
  const minutes = employed ? (h.minutes+h.internal*BASE_COMMUTE)/employed : Infinity;
  commute.set(h.id, minutes);
  const places = h.places && [...h.places.values()];
  if (places) {
   if (places.length > 1) places.sort((p, q) => p.id-q.id);
   for (const p of places) p.minutes = Math.round(p.minutes/p.n*100)/100;
  }
  homeJobs.set(h.id, { workers: h.workers, internal: h.internal, commuting: h.commuting, minutes, gap, jobless: h.left, bus: h.bus, by: h.by, transitFare: h.transitFare, ...(places ? { places } : {}) });
 }
 const employment: Employment = { workers, jobs: supply, employed: people+internal, internal, noJob, noRoute, noRoad, homes: homeJobs, filled: final.filled };
 const pricedTrips = () => final.trips.map(t => ({ ...t }));
 if (reuse && actual) reuse.reprice = commuteRepricer(city, lane, ramp, actual, homes, final.trips, seats ?? undefined, cost);
 const traffic: Traffic = { flow, cost, commute, trips: reuse?.reprice ? pricedTrips() : final.trips, walks: final.walks, avgCommute: people ? total/people : 0, commuters: people, stranded: noRoute+noRoad, employment,
  transit: { riders: seats?.total ?? 0, busRiders: seats?.busRiders ?? 0, residentRiders, transfers: residentTransfers, lines: transit ? transit.lines.map((_, k) => seats?.riders[k] ?? 0) : [], segments: seats?.segments ?? transit?.lines.map(l => new Uint32Array(Math.max(0, l.path.length-1))) ?? [] } };
 streetTrips.set(traffic, { visitorCars, homeToStop: [...stopWalks.values()] });
 return traffic;
}
