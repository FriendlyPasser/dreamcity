// Raw material becomes usable only after a simulation-owned truck reaches its receiving building.
import { roadConnected, type City } from './core';
import { buildingAccess, findPath } from './traffic';
import { motorRoad, roadSpec } from './roads';
import { TRUCK, type freightPortRoutes } from './freight';
import type { ChainBalance, ChainId, ExtraRaw, Materials } from './goods';
import { CHAINS, type Chains } from './chains';

export type RawTruck = { id: number; factory: number; commodity: ChainId; amount: number; path: number[]; position: number };
export type RawFreightState = { nextId: number; trucks: RawTruck[]; stock: { factory: number; materials: Materials }[] };
export const noRawFreight = (): RawFreightState => ({ nextId: 1, trucks: [], stock: [] });

const TRAVEL_PER_DAY = 2; // Free-flow street tiles per simulated day.
const EPSILON = 1e-9;
type Routes = { paths: Map<number, number[] | null>; cost: Float32Array };
const ROUTES = new WeakMap<Int32Array, Routes>();
const PORT_PATHS = new WeakMap<ReturnType<typeof freightPortRoutes>, Map<number, number[]>>();
function route(city: City, comp: Int32Array, from: number, to: number) {
 if (from < 0 || to < 0 || comp[from] < 0 || comp[from] !== comp[to]) return null;
 if (from === to) return [from];
 let routes = ROUTES.get(comp);
 if (!routes) {
  routes = { paths: new Map(), cost: Float32Array.from(city.roads, v => roadSpec(v).time) };
  ROUTES.set(comp, routes);
 }
 const key = from*comp.length+to;
 if (!routes.paths.has(key)) routes.paths.set(key, findPath(city, routes.cost, from, to, motorRoad));
 return routes.paths.get(key) ?? null;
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

// The renderer uses the same distance budget as the authoritative day step. Short routes can take part of a day.
export function rawTruckPosition(city: City, truck: RawTruck, days = 1) {
 const { path } = truck;
 let pos = truck.position, budget = TRAVEL_PER_DAY*days;
 while (pos < path.length-1 && budget > EPSILON) {
  const i = Math.floor(pos), next = path[i+1];
  if (!motorRoad(city.roads[next]) || !roadConnected(city, path[i], next)) break;
  const cost = roadSpec(city.roads[next]).time, toNext = (i+1-pos)*cost;
  if (budget < toNext) return pos+budget/cost;
  pos = i+1;
  budget -= toNext;
 }
 return pos;
}

function addMaterial(stock: Map<number, Materials>, factory: number, commodity: ChainId, amount: number) {
 const materials = stock.get(factory) ?? {};
 materials[commodity] = (materials[commodity] ?? 0)+amount;
 stock.set(factory, materials);
}

export function rawInTransit(trucks: readonly RawTruck[]) {
 const waiting = new Map<number, Materials>();
 for (const truck of trucks) addMaterial(waiting, truck.factory, truck.commodity, truck.amount);
 return waiting;
}

export function receiveRaw(city: City, freight: RawFreightState, access: Int32Array, comp: Int32Array, advance: boolean) {
 const stock = new Map<number, Materials>(), trucks: RawTruck[] = [], flow = new Float32Array(comp.length);
 const routeStarts = new Map<number[], number>();
 for (const s of freight.stock) {
  const kind = city.buildings.get(s.factory)?.kind;
  if (kind === 'factory' || kind === 'lab') stock.set(s.factory, { ...s.materials });
 }
 let truckCount = 0;
 for (const truck of freight.trucks) {
  const factory = city.buildings.get(truck.factory);
  if (!factory || factory.kind !== (truck.commodity === 'appl' ? 'lab' : 'factory')) continue;
  const target = buildingAccess(city, factory, access), i = Math.floor(truck.position), from = truck.path[i];
  if (target < 0 || comp[target] !== comp[from]) continue;
  let start = routeStarts.get(truck.path);
  if (start === undefined) {
   start = firstConnectedTile(city, truck.path);
   routeStarts.set(truck.path, start);
  }
  if (truck.path.at(-1) !== target || i < start) {
   const path = route(city, comp, from, target);
   if (path) trucks.push({ ...truck, path, position: 0 });
   continue;
  }
  const end = rawTruckPosition(city, truck), count = truck.amount/TRUCK.load;
  for (let j = Math.floor(truck.position); j <= Math.floor(end); j++) {
   const travel = j === truck.path.length-1 ? 1 : Math.min(end, j+1)-Math.max(truck.position, j);
   flow[truck.path[j]] += travel*count*TRUCK.pce*TRUCK.peak;
  }
  truckCount += count;
  if (!advance) trucks.push(truck);
  else if (end < truck.path.length-1) trucks.push({ ...truck, position: end });
  else addMaterial(stock, truck.factory, truck.commodity, truck.amount);
 }
 return { stock, trucks, flow, truckCount };
}

type Location = { id: number; road: number; amount: number };
type Order = Location & { factory: number };
function groupLocations(city: City, access: Int32Array, balance: ChainBalance) {
 const byGroup = balance.groups.map(() => ({ sources: [] as Location[], orders: [] as Order[] }));
 for (const [id, role] of balance.role) {
  const amount = balance.orders.get(id) ?? 0;
  if (!role.raw && !amount) continue;
  const road = buildingAccess(city, city.buildings.get(id)!, access);
  if (road < 0) continue;
  const g = byGroup[balance.group.get(id)!];
  if (role.raw) g.sources.push({ id, road, amount: role.raw });
  if (amount) g.orders.push({ id, factory: id, road, amount });
 }
 return byGroup;
}

function allocateLocalRaw(sources: Location[], orders: Order[], local: number, raw: number, ordered: number, move: (from: Location, to: Order, amount: number) => void, after?: (order: Order) => void) {
 if (!local && !after) return;
 const used=local/(raw || 1), share=local/ordered;
 if (local) sources.sort((a,b)=>a.road-b.road);
 orders.sort((a,b)=>a.road-b.road);
 let at=0, left=(sources[0]?.amount ?? 0)*used;
 for (const order of orders) {
  let want=order.amount*share;
  while (want>EPSILON && at<sources.length) {
   const amount=Math.min(want,left);
   if (amount>EPSILON) move(sources[at],order,amount);
   left-=amount; want-=amount;
   if (left<=EPSILON) left=(sources[++at]?.amount ?? 0)*used;
  }
  after?.(order);
 }
}

export function localRawFlows(city: City, access: Int32Array, balance: ChainBalance, move: Parameters<typeof allocateLocalRaw>[5]) {
 groupLocations(city,access,balance).forEach(({sources,orders},i)=>{
  const g=balance.groups[i];
  allocateLocalRaw(sources,orders,Math.min(g.raw,g.rawOrder),g.raw,g.rawOrder,move);
 });
}

export function sendRaw(city: City, received: ReturnType<typeof receiveRaw>, firstId: number, bal: Chains<ChainBalance>, access: Int32Array, comp: Int32Array, ports: ReturnType<typeof freightPortRoutes>): RawFreightState {
 const trucks = received.trucks;
 let nextId = firstId;
 const send = (commodity: ChainId, factory: number, amount: number, path: number[] | null) => {
  if (path && amount > EPSILON) trucks.push({ id: nextId++, factory, commodity, amount, path, position: 0 });
 };
 for (const { id } of CHAINS) {
  const balance = bal[id];
  for (const h of balance.hauled?.recycled ?? []) send(id,h.factory,h.amount,route(city,comp,h.from,h.to));
  groupLocations(city, access, balance).forEach(({ sources, orders }, i) => {
   const g = balance.groups[i];
   if (!orders.length || !g.rawOrder) return;
   const local = g.rawPicked === undefined ? Math.min(g.raw, g.rawOrder) : 0;
   const bought = g.rawIn/((g.rawOrder-(g.rawPicked ?? 0)) || 1);
   allocateLocalRaw(sources,orders,local,g.raw,g.rawOrder,(source,order,amount)=>
    send(id,order.factory,amount,route(city,comp,source.road,order.road)),order=>{
    if (bought > 0 && ports.root[order.road] >= 0) send(id, order.factory, Math.max(0,order.amount-(balance.hauled?.picked.get(order.factory) ?? 0))*bought, portPath(ports, order.road));
   });
  });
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
 return { nextId, trucks, stock };
}

// Established starting cities have a day's stock in their factories and trucks already on each route.
export function seedRawFreight(city: City, routes: readonly RawTruck[]): RawFreightState {
 const freight = noRawFreight(), stock = new Map<number, Materials>();
 for (const truck of routes) {
  addMaterial(stock, truck.factory, truck.commodity, truck.amount);
  let position = 0;
  for (;;) {
   freight.trucks.push({ ...truck, id: freight.nextId++, position });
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
