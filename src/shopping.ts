import { ZONE_OF, housesPeople, uses, type City } from './core';
import { motorRoad } from './roads';
import { buildingAccess, roadAdjacency, type Trip } from './traffic';

export const SHOPPING = { reach: 16, lowDensityReach: 24, walk: 6, trips: .3, peak: .25 } as const;
export type RetailRoutes = { buyers: Uint32Array; sellers: Uint32Array; distances: Uint8Array; runs: Uint32Array; fronts: Frontage[]; nearby: Set<number>; uncovered: Frontage[]; index: Map<number, number> };
type Frontage = { id: number; road: number; low: boolean; shop: boolean; home: boolean; index: number };
type RoadGraph = ReturnType<typeof roadAdjacency>;
type LocalReach = { tiles: Int32Array; distances: Int8Array; parents: Int32Array };
type RouteCache = { graph: RoadGraph; routes: RetailRoutes };
const routeCache = new WeakMap<City, RouteCache>();
const reachCache = new WeakMap<RoadGraph, Map<number, LocalReach>>();

function localRoads(graph: RoadGraph) {
 let reaches = reachCache.get(graph);
 if (!reaches) reachCache.set(graph, reaches = new Map());
 const { offsets, edges } = graph;
 let steps: Int8Array | undefined, queue: Int32Array | undefined, parents: Int32Array | undefined;
 return (origin: number) => {
  const cached = reaches.get(origin);
  if (cached) return cached;
  steps ??= new Int8Array(graph.levels.length).fill(-1);
  queue ??= new Int32Array(steps.length);
  parents ??= new Int32Array(steps.length);
  parents[0] = -1;
  steps[origin] = 0; queue[0] = origin;
  let tail = 1;
  for (let head = 0; head < tail; head++) {
   const i = queue[head], distance = steps[i];
   if (distance === SHOPPING.lowDensityReach) continue;
   for (let k = offsets[i]; k < offsets[i+1]; k++) {
    const j = edges[k]; if (steps[j] >= 0) continue;
    steps[j] = distance+1; parents[tail] = head; queue[tail++] = j;
   }
  }
  const tiles = queue.slice(0, tail), distances = new Int8Array(tail);
  for (let i = 0; i < tail; i++) { distances[i] = steps[tiles[i]]; steps[tiles[i]] = -1; }
  const result = { tiles, distances, parents: parents.slice(0, tail) };
  reaches.set(origin, result);
  return result;
 };
}

// Cached road catchments, shared by the three commodities and the affordability pass.
export function retailRoutes(city: City, access: Int32Array): RetailRoutes {
 const graph = roadAdjacency(city);
 const cached = routeCache.get(city);
 if (cached?.graph === graph && sameFrontages(city, access, cached.routes)) return cached.routes;
 const fronts: Frontage[] = [];
 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind], shop = z === 2 || z === 6, home = housesPeople(z) && uses(b).r > 0;
  if (home || shop) fronts.push({ id: b.id, road: buildingAccess(city, b, access), low: z === 4, shop, home, index: 0 });
 }
 fronts.sort((a, b) => a.id-b.id);
 const buckets = Array.from({ length: SHOPPING.lowDensityReach+1 }, () => [] as number[]);
 const self: number[] = [], nearby = new Set<number>(), homes: Frontage[] = [];
 const shops = new Map<number, Frontage[]>(), index = new Map<number, number>();
 for (const f of fronts) {
  f.index = index.size;
  index.set(f.id, f.index);
  if (f.home && f.shop) {
   self.push(f.index, f.index);
   nearby.add(f.id);
  }
  if (f.road < 0) continue;
  if (f.home) homes.push(f);
  if (f.shop) {
   const at = shops.get(f.road);
   if (at) at.push(f); else shops.set(f.road, [f]);
  }
 }
 if (homes.length && shops.size) {
  const reach = localRoads(graph);
  const byRoad = new Map<number, { shop: Frontage; distance: number }[]>();
  for (const f of homes) {
   const from = f.road, limit = f.low ? SHOPPING.lowDensityReach : SHOPPING.reach;
   let candidates = byRoad.get(from);
   if (!candidates) {
    byRoad.set(from, candidates = []);
    const { tiles, distances } = reach(from);
    for (let i = 0; i < tiles.length; i++) {
     const at = shops.get(tiles[i]);
     if (at) for (const shop of at) candidates.push({ shop, distance: distances[i] });
    }
    candidates.sort((a, b) => a.distance-b.distance || a.shop.id-b.shop.id);
   }
   let served = false;
   for (const { shop, distance } of candidates) {
    if (distance > limit) break;
    if (shop === f) continue;
    buckets[distance].push(f.index, shop.index);
    served = true;
   }
   if (served) nearby.add(f.id);
  }
 }
 const size = (self.length+buckets.reduce((n, b) => n+b.length, 0))/2;
 const buyers = new Uint32Array(size), sellers = new Uint32Array(size), distances = new Uint8Array(size);
 const runs: number[] = [0];
 let at = 0;
 function append(pairs: number[], distance: number) {
  for (let i = 0; i < pairs.length; i += 2) {
   if (at && buyers[at-1] !== pairs[i]) runs.push(at);
   buyers[at] = pairs[i]; sellers[at] = pairs[i+1]; distances[at++] = distance;
  }
 }
 append(self, 0);
 buckets.forEach(append);
 if (size) runs.push(size);
 const uncovered = fronts.filter(f => f.home && !nearby.has(f.id));
 const routes = { buyers, sellers, distances, runs: Uint32Array.from(runs), fronts, nearby, uncovered, index };
 routeCache.set(city, { graph, routes });
 return routes;
}

function sameFrontages(city: City, access: Int32Array, { fronts, index }: RetailRoutes) {
 let count = 0;
 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind], shop = z === 2 || z === 6, home = housesPeople(z) && uses(b).r > 0;
  if (!home && !shop) continue;
  const f = fronts[index.get(b.id)!];
  if (!f || f.home !== home || f.shop !== shop || f.low !== (z === 4) || f.road !== buildingAccess(city, b, access)) return false;
  count++;
 }
 return count === fronts.length;
}

export type ShoppingTrip = Trip & { home: number; shop: number; walk: boolean };
export type ShoppingInfo = { trips: ShoppingTrip[]; missing: Map<number, number>; customers: Map<number, number[]> };
export function shoppingCatchment(city: City, access: Int32Array, missing: ReadonlyMap<number, number>) {
 const counts = new Map<number, number>();
 if (!missing.size) return counts;
 const roadsFrom = localRoads(roadAdjacency(city));
 const origins = new Map<number, [number, number]>(), totals = new Uint32Array(city.roads.length);
 for (const [id, reach] of missing) {
  const b = city.buildings.get(id);
  if (!b) continue;
  const from = buildingAccess(city, b, access);
  if (from < 0) continue;
  let homes = origins.get(from);
  if (!homes) origins.set(from, homes = [0, 0]);
  homes[reach === SHOPPING.lowDensityReach ? 1 : 0]++;
 }
 for (const [from, [normal, low]] of origins) {
  const reach = low ? SHOPPING.lowDensityReach : SHOPPING.reach;
  const { tiles, distances } = roadsFrom(from);
  for (let i = 0; i < tiles.length && distances[i] <= reach; i++) {
   totals[tiles[i]] += low+(distances[i] <= SHOPPING.reach ? normal : 0);
  }
 }
 for (let i = 0; i < totals.length; i++) if (totals[i]) counts.set(i, totals[i]);
 return counts;
}
export function shoppingTrips(city: City, routes: RetailRoutes, visits: ReadonlyMap<number, number>, demand: (home: number) => number) {
 const trips: ShoppingTrip[] = [];
 const pop = new Float64Array(routes.fronts.length), want = new Float64Array(pop.length);
 for (const [i, units] of visits) {
  const buyer = routes.buyers[i], seller = routes.sellers[i];
  if (buyer === seller) continue;
  const { id: home, road: from } = routes.fronts[buyer], { id: shop, road: to } = routes.fronts[seller];
  if (!want[buyer]) {
   const b = city.buildings.get(home)!;
   pop[buyer] = uses(b).r*(b.occ ?? 1)*SHOPPING.trips;
   want[buyer] = demand(home);
  }
  const n = pop[buyer]*units/want[buyer];
  trips.push({ from, to, n, home, shop, walk: routes.distances[i] <= SHOPPING.walk });
 }
 return trips;
}

export function addShoppingFlow(city: City, trips: readonly ShoppingTrip[], flow: Float32Array, access: Int32Array) {
 if (!trips.some(t => !t.walk)) return;
 const graph = roadAdjacency(city);
 const { offsets, edges, levels } = graph;
 if (!levels.includes(4)) {
  const reach = localRoads(graph), destinations = new Map<number, Map<number, number>>();
  for (const t of trips) {
   if (t.walk) continue;
   let starts = destinations.get(t.to);
   if (!starts) destinations.set(t.to, starts = new Map());
   starts.set(t.from, (starts.get(t.from) ?? 0)+t.n*SHOPPING.peak);
  }
  const load = new Float64Array(levels.length), origins = new Float64Array(levels.length);
  for (const [to, starts] of destinations) {
   const { tiles, parents } = reach(to);
   for (const [from, amount] of starts) origins[from] = amount;
   let pending = starts.size, end = 0;
   for (; end < tiles.length && pending; end++) {
    const tile = tiles[end], amount = origins[tile];
    if (amount) { load[end] = amount; origins[tile] = 0; pending--; }
   }
   if (pending) for (const from of starts.keys()) origins[from] = 0;
   for (let i = end-1; i >= 0; i--) {
    const amount = load[i];
    if (!amount) continue;
    flow[tiles[i]] += amount;
    if (i) load[parents[i]] += amount;
    load[i] = 0;
   }
  }
  return;
 }
 // Within one destination, share a shortest-road tree across all shoppers instead of routing each trip separately.
 const byShop = new Map<number, Map<number, number>>();
 for (const t of trips) {
  if (t.walk) continue;
  const from = buildingAccess(city, city.buildings.get(t.home)!, access), to = buildingAccess(city, city.buildings.get(t.shop)!, access);
  if (from < 0 || to < 0) continue;
  let starts = byShop.get(to);
  if (!starts) byShop.set(to, starts = new Map());
  starts.set(from, (starts.get(from) ?? 0)+t.n*SHOPPING.peak);
 }
 const next = new Int32Array(city.roads.length).fill(-1), queue = new Int32Array(next.length);
 const load = new Float64Array(next.length);
 for (const [to, starts] of byShop) {
  next[to] = to; queue[0] = to;
  let pending = starts.size, tail = 1;
  for (let head = 0; head < tail && pending; head++) {
   const i = queue[head], here = starts.get(i);
   if (here !== undefined) { load[i] = here; pending--; }
   if (!pending) break;
   for (let k = offsets[i]; k < offsets[i+1]; k++) {
    const j = edges[k]; if (next[j] >= 0 || !motorRoad(levels[j])) continue;
    next[j] = i; queue[tail++] = j;
   }
  }
  for (let i = tail-1; i >= 0; i--) {
   const j = queue[i], v = load[j];
   if (v) { flow[j] += v; if (j !== to) load[next[j]] += v; }
   next[j] = -1; load[j] = 0;
  }
 }
}
