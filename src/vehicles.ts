// Presentation-only cars and pedestrians, sampled from commute trips and routed with A*. Not saved, not simulated.
// Moving vans (#53) carry the day's newcomers in from a city gate and leavers out to one; they never count as commuters.
// Finished goods trucks are sampled from the day's freight trips. Raw trucks follow the worker's cargo routes and positions.
import type { GarbageTrip } from './garbage';
import type { Graphics } from 'pixi.js';
import { project, swapsAxes, viewTile, viewDepth, type Facing } from './camera';
import { iso, uniso, WATER, isRoadRamp, surfaceElev, type City, type Building } from './core';
import { findPath, RAMP_PENALTY, type Traffic, type Trip } from './traffic';
import { motorRoad, roadSpec } from './roads';
import { rawTruckPosition, type RawTruck } from './rawfreight';
import { INK, faces, STATION_RAIL } from './art';
import type { TransitPlan } from './transit';
import { cultureOpen } from './neighborhood';
import type { VehicleSubject, WalkerSubject } from './followcam';
// bus (#57): the line it runs and the path indices of its stops; it pauses at each and turns round at the ends.
// tram (#108 step 2): a bus mover that runs on rails: down the middle, never slowed by the cars, drawn as a two-car tram.
type Mover = { path: number[]; pos: number; speed: number; color: number; walker: boolean; wait: number; van?: boolean; truck?: boolean; garbage?: boolean; bus?: { line: number; name: string; stops: number[]; key: string; tram?: boolean; ferry?: boolean; metro?: boolean } };
type SurfaceTransit = { x:number; y:number; z?:number; alongX:boolean; forward:boolean; color:number; tram:boolean; subject:VehicleSubject };
type DeliveryFrame = { trucks: readonly RawTruck[]; day: number; dayMs: number };
const CAR_COLORS = [0xf5b3c1, 0xa3dabd, 0xb2c4f4, 0xf7d68a, 0xcdbbf2, 0xfdfaf2, 0xdf8a86];
// Lane slot id: tile, travel direction, and which half of the tile.
function slot(path: number[], pos: number, n: number) {
 const k = Math.floor(pos), a = path[k], b = path[k+1] ?? a, d = b-a, dir = d===1 ? 0 : d===-1 ? 1 : d===n ? 2 : 3;
 return a*8+dir*2+(pos-k < .5 ? 0 : 1);
}
const SHIRTS = [0xdf8a86, 0x8496c4, 0x76b094, 0xeabf6c, 0xa894cc];
// Trucks drawn: one per TRUCKS_PER_DRAWN trucks a day, at most MAX_TRUCKS.
export const MAX_TRUCKS = 36, TRUCKS_PER_DRAWN = 3;
export function visibleRawTrucks(trucks: readonly RawTruck[]) {
 if (trucks.length <= MAX_TRUCKS) return trucks;
 // Long routes have many loads in flight. Give each route a place before filling the view with a single convoy.
 const closest = new Map<string, RawTruck>();
 for (const truck of trucks) {
  const key = `${truck.path[0]}:${truck.factory}`, other = closest.get(key);
  if (!other || truck.path.length-truck.position < other.path.length-other.position) closest.set(key, truck);
 }
 return [...closest.values()].slice(0, MAX_TRUCKS);
}
export const MAX_CARS = 260, MAX_VANS = 24, PEOPLE_PER_VAN = 6, MAX_BUSES_PER_LINE = 6, BUS_DWELL = 1.2;
const lineKey = (path: number[]) => `${path.length}:${path[0]}:${path[path.length-1]}`;
export function trainVisit(b: Pick<Building, 'id' | 'x' | 'y' | 'w' | 'd'>, n: number, time: number) {
 const alongX = b.x === 0 || b.x+b.w === n, far = alongX ? b.x > 0 : b.y > 0, phase = (time+b.id*3)%26;
 if (phase >= 18) return null;
 const t = phase < 5 ? phase/5 : phase < 12 ? 1 : 1-(phase-12)/6, at = .95+1.1*t, pos = far ? 3-at : at;
 return { x: b.x+(alongX ? pos : STATION_RAIL), y: b.y+(alongX ? STATION_RAIL : pos), alongX };
}
export function planeVisit(b: Pick<Building,'id'|'x'|'y'>, time: number) {
 const phase=(time+b.id*7)%48;
 if(phase>=22)return null;
 if(phase<7)return {x:b.x+5.3-phase/7*4.6,y:b.y+4,z:Math.max(0,1-phase/3)*30,back:true};
 if(phase<13)return {x:b.x+.7,y:b.y+4,z:0,back:false};
 return {x:b.x+.7+(phase-13)/9*4.6,y:b.y+4,z:Math.max(0,(phase-17)/5)*34,back:false};
}
export class Vehicles {
 private movers: Mover[] = [];
 private rawMovers = new Map<number, { truck: RawTruck; mover: Mover }>();
 private rawFleet: readonly RawTruck[] | undefined;
 private rawDay = -1;
 private rawFraction = 0;
 private source: Traffic | null = null;
 private cumulative: number[] = [];
 private seed = 1;
 private railTime = 0;
 private railCars: { x: number; y: number; alongX: boolean }[] = [];
 private aircraft: NonNullable<ReturnType<typeof planeVisit>>[] = [];
 private taken = new Set<number>();
 // Paths reused while the same Traffic object is current; cleared when analysis refreshes (#29).
 private paths = new Map<number, number[] | null>();
 private pathHits = 0;
 private pathMisses = 0;
 private lastSize = 0;
 // Tall street movers for the building depth slots in scene.ts.
 walkers: { x: number; y: number; color: number; walked: number; subject: WalkerSubject }[] = [];
 surfaceTransit:SurfaceTransit[]=[];
 followSubjects: VehicleSubject[] = [];
 // Festival crowds (#82), 0..1: more people on foot (presentation only, set by main.ts from the festival's liveliness).
 crowd = 0;
 night = 0;
 underground = false;
 constructor(private g: Graphics, private trainG?: Graphics, private metroG?: Graphics) {}
 get count() { return this.movers.length+this.rawMovers.size; }
 get pathStats() { return { hits: this.pathHits, misses: this.pathMisses, size: this.paths.size }; }
 clear() { this.railTime = 0; this.railCars = []; this.aircraft = []; this.movers = []; this.rawMovers.clear(); this.rawFleet = undefined; this.rawDay = -1; this.rawFraction = 0; this.walkers = []; this.surfaceTransit = []; this.followSubjects = []; this.taken.clear(); this.paths.clear(); this.pathHits = 0; this.pathMisses = 0; this.g.clear(); this.trainG?.clear(); this.metroG?.clear(); }
 private pathBetween(city: City, cost: Float32Array, from: number, to: number, walk = false) {
  const pair = from * city.size * city.size + to, key = walk ? -pair-1 : pair;
  if (this.paths.has(key)) { this.pathHits++; return this.paths.get(key)!; }
  const path = findPath(city, cost, from, to, walk ? undefined : motorRoad);
  this.paths.set(key, path); this.pathMisses++;
  return path;
 }
 private rand() { this.seed = Math.imul(1664525, this.seed)+1013904223|0; return (this.seed>>>0)/4294967296; }
 private pickTrip(trips: Trip[]) {
  const total = this.cumulative[this.cumulative.length-1], r = this.rand()*total;
  let lo = 0, hi = this.cumulative.length-1;
  while (lo < hi) { const m = (lo+hi)>>1; if (this.cumulative[m] < r) lo = m+1; else hi = m; }
  return trips[lo];
 }
 get vans() { return this.movers.filter(m => m.van).length; }
 get garbageTrucks() { return this.movers.filter(m => m.garbage).length; }
 get trucks() { return this.movers.filter(m => m.truck).length+this.rawMovers.size; }
 get buses() { return this.movers.filter(m => m.bus && !m.bus.tram && !m.bus.ferry && !m.bus.metro).length; }
 get ferries() { return this.movers.filter(m => m.bus?.ferry).length; }
 get trains() { return this.railCars.length; }
 get planes() { return this.aircraft.length; }
 get metros() { return this.movers.filter(m => m.bus?.metro).length; }
 get trams() { return this.movers.filter(m => m.bus?.tram).length; }
 soundscapeMovers(): { kind: 'tram' | 'ferry'; x: number; y: number }[] {
  const n = this.lastSize; if (!n) return [];
  const out: { kind: 'tram' | 'ferry'; x: number; y: number }[] = [];
  for (const m of this.movers) {
   if (!m.bus?.tram && !m.bus?.ferry) continue;
   const k = Math.floor(m.pos), f = m.pos - k, a = m.path[k], b = m.path[k + 1] ?? a;
   const ax = a % n, ay = (a / n) | 0, bx = b % n, by = (b / n) | 0;
   out.push({ kind: m.bus.tram ? 'tram' : 'ferry', x: ax + .5 + (bx - ax) * f, y: ay + .5 + (by - ay) * f });
  }
  return out;
 }
 private updateRawTrucks(city: City, dt: number, frame?: DeliveryFrame) {
  if (!frame) return;
  if (frame.day !== this.rawDay) { this.rawDay = frame.day; this.rawFraction = 0; }
  else this.rawFraction = Math.min(1, this.rawFraction+dt*1000/frame.dayMs);
  if (this.rawFleet !== frame.trucks) {
   const next = new Map<number, { truck: RawTruck; mover: Mover }>();
   for (const t of visibleRawTrucks(frame.trucks)) {
    const m = this.rawMovers.get(t.id)?.mover ?? { path: t.path, pos: t.position, speed: 0, wait: 0, truck: true, walker: false, color: TRUCK_COLORS[t.id%TRUCK_COLORS.length] };
    m.path = t.path;
    next.set(t.id, { truck: t, mover: m });
   }
   this.rawMovers = next;
   this.rawFleet = frame.trucks;
  }
  for (const { truck, mover } of this.rawMovers.values()) mover.pos = rawTruckPosition(city, truck, this.rawFraction);
 }
 // dt in seconds; pace 0 pauses the ambient movers. Raw deliveries follow the simulation's day clock.
 update(city: City, traffic: Traffic | null, dt: number, pace: number, moves: Trip[] = [], transit?: TransitPlan, freight?: { trips: Trip[] }, garbage: GarbageTrip[] = [], facing: Facing = 0, time = 0, deliveries?: DeliveryFrame) {
  this.lastSize = city.size;
  this.updateRawTrucks(city, dt, deliveries);
  if (traffic !== this.source) {
   this.source = traffic; this.cumulative = []; this.paths.clear();
   let s = 0; for (const t of traffic?.trips ?? []) this.cumulative.push(s += t.n);
   // Buses of a line that was removed or re-routed leave; the new route gets fresh ones.
   if (transit) {
    const live = new Map(transit.lines.filter(l => l.ok).map(l => [l.id, { key: lineKey(l.path), name: l.name }]));
    this.movers = this.movers.filter(m => {
     if (!m.bus) return true;
     const line = live.get(m.bus.line);
     if (!line || line.key !== m.bus.key) return false;
     m.bus.name = line.name;
     return true;
    });
   }
  }
  const n = city.size;
  if (pace > 0 && traffic?.walks.length) {
   const walks = traffic.walks, people = walks.reduce((sum, trip) => sum+trip.n, 0);
   if (this.movers.filter(m => m.walker).length < Math.min(MAX_CARS, Math.ceil(people/7*(1+this.crowd)))) {
    let weight = this.rand()*people;
    const t = walks.find(trip => (weight -= trip.n) <= 0) ?? walks[walks.length-1], back = this.rand() < .5;
    const path = this.pathBetween(city, traffic.cost, back ? t.to : t.from, back ? t.from : t.to, true);
    if (path && path.length > 1) this.movers.push({ path, pos: 0, walker: true, wait: 0, speed: .55+this.rand()*.2, color: SHIRTS[(this.rand()*5)|0] });
   }
  }
  if (pace > 0 && traffic && traffic.trips.length) {
   // Keep the population of movers proportional to commuters; spawn a few per frame.
   const target = Math.min(MAX_CARS, Math.round(traffic.commuters/7*(1+this.crowd))), commuting = () => this.count-this.vans-this.trucks;
   for (let k = 0; k < 3 && commuting() < target; k++) {
    const t = this.pickTrip(traffic.trips), back = this.rand() < .5;
    const path = this.pathBetween(city, traffic.cost, back ? t.to : t.from, back ? t.from : t.to);
    if (!path || path.length < 3) continue;
    const walker = this.rand() < .25+.45*this.crowd;
    if (!walker && this.taken.has(slot(path, 0, n))) continue;
    this.movers.push({ path, pos: 0, walker, wait: 0, speed: walker ? .55+this.rand()*.2 : 1.7+this.rand()*.6,
     color: walker ? SHIRTS[(this.rand()*5)|0] : CAR_COLORS[(this.rand()*CAR_COLORS.length)|0] });
    if (!walker) this.taken.add(slot(path, 0, n));
   }
  }
  if (pace > 0 && traffic && moves.length) {
   const want = Math.min(MAX_VANS, Math.ceil(moves.reduce((t, m) => t+m.n, 0)/PEOPLE_PER_VAN));
   if (this.vans < want) {
    const t = moves[(this.rand()*moves.length)|0], path = this.pathBetween(city, traffic.cost, t.from, t.to);
    if (path && path.length >= 3 && !this.taken.has(slot(path, 0, n))) {
     this.movers.push({ path, pos: 0, walker: false, van: true, wait: 0, speed: 1.4+this.rand()*.3, color: CAR_COLORS[(this.rand()*CAR_COLORS.length)|0] });
     this.taken.add(slot(path, 0, n));
    }
   }
  }
  // Trucks: weighted by the trips' trucks, either way along the trip, one more per frame while short of the day's share.
  if (pace > 0 && traffic && freight?.trips.length) {
   const total = freight.trips.reduce((a, t) => a+t.n, 0);
   const want = Math.min(MAX_TRUCKS-this.rawMovers.size, Math.ceil(total/TRUCKS_PER_DRAWN));
   if (this.movers.filter(m => m.truck && !m.garbage).length < want) {
    const trips = freight.trips; let r = this.rand()*total, t = trips[0];
    for (const x of trips) { t = x; if ((r -= x.n) <= 0) break; }
    const back = this.rand() < .5, path = this.pathBetween(city, traffic.cost, back ? t.to : t.from, back ? t.from : t.to);
    if (path && path.length >= 3 && !this.taken.has(slot(path, 0, n))) {
     this.movers.push({ path, pos: 0, walker: false, truck: true, wait: 0, speed: 1.1+this.rand()*.3, color: TRUCK_COLORS[(this.rand()*TRUCK_COLORS.length)|0] });
     this.taken.add(slot(path, 0, n));
    }
   }
  }
  if (pace > 0 && traffic && garbage.length && this.garbageTrucks < Math.min(12, Math.ceil(garbage.reduce((s,t)=>s+t.n,0)))) {
   const t=garbage[Math.floor(this.rand()*garbage.length)],path=t.path;
   if(path && path.length>=2 && (time>=5/24 && time<8/24 || path.every(i=>motorRoad(city.roads[i]))) && !this.taken.has(slot(path,0,n))){
    this.movers.push({path,pos:0,walker:false,truck:true,garbage:true,wait:0,speed:1.1,color:0x62a998});
    this.taken.add(slot(path,0,n));
   }
  }
  // Buses (#57) and trams (#108 step 2): as many as the line runs (capped), spread out — one leaves per line per frame,
  // alternating directions.
  if (pace > 0 && transit) for (const l of transit.lines) {
   if (!l.ok || l.path.length < 2) continue;
   const mine = this.movers.filter(m => m.bus?.line === l.id);
   if (mine.length >= Math.min(MAX_BUSES_PER_LINE, l.buses) || mine.some(m => m.pos < 3)) continue;
   const back = mine.length%2===1, path = back ? [...l.path].reverse() : l.path, last = l.path.length-1;
   this.movers.push({ path, pos: 0, walker: false, wait: BUS_DWELL, speed: l.kind === 'metro' ? 2.4 : l.kind === 'ferry' ? .65 : 1.3, color: l.color, bus: { line: l.id, name: l.name, stops: l.at.map(a => back ? last-a : a).sort((p, q) => p-q), key: lineKey(l.path), ...(l.kind === 'metro' ? { metro: true } : l.kind === 'tram' ? { tram: true } : l.kind === 'ferry' ? { ferry: true } : {}) } });
  }
  // Advance: congested tiles slow cars sharply; walkers barely notice.
  // Cars queue: each tile has two half-tile slots per direction, and a car waits while the slot ahead is taken.
  // A car stuck for a few seconds squeezes through, so crossings can never deadlock.
  this.movers = this.movers.filter(m => {
   const k = Math.floor(m.pos), here = m.path[k];
   const passable = (i: number) => m.bus?.metro ? transit?.tunnels.includes(i) : m.bus?.ferry ? city.terrain[i] === WATER :
    m.walker || m.garbage ? !!city.roads[i] : m.bus?.tram ? transit?.tracks.includes(i) : motorRoad(city.roads[i]);
   if (!passable(here) || (m.path[k+1]!==undefined && !passable(m.path[k+1]))) { if (!m.walker) this.taken.delete(slot(m.path, m.pos, n)); return false; }
   // Load is relative to the tile's own level (#57): a 大道 carries twice a 街道 before cars slow, and is faster when free.
   const r = roadSpec(city.roads[here]), load = traffic && r.capacity ? traffic.flow[here]/r.capacity : 0;
   const rampSlow = !m.walker && !m.bus?.ferry && !m.bus?.metro && isRoadRamp(city, here) ? RAMP_PENALTY : 1;
   const next = m.pos+dt*pace*m.speed/((m.walker || m.bus?.ferry || m.bus?.metro ? 1 : m.bus?.tram ? r.time : r.time*(1+load*load*2.5))*rampSlow);
   if (m.walker) { m.pos = next; return m.pos < m.path.length-1; }
   if (m.bus) {
    if (m.wait > 0) { m.wait -= dt*pace; return true; }
    const stop = m.bus.stops.find(i => i > m.pos && i <= next);
    if (stop !== undefined && stop < m.path.length-1) { m.pos = stop; m.wait = BUS_DWELL; return true; }
    if (next >= m.path.length-1) { const L = m.path.length-1; m.path = [...m.path].reverse(); m.bus.stops = m.bus.stops.map(i => L-i).sort((p, q) => p-q); m.pos = 0; m.wait = BUS_DWELL; return true; }
    m.pos = next; return true;
   }
   const from = slot(m.path, m.pos, n);
   if (next >= m.path.length-1) { this.taken.delete(from); return false; }
   const to = slot(m.path, next, n);
   if (to!==from && this.taken.has(to) && m.wait < 6) { m.wait += dt*pace; return true; }
   this.taken.delete(from); this.taken.add(to); m.pos = next; m.wait = 0;
   return true;
  });
  this.railTime += dt*pace;
  this.railCars = [];
  this.aircraft = [];
  for(const b of city.buildings.values())if(b.kind==='airport'&&cultureOpen(city,b)){
   const flight=planeVisit(b,this.railTime);if(flight)this.aircraft.push(flight);
  }
  for (const b of city.buildings.values()) if (b.kind === 'station') {
   const visit = trainVisit(b, n, this.railTime);
   if (visit) this.railCars.push(visit);
  }
  this.redraw(city,n,facing);
 }
 redraw(city: City, n: number, facing: Facing) {
  const g = this.g, worldIso=project(facing), point=(x:number,y:number)=>facing?viewTile(x,y,facing):{x,y}; g.clear();this.metroG?.clear();if(this.metroG)this.metroG.visible=this.underground;
  const displayed = this.movers.concat([...this.rawMovers.values()].map(t => t.mover).filter(m => motorRoad(city.roads[m.path[Math.floor(m.pos)]])));
  const placed = displayed.map(m => {
   const k = Math.floor(m.pos), f = m.pos-k, a = m.path[k], b = m.path[k+1] ?? a;
   const from = k > 0 && k === m.path.length-1 ? m.path[k-1] : a;
   const ax = a%n, ay = (a/n)|0, dx = b%n-from%n, dy = ((b/n)|0)-((from/n)|0);
   // Keep right: offset perpendicular to travel; walkers hug the curb.
   const off = m.walker ? .42 : m.bus?.tram || m.bus?.ferry || m.bus?.metro ? .03 : .2;
   const x = ax+.5+dx*f-dy*off, y = ay+.5+dy*f+dx*off;
   const z = m.bus?.ferry || m.bus?.metro ? 0 : surfaceElev(city, x, y);
   const heading=point(dx,dy);
   return { m, x, y, z, alongX: heading.x!==0, forward: heading.x+heading.y>=0 };
  }).sort((p, q) => viewDepth(p.x,p.y,facing)-viewDepth(q.x,q.y,facing));
  this.walkers = []; this.surfaceTransit = []; this.followSubjects = [];
  const rail = this.trainG ?? g; if (rail !== g) rail.clear();
  for (const t of this.railCars){const p=point(t.x,t.y);train(rail,p.x,p.y,t.alongX!==swapsAxes(facing),surfaceElev(city,t.x,t.y));}
  for(const p of this.aircraft){
   const ez=surfaceElev(city,p.x,p.y),s=p.back?-1:1,q=(dx:number,dy:number,z=0)=>worldIso(p.x+dx*s,p.y+dy*s,ez+p.z+z);
   const shadow=worldIso(p.x,p.y,ez);g.ellipse(shadow.x,shadow.y,13,5).fill({color:0x5b5b64,alpha:.13});
   rail.poly([q(.48,0),q(-.25,-.1),q(-.4,-.04),q(-.4,.04),q(-.25,.1)].flatMap(v=>[v.x,v.y])).fill(0xfbf7e9).stroke({color:INK,width:1});
   rail.poly([q(.06,-.43),q(.18,0),q(.06,.43),q(-.08,.43),q(-.06,0),q(-.08,-.43)].flatMap(v=>[v.x,v.y])).fill(0xa1bdcf).stroke({color:INK,width:.8});
   const nose=q(.3,0);rail.circle(nose.x,nose.y,2).fill(0x809dae);
  }
  for(const {m,x,y,z,alongX,forward} of placed){
   if(m.bus?.metro){if(this.underground)metroTrain(this.metroG??g,m.path,m.pos,n,m.color,facing);continue;}
   if(m.walker){this.walkers.push({x,y,color:m.color,walked:m.pos,subject:{id:m,kind:'commuter',x,y,z}});continue;}
   if(m.bus){
    const subject:VehicleSubject={id:m,kind:m.bus.ferry?'ferry':m.bus.tram?'tram':'bus',line:m.bus.name,x,y,z,alongX};
    this.followSubjects.push(subject);
    if(!m.bus.ferry){this.surfaceTransit.push({x,y,z,alongX,forward,color:m.color,tram:!!m.bus.tram,subject});continue;}
   }
   const p=point(x,y);
   if(this.night>.25){
    const length=m.bus ? .62 : m.truck ? .4 : m.van ? .3 : .22;
    vehicleLights(g,p.x,p.y,alongX,forward,length,this.night,z);
   }
   if(m.bus)ferry(g,p.x,p.y,alongX,m.color);
   else if(m.truck){
    this.followSubjects.push({id:m,kind:m.garbage?'garbage':'truck',x,y,z});
    truck(g,p.x,p.y,alongX,m.color,m.garbage,forward,z);
   }else (m.van?van:car)(g,p.x,p.y,alongX,m.color,forward,z);
  }
 }
}
export function drawSurfaceTransit(g:Graphics,m:SurfaceTransit,facing:Facing,night:number){
 const p=viewTile(m.x,m.y,facing),z=m.z??0;
 vehicleLights(g,p.x,p.y,m.alongX,m.forward,m.tram?TRAM_HALF_LENGTH:BUS_LENGTH,night,z);
 (m.tram?tram:bus)(g,p.x,p.y,m.alongX,m.color,m.forward,z);
}
const TRAM_HALF_LENGTH=.5,TRAM_HALF_WIDTH=.13;
export function surfaceTransitFootprint(m:SurfaceTransit,facing:Facing){
 const {x,y}=viewTile(m.x,m.y,facing),l=m.tram?TRAM_HALF_LENGTH:BUS_LENGTH,w=m.tram?TRAM_HALF_WIDTH:BUS_WIDTH;
 const hx=m.alongX?l:w,hy=m.alongX?w:l;
 return {x:x-hx,y:y-hy,w:2*hx,d:2*hy};
}
export function vehicleLights(g: Graphics, x: number, y: number, alongX: boolean, forward: boolean, length: number, night: number, zOff = 0) {
 if(night<=.25)return;
 const alpha=(night-.25)/.75, dir=forward?1:-1;
 const p=(along:number,across:number,z=0)=>iso(x+(alongX?dir*along:across),y+(alongX?across:dir*along),z+zOff);
 const cone=(reach:number,spread:number,opacity:number)=>{
  const a=p(length-.04,0,3),b=p(length+reach*.84,-spread*.76),c=p(length+reach,-spread*.33),
   d=p(length+reach,spread*.33),e=p(length+reach*.84,spread*.76);
  g.poly([a.x,a.y,b.x,b.y,c.x,c.y,d.x,d.y,e.x,e.y]).fill({color:0xffdd8a,alpha:opacity*alpha});
 };
 cone(1.22,.37,.20);cone(.79,.23,.24);
 for(const side of [-.085,.085]){
  const front=p(length+.045,side,3),rear=p(-length-.06,side,3);
  g.circle(front.x,front.y,1.65).fill({color:0xffecae,alpha:.85*alpha});
  g.circle(rear.x,rear.y,2.4).fill({color:0xf77973,alpha:.20*alpha});
  g.circle(rear.x,rear.y,1.25).fill({color:0xff756a,alpha:.72*alpha});
 }
}
type Faces = ReturnType<typeof faces>;
const boxer = (g: Graphics, zOff = 0) => (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, c: Faces) => {
 const b0 = z0 + zOff, b1 = z1 + zOff;
 const q = (pts: { x: number; y: number }[], col: number) => g.poly(pts.flatMap(p => [p.x, p.y])).fill(col).stroke({ color: INK, width: 1, join: 'round' });
 q([iso(x0, y1, b1), iso(x1, y1, b1), iso(x1, y1, b0), iso(x0, y1, b0)], c.left);
 q([iso(x1, y0, b1), iso(x1, y1, b1), iso(x1, y1, b0), iso(x1, y0, b0)], c.right);
 q([iso(x0, y0, b1), iso(x1, y0, b1), iso(x1, y1, b1), iso(x0, y1, b1)], c.top);
};
// A moving van: a cream box body behind a small coloured cab.
function van(g: Graphics, cx: number, cy: number, alongX: boolean, color: number, forward = true, zOff = 0) {
 const box = boxer(g, zOff), hx = alongX ? .3 : .13, hy = alongX ? .13 : .3;
 const s = iso(cx+.05, cy+.05, zOff); g.ellipse(s.x, s.y, 12, 5).fill({ color: 0x7a6258, alpha: .18 });
 box(cx-hx, cy-hy, cx+hx, cy+hy, 1, 5, faces(color));
 box(cx-hx*(alongX&&!forward?.35:.95),cy-hy*(!alongX&&!forward?.35:.95),cx+hx*(alongX&&forward?.35:.95),cy+hy*(!alongX&&forward?.35:.95),5,13, faces(0xfdfaf2));
}
// A truck (#103 step 4): a long container in a soft colour behind a cream cab, a little larger than a van.
const TRUCK_COLORS = [0xdf8a86, 0x8496c4, 0x76b094, 0xeabf6c, 0xe8a15a];
function truck(g: Graphics, cx: number, cy: number, alongX: boolean, color: number, garbage = false, forward = true, zOff = 0) {
 const box = boxer(g, zOff), hx = alongX ? .4 : .14, hy = alongX ? .14 : .4;
 const s = iso(cx+.05, cy+.05, zOff); g.ellipse(s.x, s.y, 15, 6).fill({ color: 0x7a6258, alpha: .2 });
 const part=(a:number,b:number,h:number,c:Faces)=>{
  const lo=forward?a:-b,hi=forward?b:-a;
  box(cx+hx*(alongX?lo:-1),cy+hy*(alongX?-1:lo),cx+hx*(alongX?hi:1),cy+hy*(alongX?1:hi),1,h,c);
 };
 const cab=()=>part(.45,1,9,{top:0xfdfaf2,left:0xf3ead8,right:0xcfe3f7});
 if(!forward)cab();
 part(-1,.4,14,faces(color));
 if(forward)cab();
 if(garbage){garbageMark(g,cx,cy,zOff);part(-1,-.5,10,faces(0xd7d5c7));}
}
function garbageMark(g:Graphics,cx:number,cy:number,zOff=0){const p=iso(cx,cy,16+zOff);g.circle(p.x,p.y,3).fill(0xf9f6df);}
// A bus (#57): a long body in its line's colour with a band of windows and a white roof.
const BUS_LENGTH = .42, BUS_WIDTH = .14;
const BUS_BOXES = [[1,6,1],[6,11,1],[11,12.5,.96]] as const;
function hitsBody(p:{x:number;y:number},hx:number,hy:number,boxes:readonly (readonly [number,number,number])[]){
 // At height z the same screen pixel projects to (p.x+z/32, p.y+z/32).
 return boxes.some(([bottom,top,scale]) =>
  Math.max(bottom,32*(-hx*scale-p.x),32*(-hy*scale-p.y))<=Math.min(top,32*(hx*scale-p.x),32*(hy*scale-p.y)));
}
export function hitsBus(dx: number, dy: number, alongX: boolean) {
 return hitsBody(uniso(dx,dy),alongX?BUS_LENGTH:BUS_WIDTH,alongX?BUS_WIDTH:BUS_LENGTH,BUS_BOXES);
}
function bus(g: Graphics, cx: number, cy: number, alongX: boolean, color: number, _forward = true, zOff = 0) {
 const box = boxer(g, zOff), hx = alongX ? BUS_LENGTH : BUS_WIDTH, hy = alongX ? BUS_WIDTH : BUS_LENGTH;
 const s = iso(cx+.05, cy+.05, zOff); g.ellipse(s.x, s.y, 16, 6).fill({ color: 0x7a6258, alpha: .2 });
 const colors = [faces(color), { top: 0xfdfaf2, left: 0xcfe3f7, right: 0xb4c8ee }, faces(0xfdfaf2)];
 BUS_BOXES.forEach(([bottom,top,scale],i) => box(cx-hx*scale,cy-hy*scale,cx+hx*scale,cy+hy*scale,bottom,top,colors[i]));
}
function ferry(g: Graphics, cx: number, cy: number, alongX: boolean, color: number) {
 const box = boxer(g), hx = alongX ? .62 : .26, hy = alongX ? .26 : .62;
 const p = iso(cx, cy); g.ellipse(p.x, p.y+2, 23, 9).fill({color:0xfdfaf2,alpha:.35});
 box(cx-hx,cy-hy,cx+hx,cy+hy,0,6,faces(color));
 box(cx-hx*.8,cy-hy*.8,cx+hx*.8,cy+hy*.8,6,9,faces(0xfdfaf2));
 box(cx-hx*.45,cy-hy*.45,cx+hx*.45,cy+hy*.45,9,17,{top:0xfdfaf2,left:0xcfe3f7,right:0xb4c8ee});
 box(cx-.06,cy-.06,cx+.06,cy+.06,17,6,faces(color));
}
function metroTrain(g: Graphics, path: number[], pos: number, n: number, color: number, facing: Facing) {
 const box=boxer(g),space=Math.min(.64,(path.length-1)/2),center=Math.max(space,Math.min(path.length-1-space,pos));
 for(const off of [-space,0,space]){
  const t=Math.max(0,Math.min(path.length-1.001,center+off)),k=Math.floor(t),f=t-k,a=path[k],b=path[k+1],dx=b%n-a%n,dy=Math.floor(b/n)-Math.floor(a/n);
  const {x,y}=viewTile(a%n+.5+dx*f,Math.floor(a/n)+.5+dy*f,facing),alongX=(dx!==0)!==swapsAxes(facing),hx=alongX?.29:.13,hy=alongX?.13:.29;
  box(x-hx,y-hy,x+hx,y+hy,1,5,faces(color));
  box(x-hx,y-hy,x+hx,y+hy,5,10,{top:0xf4f0ff,left:0xc9e6f4,right:0x8faecf});
  const p=iso(x,y,11);g.moveTo(p.x-5,p.y).lineTo(p.x+5,p.y).stroke({color:0xffffff,width:1.4});
 }
}
function train(g: Graphics, cx: number, cy: number, alongX: boolean, zOff = 0) {
 for (const off of [-.48,.48]) {
  const x=cx+(alongX?off:0),y=cy+(alongX?0:off); bus(g,x,y,alongX,0x789d85,true,zOff);
  const p=iso(x,y,5+zOff);g.moveTo(p.x-11,p.y).lineTo(p.x+11,p.y).stroke({color:0xe7c583,width:2});
 }
}
// A tram (#108 step 2): two short cars on one bogie, lower body in the line's colour, a cream window band and roof, and a
// pantograph on the front car.
const TRAM_CARS=[[-TRAM_HALF_LENGTH,-.02],[.02,TRAM_HALF_LENGTH]] as const;
const TRAM_BOXES=[BUS_BOXES[0],BUS_BOXES[1],[11,12.5,.92]] as const;
export function hitsTram(dx:number,dy:number,alongX:boolean){
 const p=uniso(dx,dy),w=TRAM_HALF_WIDTH;
 return TRAM_CARS.some(([a,b])=>{
  const c=(a+b)/2,l=(b-a)/2;
  return hitsBody({x:p.x-(alongX?c:0),y:p.y-(alongX?0:c)},alongX?l:w,alongX?w:l,TRAM_BOXES);
 });
}
function tram(g: Graphics, cx: number, cy: number, alongX: boolean, color: number, forward = true, zOff = 0) {
 const box = boxer(g, zOff), L = TRAM_HALF_LENGTH, W = TRAM_HALF_WIDTH, s = iso(cx+.05, cy+.05, zOff); g.ellipse(s.x, s.y, 20, 7).fill({ color: 0x7a6258, alpha: .2 });
 const colors=[faces(color),{top:0xfdfaf2,left:0xcfe3f7,right:0xb4c8ee},faces(0xfdfaf2)];
 for(const [a,b] of TRAM_CARS){
  const c=(a+b)/2,l=(b-a)/2,x=cx+(alongX?c:0),y=cy+(alongX?0:c),hx=alongX?l:W,hy=alongX?W:l;
  TRAM_BOXES.forEach(([bottom,top,scale],i)=>box(x-hx*scale,y-hy*scale,x+hx*scale,y+hy*scale,bottom,top,colors[i]));
 }
 const front=L*.5*(forward?1:-1),p=iso(alongX?cx+front:cx,alongX?cy:cy+front,zOff);
 g.moveTo(p.x-4, p.y-12.5).lineTo(p.x, p.y-18).lineTo(p.x+4, p.y-12.5).stroke({ color: INK, width: 1 });
 g.moveTo(p.x-5, p.y-18).lineTo(p.x+5, p.y-18).stroke({ color: INK, width: 1.2 });
}
function car(g: Graphics, cx: number, cy: number, alongX: boolean, color: number, _forward = true, zOff = 0) {
 const hx = alongX ? .22 : .12, hy = alongX ? .12 : .22, f = faces(color), box = boxer(g, zOff);
 const s = iso(cx+.05, cy+.05, zOff); g.ellipse(s.x, s.y, 9, 4).fill({ color: 0x7a6258, alpha: .28 });
 box(cx-hx, cy-hy, cx+hx, cy+hy, 1, 6, f);
 const ix = alongX ? hx*.55 : hx*.8, iy = alongX ? hy*.8 : hy*.55;
 box(cx-ix, cy-iy, cx+ix, cy+iy, 6, 10, { top: f.top, left: 0xcfe3f7, right: 0xb4c8ee });
}
// Legs swing with distance walked; the body bobs a little at each step.
export function drawWalker(g: Graphics, x: number, y: number, shirt: number, walked: number, project = iso) {
 const p = project(x, y), swing = Math.sin(walked*22)*1.6;
 g.ellipse(p.x+1.5, p.y, 3, 1.3).fill({ color: 0x7a6258, alpha: .18 });
 g.roundRect(p.x-1.6+swing*.5, p.y-7, 1.6, 7, .8).fill(0x6e5e66); g.roundRect(p.x-swing*.5, p.y-7, 1.6, 7, .8).fill(0x6e5e66);
 p.y -= Math.abs(swing)*.3;
 g.roundRect(p.x-2.3, p.y-12.5, 4.6, 6.5, 1.6).fill(shirt).stroke({ color: INK, width: .8 });
 g.circle(p.x, p.y-15, 2.4).fill(0xf6d2b8).stroke({ color: INK, width: .8 });
}
