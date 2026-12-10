import { zh } from './i18n';
import { City, ZONE_OF, uses, type Building, type Kind } from './core';
import { LANDMARKS } from './landmarks';
import { festivalOn, liveliness, watersideHomes } from './festivals';
import { buildingAccess, roadAccess, roadComponents, type Trip } from './traffic';
import { pedestrianFrontage, PEDESTRIAN_SHOP_BOOST } from './roads';
import type { SimState } from './sim';
import { ECON, WAGE, type Economy } from './wages';
import { noChain } from './goods';
import { cultureOpen, SHRINE_ATTRACTION } from './neighborhood';
import { AIRPORT } from './airport';
import { outsideShore, outsideWater } from './freight';
import { fullStaff } from './publicwork';

type TouristMood = Partial<Pick<SimState, 'day' | 'pop' | 'happiness' | 'food' | 'funding' | 'austerity'>>;

export type PassengerKind = 'station' | 'pier' | 'airport';
export const isPassenger = (k: Kind): k is PassengerKind => k === 'station' || k === 'pier' || k === 'airport';
export const PASSENGER_SITES = {
 airport: { label: zh('地方小机场'), cost: AIRPORT.cost, upkeep: AIRPORT.upkeep, cap: AIRPORT.cap, desc: zh('远方的旅客在小航站楼下机，精选电器搭上回程航班') },
 station: { label: zh('火车站'), cost: 12000, upkeep: 300, cap: 600, desc: zh('紧贴地图边缘的车站，带来旅客和新邻居') },
 pier: { label: zh('客运码头'), cost: 9000, upkeep: 220, cap: 300, desc: zh('水边的小码头，旅客从这里上岸') },
} as const;
export const TOURIST = { gate: .1, spend: 2, peak: .15, migrants: 240, maxTrips: 60 } as const;
const attraction = (city: City, b: Building) => Object.hasOwn(LANDMARKS, b.kind) || (b.kind === 'shrine' && cultureOpen(city, b));
type Destination = { id: number; road: number; landmark: boolean };
type TouristRoads = { roads: Uint8Array; distances: Map<number, Int32Array>; queue: Int32Array; targets: Destination[]; choices: Map<number, { slots: number; roads: number[] }> };
const touristRoads = new WeakMap<City, TouristRoads>();
function destinationDistances(city: City) {
 let cache = touristRoads.get(city);
 if (cache) for (let i = 0; i < city.roads.length; i++) if (cache.roads[i] !== city.roads[i]) { cache = undefined; break; }
 if (!cache) {
  cache = { roads: city.roads.slice(), distances: new Map(), queue: new Int32Array(city.size*city.size), targets: [], choices: new Map() };
  touristRoads.set(city, cache);
 }
 const { roads, distances, queue } = cache, n = city.size;
 const distanceFrom = (from: number) => {
  const hit = distances.get(from); if (hit) return hit;
  const dist = new Int32Array(roads.length).fill(-1); dist[from] = 0; queue[0] = from;
  for (let head = 0, tail = 1; head < tail; head++) {
   const i = queue[head], x = i%n;
   for (let k = 0; k < 4; k++) {
    const j = k===0 ? (x>0 ? i-1 : -1) : k===1 ? (x<n-1 ? i+1 : -1) : k===2 ? i-n : i+n;
    if (j<0 || j>=roads.length || !roads[j] || dist[j]>=0) continue;
    dist[j] = dist[i]+1; queue[tail++] = j;
   }
  }
  if (distances.size >= TOURIST.maxTrips) distances.delete(distances.keys().next().value!);
  distances.set(from, dist);
  return dist;
 };
 return { distanceFrom, cache };
}
export function touristWant(city: City, s: TouristMood) {
 let landmarks = 0, parks = 0, shrines = 0, promenades = 0;
 for (const b of city.buildings.values()) {
  if (Object.hasOwn(LANDMARKS, b.kind)) landmarks += 180;
  if (b.kind === 'park') parks += 12;
  if (b.kind === 'citypark') parks += 60;
  if (b.kind === 'shrine' && cultureOpen(city, b)) shrines += SHRINE_ATTRACTION;
  if ((b.kind === 'shop' || b.kind === 'mixed') && pedestrianFrontage(city, b)) promenades += 4;
 }
 const parts = { landmarks, parks, shrines, waterside: watersideHomes(city)*8, happiness: Math.max(0, s.happiness ?? .5)*40, ...(promenades ? { promenades } : {}) };
 const on = festivalOn(s.day ?? 0), factor = on ? 1.5+liveliness(city, { ...s, pop: s.pop ?? 0, happiness: s.happiness ?? .5, food: s.food ?? noChain() }, on.fest.id).live : 1;
 return { want: Math.round(Object.values(parts).reduce((a, b) => a+b, 0)*factor), parts };
}
export function arrivalSites(city: City, access?: Int32Array, staff = fullStaff) {
 const out: { road: number; cap: number; station: boolean; id?: number }[] = [];
 const n = city.size;
 for (let i = 0; i < n*n; i++) if (city.roads[i] && (i%n === 0 || i%n === n-1 || i < n || i >= n*(n-1))) out.push({ road: i, cap: TOURIST.gate, station: false });
 let water: Uint8Array | undefined;
 for (const b of [...city.buildings.values()].filter(b => isPassenger(b.kind)).sort((a, b) => a.id-b.id)) if (isPassenger(b.kind)) {
  if (b.kind === 'airport' && !cultureOpen(city, b)) continue;
  if (b.kind === 'pier' && !outsideShore(city, b.x, b.y, b.w, b.d, water ??= outsideWater(city))) continue;
  access ??= roadAccess(city, 3);
  const road = buildingAccess(city, b, access);
  if (road >= 0) out.push({ road, cap: PASSENGER_SITES[b.kind].cap*staff(b.id), station: b.kind === 'station', id: b.id });
 }
 return out;
}
export const touristCap = (city: City, access?: Int32Array, staff = fullStaff) => arrivalSites(city, access, staff).reduce((n, s) => n+s.cap, 0);
export function touristTrips(city: City, s: TouristMood, access: Int32Array, comp: Int32Array, stationArrivals?: Map<number, number>, sites = arrivalSites(city, access)) {
 const cap = sites.reduce((n, s) => n+s.cap, 0);
 const tourists = cap+1e-9 >= 1 ? Math.floor(Math.min(touristWant(city, s).want, cap)+1e-9) : 0, trips: Trip[] = [];
 if (!tourists) return { tourists, trips };
 if (stationArrivals) for (const site of sites) if (site.station) stationArrivals.set(site.id!, tourists*site.cap/cap);
 const targets = [...city.buildings.values()].filter(b => ZONE_OF[b.kind] === 2 || ZONE_OF[b.kind] === 6 || attraction(city, b)).sort((a, b) => a.id-b.id)
  .map(b => ({ id: b.id, road: buildingAccess(city, b, access), landmark: attraction(city, b) })).filter(t => t.road >= 0);
 const { distanceFrom, cache } = destinationDistances(city);
 if (targets.length !== cache.targets.length || targets.some((t, i) => t.id !== cache.targets[i].id || t.road !== cache.targets[i].road || t.landmark !== cache.targets[i].landmark)) {
  cache.targets = targets; cache.choices.clear();
 }
 const sampled = sites.slice().sort((a, b) => b.cap-a.cap || a.road-b.road).slice(0, TOURIST.maxTrips), sampledCap = sampled.reduce((n, s) => n+s.cap, 0);
 for (const site of sampled) {
  const slots = Math.max(1, Math.floor(TOURIST.maxTrips/Math.max(1, sampled.length)));
  let choice = cache.choices.get(site.road);
  if (!choice || choice.slots !== slots) {
   const dist = distanceFrom(site.road);
   const reachable = targets.filter(t => comp[t.road] === comp[site.road])
    .sort((a, b) => Number(b.landmark)-Number(a.landmark) || (dist[a.road]<0 ? Infinity : dist[a.road])-(dist[b.road]<0 ? Infinity : dist[b.road]) || a.id-b.id);
   const selected = reachable.slice(0, slots), shop = reachable.find(t => !t.landmark);
   if (shop && !selected.some(t => !t.landmark)) selected[selected.length-1] = shop;
   choice = { slots, roads: selected.map(t => t.road) };
   if (cache.choices.size >= TOURIST.maxTrips) cache.choices.delete(cache.choices.keys().next().value!);
   cache.choices.set(site.road, choice);
  }
  const { roads } = choice;
  for (const to of roads) trips.push({ from: site.road, to, n: tourists*site.cap/sampledCap/roads.length*TOURIST.peak });
 }
 return { tourists, trips };
}
export function touristSpending(city: City, econ: Economy, tourists: number, taxes: number, access = roadAccess(city, 3), comp = roadComponents(city), sites = arrivalSites(city, access)) {
 if (!tourists) return 0;
 const cap = sites.reduce((n, s) => n+s.cap, 0), capacities = new Map<number, number>();
 if (!cap) return 0;
 for (const site of sites) { const net = comp[site.road]; capacities.set(net, (capacities.get(net) ?? 0)+site.cap); }
 const shops = new Map<number, Building[]>();
 for (const b of [...city.buildings.values()].sort((a, b) => a.id-b.id)) {
  if ((ZONE_OF[b.kind] !== 2 && ZONE_OF[b.kind] !== 6) || !econ.firms.has(b.id)) continue;
  const road = buildingAccess(city, b, access), net = road >= 0 ? comp[road] : -1;
  if (!capacities.has(net)) continue;
  const list = shops.get(net) ?? []; list.push(b); shops.set(net, list);
 }
 let tax = 0;
 for (const [net, targets] of shops) {
  const baseSpend = tourists*(capacities.get(net)!/cap)*TOURIST.spend/targets.length;
  for (const b of targets) {
   const spend = baseSpend*(pedestrianFrontage(city, b) ? 1+PEDESTRIAN_SHOP_BOOST : 1);
   const f = econ.firms.get(b.id)!, t = spend*ECON.bizTax*taxes;
   f.turnover += spend; f.tax += t; f.profit += spend-t;
   const u = uses(b), bill = (u.c*WAGE[2]+u.i*(WAGE[ZONE_OF[b.kind]] ?? 0))*(b.occ ?? 1);
   f.margin = bill > 1e-6 ? Math.max(-1, Math.min(1, f.profit/bill)) : 0;
   econ.stats.turnover += spend; econ.stats.profit += spend-t; econ.stats.taxB += t; econ.stats.taxC = (econ.stats.taxC ?? 0)+t; tax += t;
  }
 }
 return tax;
}
