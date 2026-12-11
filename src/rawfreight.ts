// Raw material becomes usable only after a simulation-owned truck reaches its receiving building. Workshops and tech parks own
// fleets (#369): a truck drives empty to the city's farms, forests and recycling sites, loads, and comes back before its next
// trip. Raw material bought from outside comes on trucks from the city gate, which belong to no fleet.
import { jobsOf, roadConnected, type Building, type City } from './core';
import { buildingAccess, findPath, MinHeap } from './traffic';
import { motorRoad, roadSpec } from './roads';
import { TRUCK, type freightPortRoutes } from './freight';
import type { ChainBalance, ChainId, ExtraRaw, Fleet, Materials } from './goods';
import { CHAINS, type Chains } from './chains';

// fetch: a fleet truck driving empty to its pickup; haul: a fleet truck bringing the load home; buy: a truck from outside.
export type Leg = 'fetch' | 'haul' | 'buy';
// cargo: a fleet truck may carry several raw materials at once, up to FLEET.load in all.
export type RawTruck = { id: number; factory: number; cargo: Materials; path: number[]; position: number; leg: Leg };
export const cargoTotal = (cargo: Materials) => (cargo.food ?? 0)+(cargo.daily ?? 0)+(cargo.appl ?? 0);
// slow: [road tile, slowdown] from the last traffic analysis, so a jam slows the next day's trucks.
export type RawFreightState = { nextId: number; trucks: RawTruck[]; stock: { factory: number; materials: Materials }[]; slow: [number, number][] };
export const noRawFreight = (): RawFreightState => ({ nextId: 1, trucks: [], stock: [], slow: [] });

// A 2×2 one-floor workshop (40 jobs, 2 trucks) keeps up with sites about 12 street tiles away; farther ones fall behind.
export const FLEET = { jobsPerTruck: 20, load: 250, tilesPerDay: 24 } as const;
const TRAVEL_PER_DAY = 2; // Free-flow street tiles per simulated day for a truck from outside.
const EPSILON = 1e-9, SLOW_MIN = 1.01;
export const isProcessor = (b: Pick<Building, 'kind'>) => b.kind === 'factory' || b.kind === 'lab';
export const fleetSize = (b: Building) => { const jobs = jobsOf(b); return jobs ? Math.max(1, Math.round(jobs/FLEET.jobsPerTruck)) : 0; };
type Routes = { paths: Map<number, number[] | null>; cost: Float32Array; reach: Map<number, Float64Array> };
const ROUTES = new WeakMap<Int32Array, Routes>();
const PORT_PATHS = new WeakMap<ReturnType<typeof freightPortRoutes>, Map<number, number[]>>();
function routesOf(city: City, comp: Int32Array) {
 let routes = ROUTES.get(comp);
 if (!routes) {
  routes = { paths: new Map(), cost: Float32Array.from(city.roads, v => roadSpec(v).time), reach: new Map() };
  ROUTES.set(comp, routes);
 }
 return routes;
}
function route(city: City, comp: Int32Array, from: number, to: number) {
 if (from < 0 || to < 0 || comp[from] < 0 || comp[from] !== comp[to]) return null;
 if (from === to) return [from];
 const routes = routesOf(city, comp), key = from*comp.length+to;
 if (!routes.paths.has(key)) routes.paths.set(key, findPath(city, routes.cost, from, to, motorRoad));
 return routes.paths.get(key) ?? null;
}
// Free-flow driving time from a processor's road tile to every road tile on its network.
function reachFrom(city: City, comp: Int32Array, from: number) {
 const routes = routesOf(city, comp);
 let dist = routes.reach.get(from);
 if (dist) return dist;
 const n = city.size, heap = new MinHeap();
 dist = new Float64Array(comp.length).fill(Infinity);
 dist[from] = 0; heap.push(0, from);
 while (heap.size) {
  const i = heap.pop(), d = heap.key;
  if (d > dist[i]) continue;
  const x = i%n;
  for (const j of [x > 0 ? i-1 : -1, x < n-1 ? i+1 : -1, i-n, i+n]) {
   if (j < 0 || j >= comp.length || !motorRoad(city.roads[j]) || !roadConnected(city, i, j)) continue;
   const nd = d+routes.cost[j];
   if (nd < dist[j]) { dist[j] = nd; heap.push(nd, j); }
  }
 }
 routes.reach.set(from, dist);
 return dist;
}

// The first tile from which the rest of the assigned route is still driveable.
function firstConnectedTile(city: City, path: number[]) {
 for (let i = path.length-1; i >= 0; i--) {
  if (!motorRoad(city.roads[path[i]]) || (i+1 < path.length && !roadConnected(city, path[i], path[i+1]))) return i+1;
 }
 return 0;
}

function portPath(ports: ReturnType<typeof freightPortRoutes>, to: number) {
 let paths = PORT_PATHS.get(ports);
 if (!paths) { paths = new Map(); PORT_PATHS.set(ports, paths); }
 let path = paths.get(to);
 if (!path) {
  path = [to];
  for (let p = ports.parent[to]; p >= 0; p = ports.parent[p]) path.push(p);
  path.reverse();
  paths.set(to, path);
 }
 return path;
}

// Spend a driving budget along a path; a jammed tile costs its slowdown more. A broken road stops the truck.
function drive(city: City, path: number[], from: number, budget: number, slow?: ReadonlyMap<number, number>) {
 let pos = from;
 while (pos < path.length-1 && budget > EPSILON) {
  const i = Math.floor(pos), next = path[i+1];
  if (!motorRoad(city.roads[next]) || !roadConnected(city, path[i], next)) return { pos, left: 0 };
  const cost = roadSpec(city.roads[next]).time*(slow?.get(next) ?? 1), toNext = (i+1-pos)*cost;
  if (budget < toNext) return { pos: pos+budget/cost, left: 0 };
  pos = i+1;
  budget -= toNext;
 }
 return { pos, left: budget };
}
const tilesPerDay = (truck: Pick<RawTruck, 'leg'>) => truck.leg === 'buy' ? TRAVEL_PER_DAY : FLEET.tilesPerDay;
// The renderer uses the same distance budget as the authoritative day step. Short routes can take part of a day.
export function rawTruckPosition(city: City, truck: RawTruck, days = 1, slow?: ReadonlyMap<number, number>) {
 return drive(city, truck.path, truck.position, tilesPerDay(truck)*days, slow).pos;
}

function addCargo(stock: Map<number, Materials>, factory: number, cargo: Materials) {
 const materials = stock.get(factory) ?? {};
 for (const { id } of CHAINS) if (cargo[id]) materials[id] = (materials[id] ?? 0)+cargo[id]!;
 stock.set(factory, materials);
}

export function rawInTransit(trucks: readonly RawTruck[]): ExtraRaw {
 const waiting = new Map<number, Materials>();
 for (const truck of trucks) addCargo(waiting, truck.factory, truck.cargo);
 return waiting;
}

export function receiveRaw(city: City, freight: RawFreightState, access: Int32Array, comp: Int32Array, advance: boolean) {
 const stock = new Map<number, Materials>(), trucks: RawTruck[] = [], flow = new Float32Array(comp.length);
 const routeStarts = new Map<number[], number>(), slow = new Map(freight.slow), out = new Map<number, number>();
 for (const s of freight.stock) {
  const kind = city.buildings.get(s.factory)?.kind;
  if (kind === 'factory' || kind === 'lab') stock.set(s.factory, { ...s.materials });
 }
 let truckCount = 0;
 const carry = (truck: RawTruck, from: number, to: number) => {
  const count = cargoTotal(truck.cargo)/TRUCK.load;
  for (let j = Math.floor(from); j <= Math.floor(to); j++) {
   const travel = j === truck.path.length-1 ? 1 : Math.min(to, j+1)-Math.max(from, j);
   flow[truck.path[j]] += travel*count*TRUCK.pce*TRUCK.peak;
  }
  truckCount += count;
 };
 for (const prior of freight.trucks) {
  const factory = city.buildings.get(prior.factory);
  if (!factory || !isProcessor(factory)) continue;
  const home = buildingAccess(city, factory, access), i = Math.floor(prior.position), from = prior.path[i];
  if (home < 0 || comp[home] !== comp[from]) continue;
  // A truck cut off from its pickup has nothing to bring home.
  if (prior.leg === 'fetch' && comp[prior.path.at(-1)!] !== comp[from]) continue;
  let truck = prior;
  const target = truck.leg === 'fetch' ? truck.path.at(-1)! : home;
  let start = routeStarts.get(truck.path);
  if (start === undefined) {
   start = firstConnectedTile(city, truck.path);
   routeStarts.set(truck.path, start);
  }
  if (truck.path.at(-1) !== target || i < start) {
   const path = route(city, comp, from, target);
   if (path) truck = { ...truck, path, position: 0 };
   else continue;
  }
  const parked = truck;
  let moved = drive(city, truck.path, truck.position, tilesPerDay(truck), slow);
  if (truck.leg === 'fetch' && moved.pos >= truck.path.length-1) {
   const path = route(city, comp, truck.path.at(-1)!, home)!;
   truck = { ...truck, leg: 'haul', path, position: 0 };
   moved = drive(city, path, 0, moved.left, slow);
  }
  if (truck.leg !== 'fetch') carry(truck, truck.position, moved.pos);
  const arrived = truck.leg !== 'fetch' && moved.pos >= truck.path.length-1;
  // A preview counts a truck home once today's drive would bring it home, as the day step does.
  if (!arrived && truck.leg !== 'buy') out.set(truck.factory, (out.get(truck.factory) ?? 0)+1);
  if (advance && arrived) addCargo(stock, truck.factory, truck.cargo);
  else trucks.push(advance ? { ...truck, position: moved.pos } : parked);
 }
 const idle = new Map<number, number>(), days = new Map<number, number>(), sites: number[] = [];
 for (const b of city.buildings.values()) {
  if (b.kind !== 'farm' && b.kind !== 'forest' && b.kind !== 'recycler') continue;
  const road = buildingAccess(city, b, access);
  if (road >= 0) sites.push(road);
 }
 for (const b of city.buildings.values()) {
  if (!isProcessor(b)) continue;
  const free = fleetSize(b)-(out.get(b.id) ?? 0), road = buildingAccess(city, b, access);
  if (free <= 0 || road < 0) continue;
  idle.set(b.id, free);
  const reach = reachFrom(city, comp, road);
  let time = Infinity;
  for (const site of sites) time = Math.min(time, reach[site]);
  if (time < Infinity) days.set(b.id, Math.max(1, Math.ceil(2*time/FLEET.tilesPerDay)));
 }
 const fleet: Fleet = { idle, load: FLEET.load, days };
 return { stock, trucks, flow, truckCount, fleet, slow };
}

type Site = { road: number; left: number };
type Order = { factory: number; road: number; amount: number };
function groupLocations(city: City, access: Int32Array, balance: ChainBalance) {
 const byGroup = balance.groups.map(() => ({ sites: [] as Site[], orders: [] as Order[] }));
 for (const [id, role] of balance.role) {
  const amount = balance.orders.get(id) ?? 0;
  if (!role.raw && !amount) continue;
  const road = buildingAccess(city, city.buildings.get(id)!, access);
  if (road < 0) continue;
  const g = byGroup[balance.group.get(id)!];
  if (role.raw) g.sites.push({ road, left: role.raw });
  if (amount) g.orders.push({ factory: id, road, amount });
 }
 return byGroup;
}

export function sendRaw(city: City, received: ReturnType<typeof receiveRaw>, firstId: number, bal: Chains<ChainBalance>, access: Int32Array, comp: Int32Array, ports: ReturnType<typeof freightPortRoutes>, traffic?: Float32Array): RawFreightState {
 const trucks = received.trucks;
 let nextId = firstId;
 const send = (truck: Omit<RawTruck, 'id' | 'position'>) => {
  if (cargoTotal(truck.cargo) > EPSILON) trucks.push({ ...truck, id: nextId++, position: 0 });
 };
 // Pickups pair with sites nearest first across the whole network, so one workshop does not take a closer one's farm.
 const wants = new Map<number, { road: number; want: Materials }>(), pairs: { factory: number; commodity: ChainId; site: Site; time: number }[] = [];
 for (const { id } of CHAINS) {
  const balance = bal[id];
  groupLocations(city, access, balance).forEach(({ sites, orders }, i) => {
   const g = balance.groups[i], fetched = Math.min(g.raw, g.hauled);
   const bought = g.rawOrder-fetched > EPSILON ? g.rawIn/(g.rawOrder-fetched) : 0;
   for (const order of orders) {
    const want = balance.pickup.get(order.factory) ?? 0;
    if (want > EPSILON) {
     const at = wants.get(order.factory) ?? { road: order.road, want: {} };
     at.want[id] = want;
     wants.set(order.factory, at);
     const reach = reachFrom(city, comp, order.road);
     for (const site of sites) if (reach[site.road] < Infinity) pairs.push({ factory: order.factory, commodity: id, site, time: reach[site.road] });
    }
    const buy = (order.amount-Math.min(order.amount, want))*bought;
    if (buy > 0 && ports.root[order.road] >= 0) send({ factory: order.factory, cargo: { [id]: buy }, path: portPath(ports, order.road), leg: 'buy' });
   }
  });
 }
 pairs.sort((a, b) => a.time-b.time || a.factory-b.factory || a.site.road-b.site.road);
 const loads = new Map<number, { road: number; commodity: ChainId; amount: number }[]>();
 for (const { factory, commodity, site } of pairs) {
  const want = wants.get(factory)!.want, take = Math.min(want[commodity] ?? 0, site.left);
  if (take <= EPSILON) continue;
  want[commodity]! -= take; site.left -= take;
  const list = loads.get(factory) ?? [];
  list.push({ road: site.road, commodity, amount: take });
  loads.set(factory, list);
 }
 // Each truck heads for the nearest of its pickups and fills up to a full load, mixing materials.
 for (const [factory, list] of loads) {
  const road = wants.get(factory)!.road;
  let idle = received.fleet.idle.get(factory) ?? 0, at = 0;
  while (idle-- > 0 && at < list.length) {
   const cargo: Materials = {}, to = list[at].road;
   let load = 0;
   while (at < list.length && load < FLEET.load-EPSILON) {
    const p = list[at], take = Math.min(p.amount, FLEET.load-load);
    cargo[p.commodity] = (cargo[p.commodity] ?? 0)+take; load += take; p.amount -= take;
    if (p.amount <= EPSILON) at++;
   }
   send({ factory, cargo, path: route(city, comp, road, to)!, leg: 'fetch' });
  }
 }
 const stock: RawFreightState['stock'] = [];
 for (const [factory, available] of received.stock) {
  const materials: Materials = {};
  for (const { id } of CHAINS) {
   const left = (available[id] ?? 0)-(bal[id].made.get(factory) ?? 0);
   if (left > EPSILON) materials[id] = left;
  }
  if (Object.keys(materials).length) stock.push({ factory, materials });
 }
 const slow: [number, number][] = [];
 if (traffic) for (let i = 0; i < traffic.length; i++) {
  const free = roadSpec(city.roads[i]).time, ratio = free > 0 ? traffic[i]/free : 1;
  if (motorRoad(city.roads[i]) && ratio >= SLOW_MIN) slow.push([i, Math.round(ratio*100)/100]);
 }
 return { nextId, trucks, stock, slow };
}

// Established starting cities have a day's stock in their factories, their fleets already out and gate trucks on each route.
export function seedRawFreight(city: City, routes: readonly RawTruck[]): RawFreightState {
 const freight = noRawFreight(), stock = new Map<number, Materials>();
 for (const truck of routes) {
  addCargo(stock, truck.factory, truck.cargo);
  let position = 0;
  for (;;) {
   freight.trucks.push({ ...truck, id: freight.nextId++, position });
   if (truck.leg !== 'buy') break;
   const end = rawTruckPosition(city, { ...truck, position });
   if (end === position || end >= truck.path.length-1) break;
   position = end;
  }
 }
 freight.stock = [...stock].map(([factory, materials]) => ({ factory, materials }));
 return freight;
}

export function sameStock(previous: ExtraRaw, next: ExtraRaw) {
 if (previous.size !== next.size) return false;
 for (const [id, a] of previous) {
  const b = next.get(id);
  if (!b || a.food !== b.food || a.daily !== b.daily || a.appl !== b.appl) return false;
 }
 return true;
}

export function sameIdle(previous: ReadonlyMap<number, number>, next: ReadonlyMap<number, number>) {
 if (previous.size !== next.size) return false;
 for (const [id, n] of previous) if (next.get(id) !== n) return false;
 return true;
}
