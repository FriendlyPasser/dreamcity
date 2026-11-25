// Presentation-only atmosphere: the day–night clock, weather, birds, falling leaves, rain, snow and cloud shadows.
// Nothing here touches the simulation or the save.
import type { Graphics } from 'pixi.js';
import { DAY_SECONDS, daylight, weatherOf, weatherTint, type Season, type Weather } from './seasons';
import { INK, mix } from './art';
import type { Kind, Point } from './core';
type Rect = { x0: number; y0: number; x1: number; y1: number };
type Bird = { x: number; y: number; vx: number; vy: number; phase: number };
type Leaf = { x: number; y: number; ground: number; vx: number; phase: number; color: number; life: number };
type Drop = { x: number; y: number; v: number; r: number };
type Cloud = { x: number; y: number; rx: number; ry: number };
type Puff = Point & { age: number; phase: number };
export type AmbientView = { world: Rect; screen: { w: number; h: number }; zoom: number; season: Season; trees: { x: number; y: number; ginkgo: boolean }[]; smokeSources?: (time: number) => Point[] };
export const MAX_SMOKE = 48;
export function chimneyActive(kind: Kind, time: number, season: Season) {
 if(kind==='factory')return time>=7/24&&time<17/24;
 if(kind==='bathhouse')return time>=17/24&&time<21/24;
 return (kind==='home'||kind==='cottage')&&season==='winter'&&time>=5/24&&time<8/24;
}
const LEAF: Partial<Record<Season, number[]>> = { autumn: [0xf6c343, 0xeaa92e, 0xf2bb3e], spring: [0xf6b9cb, 0xfbd5df, 0xfdfaf2] };
export class Ambience {
 clock = DAY_SECONDS*.3; // start the first visit at about 07:00
 private dayOverride = false;
 lightTransitionMs = 1000;
 private lightFrom: ReturnType<typeof daylight> | null = null;
 private lightElapsed = 0;
 get alwaysDay(){return this.dayOverride;}
 set alwaysDay(on:boolean){if(on===this.dayOverride)return;this.lightFrom=this.light;this.lightElapsed=0;this.dayOverride=on;}
 lightFrame(dt:number){if(this.lightFrom){this.lightElapsed+=Math.max(0,dt)*1000;if(this.lightElapsed>=this.lightTransitionMs)this.lightFrom=null;}}
 weather: Weather = 'clear';
 forced: Weather | null = null; // acceptance checks only
 // Photo mode (#83): a held time of day and weather. The clock stops, particles keep moving, and release() puts the light back.
 private pose: { time: number | null; weather: Weather | null; mix: { cloud: number; rain: number; snow: number } } | null = null;
 // Smoothed weather strengths 0..1.
 mix = { cloud: 0, rain: 0, snow: 0 };
 private birds: Bird[] = [];
 private leaves: Leaf[] = [];
 private drops: Drop[] = [];
 private clouds: Cloud[] = [];
 private smoke: Puff[] = [];
 private smokeDelay = 0;
 private smokeCursor = 0;
 private nextFlock = 4;
 private seed = 11;
 constructor(private fx: Graphics, private sky: Graphics, private weatherRate = .25) {}
 private rand() { this.seed = Math.imul(1664525, this.seed)+1013904223|0; return (this.seed>>>0)/4294967296; }
 get time() { return this.pose?.time ?? (this.alwaysDay ? .46 : this.clock/DAY_SECONDS%1); }
 get posed() { return !!this.pose; }
 get smokeCount() { return this.smoke.length; }
 hold(time: number | null, weather: Weather | null) { this.pose = { time, weather, mix: this.pose?.mix ?? { ...this.mix } }; }
 release() { if (this.pose) this.mix = this.pose.mix; this.pose = null; }
 get light() {
  const d=daylight(this.time),target={...d,tint:weatherTint(d.tint,this.mix)};
  if(!this.lightFrom||this.pose||this.lightTransitionMs<=0)return target;
  const t=Math.min(1,this.lightElapsed/this.lightTransitionMs),k=t*t*(3-2*t),from=this.lightFrom;
  return {night:from.night+(target.night-from.night)*k,dusk:from.dusk+(target.dusk-from.dusk)*k,tint:mix(from.tint,target.tint,k)};
 }
 // dt in seconds; running is false while paused (the clock and particles freeze).
 update(dt: number, running: boolean, v: AmbientView) {
  if (this.pose) running = true; // a posed scene stays alive (rain falls, birds fly) on a stopped clock
  else if (running) this.clock += dt;
  const day = Math.floor(this.clock/DAY_SECONDS);
  this.weather = this.pose?.weather ?? this.forced ?? weatherOf(day, v.season);
  const target = { cloud: this.weather==='clear' ? 0 : 1, rain: this.weather==='rain' ? 1 : 0, snow: this.weather==='snow' ? 1 : 0 };
  const k = this.pose ? 1 : running ? Math.min(1, dt * this.weatherRate) : 0; // a pose shows its weather at once
  for (const key of ['cloud', 'rain', 'snow'] as const) this.mix[key] += (target[key]-this.mix[key])*k;
  if (!v.smokeSources) this.resetSmoke();
  if (running) this.step(dt, v);
  this.draw();
 }
 private step(dt: number, v: AmbientView) {
  const w = v.world, night = this.light.night, wet = this.mix.rain+this.mix.snow;
  // Birds: a small flock now and then, by day and in dry weather.
  this.nextFlock -= dt;
  if (this.nextFlock <= 0) {
   this.nextFlock = 7+this.rand()*12;
   if (night < .4 && wet < .3) {
    const left = this.rand() < .5, y = w.y0+(w.y1-w.y0)*(.15+this.rand()*.5), x = left ? w.x0-60 : w.x1+60, vx = (left ? 1 : -1)*(70+this.rand()*30), vy = (this.rand()-.5)*20;
    for (let i = 0, n = 3+((this.rand()*4)|0); i < n; i++) this.birds.push({ x: x-Math.sign(vx)*i*14, y: y+(i%2 ? 1 : -1)*i*9, vx, vy, phase: this.rand()*6 });
   }
  }
  this.birds = this.birds.filter(b => { b.x += b.vx*dt; b.y += b.vy*dt; b.phase += dt*9; return b.x > w.x0-200 && b.x < w.x1+200; });
  // Leaves drift down from visible trees: ginkgo in autumn, blossoms in spring.
  const colors = LEAF[v.season];
  if (colors && v.zoom >= .45 && v.trees.length) {
   const rate = (v.season==='autumn' ? 7 : 4)*(1+this.mix.rain);
   for (let n = rate*dt; n > 0; n--) {
    if (n < 1 && this.rand() > n) break;
    const t = v.trees[(this.rand()*v.trees.length)|0];
    if (v.season==='autumn' && !t.ginkgo && this.rand() < .7) continue;
    if (this.leaves.length < 90) this.leaves.push({ x: t.x+(this.rand()-.5)*30, y: t.y-30+(this.rand()-.5)*16, ground: t.y+8+this.rand()*16, vx: 6+this.rand()*8, phase: this.rand()*6, color: colors[(this.rand()*colors.length)|0], life: 1 });
   }
  }
  this.leaves = this.leaves.filter(l => { if (l.y < l.ground) { l.y += dt*(14+this.mix.rain*10); l.phase += dt*3; l.x += (l.vx+Math.sin(l.phase)*14)*dt; } else l.life -= dt*.6; return l.life > 0; });
  this.smoke = this.smoke.filter(p => (p.age += dt) < 3);
  this.smokeDelay -= dt;
  if (v.smokeSources&&this.smokeDelay<=0) {
   this.smokeDelay = .36;
   const sources = v.smokeSources(this.time), count = Math.min(6,sources.length,MAX_SMOKE-this.smoke.length);
   for(let i=0;i<count;i++){
    const at=this.smokeCursor++,p=sources[at%sources.length];
    this.smoke.push({...p,age:0,phase:at*2.4});
   }
  }
  // Rain and snow fall in screen space.
  const want = Math.round(this.mix.rain*170+this.mix.snow*130), s = v.screen;
  while (this.drops.length < want) this.drops.push({ x: this.rand()*s.w, y: this.rand()*s.h, v: .8+this.rand()*.4, r: this.rand() });
  if (this.drops.length > want) this.drops.length = want;
  const snow = this.mix.snow > this.mix.rain;
  for (const d of this.drops) {
   if (snow) { d.y += dt*45*d.v; d.x += dt*(10+Math.sin(d.y*.02+d.r*6)*14); } else { d.y += dt*620*d.v; d.x -= dt*90*d.v; }
   if (d.y > s.h) { d.y -= s.h+20; d.x = this.rand()*s.w; } if (d.x < -20) d.x += s.w+40; if (d.x > s.w+20) d.x -= s.w+40;
  }
  // Cloud shadows drift slowly across the map.
  if (!this.clouds.length) for (let i = 0; i < 5; i++) this.clouds.push({ x: w.x0+this.rand()*(w.x1-w.x0), y: w.y0+this.rand()*(w.y1-w.y0), rx: 260+this.rand()*260, ry: 110+this.rand()*90 });
  for (const c of this.clouds) { c.x += dt*16; c.y += dt*5; if (c.x-c.rx > w.x1) { c.x = w.x0-c.rx; c.y = w.y0+this.rand()*(w.y1-w.y0); } if (c.y-c.ry > w.y1) c.y = w.y0-c.ry; }
 }
 private draw() {
  const g = this.fx, s = this.sky; g.clear(); s.clear();
  if (this.mix.cloud > .02) for (const c of this.clouds) { g.ellipse(c.x, c.y, c.rx, c.ry).fill({ color: 0x7d76b0, alpha: .035*this.mix.cloud }); g.ellipse(c.x+c.rx*.4, c.y-c.ry*.2, c.rx*.6, c.ry*.7).fill({ color: 0x7d76b0, alpha: .03*this.mix.cloud }); }
  for (const l of this.leaves) { const a = Math.sin(l.phase)*.9; g.ellipse(l.x, l.y, 2.4, 1.3+Math.abs(a)*.6).fill({ color: l.color, alpha: Math.min(1, l.life*1.5) }); }
  for (const p of this.smoke) {
   const a=p.age, r=2.3+a*2.9, x=p.x+a*(4+Math.sin(p.phase+a*1.7)*2), y=p.y-a*9;
   const alpha=.51*Math.min(1,.35+a*4)*(1-a/3)**1.4;
   g.ellipse(x,y,r,r*.72).fill({color:0xffe8cf,alpha:alpha*.55});
   g.ellipse(x-r*.18,y+r*.12,r*.7,r*.59).fill({color:0xfff7e6,alpha});
  }
  for (const b of this.birds) {
   const flap = Math.sin(b.phase)*4, sh = 70; // shadow far below the bird
   g.ellipse(b.x+10, b.y+sh, 3, 1.2).fill({ color: 0x7a6258, alpha: .12 });
   g.moveTo(b.x-6, b.y-flap).quadraticCurveTo(b.x-3, b.y-2, b.x, b.y).quadraticCurveTo(b.x+3, b.y-2, b.x+6, b.y-flap).stroke({ color: INK, width: 1.6, cap: 'round' });
  }
  if (this.drops.length) {
   const snow = this.mix.snow > this.mix.rain;
   for (const d of this.drops) snow ? s.circle(d.x, d.y, 1.4+d.r*1.6).fill({ color: 0xffffff, alpha: .9 }) : s.moveTo(d.x, d.y).lineTo(d.x+5, d.y-16).stroke({ color: 0x8f9fd0, width: 1.1, alpha: .45 });
  }
 }
 // Drop particles that belong to another place (switching cities, big camera jumps).
 resetSmoke() { this.smoke = []; this.smokeDelay = 0; this.smokeCursor = 0; }
 reset() { this.leaves = []; this.birds = []; this.clouds = []; this.resetSmoke(); }
}
