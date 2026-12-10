// Sampled lives, not simulated residents. Routes and the random stream belong only to the picture.
import type { Graphics } from 'pixi.js';
import { housesPeople, residentsOf, roadConnected, ZONE_OF, iso, type Building, type City } from './core';
import { readAge } from './age';
import { buildingAccess, roadAccess, findPath, neighbours, type Trip } from './traffic';
import { decorOf } from './decor';
import { drawWalker } from './vehicles';
import { INK } from './art';
import type { WalkerSubject } from './followcam';
import { reach, ROAD_REACH, SERVICES, type AnalysisView } from './sim';
import { LARGE } from './large';
import { sampleStreetTrips, stopDemand, streetRandom, tripPool } from './streetmotion';

export type PedestrianKind = 'child' | 'elder' | 'adult';
export type LifeRoute = { kind: PedestrianKind; path: number[]; phase: number; sitting: boolean; destination: number; passenger?: 'outbound' | 'homeward' };
export type LifeWalker = { kind?: PedestrianKind; x: number; y: number; color: number; walked: number; sitting?: boolean; bag?: boolean; subject: WalkerSubject };
const routeKey = (r: LifeRoute) => `${r.kind}:${r.destination}:${r.phase}:${r.sitting}:${r.passenger}:${r.path.join(',')}`;
export const MAX_LIFE_GROUP = 60, PEOPLE_PER_WALKER = 8;
const MAX_PASSENGER_WALKERS = 80, RIDERS_PER_WALKER = 2, MAX_WAITING_AT_STOP = 8;
const MAX_STROLLERS = 60, RESIDENTS_PER_STROLLER = 3, MAX_STROLLERS_PER_PARK = 16;
type StreetLife = Pick<AnalysisView, 'street' | 'coverage' | 'transit' | 'traffic'>;
export function lifeBucket(time: number): PedestrianKind | null {
 const hour = ((time*24%24)+24)%24;
 return hour >= 7 && hour < 9 ? 'child' : hour >= 9 && hour < 17 ? 'elder' : hour >= 17 && hour < 19 ? 'adult' : null;
}
function schoolRoads(city: City, school: Building, radius: number) {
 const paths = new Map<number, number>(), q: number[] = [], n = city.size;
 for (let y = school.y; y < school.y+school.d; y++) for (let x = school.x; x < school.x+school.w; x++) {
  const i = y*n+x;
  for (const j of neighbours(i, n)) if (j >= 0 && city.roads[j] && roadConnected(city, i, j) && !paths.has(j)) { paths.set(j, -1); q.push(j); }
 }
 const distances = new Map(q.map(i => [i, 0]));
 for (let h = 0; h < q.length; h++) {
  const i = q[h], d = distances.get(i)!;
  if (d >= radius+ROAD_REACH) continue;
  for (const j of neighbours(i, n)) if (j >= 0 && city.roads[j] && !paths.has(j) && roadConnected(city, i, j)) {
   paths.set(j, i); distances.set(j, d+1); q.push(j);
  }
 }
 return { paths, distances };
}

function schoolRoute(city: City, home: Building, start: number, schools: Building[], budget: number, coverage: StreetLife['coverage'] | undefined,
 cache: Map<number, { reach: Float32Array; roads: ReturnType<typeof schoolRoads> }>) {
 const i = home.y*city.size+home.x;
 let found: { path: number[]; destination: number } | null = null;
 for (const school of schools) {
  const kind = school.kind as 'school' | 'highschool';
  if (coverage && !coverage[kind][i]) continue;
  let data = cache.get(school.id);
  if (!data) {
   const radius = Math.round((kind === 'school' ? SERVICES.school.radius : LARGE.highschool.radius)*Math.sqrt(budget));
   data = { reach: reach(city, radius, [school]), roads: schoolRoads(city, school, radius) };
   cache.set(school.id, data);
  }
  const { paths, distances } = data.roads, distance = distances.get(start);
  if (!data.reach[i] || distance === undefined || (found && distance >= found.path.length-1)) continue;
  const path = [start];
  for (let at = paths.get(start)!; at >= 0; at = paths.get(at)!) path.push(at);
  found = { path, destination: school.id };
 }
 return found;
}

export function samplePedestrians(city: City, time: number, reducedMotion: boolean, seed = 11, analysis?: StreetLife, schoolBudget = 1): LifeRoute[] {
 const kind = lifeBucket(time);
 if (reducedMotion || !kind) return [];
 if (kind === 'elder') return sampleParkStrolls(city, seed);
 const passengers = samplePassengerWalks(city, time, analysis?.street?.homeToStop ?? [], seed);
 if (kind === 'adult') return passengers;
 const buildings = [...city.buildings.values()], homes = buildings.filter(b => housesPeople(ZONE_OF[b.kind]) && residentsOf(b) > 0);
 const weighted = homes.map(b => ({ b, n: residentsOf(b)*readAge(b)[0] })).filter(v => v.n > 0);
 const total = weighted.reduce((s, v) => s+v.n, 0), want = Math.min(MAX_LIFE_GROUP, Math.round(total/PEOPLE_PER_WALKER));
 if (!want) return passengers;
 const schools = buildings.filter(b => b.kind === 'school' || b.kind === 'highschool').sort((a,b) => a.id-b.id);
 if (!schools.length) return passengers;
 const access = roadAccess(city, 3), out: LifeRoute[] = [];
 const rand = streetRandom(seed), schoolCache = new Map<number, { reach: Float32Array; roads: ReturnType<typeof schoolRoads> }>();
 const routeCache = new Map<number, { path: number[]; destination: number } | null>();
 let chosen: { path: number[]; destination: number } | null = null;
 for (let i = 0; i < want; i++) {
  if (i%3 === 0 || !chosen) {
   let pick = rand()*total;
   const home = weighted.find(v => (pick -= v.n) <= 0)?.b ?? weighted[weighted.length-1].b;
   if (!routeCache.has(home.id)) {
    routeCache.set(home.id, schoolRoute(city, home, buildingAccess(city, home, access), schools, schoolBudget, analysis?.coverage, schoolCache));
   }
   chosen = routeCache.get(home.id) ?? null;
  }
  if (chosen) out.push({ kind, ...chosen, phase:Math.floor(i/3)*.19+(i%3)*.18/Math.max(1,chosen.path.length-1), sitting:false });
 }
 out.push(...passengers);
 return out;
}

function sampleParkStrolls(city: City, seed: number): LifeRoute[] {
 const homes: Building[] = [], parks: Building[] = [];
 for (const b of city.buildings.values()) {
  if (housesPeople(ZONE_OF[b.kind]) && residentsOf(b) > 0) homes.push(b);
  else if (b.kind==='park' || b.kind==='citypark' || decorOf(b)?.id==='plaza') parks.push(b);
 }
 const pool = tripPool(homes.map((b,i)=>({from:i,to:i,n:residentsOf(b)*readAge(b)[2]})));
 if (!parks.length || !pool.total) return [];
 const rand = streetRandom(seed), access = roadAccess(city, 3), cost = new Float32Array(city.roads.length);
 const destinations = parks.map(b=>({b,t:buildingAccess(city,b,access)})).filter(p=>p.t>=0);
 const routes = new Map<number,{path:number[];destination:number}|null>(), groups = new Map<number,number>(), out: LifeRoute[] = [];
 const distance = (a: Building,b: Building) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
 const want = Math.min(MAX_STROLLERS,Math.round(pool.total/RESIDENTS_PER_STROLLER));
 for (let i=0; i<want; i++) {
  const home=homes[pool.pick(rand()).from];
  if (!routes.has(home.id)) {
   const h=buildingAccess(city,home,access);
   let route=null;
   if (h>=0) for (const {b,t} of [...destinations].sort((a,b)=>distance(home,a.b)-distance(home,b.b)||a.b.id-b.b.id)) {
    const path=findPath(city,cost,h,t);
    if (path) { route={path,destination:b.id}; break; }
   }
   routes.set(home.id,route);
  }
  const route=routes.get(home.id);
  if (!route) continue;
  const count=groups.get(route.destination)??0;
  if (count>=MAX_STROLLERS_PER_PARK) continue;
  groups.set(route.destination,count+1);
  const sitting=count%4===0 || route.path.length<2;
  out.push({kind:'elder',...route,phase:sitting ? count/MAX_STROLLERS_PER_PARK : rand(),sitting});
 }
 return out;
}

function samplePassengerWalks(city: City, time: number, trips: readonly Trip[], seed: number): LifeRoute[] {
 const sampled = sampleStreetTrips(tripPool(trips), time, MAX_PASSENGER_WALKERS, 'commute', seed, RIDERS_PER_WALKER);
 if (!sampled.length) return [];
 const cost = new Float32Array(city.roads.length), routes = new Map<number, number[] | null>(), out: LifeRoute[] = [];
 for (const t of sampled) {
  const key = t.from*city.roads.length+t.to;
  if (!routes.has(key)) routes.set(key, findPath(city, cost, t.from, t.to));
  const path = routes.get(key);
  if (path && path.length > 1) out.push({ kind:'adult', path, phase:out.length*.237%1, sitting:false, destination:-1, passenger:t.back ? 'homeward' : 'outbound' });
 }
 return out;
}

export class Pedestrians {
 private routes: LifeRoute[] = [];
 private strolls: LifeRoute[] = [];
 private journeys = new WeakMap<LifeRoute, { lap: number }>();
 private city: City | null = null;
 private bucket: PedestrianKind | null = null;
 private version = -1;
 private analysis?: StreetLife;
 private schoolBudget = 1;
 private waiting: LifeWalker[] = [];
 private age = 0;
 private elapsed = 0;
 walkers: LifeWalker[] = [];
 reset() { this.routes = []; this.strolls = []; this.walkers = []; this.waiting = []; this.analysis = undefined; this.city = null; this.age = 0; this.elapsed = 0; }
 update(city: City, version: number, time: number, dt: number, running: boolean, reduced: boolean, analysis?: StreetLife, schoolBudget = 1) {
  if (reduced) { this.reset(); return; }
  this.age += dt;
  const bucket = lifeBucket(time);
  if (city !== this.city || bucket !== this.bucket || schoolBudget !== this.schoolBudget || ((version !== this.version || analysis !== this.analysis) && this.age >= 5)) {
   const previous = city===this.city ? new Map(this.routes.map(r => [routeKey(r),r])) : null;
   if (city!==this.city || version!==this.version || (bucket && !this.bucket)) {
    this.strolls = bucket ? sampleParkStrolls(city,11) : [];
   }
   const active = bucket && bucket!=='elder' ? samplePedestrians(city,time,false,11,analysis,schoolBudget) : [];
   if (bucket) active.push(...this.strolls);
   this.routes = active.map(r => previous?.get(routeKey(r)) ?? r);
   if (city!==this.city || analysis!==this.analysis) this.waiting = waitingPassengers(city,analysis);
   this.analysis = analysis; this.schoolBudget = schoolBudget;
   this.city = city; this.bucket = bucket; this.version = version; this.age = 0;
  }
  if (running) this.elapsed += dt;
  this.walkers = this.routes.map<LifeWalker>(r => {
   const destination = city.buildings.get(r.destination), len = r.path.length;
   if (r.kind === 'elder' && destination && r.sitting) {
    const park = destination;
    const phase = r.phase*Math.PI*2+(r.sitting ? 0 : this.elapsed*.25);
    const x = park.x+.2+(park.w-.4)*r.phase+(r.sitting ? 0 : Math.sin(phase)*.25), y = park.y+park.d-.12+Math.cos(phase)*.18;
    return { kind: r.kind, x, y, color: 0xa894cc, walked: r.sitting ? 0 : this.elapsed*.25, sitting: r.sitting, subject: {id:r,kind:r.sitting?'sitting':'elder',x,y} };
   }
   const length = Math.max(1, len-1), distance = r.phase*length+this.elapsed*.65, lap = Math.floor(distance/length);
   let journey = this.journeys.get(r);
   if (!journey || journey.lap!==lap) { journey = { lap }; this.journeys.set(r,journey); }
   const pos = distance%length, k = Math.floor(pos), a = r.path[k], b = r.path[Math.min(k+1, len-1)];
   const f = pos-k, n = city.size;
   const x = a%n+(b%n-a%n)*f+.35, y = Math.floor(a/n)+(Math.floor(b/n)-Math.floor(a/n))*f+.35;
   return { kind: r.kind, x, y, color: r.kind === 'child' ? 0x76b094 : r.kind==='elder' ? 0xa894cc : 0x8496c4, walked: pos, subject:{id:journey,kind:r.passenger ?? r.kind,x,y,destination:destination?.kind==='highschool'?'highschool':undefined} };
  }).concat(this.waiting);
 }
}

function waitingPassengers(city: City, analysis?: StreetLife): LifeWalker[] {
 const out: LifeWalker[] = [], counts = new Map<number, number>();
 analysis?.transit.plan.lines.forEach((line, i) => {
  const segments = analysis.traffic.transit.segments[i];
  if (!line.ok || !segments) return;
  line.at.forEach((at, j) => {
   const stop = line.stops[j], before = counts.get(stop) ?? 0;
   counts.set(stop, before+stopDemand(segments, at));
  });
 });
 for (const [id, count] of counts) {
  const b = city.buildings.get(id);
  if (!b) continue;
  for (let i = 0; i < Math.min(MAX_WAITING_AT_STOP, Math.ceil(count/RIDERS_PER_WALKER)); i++) {
   const x = b.x+.18+(i%3)*.28, y = b.y+b.d-.12-Math.floor(i/3)*.22;
   out.push({x,y,color:0x8496c4,walked:0,subject:{id:{},kind:'waiting',x,y}});
  }
 }
 return out;
}
const UMBRELLAS = [0xe07a7a, 0x7f98d0, 0xf0c95c, 0x7cbf95, 0xfdfaf2];
function umbrella(g: Graphics, x: number, y: number, r: number, color: number) {
 g.moveTo(x, y).lineTo(x, y+r*.9).stroke({ color: INK, width: .8 });
 g.moveTo(x-r, y).arc(x, y, r, Math.PI, 0).closePath().fill(color).stroke({ color: INK, width: .8 });
}
export function drawLifeWalker(g: Graphics, w: LifeWalker, project = iso, rain = false) {
 if (rain && !(w.kind === 'elder' && w.sitting)) {
  drawLifeWalker(g, w, project);
  const p = project(w.x, w.y), child = w.kind === 'child';
  umbrella(g, p.x+.5, p.y-(child ? 15 : 20), child ? 5 : 7, UMBRELLAS[w.color%UMBRELLAS.length]);
  return;
 }
 if (w.kind === 'elder' && w.sitting) {
  const p = project(w.x, w.y);
  g.moveTo(p.x-5, p.y-4).lineTo(p.x+5, p.y-4).moveTo(p.x-4, p.y-4).lineTo(p.x-4, p.y+1).moveTo(p.x+4, p.y-4).lineTo(p.x+4, p.y+1).stroke({ color: 0x956f50, width: 1.8 });
  g.moveTo(p.x-1, p.y-4).lineTo(p.x+4, p.y-3).lineTo(p.x+5, p.y).stroke({ color: 0x6e5e66, width: 2 });
  g.roundRect(p.x-2, p.y-10, 4, 6, 1.5).fill(w.color);
  g.circle(p.x, p.y-12, 2.4).fill(0xf6d2b8);
  g.ellipse(p.x, p.y-13, 2.6, 1.6).fill(0xc8c4c5);
  g.moveTo(p.x+3, p.y-7).lineTo(p.x+6, p.y).stroke({ color: 0x795f4c, width: 1.3 });
  return;
 }
 if (w.kind !== 'child') {
  drawWalker(g, w.x, w.y, w.color, w.walked, project);
  if (w.bag) {
   const p = project(w.x, w.y), y = p.y-6+Math.sin(w.walked*20);
   g.circle(p.x+4,y-2,1.4).stroke({color:INK,width:.7});
   g.roundRect(p.x+2,y-1,4,5,.5).fill(0xe6ad45).stroke({color:INK,width:.6});
  }
  if (w.kind === 'elder') {
   const p = project(w.x, w.y);
   g.ellipse(p.x, p.y-16, 2.6, 1.6).fill(0xc8c4c5);
   g.moveTo(p.x+3, p.y-8).lineTo(p.x+5, p.y).stroke({ color: 0x795f4c, width: 1.3 });
  }
  return;
 }
 const p = project(w.x, w.y), swing = Math.sin(w.walked*22);
 g.ellipse(p.x, p.y, 2.5, 1).fill({ color: 0x7a6258, alpha: .18 });
 g.moveTo(p.x-1, p.y-5).lineTo(p.x-1+swing, p.y).moveTo(p.x+1, p.y-5).lineTo(p.x+1-swing, p.y).stroke({ color: 0x6e5e66, width: 1.3 });
 g.roundRect(p.x-2, p.y-9, 4, 5, 1).fill(w.color);
 g.roundRect(p.x-3, p.y-8, 2, 4, .7).fill(0xe6ad45);
 g.circle(p.x, p.y-11, 2).fill(0xf6d2b8);
 g.ellipse(p.x, p.y-12.5, 3, 1.5).fill(0xf5d04f).stroke({ color: 0x8f753e, width: .5 });
}
