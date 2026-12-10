import { roadConnected, uses, type Building, type City } from './core';
import { finishedFreightOrders, TRUCK, type freightPortRoutes } from './freight';
import type { ChainBalance, ChainId, ExtraRaw, Materials, NetFreight, RecycledHaul } from './goods';
import { localRawFlows } from './rawfreight';
import { motorRoad, roadSpec } from './roads';
import { buildingAccess, congestedCost, findPath } from './traffic';

export const WORKSHOP_FLEET = { jobsPerTruck: 20, depot: 6, load: 450, travelPerDay: 25, storageDays: 3 } as const;
const EPSILON = 1e-6;
export const FLEET_COMMODITIES = ['food','daily','appl'] as const;
export type FleetTrip = {
 id: number; owner: number; factory: number; target: number; cargo: 'raw' | 'goods' | 'export'; commodity: ChainId;
 amount: number; path: number[]; loads: { at: number; amount: number }[]; drop: number; position: number; unloaded: boolean;
 dropAt?: number; freeAt?: number;
};
export type FinishedStock = { factory: number; goods: Materials };
export type FinishedOrder = Omit<FleetOrder,'cargo'> & { cargo: 'goods' | 'export' };
export type WorkshopFleet = { nextId: number; trips: FleetTrip[]; stock: FinishedStock[]; backlog?: FinishedOrder[]; priorFlow?: [number,number][] };
export type FleetStatus = { total: number; away: number; short: boolean; road: number };
export type FleetDayRoute = { trip: FleetTrip; start: number; drop: number; end: number; position: number };
export const noWorkshopFleet = (): WorkshopFleet => ({nextId:1,trips:[],stock:[]});
export const isFleetFactory = (b: Pick<Building,'kind'>) => b.kind==='factory' || b.kind==='lab';

export function fleetSize(b: Building, staffed = b.occ ?? 1) {
 if (b.kind==='depot') return WORKSHOP_FLEET.depot;
 return isFleetFactory(b) && staffed > 0
  ? Math.max(1,Math.floor(Math.ceil(uses(b).i/WORKSHOP_FLEET.jobsPerTruck)*Math.min(1,staffed)+EPSILON))
  : 0;
}
export const finishedCapacity = (b: Building) => uses(b).i*(b.kind==='lab' ? 2 : 10)*WORKSHOP_FLEET.storageDays;
export const cargoAt = (trip: FleetTrip, position = trip.position) => trip.unloaded ? 0 : position >= trip.drop ? (trip.cargo==='export' && trip.position===trip.drop ? trip.amount : 0) :
 trip.loads.reduce((amount,load)=>load.at<=position?amount+load.amount:amount,0);
export const fleetReturning = (trip: FleetTrip, position: number) => position >= (trip.cargo==='raw' ? trip.loads.at(-1)!.at : trip.drop);

type Travel = { flow?: Float32Array; lanes?: ReadonlySet<number> };
type Network = {
 city: City; access: Int32Array; comp: Int32Array; frontages: Map<number,number>;
 ports: ReturnType<typeof freightPortRoutes>; nets: ReadonlyMap<number,NetFreight>; travel?: Travel;
};
export function fleetTravelCost(city: City, tile: number, travel?: Travel) {
 return travel?.flow?.[tile] ? congestedCost(travel.flow[tile],city.roads[tile],travel.lanes?.has(tile)) : roadSpec(city.roads[tile]).time;
}
function travelLeg(city: City, path: number[], from: number, to: number, budget: number, travel?: Travel) {
 let position = from;
 while (position < to && budget > EPSILON) {
  const index = Math.floor(position), tile = path[index+1], cost = fleetTravelCost(city,tile,travel);
  if (!motorRoad(city.roads[tile]) || !roadConnected(city,path[index],tile)) break;
  const time = (index+1-position)*cost;
  if (budget < time) return {position:position+budget/cost,budget:0};
  position = index+1; budget -= time;
 }
 return {position,budget};
}
export function fleetEndOfDay(city: City, trip: FleetTrip, travel?: Travel, days = 1) {
 const end=trip.cargo==='export' && !trip.unloaded && trip.position===trip.drop ? trip.drop : trip.path.length-1;
 return travelLeg(city,trip.path,trip.position,end,WORKSHOP_FLEET.travelPerDay*days,travel).position;
}

function timedTrip(city: City, trip: FleetTrip, start: number, travel?: Travel) {
 let cost=0, dropAt=start;
 for (let i=Math.floor(trip.position)+1;i<trip.path.length;i++) {
  cost+=Math.min(1,i-trip.position)*fleetTravelCost(city,trip.path[i],travel);
  if (i===trip.drop) dropAt=start+cost/WORKSHOP_FLEET.travelPerDay;
 }
 return {...trip,dropAt,freeAt:start+cost/WORKSHOP_FLEET.travelPerDay};
}

function addCargo(stock: Map<number,Materials>, id: number, commodity: ChainId, amount: number) {
 if (!(amount > EPSILON)) return;
 const items = stock.get(id) ?? {};
 items[commodity] = (items[commodity] ?? 0)+amount;
 stock.set(id,items);
}
const ROUTES = new WeakMap<Int32Array,{cost: Float32Array; paths: Map<number,number[] | null>}>();
function fleetRoute({city,comp}: Network,a:number,b:number) {
 if (comp[a]<0 || comp[a]!==comp[b]) return null;
 if (a===b) return [a];
 let network=ROUTES.get(comp);
 if (!network) {
  network={cost:Float32Array.from(city.roads,v=>roadSpec(v).time),paths:new Map()};
  ROUTES.set(comp,network);
 }
 const {paths,cost}=network,key=a*comp.length+b;
 if (paths.has(key)) return paths.get(key)!;
 const path=findPath(city,cost,a,b,motorRoad);
 paths.set(key,path);
 return path;
}
function appendRoute(net: Network,path:number[],tile:number) {
 const leg=fleetRoute(net,path.at(-1)!,tile); if (!leg) return false;
 for (let i=1;i<leg.length;i++) path.push(leg[i]);
 return true;
}
function reroute(net: Network,t:FleetTrip) {
 const position=Math.floor(t.position), path=t.path.slice(0,position+1);
 const loads=t.loads.filter(l=>l.at<=position);
 if (!t.unloaded) for (const l of t.loads) if (l.at>position) {
  if (!appendRoute(net,path,t.path[l.at])) return;
  loads.push({...l,at:path.length-1});
 }
 if (!t.unloaded && !appendRoute(net,path,t.path[t.drop])) return;
 const drop=t.unloaded ? t.drop : path.length-1;
 if (!appendRoute(net,path,t.path.at(-1)!)) return;
 return {...t,path,position,drop,loads,dropAt:undefined,freeAt:undefined};
}
export function receiveFleet(net: Network, state: WorkshopFleet, advance: boolean, dayStart?: number, flow: Float32Array = new Float32Array(net.comp.length)) {
 const {city,comp,nets,travel} = net, trips: FleetTrip[] = [];
 const stock = new Map(state.stock.filter(s=>city.buildings.has(s.factory)).map(s=>[s.factory,{...s.goods}]));
 const raw = new Map<number,Materials>(), local = new Map<number,Materials>(), exports = new Map<number,Materials>();
 const shipped = new Map<number,Materials>(), exported = new Map<number,number>();
 const returned = new Map<number,number[]>();
 const dailyRoutes: FleetDayRoute[]=[];
 let truckCount = 0;
 function run(t: FleetTrip, start = dayStart, flowTarget: Float32Array = flow, freight=nets): { pending?: FleetTrip; ready?: number } {
  const clock = start!==undefined && dayStart!==undefined ? t.freeAt!==undefined && t.dropAt!==undefined ? t : timedTrip(city,t,start,travel) : undefined;
  const dayEnd = dayStart===undefined ? undefined : dayStart+1;
  const end = t.path.length-1;
  let position = t.position, amount = t.amount, unloaded = t.unloaded, budget: number = WORKSHOP_FLEET.travelPerDay;
  const interpolate = (to: number, fromTime: number, toTime: number) =>
   toTime<=dayEnd! ? to : position+(to-position)*(dayEnd!-fromTime)/(toTime-fromTime);
  let waiting=false;
  if (!unloaded) {
   if (clock) position=interpolate(t.drop,start!,clock.dropAt!);
   else ({position,budget} = travelLeg(city,t.path,position,t.drop,budget,travel));
   if (position === t.drop && advance && (!clock || clock.dropAt!<dayEnd!)) {
    if (t.cargo==='raw') addCargo(raw,t.factory,t.commodity,amount);
    else if (t.cargo==='goods') {
     if (city.buildings.has(t.target)) { addCargo(local,t.target,t.commodity,amount); addCargo(shipped,t.factory,t.commodity,amount); }
     else addCargo(stock,t.factory,t.commodity,amount);
    } else {
     const component = comp[t.path[t.drop]], used = exported.get(component) ?? 0;
     const sold = Math.min(amount,Math.max(0,(freight.get(component)?.cap ?? 0)-used));
     if (sold) { exported.set(component,used+sold); addCargo(exports,t.factory,t.commodity,sold); }
     if (!freight.has(component)) { addCargo(stock,t.factory,t.commodity,amount); amount = 0; }
     else amount -= sold;
    }
    unloaded = t.cargo!=='export' || amount <= EPSILON;
    waiting=!unloaded;
   }
  }
  if (unloaded) position = clock
   ? interpolate(end,t.unloaded ? start! : Math.max(start!,clock.dropAt!),clock.freeAt!)
   : travelLeg(city,t.path,position,end,budget,travel).position;
  for (let i=Math.floor(t.position); i<Math.ceil(position); i++) {
   const units = cargoAt(t,i);
   if (!units) continue;
   const distance = Math.min(i+1,position)-Math.max(i,t.position);
   flowTarget[t.path[i+1]] += distance*units/TRUCK.load*TRUCK.pce*TRUCK.peak;
  }
  if (position > t.position) truckCount += t.amount/TRUCK.load;
  if (clock && advance)
   dailyRoutes.push({trip:clock,start:start!-dayStart!,drop:Math.max(start!,clock.dropAt!)-dayStart!,end:unloaded ? Math.min(dayEnd!,clock.freeAt!)-dayStart! : 1,position});
  if (!advance) return {pending:t};
  if (!unloaded || position < end) return {pending:{...(clock ?? t),position,amount:unloaded?t.amount:amount,unloaded,
   ...(waiting && clock && {dropAt:dayEnd!,freeAt:dayEnd!+clock.freeAt!-clock.dropAt!})}};
  return {ready:clock?.freeAt};
 }
 for (let t of state.trips) {
  const owner = city.buildings.get(t.owner), factory = city.buildings.get(t.factory);
  if (!owner || !factory || !isFleetFactory(factory) || !isFleetFactory(owner) && owner.kind!=='depot') continue;
  let valid=true;
  for (let i=Math.floor(t.position);i<t.path.length;i++) if (!motorRoad(city.roads[t.path[i]]) || i+1<t.path.length && !roadConnected(city,t.path[i],t.path[i+1])) {
   valid=false; break;
  }
  if (!valid) {
   const detour=reroute(net,t);
   if (!detour) {
    if (advance && !t.unloaded && t.cargo!=='raw') addCargo(stock,t.factory,t.commodity,t.amount);
    continue;
   }
   t=detour;
  }
  const {pending,ready}=run(t);
  if (pending) trips.push(pending);
  else if (ready!==undefined) {
   const times=returned.get(t.owner) ?? [];
   times.push(ready); returned.set(t.owner,times);
  }
 }
 return { stock, raw, local, exports, shipped, flow, get truckCount() { return truckCount; }, trips, exported, returned, run, dayStart, dailyRoutes };
}

export type FleetOrder = { factory: number; target: number; commodity: ChainId; amount: number; cargo: FleetTrip['cargo'] };
type Request = FleetOrder & { road: number; urgent: boolean };
const orderKey = (o: FleetOrder) => `${o.cargo}:${o.commodity}:${o.factory}:${o.target}`;

export function fleetOrders(net: Network, balances: readonly ChainBalance[]): FleetOrder[] {
 const orders = new Map<string,FleetOrder>();
 const add = (order: FleetOrder) => {
  const key=orderKey(order), prior=orders.get(key);
  if (prior) prior.amount+=order.amount;
  else orders.set(key,order);
 };
 for (const [ci,commodity] of FLEET_COMMODITIES.entries()) {
  const balance=balances[ci];
  localRawFlows(net.city,net.access,balance,(source,order,amount)=>
   add({factory:order.factory,target:source.id,commodity,amount,cargo:'raw'}));
  for (const {factory,target,amount,cargo} of finishedFreightOrders(net.city,net.access,net.ports,balance))
   add({factory,target,commodity,amount,cargo});
 }
 return [...orders.values()];
}

export function planFleet(net: Network, state: WorkshopFleet, received: ReturnType<typeof receiveFleet>, balances: readonly ChainBalance[], staffing?: ReadonlyMap<number,number>, rawStock: ExtraRaw = received.raw, flow?: Float32Array, slots?: (building: Building, staffed?: number) => number) {
 const {city,comp,access,frontages,ports,nets} = net, {dayStart}=received, clock=dayStart!==undefined;
 const statuses = new Map<number,FleetStatus>(), depots = new Map<number,number[]>();
 const trucks = new Map<number,number[]>();
 for (const b of city.buildings.values()) {
  if (!isFleetFactory(b) && b.kind!=='depot') continue;
  const road = b.kind==='depot' ? frontages.get(b.id) ?? -1 : buildingAccess(city,b,access);
  const total=(slots ?? fleetSize)(b,staffing?.get(b.id));
  statuses.set(b.id,{total,away:0,short:false,road});
  if (road >= 0 && b.kind==='depot') {
   const c = comp[road], group = depots.get(c) ?? [];
   group.push(b.id); depots.set(c,group);
  }
 }
 const trips = received.trips.slice(), stock = new Map([...received.stock].map(([id,v])=>[id,{...v}]));
 for (const t of trips) { const owner=statuses.get(t.owner); if (owner) owner.away++; }
 function availability(id: number) {
  let times=trucks.get(id);
  if (!times) {
   const owner=statuses.get(id)!, count=Math.max(0,owner.total-owner.away);
   const returned=(received.returned.get(id) ?? []).sort((a,b)=>a-b);
   times=Array.from({length:count},(_,i)=>i<count-returned.length ? dayStart! : Math.max(dayStart!,returned[i-(count-returned.length)]));
   trucks.set(id,times);
  }
  return times;
 }
 const canDispatch = (id:number) => clock ? (availability(id)[0] ?? Infinity)<dayStart+1 : statuses.get(id)!.away<statuses.get(id)!.total;
 const picked = balances.map(()=>new Map<number,number>()), supplied = balances.map(()=>new Map<number,number>());
 const recycled = balances.map((): RecycledHaul[] => []), made = balances.map(()=>new Map<number,number>());
 const requests = new Map<number,Request[]>(), byPair = new Map<string,Request>();
 const routes = new Map<number,Map<number,{path: number[]; pickup: number; drop: number; dropTime: number; returnTime: number} | null>>();
 const arrivingRaw = new Map<number,Materials>(), reservedOut = new Map(received.exported);
 if (clock) for (const t of trips) if (t.cargo==='export' && !t.unloaded) {
  const c=comp[t.path[t.drop]];
  reservedOut.set(c,(reservedOut.get(c) ?? 0)+t.amount);
 }
 let nextId = state.nextId;
 const distance = (a: number,b: number) => Math.abs(a%city.size-b%city.size)+Math.abs(Math.floor(a/city.size)-Math.floor(b/city.size));
 for (const order of [...state.backlog ?? [], ...fleetOrders(net,balances)]) {
  const factory=statuses.get(order.factory)?.road ?? -1;
  if (factory<0) continue;
  const destination=city.buildings.get(order.target);
  const road=order.cargo==='export' ? ports.root[factory] : destination ? buildingAccess(city,destination,access) : -1;
  if (road<0 || comp[road]!==comp[factory]) continue;
  const ci=FLEET_COMMODITIES.indexOf(order.commodity);
  if (order.cargo==='raw' && destination?.kind==='recycler') {
   recycled[ci].push({from:road,to:factory,factory:order.factory,amount:order.amount});
   picked[ci].set(order.factory,(picked[ci].get(order.factory) ?? 0)+order.amount);
   supplied[ci].set(order.target,(supplied[ci].get(order.target) ?? 0)+order.amount);
   continue;
  }
  const key=orderKey(order), prior=byPair.get(key);
  if (prior) { prior.amount+=order.amount; continue; }
  const req={...order,road,urgent:order.cargo==='raw' &&
   (rawStock.get(order.factory)?.[order.commodity] ?? 0)<(balances[ci].role.get(order.factory)?.proc ?? 0)};
  const list=requests.get(order.factory) ?? [];
  list.push(req); requests.set(order.factory,list); byPair.set(key,req);
 }
 for (const [ci,commodity] of FLEET_COMMODITIES.entries()) for (const [factory,amount] of balances[ci].made) {
  const building=city.buildings.get(factory)!;
  const used=Object.values(stock.get(factory) ?? {}).reduce((sum,v)=>sum+v,0);
  const production=Math.min(amount,Math.max(0,finishedCapacity(building)-used));
  made[ci].set(factory,production);
  addCargo(stock,factory,commodity,production);
 }
 function quote(req: Request, ownerId: number) {
  const {factory,commodity,cargo,road,target}=req, factoryRoad=statuses.get(factory)!.road;
  const component=comp[factoryRoad];
  const available=cargo==='raw' ? req.amount : stock.get(factory)?.[commodity] ?? 0;
  const edge=cargo==='export' ? (nets.get(component)?.cap ?? 0)-(reservedOut.get(component) ?? 0) : Infinity;
  const amount=Math.min(req.amount,available,edge,WORKSHOP_FLEET.load);
  if (amount<=EPSILON) return;
  const from=cargo==='raw' ? road : factoryRoad, to=cargo==='raw' ? factoryRoad : road;
  let ownerRoutes=routes.get(ownerId);
  if (!ownerRoutes) routes.set(ownerId,ownerRoutes=new Map());
  const key=from*comp.length+to;
  let route=ownerRoutes.get(key);
  if (route===undefined) {
   const origin=statuses.get(ownerId)!.road, path=[origin];
   if (!appendRoute(net,path,from)) {ownerRoutes.set(key,null);return;}
   const pickup=path.length-1;
   if (!appendRoute(net,path,to)) {ownerRoutes.set(key,null);return;}
   const drop=path.length-1;
   if (!appendRoute(net,path,origin)) {ownerRoutes.set(key,null);return;}
   let cost=0, dropTime=0;
   if (clock) for (let i=1;i<path.length;i++) {
    cost+=fleetTravelCost(city,path[i],net.travel);
    if (i===drop) dropTime=cost/WORKSHOP_FLEET.travelPerDay;
   }
   route={path,pickup,drop,dropTime,returnTime:cost/WORKSHOP_FLEET.travelPerDay};
   ownerRoutes.set(key,route);
  }
  if (!route) return;
  return {req,component,route,amount};
 }
 function dispatch(owner: number,{req,component,route,amount}: NonNullable<ReturnType<typeof quote>>) {
  const {factory,commodity,cargo,target}=req, ci=FLEET_COMMODITIES.indexOf(commodity);
  const t: FleetTrip={id:nextId,owner,factory,target:cargo==='raw' ? factory : target,cargo,commodity,amount,
   path:route.path,loads:[{at:route.pickup,amount}],drop:route.drop,position:0,unloaded:false};
  if (cargo==='raw') {
   picked[ci].set(factory,(picked[ci].get(factory) ?? 0)+amount);
   supplied[ci].set(req.target,(supplied[ci].get(req.target) ?? 0)+amount);
  } else {
   if (cargo==='export') reservedOut.set(component,(reservedOut.get(component) ?? 0)+amount);
   const items=stock.get(factory)!;
   items[commodity]=Math.max(0,(items[commodity] ?? 0)-amount);
  }
  req.amount-=amount;
  nextId++;
  if (!clock) { statuses.get(t.owner)!.away++; trips.push(t); return; }
  const times=availability(t.owner), start=times.shift()!;
  t.dropAt=start+route.dropTime; t.freeAt=start+route.returnTime;
  const {pending,ready:freeAt}=received.run(t,start,flow,nets);
  if (pending) { trips.push(pending); statuses.get(t.owner)!.away++; }
  else if (freeAt!==undefined && freeAt<dayStart+1) {
   const at=times.findIndex(time=>time>freeAt);
   times.splice(at<0 ? times.length : at,0,freeAt);
  }
  if (cargo==='raw' && t.dropAt!<dayStart+1) addCargo(arrivingRaw,factory,commodity,amount);
 }
 const ordered=[...requests].sort((a,b)=>a[0]-b[0]);
 const remaining=(r:Request)=>r.cargo==='raw' ? r.amount : Math.min(r.amount,stock.get(r.factory)?.[r.commodity] ?? 0);
 function serve(id: number,list: Request[]) {
  while (canDispatch(id)) {
   let best: ReturnType<typeof quote>, bestRate=-Infinity, urgent=false;
   for (const req of list) {
    if (remaining(req)<=EPSILON || urgent && !req.urgent) continue;
    const job=quote(req,id);
    if (!job) continue;
    const rate=clock ? job.amount/Math.max(1/WORKSHOP_FLEET.travelPerDay,job.route.returnTime) : job.amount;
    if (req.urgent&&!urgent || rate>bestRate) { best=job; bestRate=rate; urgent=req.urgent; }
   }
   if (!best) break;
   dispatch(id,best);
  }
 }
 for (const [id,list] of ordered) serve(id,list);
 const relief=ordered.map(([id,list])=>({id,list,amount:list.reduce((sum,r)=>sum+remaining(r),0)}))
  .filter(r=>r.amount>EPSILON).sort((a,b)=>b.amount-a.amount||a.id-b.id);
 for (const {id,list} of relief) {
  const owner=statuses.get(id)!, available=depots.get(comp[owner.road]);
  if (available) for (const depot of [...available].sort((a,b)=>distance(owner.road,statuses.get(a)!.road)-distance(owner.road,statuses.get(b)!.road)||a-b)) serve(depot,list);
  owner.short=list.some(r=>remaining(r)>EPSILON);
 }
 const backlog: FinishedOrder[]=[], availableStock=new Map([...stock].map(([id,v])=>[id,{...v}]));
 for (const {factory,target,commodity,cargo,amount} of byPair.values()) {
  if (cargo==='raw' || amount<=EPSILON) continue;
  const items=availableStock.get(factory);
  const left=Math.min(amount,items?.[commodity] ?? 0);
  if (left<=EPSILON) continue;
  backlog.push({factory,target,commodity,cargo,amount:left});
  items![commodity]!-=left;
 }
 return { trips, stock, backlog, statuses, made, nextId, picked, supplied, recycled, arrivingRaw, moved: received.dailyRoutes.length>0 };
}

export function finishFleet(plan: ReturnType<typeof planFleet>, flow?: Float32Array, roads?: Uint8Array): WorkshopFleet {
 const stock:FinishedStock[]=[];
 for (const [factory,items] of plan.stock) {
  const goods:Materials={};
  for (const k of FLEET_COMMODITIES) if ((items[k] ?? 0)>EPSILON) goods[k]=items[k];
  if (Object.keys(goods).length) stock.push({factory,goods});
 }
 const priorFlow:[number,number][]=[];
 if (flow && roads && (plan.trips.length || plan.moved)) for (let i=0;i<flow.length;i++) if (flow[i]>0 && motorRoad(roads[i])) priorFlow.push([i,flow[i]]);
 return {nextId:plan.nextId,trips:plan.trips,stock,...(plan.backlog.length ? {backlog:plan.backlog} : {}),...(priorFlow.length ? {priorFlow} : {})};
}

export function fleetRawInTransit(trips: readonly FleetTrip[]): ExtraRaw {
 const waiting = new Map<number,Materials>();
 for (const t of trips) if (t.cargo==='raw' && !t.unloaded) addCargo(waiting,t.factory,t.commodity,t.amount);
 return waiting;
}
