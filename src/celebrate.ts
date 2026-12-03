// Milestone celebration (#83 part 3): fireworks and confetti in screen space, the city's windows lit up for a moment, and for
// a milestone a slow pull-out to look at the whole city and back. Smaller celebrations (a goal met, a landmark built, a
// festival opening) get confetti, one burst and a softer flash, with no camera move. Presentation only: nothing here reads or
// writes the simulation. Any click, key or wheel skips; prefers-reduced-motion keeps only the banner (main.ts never starts one).
import type { Graphics } from 'pixi.js';
import type { City } from './core';

export type Size = 'big' | 'small';
export type Cam = { x: number; y: number; zoom: number };
type Screen = { w: number; h: number };
// Timeline in seconds. big: out → hold → back for the camera; particles and flash run over `len`.
export const PLAN = {
 big: { len: 5, out: 1.6, hold: 1.4, back: 1.4, bursts: 6, confetti: 150, glow: 1 },
 small: { len: 2.6, out: 0, hold: 0, back: 0, bursts: 1, confetti: 60, glow: .5 },
} as const;
export const MAX_SPARKS = 320, MAX_CONFETTI = 160;
const SPARK = [0xffd36b, 0xff8a6b, 0x8fd0ff, 0xc7a5ff, 0xfff4c9, 0xffd6e4];
const PAPER = [0xe8705f, 0xf3b45a, 0x9fd3a8, 0x8fb8e8, 0xf6b9cb, 0xfdfaf2];

export const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k*k*(3-2*k); };
export function builtBox(city: City) {
 let x0 = city.size, y0 = city.size, x1 = 0, y1 = 0;
 for (const b of city.buildings.values()) {
  if (b.wild) continue;
  x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
  x1 = Math.max(x1, b.x+b.w); y1 = Math.max(y1, b.y+b.d);
 }
 return x1 > x0 ? { x0, y0, x1, y1 } : null;
}
/** The camera for the whole built-up area: its centre, a zoom that fits it in most of the screen, never closer than `from`. */
export function wholeCity(box: { x0: number; y0: number; x1: number; y1: number }, screen: Screen, from: Cam, iso: (x: number, y: number) => { x: number; y: number }): Cam {
 const pts = [iso(box.x0, box.y0), iso(box.x1, box.y0), iso(box.x0, box.y1), iso(box.x1, box.y1)];
 const xs = pts.map(p => p.x), ys = pts.map(p => p.y), w = Math.max(1, Math.max(...xs)-Math.min(...xs)), h = Math.max(1, Math.max(...ys)-Math.min(...ys)+80);
 const zoom = Math.max(.3, Math.min(from.zoom, .8, screen.w*.8/w, screen.h*.7/h));
 const cx = (Math.max(...xs)+Math.min(...xs))/2, cy = (Math.max(...ys)+Math.min(...ys))/2;
 return { x: screen.w/2-cx*zoom, y: screen.h/2-cy*zoom, zoom };
}
/** Camera at time t: ease from `from` to `to`, hold, ease back. Moves the screen centre in world space and the zoom in log
 *  space, so the city does not swing sideways while the zoom changes. Exactly `from` at the end. */
export function cameraAt(t: number, from: Cam, to: Cam, screen: Screen, p: { out: number; hold: number; back: number } = PLAN.big): Cam {
 const k = t < p.out ? smooth(t/p.out) : t < p.out+p.hold ? 1 : smooth(1-(t-p.out-p.hold)/p.back);
 if (k <= 0) return { ...from };
 const wc = (c: Cam) => ({ x: (screen.w/2-c.x)/c.zoom, y: (screen.h/2-c.y)/c.zoom }), a = wc(from), b = wc(to);
 const zoom = Math.exp(Math.log(from.zoom)*(1-k)+Math.log(to.zoom)*k), x = a.x+(b.x-a.x)*k, y = a.y+(b.y-a.y)*k;
 return { x: screen.w/2-x*zoom, y: screen.h/2-y*zoom, zoom };
}
/** Window-light flash: two soft pulses at the start, fading out. 0..strength. */
export function glowAt(t: number, strength: number) { return t <= 0 || t > 2.4 ? 0 : strength*Math.max(0, Math.sin(t/2.4*Math.PI*2.5))**2*(1-t/2.4*.5); }

type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: number };
type Paper = { x: number; y: number; vy: number; phase: number; spin: number; w: number; color: number };
type Run = { size: Size; t: number; from: Cam; to: Cam | null; held: boolean; nextBurst: number; burstsLeft: number; confettiLeft: number };
export type CelebFrame = { camera: Cam | null; glow: number; hold: boolean; done: boolean };

export class Celebration {
 private run: Run | null = null;
 private sparks: Spark[] = []; private paper: Paper[] = [];
 private seed = 23;
 count = 0; skipped = 0; bursts = 0;
 constructor(private g: Graphics) {}
 private rand() { this.seed = Math.imul(1664525, this.seed)+1013904223|0; return (this.seed>>>0)/4294967296; }
 get active() { return !!this.run; }
 get size() { return this.run?.size ?? null; }
 get moving() { return !!this.run?.to; }
 get phase() { const r = this.run; if (!r) return null; if (!r.to) return 'party'; const p = PLAN.big; return r.t < p.out ? 'out' : r.t < p.out+p.hold ? 'hold' : r.t < p.out+p.hold+p.back ? 'back' : 'party'; }
 get sparkCount() { return this.sparks.length; }
 get confettiCount() { return this.paper.length; }
 /** Start, or grow a running small one into a big one. A celebration already running keeps its camera. */
 start(size: Size, from: Cam, to: Cam | null) {
  this.count++;
  const p = PLAN[size], r = this.run;
  if (r && (r.size === 'big' || size === 'small')) { r.burstsLeft += p.bursts; r.confettiLeft += p.confetti/2; return; }
  this.run = { size, t: 0, from: r?.from ?? from, to: size === 'big' ? to : null, held: false, nextBurst: 0, burstsLeft: p.bursts, confettiLeft: p.confetti };
 }
 /** End now. Returns the camera to put back (null when it never moved) and whether the hold moment was still due. */
 skip(): { camera: Cam | null; hold: boolean } {
  const r = this.run; if (!r) return { camera: null, hold: false };
  this.skipped++; this.run = null; this.sparks = []; this.paper = []; this.g.clear();
  return { camera: r.to ? { ...r.from } : null, hold: !r.held };
 }
 /** Drop a run without its hold moment (the city was replaced). */
 cancel() { this.run = null; this.sparks = []; this.paper = []; this.g.clear(); }
 frame(dt: number, screen: Screen): CelebFrame {
  const r = this.run, g = this.g;
  if (!r && !this.sparks.length && !this.paper.length) return { camera: null, glow: 0, hold: false, done: false };
  let out: CelebFrame = { camera: null, glow: 0, hold: false, done: false };
  if (r) {
   r.t += dt;
   const p = PLAN[r.size];
   if (r.to) {
    const end = p.out+p.hold+p.back;
    out.camera = r.t >= end ? { ...r.from } : cameraAt(r.t, r.from, r.to, screen, p);
    if (!r.held && r.t >= p.out) { r.held = true; out.hold = true; }
   } else if (!r.held) { r.held = true; out.hold = true; }
   out.glow = glowAt(r.t, p.glow);
   // Bursts spread over the first part; confetti pours in for the first two seconds.
   r.nextBurst -= dt;
   if (r.burstsLeft > 0 && r.nextBurst <= 0 && this.sparks.length < MAX_SPARKS-60) {
    r.burstsLeft--; r.nextBurst = .45+this.rand()*.35; this.bursts++;
    const cx = screen.w*(.15+this.rand()*.7), cy = screen.h*(.1+this.rand()*.28), c0 = SPARK[(this.rand()*SPARK.length)|0];
    for (let ring = 0; ring < 2; ring++) for (let i = 0, k = 26; i < k; i++) { const a = (i+ring*.5)/k*Math.PI*2, sp = (ring ? 70 : 125)+this.rand()*30; this.sparks.push({ x: cx, y: cy, vx: Math.cos(a)*sp, vy: Math.sin(a)*sp, life: 1, color: ring ? SPARK[(this.rand()*SPARK.length)|0] : c0 }); }
   }
   const pour = Math.min(r.confettiLeft, r.t < 2 ? dt*p.confetti/1.2 : 0);
   for (let n = pour; n > 0 && this.paper.length < MAX_CONFETTI; n--) {
    if (n < 1 && this.rand() > n) break;
    r.confettiLeft--;
    this.paper.push({ x: this.rand()*screen.w, y: -10-this.rand()*60, vy: 140+this.rand()*80, phase: this.rand()*6, spin: 3+this.rand()*5, w: 4+this.rand()*4, color: PAPER[(this.rand()*PAPER.length)|0] });
   }
   if (r.t >= p.len) { this.run = null; out.done = true; if (r.to) out.camera = { ...r.from }; }
  }
  this.sparks = this.sparks.filter(s => { s.x += s.vx*dt; s.y += s.vy*dt; s.vy += 40*dt; s.vx *= 1-dt*.8; s.life -= dt*.75; return s.life > 0; });
  this.paper = this.paper.filter(q => { q.y += q.vy*dt; q.phase += q.spin*dt; q.x += Math.sin(q.phase*.7)*24*dt; return q.y < screen.h+20; });
  g.clear();
  for (const s of this.sparks) { g.moveTo(s.x, s.y).lineTo(s.x-s.vx*.12, s.y-s.vy*.12).stroke({ color: s.color, width: 1.6, alpha: s.life*.6 }); g.circle(s.x, s.y, 2+s.life*1.6).fill({ color: s.color, alpha: Math.min(1, s.life*1.4) }); }
  for (const q of this.paper) { const h = Math.abs(Math.cos(q.phase))*q.w*.6+.8; g.rect(q.x-q.w/2, q.y-h/2, q.w, h).fill({ color: q.color, alpha: .95 }); }
  return out;
 }
}
