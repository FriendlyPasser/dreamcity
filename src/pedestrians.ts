// Sampled lives, not simulated residents. Routes and the random stream belong only to the picture.
import type { Graphics } from 'pixi.js';
import { housesPeople, offersJobs, residentsOf, uses, occOf, ZONE_OF, iso, type Building, type City } from './core';
import { readAge } from './age';
import { buildingAccess, roadAccess, findPath } from './traffic';
import { decorOf } from './decor';
import { drawWalker } from './vehicles';
import { INK } from './art';
import type { WalkerSubject } from './followcam';

export type PedestrianKind = 'child' | 'elder' | 'adult';
export type LifeRoute = { kind: PedestrianKind; path: number[]; phase: number; sitting: boolean; destination: number };
export type LifeWalker = { kind?: PedestrianKind; x: number; y: number; color: number; walked: number; sitting?: boolean; subject: WalkerSubject };
const routeKey = (r: LifeRoute) => `${r.kind}:${r.destination}:${r.phase}:${r.sitting}:${r.path.join(',')}`;
export const MAX_LIFE_GROUP = 40, PEOPLE_PER_WALKER = 8;
export function lifeBucket(time: number): PedestrianKind | null {
 const hour = ((time*24%24)+24)%24;
 return hour >= 7 && hour < 9 ? 'child' : hour >= 9 && hour < 17 ? 'elder' : hour >= 17 && hour < 19 ? 'adult' : null;
}
export function samplePedestrians(city: City, time: number, reducedMotion: boolean, seed = 11): LifeRoute[] {
 const kind = lifeBucket(time);
 if (reducedMotion || !kind) return [];
 const buildings = [...city.buildings.values()], homes = buildings.filter(b => housesPeople(ZONE_OF[b.kind]) && residentsOf(b) > 0);
 const group = kind === 'child' ? 0 : kind === 'adult' ? 1 : 2;
 const weighted = homes.map(b => ({ b, n: residentsOf(b)*readAge(b)[group] })).filter(v => v.n > 0);
 const total = weighted.reduce((s, v) => s+v.n, 0), want = Math.min(MAX_LIFE_GROUP, Math.round(total/PEOPLE_PER_WALKER));
 if (!want) return [];
 const schools = buildings.filter(b => b.kind === 'school' || b.kind === 'highschool');
 const parks = buildings.filter(b => b.kind === 'park' || b.kind === 'citypark' || decorOf(b)?.id === 'plaza');
 const jobs = buildings.filter(b => offersJobs(ZONE_OF[b.kind]) && (uses(b).c+uses(b).i)*occOf(b) > 0);
 if (!(kind === 'child' ? schools : kind === 'elder' ? parks : jobs).length) return [];
 const access = roadAccess(city, 3), cost = new Float32Array(city.size*city.size).fill(1), out: LifeRoute[] = [];
 const rand = () => { seed = Math.imul(1664525, seed)+1013904223|0; return (seed>>>0)/4294967296; };
 const routeCache = new Map<number, { path: number[]; destination: number } | null>();
 const distance = (a: Building, b: Building) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
 let chosen: { path: number[]; destination: number } | null = null;
 for (let i = 0; i < want; i++) {
  if (kind !== 'child' || i%3 === 0 || !chosen) {
   let pick = rand()*total;
   const home = weighted.find(v => (pick -= v.n) <= 0)?.b ?? weighted[weighted.length-1].b;
   if (!routeCache.has(home.id)) {
    const targets = [...(kind === 'child' ? schools : kind === 'elder' ? parks : jobs)].sort((a, b) => distance(home, a)-distance(home, b) || a.id-b.id);
    let found: typeof chosen = null;
    const h = buildingAccess(city, home, access);
    for (const target of targets) {
     const t = buildingAccess(city, target, access);
     if (h < 0 || t < 0) continue;
     const path = findPath(city, cost, kind === 'adult' ? t : h, kind === 'adult' ? h : t);
     if (path) { found = { path, destination: target.id }; break; }
    }
    routeCache.set(home.id, found);
   }
   chosen = routeCache.get(home.id) ?? null;
  }
  if (chosen) {
   const neighbours = kind === 'elder' ? out.filter(r => r.destination === chosen!.destination).length : 0;
   if (kind === 'elder' && neighbours >= 8) continue;
   out.push({ kind, ...chosen, phase: kind === 'child' ? Math.floor(i/3)*.19+(i%3)*.18/Math.max(1, chosen.path.length-1) : kind === 'elder' ? neighbours/8 : rand(), sitting: kind === 'elder' && neighbours%2 === 0 });
  }
 }
 return out;
}

export class Pedestrians {
 private routes: LifeRoute[] = [];
 private journeys = new WeakMap<LifeRoute, { lap: number }>();
 private city: City | null = null;
 private bucket: PedestrianKind | null = null;
 private version = -1;
 private age = 0;
 private elapsed = 0;
 walkers: LifeWalker[] = [];
 reset() { this.routes = []; this.walkers = []; this.city = null; this.age = 0; this.elapsed = 0; }
 update(city: City, version: number, time: number, dt: number, running: boolean, reduced: boolean) {
  if (reduced) { this.reset(); return; }
  this.age += dt;
  const bucket = lifeBucket(time);
  if (city !== this.city || bucket !== this.bucket || (version !== this.version && this.age >= 5)) {
   const previous = city===this.city && bucket===this.bucket ? new Map(this.routes.map(r => [routeKey(r),r])) : null;
   this.routes = samplePedestrians(city, time, false).map(r => previous?.get(routeKey(r)) ?? r);
   this.city = city; this.bucket = bucket; this.version = version; this.age = 0;
  }
  if (running) this.elapsed += dt;
  this.walkers = this.routes.map(r => {
   const destination = city.buildings.get(r.destination), len = r.path.length;
   if (r.kind === 'elder' && destination) {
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
   return { kind: r.kind, x, y, color: r.kind === 'child' ? 0x76b094 : 0x8496c4, walked: pos, subject:{id:journey,kind:r.kind,x,y,destination:destination?.kind==='highschool'?'highschool':undefined} };
  });
 }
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
