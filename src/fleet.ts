import { roadConnected, uses, type Building, type City } from './core';
import { TRUCK, type freightPortRoutes } from './freight';
import type { ChainBalance, ChainId, ExtraRaw, Materials, NetFreight, RecycledHaul } from './goods';
import { motorRoad, roadSpec } from './roads';
import { buildingAccess, congestedCost, findPath } from './traffic';

export const WORKSHOP_FLEET = { jobsPerTruck: 20, depot: 6, load: 450, travelPerDay: 25, storageDays: 3 } as const;
const EPSILON = 1e-6;
export const FLEET_COMMODITIES = ['food','daily','appl'] as const;
export type FleetTrip = {
 id: number; owner: number; factory: number; target: number; cargo: 'raw' | 'goods' | 'export'; commodity: ChainId;
 amount: number; path: number[]; loads: { at: number; amount: number }[]; drop: number; position: number; unloaded: boolean;
};
export type FinishedStock = { factory: number; goods: Materials };
export type WorkshopFleet = { nextId: number; trips: FleetTrip[]; stock: FinishedStock[]; priorFlow?: [number,number][] };
export type FleetStatus = { total: number; away: number; short: boolean; road: number };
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
 return {...t,path,position,drop,loads};
}
export function receiveFleet(net: Network, state: WorkshopFleet, advance: boolean) {
 const {city,comp,nets,travel} = net, flow = new Float32Array(comp.length), trips: FleetTrip[] = [];
 const stock = new Map(state.stock.filter(s=>city.buildings.has(s.factory)).map(s=>[s.factory,{...s.goods}]));
 const raw = new Map<number,Materials>(), local = new Map<number,Materials>(), exports = new Map<number,Materials>();
 const shipped = new Map<number,Materials>(), exported = new Map<number,number>();
 let truckCount = 0;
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
  const end = t.path.length-1;
  let position = t.position, amount = t.amount, unloaded = t.unloaded, budget: number = WORKSHOP_FLEET.travelPerDay;
  if (!unloaded) {
   ({position,budget} = travelLeg(city,t.path,position,t.drop,budget,travel));
   if (position === t.drop && advance) {
    if (t.cargo==='raw') addCargo(raw,t.factory,t.commodity,amount);
    else if (t.cargo==='goods') {
     if (city.buildings.has(t.target)) { addCargo(local,t.target,t.commodity,amount); addCargo(shipped,t.factory,t.commodity,amount); }
     else addCargo(stock,t.factory,t.commodity,amount);
    } else {
     const component = comp[t.path[t.drop]], used = exported.get(component) ?? 0;
     const sold = Math.min(amount,Math.max(0,(nets.get(component)?.cap ?? 0)-used));
     if (sold) { exported.set(component,used+sold); addCargo(exports,t.factory,t.commodity,sold); }
     if (!nets.has(component)) { addCargo(stock,t.factory,t.commodity,amount); amount = 0; }
     else amount -= sold;
    }
    unloaded = t.cargo!=='export' || amount <= EPSILON;
   }
  }
  if (unloaded) position = travelLeg(city,t.path,position,end,budget,travel).position;
  for (let i=Math.floor(t.position); i<Math.ceil(position); i++) {
   const units = cargoAt(t,i);
   if (!units) continue;
   const distance = Math.min(i+1,position)-Math.max(i,t.position);
   flow[t.path[i+1]] += distance*units/TRUCK.load*TRUCK.pce*TRUCK.peak;
  }
  if (position > t.position) truckCount += t.amount/TRUCK.load;
  if (!advance) trips.push(t);
  else if (!unloaded || position < end) trips.push({...t,position,amount:unloaded?t.amount:amount,unloaded});
 }
 return { stock, raw, local, exports, shipped, flow, truckCount, trips };
}

type Source = { id: number; road: number; amount: number };
type Destination = { stops: Source[]; remaining: number };
type Request = { factory: number; commodity: ChainId; road: number; amount: number; cargo: FleetTrip['cargo']; stops: Source[]; target: number; retail?: Destination };
export function planFleet(net: Network, state: WorkshopFleet, received: ReturnType<typeof receiveFleet>, balances: readonly ChainBalance[], staffing?: ReadonlyMap<number,number>) {
 const {city,comp,access,frontages,ports,nets} = net;
 const statuses = new Map<number,FleetStatus>(), depots = new Map<number,number[]>();
 for (const b of city.buildings.values()) {
  if (!isFleetFactory(b) && b.kind!=='depot') continue;
  const road = b.kind==='depot' ? frontages.get(b.id) ?? -1 : buildingAccess(city,b,access);
  statuses.set(b.id,{total:fleetSize(b,staffing?.get(b.id)),away:0,short:false,road});
  if (road >= 0 && b.kind==='depot') {
   const c = comp[road], group = depots.get(c) ?? [];
   group.push(b.id); depots.set(c,group);
  }
 }
 const trips = received.trips.slice(), stock = new Map([...received.stock].map(([id,v])=>[id,{...v}]));
 const outbound = new Map<number,Materials>();
 for (const t of trips) if (!t.unloaded && t.cargo==='goods') addCargo(outbound,t.target,t.commodity,t.amount);
 for (const t of trips) { const owner=statuses.get(t.owner); if (owner) owner.away++; }
 const picked = balances.map(()=>new Map<number,number>()), supplied = balances.map(()=>new Map<number,number>());
 const recycled = balances.map((): RecycledHaul[] => []);
 const requests = new Map<number,Request[]>(), reservedOut = new Map<number,number>();
 let nextId = state.nextId;
 const distance = (a: number,b: number) => Math.abs(a%city.size-b%city.size)+Math.abs(Math.floor(a/city.size)-Math.floor(b/city.size));
 const queue = (req: Request) => { const list=requests.get(req.factory) ?? []; list.push(req); requests.set(req.factory,list); };
 FLEET_COMMODITIES.forEach((commodity,ci)=>{
  const balance = balances[ci], sources = new Map<number,Source[]>(), recyclers = new Map<number,Source[]>(), shops = new Map<number,Destination>();
  for (const [id,role] of balance.role) {
   if (role.raw <= EPSILON && role.retail <= EPSILON) continue;
   const b = city.buildings.get(id)!, road = buildingAccess(city,b,access);
   if (road < 0) continue;
   const group = balance.group.get(id)!;
   if (role.raw > EPSILON) {
    const byGroup = b.kind === 'recycler' ? recyclers : sources;
    const list = byGroup.get(group) ?? []; list.push({id,road,amount:role.raw}); byGroup.set(group,list);
   }
   if (role.retail > EPSILON) {
    const g=balance.groups[group], queued=outbound.get(id)?.[commodity] ?? 0;
    const shop = shops.get(group) ?? { stops: [], remaining: Math.min(g.need,g.retail) };
    shop.remaining -= queued;
    const amount = role.retail-queued;
    if (amount>EPSILON) shop.stops.push({id,road,amount});
    shops.set(group,shop);
   }
  }
  for (const [factory,order] of balance.orders) {
   const road=statuses.get(factory)?.road ?? -1, group=balance.group.get(factory)!;
   if (road<0) continue;
   let amount = order;
   for (const source of recyclers.get(group) ?? []) {
    const load = Math.min(amount, source.amount);
    if (load <= EPSILON) continue;
    recycled[ci].push({from:source.road,to:road,factory,amount:load});
    picked[ci].set(factory,(picked[ci].get(factory) ?? 0)+load);
    supplied[ci].set(source.id,(supplied[ci].get(source.id) ?? 0)+load);
    source.amount -= load; amount -= load;
    if (amount <= EPSILON) break;
   }
   const stops=sources.get(group);
   if (amount>EPSILON && stops?.length) queue({factory,commodity,road,amount,cargo:'raw',stops,target:factory});
  }
  for (const [factory,items] of stock) {
   const amount=items[commodity] ?? 0, road=statuses.get(factory)?.road ?? -1, group=balance.group.get(factory);
   if (amount <= EPSILON || road < 0 || group===undefined) continue;
   const retail=shops.get(group);
   queue({factory,commodity,road,amount,cargo:'goods',stops:retail?.stops ?? [],target:0,retail});
  }
 });
 function dispatch(req: Request, ownerId: number) {
  const owner=statuses.get(ownerId)!, {factory,commodity,road} = req;
  if (owner.away >= owner.total) return false;
  const component=comp[road], ci=FLEET_COMMODITIES.indexOf(commodity);
  const origin=owner.road, path=[origin], loads: FleetTrip['loads']=[];
  if (!appendRoute(net,path,road)) return false;
  const pickup=path.length-1;
  let at=road, amount=0, target=req.target, cargo=req.cargo;
  if (cargo==='raw') {
   const stops=req.stops.filter(s=>s.amount>EPSILON).sort((a,b)=>distance(road,a.road)-distance(road,b.road)||a.id-b.id);
   for (const source of stops) {
    if (!appendRoute(net,path,source.road)) continue;
    const load=Math.min(WORKSHOP_FLEET.load-amount,req.amount-amount,source.amount);
    amount+=load; at=source.road;
    source.amount-=load; loads.push({at:path.length-1,amount:load});
    supplied[ci].set(source.id,(supplied[ci].get(source.id) ?? 0)+load);
    if (amount+EPSILON>=Math.min(req.amount,WORKSHOP_FLEET.load)) break;
   }
   if (!amount || !appendRoute(net,path,road)) return false;
   at=road; picked[ci].set(factory,(picked[ci].get(factory) ?? 0)+amount);
  } else {
   let shop: Source | undefined, nearest=Infinity;
   if (req.retail && req.retail.remaining>EPSILON) for (const stop of req.stops) if (stop.amount>EPSILON) {
    const d=distance(road,stop.road);
    if (d<nearest || d===nearest && stop.id<shop!.id) { shop=stop; nearest=d; }
   }
   const gate=ports.root[road], booked=reservedOut.get(component) ?? 0;
   if (shop) { target=shop.id; at=shop.road; amount=Math.min(req.amount,shop.amount,WORKSHOP_FLEET.load,req.retail!.remaining); }
   else {
    cargo='export'; at=gate;
    amount=Math.min(req.amount,WORKSHOP_FLEET.load,(nets.get(component)?.cap ?? 0)-booked);
   }
   if (at<0 || amount<=EPSILON || !appendRoute(net,path,at)) return false;
   if (shop) { shop.amount-=amount; req.retail!.remaining-=amount; }
   else reservedOut.set(component,booked+amount);
   loads.push({at:pickup,amount});
   const items=stock.get(factory)!;
   items[commodity]=Math.max(0,(items[commodity] ?? 0)-amount);
  }
  const drop=path.length-1;
  if (!appendRoute(net,path,origin)) return false;
  owner.away++;
  trips.push({id:nextId++,owner:ownerId,factory,target,cargo,commodity,amount,path,loads,drop,position:0,unloaded:false});
  req.amount-=amount;
  return true;
 }
 const ordered = [...requests].sort((a,b)=>a[0]-b[0]);
 const demand = (r: Request) => r.amount>EPSILON && ((!r.retail || r.retail.remaining>EPSILON) && r.stops.some(s=>s.amount>EPSILON) ||
  r.cargo==='goods' && !!nets.get(comp[r.road]) && (reservedOut.get(comp[r.road]) ?? 0)<nets.get(comp[r.road])!.cap);
 // Let every factory use its own trucks before a depot lends its free vehicles to the biggest remaining shortfall.
 for (const [id,list] of ordered) {
  const owner = statuses.get(id)!;
  const priorities = list.sort((a,b)=>b.amount-a.amount || Number(a.cargo==='raw')-Number(b.cargo==='raw'));
  while (owner.away<owner.total) {
   const req=priorities.find(demand);
   if (!req || !dispatch(req,id)) break;
   priorities.push(priorities.splice(priorities.indexOf(req),1)[0]);
  }
 }
 const relief: { id: number; list: Request[]; remaining: number }[]=[];
 for (const [id,list] of ordered) {
  const owner=statuses.get(id)!;
  if (depots.has(comp[owner.road])) relief.push({id,list,remaining:list.reduce((sum,r)=>sum+(demand(r)?r.amount:0),0)});
  else owner.short=list.some(demand);
 }
 for (const {id,list} of relief.sort((a,b)=>b.remaining-a.remaining||a.id-b.id)) {
  const owner=statuses.get(id)!, available=depots.get(comp[owner.road]) ?? [];
  for (const req of list) while (demand(req)) {
   const depot=available.filter(i=>statuses.get(i)!.away<statuses.get(i)!.total)
    .sort((a,b)=>distance(owner.road,statuses.get(a)!.road)-distance(owner.road,statuses.get(b)!.road)||a-b)[0];
   if (depot===undefined || !dispatch(req,depot)) break;
  }
  owner.short=list.some(demand);
 }
 return { trips, stock, statuses, nextId, picked, supplied, recycled };
}

export function finishFleet(plan: ReturnType<typeof planFleet>, balances: readonly ChainBalance[], flow?: Float32Array, roads?: Uint8Array): WorkshopFleet {
 FLEET_COMMODITIES.forEach((commodity,i)=>{
  for (const [id,made] of balances[i].made) addCargo(plan.stock,id,commodity,made);
 });
 const stock:FinishedStock[]=[];
 for (const [factory,items] of plan.stock) {
  const goods:Materials={};
  for (const k of FLEET_COMMODITIES) if ((items[k] ?? 0)>EPSILON) goods[k]=items[k];
  if (Object.keys(goods).length) stock.push({factory,goods});
 }
 const priorFlow:[number,number][]=[];
 if (flow && roads && plan.trips.length) for (let i=0;i<flow.length;i++) if (flow[i]>0 && motorRoad(roads[i])) priorFlow.push([i,flow[i]]);
 return {nextId:plan.nextId,trips:plan.trips,stock,...(priorFlow.length ? {priorFlow} : {})};
}

export function fleetRawInTransit(trips: readonly FleetTrip[]): ExtraRaw {
 const waiting = new Map<number,Materials>();
 for (const t of trips) if (t.cargo==='raw' && !t.unloaded) addCargo(waiting,t.factory,t.commodity,t.amount);
 return waiting;
}
