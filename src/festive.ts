// Presentation of festivals and event traces (#82). Draws what the sim date and sim.traces say should be on the map: lanterns
// and bunting over parks and shopping streets, 屋台 stalls with people in front of them, seasonal extras (picnic mats under
// cherry trees, snow lanterns along the streets), the marks city events left, and fireworks at festival nights. Nothing here
// touches the simulation or the save; the static parts are laid out again only when the view, the city or the day's festival
// change. Each piece (a stall, a string of lanterns, a trace) is drawn once into a texture, like the buildings in art.ts, and
// placed as sprites: hundreds of small vector shapes per frame cost a dense city about a fifth of its frame time (#82 perf).
import { Container, Graphics, Rectangle, Sprite, type Renderer, type Texture } from 'pixi.js';
import { project, viewDepth, type Facing, type Project } from './camera';
import { ZONE_OF, housesPeople, surfaceElev, type Building, type City } from './core';
import { INK } from './art';
import { hasShop } from './shops';
import { festivalOn, localFestivalLive, type FestivalId } from './festivals';
import { cultureOpen, shrineCoverage } from './neighborhood';
import type { Trace, TraceKind } from './events';

type Theme = { lantern: number[]; flag: number[]; roof: number; spark: number[] };
const THEME: Record<FestivalId, Theme> = {
 hanami: { lantern: [0xfbe3ea, 0xf6b9cb, 0xfdfaf2], flag: [0xf6b9cb, 0xfdfaf2, 0x9fd3a8], roof: 0xf2a7bd, spark: [0xffd6e4, 0xfff4c9, 0xffffff] },
 natsu: { lantern: [0xe8705f, 0xf3b45a, 0xe8705f], flag: [0xe8705f, 0x5f9fd8, 0xf6d36b, 0xfdfaf2], roof: 0x5f9fd8, spark: [0xff8a6b, 0xffd36b, 0x8fd0ff, 0xc7a5ff] },
 ginkgo: { lantern: [0xf3b45a, 0xeaa92e, 0xfdfaf2], flag: [0xf6c343, 0xe58a5a, 0xfdfaf2], roof: 0xd9874e, spark: [0xffd36b, 0xffb35a, 0xfff4c9] },
 yuki: { lantern: [0xfdfaf2, 0xf9e2b5, 0xfdfaf2], flag: [0x9fc3e8, 0xfdfaf2, 0xe8705f], roof: 0x8fa6c8, spark: [0xdcecff, 0xfff4c9, 0xbfe0ff] },
};
const SHIRTS = [0xdf8a86, 0x8496c4, 0x76b094, 0xeabf6c, 0xa894cc, 0xf2a7bd];
const hash = (v: number) => { let h = Math.imul(v+0x9e37, 2654435761)>>>0; h ^= h>>>15; h = Math.imul(h, 2246822519)>>>0; return (h^(h>>>13))>>>0; };
export type Bounds = { x0: number; y0: number; x1: number; y1: number };
export type FestiveView = { city: City; day: number; traces: Trace[]; bounds: Bounds; version: number; live: number; zoom: number; facing?: Facing };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: number };
// At most this many festival pieces in view: enough to fill a screen, few enough that a dense city keeps its frame time.
export const MAX_PIECES = 320;
type Tex = { texture: Texture; x: number; y: number };
// A piece in its three layers: on the ground under the buildings, in the air over them, and its night glow.
type Stamp = { g: Tex | null; a: Tex | null; l: Tex | null };
// Pieces of one kind come in a few looks (people, colours), picked by the tile's hash.
const LOOKS = 6, look = (h: number) => hash(1000+h%LOOKS);
class Layer {
 c = new Container(); private used = 0; private pool: Sprite[] = [];
 reset() { this.used = 0; }
 put(t: Tex | null, ox: number, oy: number) {
  if (!t) return;
  let s = this.pool[this.used];
  if (!s) { s = new Sprite(); this.pool.push(s); this.c.addChild(s); }
  s.texture = t.texture; s.position.set(ox+t.x, oy+t.y); s.visible = true; this.used++;
 }
 finish() { for (let i = this.used; i < this.pool.length; i++) this.pool[i].visible = false; }
}
export class Festive {
 private gl = new Layer(); private al = new Layer(); private ll = new Layer();
 ground = this.gl.c; air = this.al.c; glow = this.ll.c; sky = new Graphics();
 pieces = 0; marks = 0; bursts = 0; festival: FestivalId | null = null;
 snowLights: { x: number; y: number }[] = [];
 private key = ''; private sparks: Spark[] = []; private wait = .5; private seed = 7;
 // Baked pieces: festival ones are dropped when the festival changes; event traces are kept.
 private stamps = new Map<string, Stamp>(); private stampFest: FestivalId | null = null;
 constructor(private renderer?: Renderer, private bakeOpts: { resolution?: number; antialias?: boolean } = {}) {}
 get textures() { return this.stamps.size; }
 private rand() { this.seed = Math.imul(1664525, this.seed)+1013904223|0; return (this.seed>>>0)/4294967296; }
 private bake(g: Graphics): Tex | null {
  const b = g.getLocalBounds();
  if (!b.width || !this.renderer) { g.destroy(); return null; }
  const t = { texture: this.renderer.generateTexture({ target: g, frame: new Rectangle(b.x, b.y, b.width, b.height), resolution: this.bakeOpts.resolution ?? 2, antialias: this.bakeOpts.antialias ?? true }), x: b.x, y: b.y };
  g.destroy(); return t;
 }
 private stamp(key: string, draw: (g: Graphics, a: Graphics, l: Graphics) => void): Stamp {
  let st = this.stamps.get(key);
  if (!st) { const g = new Graphics(), a = new Graphics(), l = new Graphics(); draw(g, a, l); st = { g: this.bake(g), a: this.bake(a), l: this.bake(l) }; this.stamps.set(key, st); }
  return st;
 }
 private put(st: Stamp, o: { x: number; y: number }) { this.gl.put(st.g, o.x, o.y); this.al.put(st.a, o.x, o.y); this.ll.put(st.l, o.x, o.y); }
 private stampFacing:Facing=0;
 private dropFestival(id: FestivalId | null, facing: Facing) {
  const turned=facing!==this.stampFacing;
  if (!turned&&id === this.stampFest) return;
  for (const [k, st] of this.stamps) if (turned||!k.startsWith('t|')) { for (const t of [st.g, st.a, st.l]) t?.texture.destroy(true); this.stamps.delete(k); }
  this.stampFest = id;this.stampFacing=facing;
 }
 /** Lay out the static parts when anything they depend on changed. Cheap to call every frame. */
 update(v: FestiveView) {
  const facing=v.facing??0,on = festivalOn(v.day), b = v.bounds, q = (k: number) => Math.floor(k/8);
  const key = `${facing}|${on?.fest.id ?? '-'}|${v.version}|${q(b.x0)},${q(b.y0)},${q(b.x1)},${q(b.y1)}|${v.traces.map(t => `${t.kind}${t.at}`).join(',')}|${Math.round(v.live*10)}|${v.zoom >= .3}`;
  if (key === this.key) return;
  this.key = key; this.festival = on?.fest.id ?? null; this.gl.reset(); this.al.reset(); this.ll.reset();
  this.dropFestival(this.festival,facing); this.pieces = 0; this.marks = 0; this.snowLights = [];
  try { this.layout(v, on); } finally { this.gl.finish(); this.al.finish(); this.ll.finish(); }
 }
 private layout(v: FestiveView, on: ReturnType<typeof festivalOn>) {
  if (!on && !v.traces.length) return;
  const f=v.facing??0,P=project(f),b = v.bounds, n = v.city.size, x0 = Math.max(0, b.x0-8), y0 = Math.max(0, b.y0-8), x1 = Math.min(n-1, b.x1+8), y1 = Math.min(n-1, b.y1+8);
  const inView = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  for (const t of v.traces) {
   const x = t.at%n, y = (t.at/n)|0; if (!inView(x, y)) continue;
   const lk = hash(t.at)%3, h = look(lk);
   this.put(this.stamp(`t|${t.kind}|${lk}`, (g, a, l) => drawTrace(g, a, l, t.kind, 0, 0, h,P)), P(x, y, v.city.elev(x, y))); this.marks++;
  }
  if (!on || v.zoom < .3) return;
  const th = THEME[on.fest.id], list: Building[] = [], id = on.fest.id, shrine = shrineCoverage(v.city);
  for (const bd of v.city.buildings.values()) if (inView(bd.x, bd.y)) list.push(bd);
  list.sort((p, q2) => viewDepth(p.x,p.y,f)-viewDepth(q2.x,q2.y,f) || p.id-q2.id);
  // The streets that dress up: the ones in front of shops and parks, and each festival's own (cherry or ginkgo rows, homes
  // for the snow lanterns). Every such street tile gets a string of lanterns or flags along the kerb on the building's side;
  // a lively festival dresses more of them and puts a stall or a knot of people on many.
  const draws = (bd: Building) => bd.kind === 'park' || hasShop(bd.kind) || (id === 'hanami' && bd.kind === 'tree' && bd.color === 1)
   || (id === 'ginkgo' && bd.kind === 'tree' && bd.color === 3) || (id === 'yuki' && housesPeople(ZONE_OF[bd.kind]));
  const sites = new Map<number, Building>();
  for (const bd of list) if (bd.kind === 'shrine' && cultureOpen(v.city, bd) && this.pieces < MAX_PIECES) {
   this.pieces++;
   this.put(this.stamp(`sh|${id}`, (_g, a, l) => {
    string(a, l, P(.60, 1.69, 33), P(1.42, 1.69, 33), th.lantern, false, 0, 5);
    stall(a, a, l, P(1.69, 1.74), th, 2);
   }), P(bd.x, bd.y, v.city.elev(bd.x, bd.y)));
  }
  for (const bd of list) {
   if (bd.kind === 'park' && this.pieces < MAX_PIECES) {
    this.pieces++; const lk = bd.id%2;
    this.put(this.stamp(`p|${id}|${bd.w}|${bd.d}|${lk}`, (_g, a, l) => parkLanterns(a, l, { ...bd, x: 0, y: 0, id: lk }, th,P)), P(bd.x, bd.y, v.city.elev(bd.x, bd.y)));
   }
   if (id === 'hanami' && bd.kind === 'tree' && bd.color === 1 && (hash(bd.id)%1000)/1000 < (.35+.65*v.live)*.5 && this.pieces < MAX_PIECES) {
    this.pieces++; const lk = hash(bd.id)%3;
    this.put(this.stamp(`m|${lk}`, g => mat(g, 0, 0, look(lk),P)), P(bd.x, bd.y, v.city.elev(bd.x, bd.y)));
   }
   if (draws(bd)) for (const t of streetsAround(v.city, bd)) if (!sites.has(t)) sites.set(t, bd);
  }
  const spans = new Set<string>();
  for (const [t, bd] of [...sites].sort((p, q2) => p[0]-q2[0])) {
   if (this.pieces >= MAX_PIECES) break;
   const share = .35+.65*localFestivalLive(v.live, shrine?.get(t) ?? 0);
   const h = hash(t), pick = (h%1000)/1000; if (pick >= share) continue;
   this.pieces++;
   const x = t%n, y = (t/n)|0, cx = bd.x+bd.w/2-x-.5, cy = bd.y+bd.d/2-y-.5, alongY = Math.abs(cx) > Math.abs(cy);
   // A string of lanterns or flags across the street, kerb to kerb (once per street and tile row).
   const ez = surfaceElev(v.city, x+.5, y+.5);
   const sp = acrossStreet(v.city, x, y, alongY, (px, py, pz = 0) => P(px, py, pz + ez));
   if (sp && !spans.has(sp.key)) {
    spans.add(sp.key);
    const flags = (h>>3)%3 === 0, seed = h%3, d = alongY ? P(sp.w, 0) : P(0, sp.w);
    this.put(this.stamp(`s|${id}|${alongY}|${sp.w}|${flags}|${seed}`, (_g, a, l) => string(a, l, pole(a, 0, 0, 34), pole(a, d.x, d.y, 34), flags ? th.flag : th.lantern, flags, seed, 7)), sp.p);
   }
   const k = (h>>6)%4, sx = x+.5+(alongY ? Math.sign(cx)*.22 : 0), sy = y+.5+(alongY ? 0 : Math.sign(cy)*.22), lk = (h>>9)%LOOKS, hv = look(lk);
   if (id === 'yuki' && k < 3) {
    this.put(this.stamp(`y|${lk}`, (g, _a, l) => snowLantern(g, l, hv,P)), P(x, y, ez));
    this.snowLights.push(...snowLanterns(x,y,hv));
   }
   else if (k <= 1) this.put(this.stamp(`b|${id}|${lk}`, (g, a, l) => stall(g, a, l, { x: 0, y: 0 }, th, hv)), P(sx, sy, surfaceElev(v.city, sx, sy)));
   else this.put(this.stamp(`c|${lk}`, g => crowd(g, { x: 0, y: 0 }, hv)), P(x+.5, y+.5, ez));
  }
 }
 /** Fireworks: a burst now and then on a festival night, unless the player asked for less motion. */
 frame(dt: number, running: boolean, night: number, screen: { w: number; h: number }, reduced: boolean) {
  const s = this.sky; s.clear();
  const want = !!this.festival && night > .35 && !reduced;
  if (running && want) {
   this.wait -= dt;
   if (this.wait <= 0 && this.sparks.length < 240) {
    this.wait = .7+this.rand()*1.1; this.bursts++;
    const th = THEME[this.festival!], cx = screen.w*(.15+this.rand()*.7), cy = screen.h*(.12+this.rand()*.25), color = th.spark[(this.rand()*th.spark.length)|0], k = this.festival === 'yuki' ? 18 : 28;
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < k; i++) { const ang = (i+ring*.5)/k*Math.PI*2, sp = (ring ? 60 : 110)+this.rand()*30; this.sparks.push({ x: cx, y: cy, vx: Math.cos(ang)*sp, vy: Math.sin(ang)*sp, life: 1, color: ring ? th.spark[(this.rand()*th.spark.length)|0] : color }); }
   }
  }
  if (!want) { this.sparks = []; return; }
  if (running) this.sparks = this.sparks.filter(p => { p.x += p.vx*dt; p.y += p.vy*dt; p.vy += 40*dt; p.vx *= 1-dt*.8; p.life -= dt*.7; return p.life > 0; });
  for (const p of this.sparks) { s.moveTo(p.x, p.y).lineTo(p.x-p.vx*.12, p.y-p.vy*.12).stroke({ color: p.color, width: 1.6, alpha: p.life*.6 }); s.circle(p.x, p.y, 2+p.life*1.6).fill({ color: p.color, alpha: Math.min(1, p.life*1.4) }); }
 }
 get sparkCount() { return this.sparks.length; }
}

// The street a tile belongs to, crossed at this tile: kerb to kerb across the road (up to three lanes); w is its width in tiles.
function acrossStreet(city: City, x: number, y: number, alongY: boolean,P:Project) {
 const n = city.size, road = (i: number, j: number) => i >= 0 && j >= 0 && i < n && j < n && city.roads[j*n+i] > 0;
 if (alongY) { let a = x, b = x; while (a > x-3 && road(a-1, y)) a--; while (b < x+3 && road(b+1, y)) b++; return { key: `y${a},${y}`, p: P(a, y+.5), w: b+1-a }; }
 let a = y, b = y; while (a > y-3 && road(x, a-1)) a--; while (b < y+3 && road(x, b+1)) b++;
 return { key: `x${x},${a}`, p: P(x+.5, a), w: b+1-a };
}
// Road tiles touching a building's sides (not its corners).
function streetsAround(city: City, b: Building) {
 const n = city.size, out: number[] = [], add = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < n && y < n && city.roads[y*n+x]) out.push(y*n+x); };
 for (let x = b.x; x < b.x+b.w; x++) { add(x, b.y-1); add(x, b.y+b.d); }
 for (let y = b.y; y < b.y+b.d; y++) { add(b.x-1, y); add(b.x+b.w, y); }
 return out;
}
const person = (g: Graphics, x: number, y: number, shirt: number) => {
 g.ellipse(x+1.5, y, 3, 1.3).fill({ color: 0x7a6258, alpha: .18 });
 g.roundRect(x-1.8, y-7, 3.6, 7, 1).fill(0x6e5e66);
 g.roundRect(x-2.4, y-12.5, 4.8, 6.5, 1.6).fill(shirt).stroke({ color: INK, width: .8 });
 g.circle(x, y-15, 2.4).fill(0xf6d2b8).stroke({ color: INK, width: .8 });
};
// A paper lantern hanging at (x, y) screen px; its glow goes on the night layer.
const lantern = (a: Graphics, l: Graphics, x: number, y: number, c: number, r = 3) => {
 a.ellipse(x, y, r, r*1.25).fill(c).stroke({ color: INK, width: .8 });
 a.rect(x-r*.6, y-r*1.4, r*1.2, 1).fill(INK);
 l.circle(x, y, r*3.4).fill({ color: 0xffd98a, alpha: .38 }); l.circle(x, y, r*1.2).fill({ color: 0xfff1c4, alpha: .8 });
};
// A string from p to q, sagging, with lanterns or flags along it.
function string(a: Graphics, l: Graphics, p: { x: number; y: number }, q: { x: number; y: number }, colors: number[], flags: boolean, seed: number, k = 6) {
 const mx = (p.x+q.x)/2, my = (p.y+q.y)/2+7;
 a.moveTo(p.x, p.y).quadraticCurveTo(mx, my, q.x, q.y).stroke({ color: INK, width: .8, alpha: .8 });
 for (let i = 1; i < k; i++) {
  const t = i/k, x = (1-t)*(1-t)*p.x+2*(1-t)*t*mx+t*t*q.x, y = (1-t)*(1-t)*p.y+2*(1-t)*t*my+t*t*q.y, c = colors[(i+seed)%colors.length];
  if (flags) a.poly([x-3, y, x+3, y, x, y+7]).fill(c).stroke({ color: INK, width: .6 }); else lantern(a, l, x, y+3.5, c, 3);
 }
}
const pole = (a: Graphics, x: number, y: number, h: number) => { a.rect(x-.8, y-h, 1.6, h).fill(0x8c5d43).stroke({ color: INK, width: .6 }); return { x, y: y-h }; };
// The park becomes the festival ground: a small 櫓 (stage tower) in the middle, strings of lanterns and flags from its roof
// to poles at the four corners.
function parkLanterns(a: Graphics, l: Graphics, b: Building, th: Theme,P:Project) {
 const c = [P(b.x+.1, b.y+.1), P(b.x+b.w-.1, b.y+.1), P(b.x+b.w-.1, b.y+b.d-.1), P(b.x+.1, b.y+b.d-.1)].map(p => pole(a, p.x, p.y, 26));
 const m = P(b.x+b.w/2, b.y+b.d/2), top = { x: m.x, y: m.y-44 };
 for (const [dx, dy] of [[-9, 0], [9, 0], [0, -4.5], [0, 4.5]]) a.rect(m.x+dx-1, m.y+dy-30, 2, 30).fill(0x8c5d43).stroke({ color: INK, width: .6 });
 a.poly([m.x-13, m.y-30, m.x, m.y-36.5, m.x+13, m.y-30, m.x, m.y-23.5]).fill(0xc99a6b).stroke({ color: INK, width: .8 });
 a.poly([m.x-13, m.y-30, m.x, m.y-23.5, m.x, m.y-17, m.x-13, m.y-23.5]).fill(th.flag[0]).stroke({ color: INK, width: .7 });
 a.poly([m.x, m.y-23.5, m.x+13, m.y-30, m.x+13, m.y-23.5, m.x, m.y-17]).fill(0xfdfaf2).stroke({ color: INK, width: .7 });
 a.poly([m.x-15, m.y-36, m.x, m.y-44, m.x+15, m.y-36, m.x, m.y-30]).fill(th.roof).stroke({ color: INK, width: .9 });
 c.forEach((p, i) => string(a, l, top, p, i%2 ? th.flag : th.lantern, i%2 === 1, b.id+i, 5));
 lantern(a, l, m.x-8, m.y-27, th.lantern[0], 3); lantern(a, l, m.x+8, m.y-27, th.lantern[1 % th.lantern.length], 3);
}
// A 屋台 on the street: counter, striped roof, a lantern, two or three people in front.
function stall(g: Graphics, a: Graphics, l: Graphics, p: { x: number; y: number }, th: Theme, h: number) {
 g.ellipse(p.x+3, p.y+2, 14, 5).fill({ color: 0x7a6258, alpha: .15 });
 g.rect(p.x-11, p.y-9, 22, 9).fill(0xc99a6b).stroke({ color: INK, width: .9 });
 g.rect(p.x-11, p.y-11, 22, 2.5).fill(0xfdfaf2).stroke({ color: INK, width: .7 });
 for (const dx of [-10, 10]) g.rect(p.x+dx-.7, p.y-22, 1.4, 12).fill(0x8c5d43);
 a.poly([p.x-14, p.y-20, p.x+14, p.y-20, p.x+11, p.y-25, p.x-11, p.y-25]).fill(th.roof).stroke({ color: INK, width: .9 });
 for (let i = -1; i <= 1; i += 2) a.poly([p.x+i*3-2, p.y-20, p.x+i*3+2, p.y-20, p.x+i*3+1.5, p.y-25, p.x+i*3-1.5, p.y-25]).fill(0xfdfaf2);
 lantern(a, l, p.x+12, p.y-17, th.lantern[h%th.lantern.length], 2.6);
 const k = 2+h%2;
 for (let i = 0; i < k; i++) person(g, p.x-8+i*8+((h>>(i*3))%3), p.y+8+((h>>(i*2+5))%3), SHIRTS[(h>>(i*4))%SHIRTS.length]);
}
// A knot of people out for the festival.
function crowd(g: Graphics, p: { x: number; y: number }, h: number) {
 for (let i = 0; i < 4; i++) person(g, p.x-10+i*6+((h>>(i*2))%4), p.y-4+((h>>(i*3+1))%9), SHIRTS[(h>>(i*4+2))%SHIRTS.length]);
}
function mat(g: Graphics, x: number, y: number, h: number,P:Project) {
 const p = P(x+.75, y+.85), c = [0x7fb3e0, 0xf2a7bd, 0xf3d36b][h%3];
 g.poly([p.x-12, p.y, p.x, p.y-6, p.x+12, p.y, p.x, p.y+6]).fill(c).stroke({ color: INK, width: .8 });
 g.poly([p.x-6, p.y-3, p.x, p.y-6, p.x+6, p.y-3, p.x, p.y]).fill({ color: 0xffffff, alpha: .45 });
 person(g, p.x-4, p.y+2, SHIRTS[h%SHIRTS.length]); person(g, p.x+5, p.y+1, SHIRTS[(h>>3)%SHIRTS.length]);
}
const snowLanterns = (x: number, y: number, h: number) => [0,1].map(i => ({ x:x+.25+i*.5, y:y+.25+((h>>i)%2)*.5 }));
function snowLantern(g: Graphics, l: Graphics, h: number,P:Project) {
 for (const {x,y} of snowLanterns(0,0,h)) {
  const p = P(x,y);
  g.ellipse(p.x, p.y, 5, 2.4).fill(0xfdfcf8).stroke({ color: INK, width: .6 });
  g.roundRect(p.x-3.5, p.y-8, 7, 8, 3.5).fill(0xfdfcf8).stroke({ color: INK, width: .8 });
  g.circle(p.x, p.y-4, 1.6).fill(0xf6c36b);
  l.circle(p.x, p.y-4, 9).fill({ color: 0xffd98a, alpha: .3 }); l.circle(p.x, p.y-4, 2.6).fill({ color: 0xfff1c4, alpha: .9 });
 }
}

// The marks city events leave (events.ts). Each is a few strokes on the street tile the event happened on.
function drawTrace(g: Graphics, a: Graphics, l: Graphics, k: TraceKind, x: number, y: number, h: number,P:Project) {
 const c = P(x+.5, y+.5);
 switch (k) {
  case 'table': g.poly([c.x-16, c.y, c.x, c.y-8, c.x+16, c.y, c.x, c.y+8]).fill(0xc99a6b).stroke({ color: INK, width: .9 }); g.poly([c.x-12, c.y, c.x, c.y-6, c.x+12, c.y, c.x, c.y+6]).fill(0xfdfaf2);
   for (const [dx, dy] of [[-12, 6], [0, 11], [12, 6], [-12, -4]]) person(g, c.x+dx, c.y+dy, SHIRTS[(h+dx+dy)&3]); break;
  case 'lamps': for (const d of [-14, 0, 14]) { const top = pole(a, c.x+d, c.y+d*.5, 14); lantern(a, l, top.x, top.y+3, 0xf3b45a, 2.4); } break;
  case 'benches': for (const d of [-10, 10]) { g.rect(c.x+d-8, c.y+d*.5-5, 16, 3).fill(0xc99a6b).stroke({ color: INK, width: .8 }); g.rect(c.x+d-7, c.y+d*.5-2, 1.5, 4).fill(INK); g.rect(c.x+d+5.5, c.y+d*.5-2, 1.5, 4).fill(INK); } person(g, c.x-6, c.y+2, SHIRTS[h%6]); break;
  case 'umbrellas': g.roundRect(c.x-5, c.y-10, 10, 10, 2).fill(0x9fb8d8).stroke({ color: INK, width: .8 });
   for (const [d, col] of [[-3, 0xe8705f], [0, 0xf6d36b], [3, 0x5f9fd8]] as const) { g.moveTo(c.x+d, c.y-10).lineTo(c.x+d*1.5, c.y-20).stroke({ color: INK, width: 1 }); g.circle(c.x+d*1.5, c.y-21, 2.2).fill(col); } break;
  case 'stalls': for (let i = -1; i <= 1; i++) { const p = { x: c.x+i*18, y: c.y+i*9 };
    g.rect(p.x-8, p.y-8, 16, 8).fill(0xc99a6b).stroke({ color: INK, width: .8 }); a.poly([p.x-10, p.y-16, p.x+10, p.y-16, p.x+8, p.y-20, p.x-8, p.y-20]).fill([0xe8705f, 0x5f9fd8, 0x76b094][(i+1+h)%3]).stroke({ color: INK, width: .8 });
    g.rect(p.x-6, p.y-10.5, 4, 2.5).fill(0xf3b45a); g.rect(p.x+1, p.y-10.5, 4, 2.5).fill(0x9fd3a8); person(g, p.x+2, p.y+8, SHIRTS[(h>>i+2)%6]); } break;
  case 'poster': { const top = pole(a, c.x, c.y, 12); a.rect(top.x-7, top.y-10, 14, 10).fill(0xfdfaf2).stroke({ color: INK, width: .8 }); a.rect(top.x-5, top.y-8, 10, 1.2).fill(0xe8705f); a.rect(top.x-5, top.y-5, 8, 1).fill(INK); a.rect(top.x-5, top.y-3, 6, 1).fill(INK); break; }
  case 'snowman': for (const d of [-10, 10]) { const p = { x: c.x+d, y: c.y+d*.4 }; g.circle(p.x, p.y-5, 5).fill(0xfdfcf8).stroke({ color: INK, width: .8 }); g.circle(p.x, p.y-13, 3.6).fill(0xfdfcf8).stroke({ color: INK, width: .8 }); g.rect(p.x-4, p.y-10.5, 8, 1.8).fill(0xe8705f); g.circle(p.x+1.2, p.y-13, .7).fill(0xf3a35a); } break;
  case 'shovel': for (const d of [-14, 0, 14]) g.ellipse(c.x+d, c.y+d*.5-2, 7, 4).fill(0xfdfcf8).stroke({ color: INK, width: .7 }); g.moveTo(c.x+6, c.y-2).lineTo(c.x+10, c.y-16).stroke({ color: 0x8c5d43, width: 1.6 }); break;
  case 'crates': for (const [dx, dy, col] of [[-8, 0, 0xf3a35a], [0, 4, 0xe8705f], [8, 0, 0x9fd3a8]] as const) { g.rect(c.x+dx-5, c.y+dy-6, 10, 6).fill(0xc99a6b).stroke({ color: INK, width: .8 }); g.circle(c.x+dx-2, c.y+dy-7, 2).fill(col); g.circle(c.x+dx+2, c.y+dy-7, 2).fill(col); } person(g, c.x+12, c.y+8, SHIRTS[h%6]); break;
  case 'stand': g.rect(c.x-7, c.y-10, 14, 10).fill(0xc99a6b).stroke({ color: INK, width: .8 }); a.poly([c.x-9, c.y-16, c.x+9, c.y-16, c.x, c.y-22]).fill(0xb98b5e).stroke({ color: INK, width: .8 });
   g.ellipse(c.x-3, c.y-11, 3, 1.6).fill(0xf3a35a); g.ellipse(c.x+3, c.y-11, 3, 1.6).fill(0x9fd3a8); break;
  case 'ribbon': case 'bunting': { const p = pole(a, c.x-16, c.y-6, 22), q = pole(a, c.x+16, c.y+6, 22); string(a, l, p, q, [0xe8705f, 0xf6d36b, 0x5f9fd8, 0xfdfaf2], true, h); break; }
  case 'lanterns': { const p = pole(a, c.x-16, c.y-6, 22), q = pole(a, c.x+16, c.y+6, 22); string(a, l, p, q, [0xf3b45a, 0xfdfaf2, 0xe8705f], false, h); break; }
  case 'flowers': for (const d of [-9, 0, 9]) { g.poly([c.x+d-3, c.y+d*.4-4, c.x+d+3, c.y+d*.4-4, c.x+d+2, c.y+d*.4, c.x+d-2, c.y+d*.4]).fill(0xc9805a).stroke({ color: INK, width: .7 }); for (const e of [-2, 0, 2]) g.circle(c.x+d+e, c.y+d*.4-6-Math.abs(e)*.3, 1.6).fill([0xf2a7bd, 0xf6d36b, 0xe8705f][(h+d+e+30)%3]); } break;
  case 'mats': mat(g, x, y, h,P); break;
  case 'chimes': for (const d of [-8, 8]) { const top = pole(a, c.x+d, c.y+d*.5, 16); a.moveTo(top.x, top.y).lineTo(top.x, top.y+4).stroke({ color: INK, width: .6 }); a.ellipse(top.x, top.y+6, 2.4, 2).fill(0xbfe0ff).stroke({ color: INK, width: .6 }); a.rect(top.x-1.5, top.y+8, 3, 4).fill(0xfdfaf2); } break;
  case 'leaves': for (let i = 0; i < 16; i++) { const r = hash(h+i); g.ellipse(c.x+(r%40)-20, c.y+((r>>8)%20)-10, 2.2, 1.2).fill([0xf6c343, 0xeaa92e][i&1]); } g.ellipse(c.x, c.y, 18, 8).fill({ color: 0xf6c343, alpha: .35 }); break;
  case 'leafpile': for (const d of [-10, 8]) g.ellipse(c.x+d, c.y+d*.4-2, 7, 4).fill(0xeaa92e).stroke({ color: INK, width: .7 }); g.moveTo(c.x, c.y-3).lineTo(c.x+1, c.y-12).stroke({ color: 0xcfcfcf, width: 2, alpha: .5 }); person(g, c.x+2, c.y+6, SHIRTS[h%6]); break;
  case 'boxes': for (const d of [-10, -2, 6]) g.rect(c.x+d-3.5, c.y+d*.5-7, 7, 7).fill(0xd8b07e).stroke({ color: INK, width: .8 }); person(g, c.x+12, c.y+4, SHIRTS[h%6]); person(g, c.x-14, c.y+2, SHIRTS[(h>>2)%6]); break;
 }
}
