// Raw material becomes usable only after a simulation-owned truck reaches its receiving building. Workshops and tech parks own
// fleets (#369): a truck drives empty to the city's farms, forests and recycling sites, loads, and comes back before its next
// trip; the same trucks take the goods the processor made to the city's shops and gate and come back empty. Raw material
// bought from outside comes on trucks from the city gate, which belong to no fleet.
import { jobsOf, roadConnected, uses, type Building, type City } from './core';
import { buildingAccess, findPath, MinHeap } from './traffic';
import { motorRoad, roadSpec } from './roads';
import { TRUCK, type freightPortRoutes } from './freight';
import { type ChainBalance, type ChainId, type ExtraRaw, type Fleet, type Materials } from './goods';
import { CHAINS, type Chains } from './chains';

// Where a processor's materials are: its raw material (stock), the goods it made and has not sent out (goods), its goods on
// its network's shop shelves (shelf), and its goods that reached the city gate and are sold (gate).
export type Place = 'stock' | 'goods' | 'shelf' | 'gate';
// fetch: a fleet truck driving empty to its pickup; haul: a fleet truck bringing the load home; deliver: a fleet truck taking
// goods to its network's shops; export: a fleet truck taking goods to the gate; back: a fleet truck driving home empty; buy: a
// truck from outside.
export type Leg = 'fetch' | 'haul' | 'deliver' | 'export' | 'back' | 'buy';
// fleet: one of the processor's own trucks. loaded: it carries its cargo now (road flow counts it). to: where the cargo is
// bound; a loaded leg's cargo lands there when the leg reaches the end of its path. from: where a loaded leg took its cargo;
// a dropped trip puts it back there (raw material left at the farm or outside is simply lost). then: the leg that follows at
// the end of the path; without one, the trip ends at the processor.
export const LEGS: Record<Leg, { fleet: boolean; loaded: boolean; to?: Place; from?: Place; then?: Leg }> = {
 fetch: { fleet: true, loaded: false, to: 'stock', then: 'haul' },
 haul: { fleet: true, loaded: true, to: 'stock' },
 deliver: { fleet: true, loaded: true, from: 'goods', to: 'shelf', then: 'back' },
 export: { fleet: true, loaded: true, from: 'goods', to: 'gate', then: 'back' },
 back: { fleet: true, loaded: false },
 buy: { fleet: false, loaded: true, to: 'stock' },
};
// cargo: a fleet truck may carry several raw materials or goods at once, up to FLEET.load in all; empty on the way back.
export type RawTruck = { id: number; factory: number; cargo: Materials; path: number[]; position: number; leg: Leg };
export const cargoTotal = (cargo: Materials) => (cargo.food ?? 0)+(cargo.daily ?? 0)+(cargo.appl ?? 0);
// stock: raw material at each processor; goods: what it made and its trucks have not taken out yet; shelved: what its trucks
// brought to its network's shops and they have not sold yet. slow: [road tile, slowdown] from the last traffic analysis, so a
// jam slows the next day's trucks.
type Held = { factory: number; materials: Materials }[];
export type RawFreightState = { nextId: number; trucks: RawTruck[]; stock: Held; goods: Held; shelved: Held; slow: [number, number][] };
export const noRawFreight = (): RawFreightState => ({ nextId: 1, trucks: [], stock: [], goods: [], shelved: [], slow: [] });

// A 2×2 one-floor workshop (40 jobs, 4 trucks) fetches its raw material and delivers its goods from sites and shops about 12
// street tiles away; farther ones fall behind. A processor's store holds storeLoads full loads per truck; shops restock up to
// shelfDays of sales.
export const FLEET = { jobsPerTruck: 10, load: 250, tilesPerDay: 24, storeLoads: 2, shelfDays: 3 } as const;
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
const tilesPerDay = (truck: Pick<RawTruck, 'leg'>) => LEGS[truck.leg].fleet ? FLEET.tilesPerDay : TRAVEL_PER_DAY;
// The renderer uses the same distance budget as the authoritative day step. Short routes can take part of a day.
export function rawTruckPosition(city: City, truck: RawTruck, days = 1, slow?: ReadonlyMap<number, number>) {
 return drive(city, truck.path, truck.position, tilesPerDay(truck)*days, slow).pos;
}

function addCargo(stock: Map<number, Materials>, factory: number, cargo: Materials) {
 const materials = stock.get(factory) ?? {};
 for (const { id } of CHAINS) if (cargo[id]) materials[id] = (materials[id] ?? 0)+cargo[id]!;
 stock.set(factory, materials);
}

// Per processor, the cargo on the road bound for a place.
export function inTransit(trucks: readonly RawTruck[], to: Place): ExtraRaw {
 const bound = new Map<number, Materials>();
 for (const truck of trucks) if (LEGS[truck.leg].to === to) addCargo(bound, truck.factory, truck.cargo);
 return bound;
}
const held = (city: City, rows: Held) => {
 const out = new Map<number, Materials>();
 for (const s of rows) {
  const b = city.buildings.get(s.factory);
  if (b && isProcessor(b)) out.set(s.factory, { ...s.materials });
 }
 return out;
};

// Today's drive. A loaded leg that reaches the end of its path lands its cargo where it is bound: raw material at the processor,
// goods on its network's shop shelves or sold at the gate. A preview runs the same drive; the caller keeps it only on a day step.
export function receiveRaw(city: City, freight: RawFreightState, access: Int32Array, comp: Int32Array) {
 const at: Record<Place, Map<number, Materials>> = { stock: held(city, freight.stock), goods: held(city, freight.goods), shelf: held(city, freight.shelved), gate: new Map() };
 const trucks: RawTruck[] = [], flow = new Float32Array(comp.length);
 const routeStarts = new Map<number[], number>(), slow = new Map(freight.slow), out = new Map<number, number>();
 const land = (truck: RawTruck) => { const { loaded, to } = LEGS[truck.leg]; if (loaded && to) addCargo(at[to], truck.factory, truck.cargo); };
 const drop = (truck: RawTruck) => { const { from } = LEGS[truck.leg]; if (from) addCargo(at[from], truck.factory, truck.cargo); };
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
  // A truck cut off from its pickup has nothing to bring home; one cut off from its shop or gate comes home with the trip
  // dropped and its goods go back into the store.
  if (home < 0 || comp[home] !== comp[from] || LEGS[prior.leg].then && comp[prior.path.at(-1)!] !== comp[from]) {
   drop(prior);
   continue;
  }
  let truck = prior;
  const target = LEGS[truck.leg].then ? truck.path.at(-1)! : home;
  let start = routeStarts.get(truck.path);
  if (start === undefined) {
   start = firstConnectedTile(city, truck.path);
   routeStarts.set(truck.path, start);
  }
  if (truck.path.at(-1) !== target || i < start) {
   const path = route(city, comp, from, target);
   if (!path) {
    drop(prior);
    continue;
   }
   truck = { ...truck, path, position: 0 };
  }
  let moved = drive(city, truck.path, truck.position, tilesPerDay(truck), slow);
  if (LEGS[truck.leg].loaded) carry(truck, truck.position, moved.pos);
  const then = LEGS[truck.leg].then;
  if (then && moved.pos >= truck.path.length-1) {
   land(truck);
   const path = route(city, comp, truck.path.at(-1)!, home)!;
   truck = { ...truck, leg: then, cargo: LEGS[then].loaded ? truck.cargo : {}, path, position: 0 };
   moved = drive(city, path, 0, moved.left, slow);
   if (LEGS[then].loaded) carry(truck, 0, moved.pos);
  }
  if (!LEGS[truck.leg].then && moved.pos >= truck.path.length-1) land(truck);
  else {
   if (LEGS[truck.leg].fleet) out.set(truck.factory, (out.get(truck.factory) ?? 0)+1);
   trucks.push({ ...truck, position: moved.pos });
  }
 }
 const idle = new Map<number, number>(), days = new Map<number, number>(), toShops = new Map<number, number>(), store = new Map<number, number>();
 const sites: number[] = [], shops: { road: number; retail: number }[] = [];
 for (const b of city.buildings.values()) {
  const raw = b.kind === 'farm' || b.kind === 'forest' || b.kind === 'recycler', retail = uses(b).c;
  const road = raw || retail ? buildingAccess(city, b, access) : -1;
  if (road < 0) continue;
  if (raw) sites.push(road);
  else shops.push({ road, retail });
 }
 for (const b of city.buildings.values()) {
  if (!isProcessor(b)) continue;
  const trucks = fleetSize(b), free = trucks-(out.get(b.id) ?? 0), road = buildingAccess(city, b, access);
  store.set(b.id, trucks*FLEET.storeLoads*FLEET.load);
  if (road < 0) continue;
  const reach = reachFrom(city, comp, road);
  // A delivery reaches its network's shops this many days after it leaves (the shops' mean distance, weighted by their size).
  let far = 0, size = 0;
  for (const shop of shops) if (reach[shop.road] < Infinity) { far += shop.retail*reach[shop.road]; size += shop.retail; }
  if (size) toShops.set(b.id, Math.max(1, Math.ceil(far/size/FLEET.tilesPerDay)));
  if (free <= 0) continue;
  idle.set(b.id, free);
  let time = Infinity;
  for (const site of sites) time = Math.min(time, reach[site]);
  if (time < Infinity) days.set(b.id, Math.max(1, Math.ceil(2*time/FLEET.tilesPerDay)));
 }
 const fleet: Fleet = {
  idle, load: FLEET.load, days, toShops, goods: at.goods, store, shelved: at.shelf, coming: inTransit(trucks, 'shelf'), exported: at.gate,
  shelfDays: FLEET.shelfDays,
 };
 return { stock: at.stock, trucks, flow, truckCount, fleet, slow };
}

type End = { road: number; left: number };
type Order = { factory: number; road: number; amount: number };
function groupLocations(city: City, access: Int32Array, balance: ChainBalance) {
 const byGroup = balance.groups.map(() => ({ sites: [] as End[], orders: [] as Order[] }));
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
type Stop = { road: number; commodity: ChainId; amount: number };
type Pair = { factory: number; commodity: ChainId; end: End; time: number };
// Factories pair with farms or shops nearest first across the whole network, so one factory does not take a closer one's.
// wants: what each factory still has to fetch or deliver.
function nearestFirst(pairs: Pair[], wants: Map<number, Materials>) {
 pairs.sort((a, b) => a.time-b.time || a.factory-b.factory || a.end.road-b.end.road);
 const stops = new Map<number, Stop[]>();
 for (const { factory, commodity, end } of pairs) {
  const want = wants.get(factory)!, take = Math.min(want[commodity] ?? 0, end.left);
  if (take <= EPSILON) continue;
  want[commodity]! -= take; end.left -= take;
  const list = stops.get(factory) ?? [];
  list.push({ road: end.road, commodity, amount: take });
  stops.set(factory, list);
 }
 return stops;
}
// Trucks fill one at a time from stops nearest first, each up to a full load, mixing commodities.
function loadTrucks(stops: Stop[], trucks: number) {
 const loads: { cargo: Materials; first: number; last: number }[] = [];
 for (let at = 0; trucks-- > 0 && at < stops.length;) {
  const cargo: Materials = {}, first = stops[at].road;
  let load = 0, last = first;
  while (at < stops.length && load < FLEET.load-EPSILON) {
   const p = stops[at], take = Math.min(p.amount, FLEET.load-load);
   cargo[p.commodity] = (cargo[p.commodity] ?? 0)+take; load += take; p.amount -= take; last = p.road;
   if (p.amount <= EPSILON) at++;
  }
  if (load > EPSILON) loads.push({ cargo, first, last });
 }
 return loads;
}
const listOf = <K, V>(map: Map<K, V[]>, key: K) => { let list = map.get(key); if (!list) map.set(key, list = []); return list; };

// Per processor, the work its trucks left undone today: raw material it lacked while its network left local raw material at
// the sites, and goods its network would have taken that stayed with it because its trucks were out.
export function truckShortfall(bal: Chains<ChainBalance>) {
 const raw = new Map<number, number>(), goods = new Map<number, number>();
 for (const { id: chain } of CHAINS) {
  const b = bal[chain];
  for (const id of b.made.keys()) {
   const g = b.groups[b.group.get(id)!], proc = b.role.get(id)?.proc ?? 0, ready = (b.share.get(id) ?? 1)*proc;
   if (ready < proc-1e-6 && g.raw-Math.min(g.raw, g.hauled) > 1) raw.set(id, (raw.get(id) ?? 0)+proc-ready);
  }
  for (const [id, left] of b.noTruck) if (left > 1) goods.set(id, (goods.get(id) ?? 0)+left);
 }
 return { raw, goods };
}

export function sendRaw(city: City, received: ReturnType<typeof receiveRaw>, firstId: number, bal: Chains<ChainBalance>, access: Int32Array, comp: Int32Array, ports: ReturnType<typeof freightPortRoutes>, traffic?: Float32Array): RawFreightState {
 const trucks = received.trucks, idle = new Map(received.fleet.idle), roads = new Map<number, number>();
 let nextId = firstId;
 const send = (truck: Omit<RawTruck, 'id' | 'position'>) => {
  if (cargoTotal(truck.cargo) > EPSILON) trucks.push({ ...truck, id: nextId++, position: 0 });
 };
 const roadOf = (id: number) => {
  let road = roads.get(id);
  if (road === undefined) roads.set(id, road = buildingAccess(city, city.buildings.get(id)!, access));
  return road;
 };
 // A pickup truck heads for the nearest site of its load; a delivery truck drives to the farthest stop of its load.
 const dispatch = (factory: number, stops: Stop[], leg: 'fetch' | 'deliver' | 'export') => {
  const home = roadOf(factory), loads = loadTrucks(stops, idle.get(factory) ?? 0);
  for (const { cargo, first, last } of loads) send({ factory, cargo, path: route(city, comp, home, leg === 'fetch' ? first : last)!, leg });
  idle.set(factory, (idle.get(factory) ?? 0)-loads.length);
 };
 // Pickups go first. They pair with sites nearest first across the whole network, so one workshop does not take a closer
 // one's farm.
 const wants = new Map<number, Materials>(), pairs: Pair[] = [];
 for (const { id } of CHAINS) {
  const balance = bal[id];
  groupLocations(city, access, balance).forEach(({ sites, orders }, i) => {
   const g = balance.groups[i], fetched = Math.min(g.raw, g.hauled);
   const bought = g.rawOrder-fetched > EPSILON ? g.rawIn/(g.rawOrder-fetched) : 0;
   for (const order of orders) {
    const want = balance.pickup.get(order.factory) ?? 0;
    if (want > EPSILON) {
     const at = wants.get(order.factory) ?? {};
     at[id] = want;
     wants.set(order.factory, at);
     const reach = reachFrom(city, comp, order.road);
     for (const end of sites) if (reach[end.road] < Infinity) pairs.push({ factory: order.factory, commodity: id, end, time: reach[end.road] });
    }
    const buy = (order.amount-Math.min(order.amount, want))*bought;
    if (buy > 0 && ports.root[order.road] >= 0) send({ factory: order.factory, cargo: { [id]: buy }, path: portPath(ports, order.road), leg: 'buy' });
   }
  });
 }
 for (const [factory, stops] of nearestFirst(pairs, wants)) dispatch(factory, stops, 'fetch');
 // Then deliveries, on the trucks the economy kept for them: goods to the network's shops, each taking its share by how much it
 // can sell, then exports in full loads to the nearest way out.
 const supply = new Map<number, Materials>(), shopPairs: Pair[] = [], exports = new Map<number, Stop[]>();
 for (const { id } of CHAINS) {
  const balance = bal[id], shops = balance.groups.map(() => [] as End[]), sent = balance.groups.map(() => 0);
  for (const [factory, { shops: toShops }] of balance.shipped) sent[balance.group.get(factory)!] += toShops;
  for (const [shop, role] of balance.role) {
   const gi = balance.group.get(shop)!, g = balance.groups[gi], road = role.retail > 0 && sent[gi] > EPSILON ? roadOf(shop) : -1;
   if (road >= 0) shops[gi].push({ road, left: sent[gi]*role.retail/g.retail });
  }
  for (const [factory, { shops: toShops, gate: toGate }] of balance.shipped) {
   const gi = balance.group.get(factory)!, road = roadOf(factory);
   if (road < 0) continue;
   if (toShops > EPSILON) {
    const want = supply.get(factory) ?? {}, reach = reachFrom(city, comp, road);
    want[id] = toShops;
    supply.set(factory, want);
    for (const end of shops[gi]) if (reach[end.road] < Infinity) shopPairs.push({ factory, commodity: id, end, time: reach[end.road] });
   }
   const port = ports.root[road];
   if (toGate > EPSILON && port >= 0) listOf(exports, factory).push({ road: port, commodity: id, amount: toGate });
  }
 }
 for (const [factory, stops] of nearestFirst(shopPairs, supply)) dispatch(factory, stops, 'deliver');
 for (const [factory, stops] of exports) dispatch(factory, stops, 'export');
 const stock: Held = [], goods: Held = [], made = new Map<number, Materials>();
 for (const [factory, available] of received.stock) {
  const materials: Materials = {};
  for (const { id } of CHAINS) {
   const left = (available[id] ?? 0)-(bal[id].made.get(factory) ?? 0);
   if (left > EPSILON) materials[id] = left;
  }
  if (Object.keys(materials).length) stock.push({ factory, materials });
 }
 // What a processor made and its trucks did not take out waits at the processor.
 for (const [factory, waiting] of received.fleet.goods) made.set(factory, { ...waiting });
 for (const { id } of CHAINS) {
  for (const [factory, amount] of bal[id].made) {
   const materials = made.get(factory) ?? {};
   materials[id] = (materials[id] ?? 0)+amount;
   made.set(factory, materials);
  }
  for (const [factory, { shops, gate }] of bal[id].shipped) {
   const materials = made.get(factory);
   if (materials) materials[id] = (materials[id] ?? 0)-shops-gate;
  }
 }
 for (const [factory, waiting] of made) {
  const materials: Materials = {};
  for (const { id } of CHAINS) if ((waiting[id] ?? 0) > EPSILON) materials[id] = waiting[id];
  if (Object.keys(materials).length) goods.push({ factory, materials });
 }
 const onShelves = new Map<number, Materials>();
 for (const { id } of CHAINS) for (const [factory, amount] of bal[id].shelved) addCargo(onShelves, factory, { [id]: amount });
 const shelved: Held = [...onShelves].map(([factory, materials]) => ({ factory, materials }));
 const slow: [number, number][] = [];
 if (traffic) for (let i = 0; i < traffic.length; i++) {
  const free = roadSpec(city.roads[i]).time, ratio = free > 0 ? traffic[i]/free : 1;
  if (motorRoad(city.roads[i]) && ratio >= SLOW_MIN) slow.push([i, Math.round(ratio*100)/100]);
 }
 return { nextId, trucks, stock, goods, shelved, slow };
}

// Established starting cities have a day's stock in their factories, shelfDays of what their shops sell of each factory's
// goods (steady: a balance without trucks), their fleets at home and gate trucks on each route.
export function seedRawFreight(city: City, routes: readonly RawTruck[], steady?: Chains<ChainBalance>): RawFreightState {
 const freight = noRawFreight(), stock = new Map<number, Materials>(), shelved = new Map<number, Materials>();
 if (steady) for (const { id } of CHAINS) for (const [factory, { shops }] of steady[id].shipped) {
  if (shops > EPSILON) addCargo(shelved, factory, { [id]: shops*FLEET.shelfDays });
 }
 for (const truck of routes) {
  if (LEGS[truck.leg].to !== 'stock') continue;
  addCargo(stock, truck.factory, truck.cargo);
  if (LEGS[truck.leg].fleet) continue;
  let position = 0;
  for (;;) {
   freight.trucks.push({ ...truck, id: freight.nextId++, position });
   const end = rawTruckPosition(city, { ...truck, position });
   if (end === position || end >= truck.path.length-1) break;
   position = end;
  }
 }
 freight.stock = [...stock].map(([factory, materials]) => ({ factory, materials }));
 freight.shelved = [...shelved].map(([factory, materials]) => ({ factory, materials }));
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

function sameCounts(previous: ReadonlyMap<number, number>, next: ReadonlyMap<number, number>) {
 if (previous.size !== next.size) return false;
 for (const [id, n] of previous) if (next.get(id) !== n) return false;
 return true;
}
// Every fleet input the balance reads, so a cached balance is reused only when all of them match.
export const sameFleet = (a: Fleet, b: Fleet) => sameCounts(a.idle, b.idle) && sameCounts(a.days, b.days) && sameCounts(a.toShops, b.toShops) && sameCounts(a.store, b.store) &&
 sameStock(a.goods, b.goods) && sameStock(a.shelved, b.shelved) && sameStock(a.coming, b.coming) && sameStock(a.exported, b.exported);
