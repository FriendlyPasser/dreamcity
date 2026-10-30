// Presentation-only cars and pedestrians, sampled from commute trips and routed with A*. Not saved, not simulated.
// Moving vans (#53) carry the day's newcomers in from a city gate and leavers out to one; they never count as commuters.
import type { Graphics } from 'pixi.js';
import { iso, type City } from './core';
import { findPath, type Traffic, type Trip } from './traffic';
import { roadSpec } from './roads';
import { INK, faces } from './art';
type Mover = { path: number[]; pos: number; speed: number; color: number; walker: boolean; wait: number; van?: boolean };
const CAR_COLORS = [0xf5b3c1, 0xa3dabd, 0xb2c4f4, 0xf7d68a, 0xcdbbf2, 0xfdfaf2, 0xdf8a86];
// Lane slot id: tile, travel direction, and which half of the tile.
function slot(path: number[], pos: number, n: number) {
 const k = Math.floor(pos), a = path[k], b = path[k+1] ?? a, d = b-a, dir = d===1 ? 0 : d===-1 ? 1 : d===n ? 2 : 3;
 return a*8+dir*2+(pos-k < .5 ? 0 : 1);
}
const SHIRTS = [0xdf8a86, 0x8496c4, 0x76b094, 0xeabf6c, 0xa894cc];
export const MAX_CARS = 260, MAX_VANS = 24, PEOPLE_PER_VAN = 6;
export class Vehicles {
 private movers: Mover[] = [];
 private source: Traffic | null = null;
 private cumulative: number[] = [];
 private seed = 1;
 private taken = new Set<number>();
 // Paths reused while the same Traffic object is current; cleared when analysis refreshes (#29).
 private paths = new Map<number, number[] | null>();
 private pathHits = 0;
 private pathMisses = 0;
 // Walkers this frame, back to front. They are tall, so main.ts sorts them in among the buildings instead of drawing them flat with the cars.
 walkers: { x: number; y: number; color: number; walked: number }[] = [];
 constructor(private g: Graphics) {}
 get count() { return this.movers.length; }
 get pathStats() { return { hits: this.pathHits, misses: this.pathMisses, size: this.paths.size }; }
 clear() { this.movers = []; this.walkers = []; this.taken.clear(); this.paths.clear(); this.pathHits = 0; this.pathMisses = 0; this.g.clear(); }
 private pathBetween(city: City, cost: Float32Array, from: number, to: number) {
  const key = from * city.size * city.size + to;
  if (this.paths.has(key)) { this.pathHits++; return this.paths.get(key)!; }
  const path = findPath(city, cost, from, to);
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
 // dt in seconds; pace 0 pauses everything. moves: the day's gate ↔ home trips (Analysis.moves).
 update(city: City, traffic: Traffic | null, dt: number, pace: number, moves: Trip[] = []) {
  if (traffic !== this.source) {
   this.source = traffic; this.cumulative = []; this.paths.clear();
   let s = 0; for (const t of traffic?.trips ?? []) this.cumulative.push(s += t.n);
  }
  const n = city.size;
  if (pace > 0 && traffic && traffic.trips.length) {
   // Keep the population of movers proportional to commuters; spawn a few per frame.
   const target = Math.min(MAX_CARS, Math.round(traffic.commuters/7)), commuting = () => this.movers.length-this.vans;
   for (let k = 0; k < 3 && commuting() < target; k++) {
    const t = this.pickTrip(traffic.trips), back = this.rand() < .5;
    const path = this.pathBetween(city, traffic.cost, back ? t.to : t.from, back ? t.from : t.to);
    if (!path || path.length < 3) continue;
    const walker = this.rand() < .25;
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
  // Advance: congested tiles slow cars sharply; walkers barely notice.
  // Cars queue: each tile has two half-tile slots per direction, and a car waits while the slot ahead is taken.
  // A car stuck for a few seconds squeezes through, so crossings can never deadlock.
  this.movers = this.movers.filter(m => {
   const k = Math.floor(m.pos), here = m.path[k];
   if (!city.roads[here] || (m.path[k+1]!==undefined && !city.roads[m.path[k+1]])) { if (!m.walker) this.taken.delete(slot(m.path, m.pos, n)); return false; }
   // Load is relative to the tile's own level (#57): a 大道 carries twice a 街道 before cars slow, and is faster when free.
   const r = roadSpec(city.roads[here]), load = traffic ? traffic.flow[here]/r.capacity : 0;
   const next = m.pos+dt*pace*m.speed/(m.walker ? 1 : r.time*(1+load*load*2.5));
   if (m.walker) { m.pos = next; return m.pos < m.path.length-1; }
   const from = slot(m.path, m.pos, n);
   if (next >= m.path.length-1) { this.taken.delete(from); return false; }
   const to = slot(m.path, next, n);
   if (to!==from && this.taken.has(to) && m.wait < 6) { m.wait += dt*pace; return true; }
   this.taken.delete(from); this.taken.add(to); m.pos = next; m.wait = 0;
   return true;
  });
  this.draw(n);
 }
 private draw(n: number) {
  const g = this.g; g.clear();
  const placed = this.movers.map(m => {
   const k = Math.floor(m.pos), f = m.pos-k, a = m.path[k], b = m.path[k+1];
   const ax = a%n, ay = (a/n)|0, bx = b%n, by = (b/n)|0, dx = bx-ax, dy = by-ay;
   // Keep right: offset perpendicular to travel; walkers hug the curb.
   const off = m.walker ? .42 : .2;
   const x = ax+.5+dx*f-dy*off, y = ay+.5+dy*f+dx*off;
   return { m, x, y, alongX: dx!==0 };
  }).sort((p, q) => p.x+p.y-(q.x+q.y));
  this.walkers = [];
  for (const p of placed) p.m.walker ? this.walkers.push({ x: p.x, y: p.y, color: p.m.color, walked: p.m.pos }) : p.m.van ? van(g, p.x, p.y, p.alongX, p.m.color) : car(g, p.x, p.y, p.alongX, p.m.color);
 }
}
type Faces = ReturnType<typeof faces>;
const boxer = (g: Graphics) => (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, c: Faces) => {
 const q = (pts: { x: number; y: number }[], col: number) => g.poly(pts.flatMap(p => [p.x, p.y])).fill(col).stroke({ color: INK, width: 1, join: 'round' });
 q([iso(x0, y1, z1), iso(x1, y1, z1), iso(x1, y1, z0), iso(x0, y1, z0)], c.left);
 q([iso(x1, y0, z1), iso(x1, y1, z1), iso(x1, y1, z0), iso(x1, y0, z0)], c.right);
 q([iso(x0, y0, z1), iso(x1, y0, z1), iso(x1, y1, z1), iso(x0, y1, z1)], c.top);
};
// A moving van: a cream box body behind a small coloured cab.
function van(g: Graphics, cx: number, cy: number, alongX: boolean, color: number) {
 const box = boxer(g), hx = alongX ? .3 : .13, hy = alongX ? .13 : .3;
 const s = iso(cx+.05, cy+.05); g.ellipse(s.x, s.y, 12, 5).fill({ color: 0x7a6258, alpha: .18 });
 box(cx-hx, cy-hy, cx+hx, cy+hy, 1, 5, faces(color));
 box(cx-hx*.95, cy-hy*.95, cx+(alongX ? hx*.35 : hx*.95), cy+(alongX ? hy*.95 : hy*.35), 5, 13, faces(0xfdfaf2));
}
function car(g: Graphics, cx: number, cy: number, alongX: boolean, color: number) {
 const hx = alongX ? .22 : .12, hy = alongX ? .12 : .22, f = faces(color), box = boxer(g);
 const s = iso(cx+.05, cy+.05); g.ellipse(s.x, s.y, 9, 4).fill({ color: 0x7a6258, alpha: .18 });
 box(cx-hx, cy-hy, cx+hx, cy+hy, 1, 6, f);
 const ix = alongX ? hx*.55 : hx*.8, iy = alongX ? hy*.8 : hy*.55;
 box(cx-ix, cy-iy, cx+ix, cy+iy, 6, 10, { top: f.top, left: 0xcfe3f7, right: 0xb4c8ee });
}
// Legs swing with distance walked; the body bobs a little at each step.
export function drawWalker(g: Graphics, x: number, y: number, shirt: number, walked: number) {
 const p = iso(x, y), swing = Math.sin(walked*22)*1.6;
 g.ellipse(p.x+1.5, p.y, 3, 1.3).fill({ color: 0x7a6258, alpha: .18 });
 g.roundRect(p.x-1.6+swing*.5, p.y-7, 1.6, 7, .8).fill(0x6e5e66); g.roundRect(p.x-swing*.5, p.y-7, 1.6, 7, .8).fill(0x6e5e66);
 p.y -= Math.abs(swing)*.3;
 g.roundRect(p.x-2.3, p.y-12.5, 4.6, 6.5, 1.6).fill(shirt).stroke({ color: INK, width: .8 });
 g.circle(p.x, p.y-15, 2.4).fill(0xf6d2b8).stroke({ color: INK, width: .8 });
}
