// Small growth touches (#83 part 5): a new building rises, overshoots a little and settles, with a puff of dust where it
// lands; a new shop's signs light up once; a planted tree sways. Presentation only: nothing here reads or writes the
// simulation. Everything is capped so a burst of growth (fast play, a big district filling in) costs about the same as a
// few buildings: past the caps new touches are simply skipped. prefers-reduced-motion turns all of it off (main.ts), and
// a new building then appears at full height at once.
import type { Graphics } from 'pixi.js';

/** Height of a rising building at u = elapsed / rise time. Up to 1.06 at u = .75, a small dip, settled at exactly 1 from u = 1.25. */
export const SETTLE_END = 1.25, LAND_AT = .75, OVERSHOOT = .06;
export function settle(u: number) {
 if (u <= 0) return 0;
 if (u < LAND_AT) { const k = u/LAND_AT; return (1-(1-k)**3)*(1+OVERSHOOT); }
 if (u >= SETTLE_END) return 1;
 const k = (u-LAND_AT)/(SETTLE_END-LAND_AT);
 return 1+OVERSHOOT*Math.cos(Math.PI*1.5*k)*(1-k);
}
export function advanceRise(id: number, u: number, born: Map<number, number>, landed: Set<number>, land: () => void) {
 if (!born.has(id)) return 1;
 if (u >= LAND_AT && !landed.has(id)) { landed.add(id); land(); }
 if (u >= SETTLE_END) { born.delete(id); landed.delete(id); }
 return settle(u);
}
/** A planted tree's lean in radians, t seconds after planting: a few damped swings, exactly 0 after SWAY_S. */
export const SWAY_S = 1.4;
export function swayAt(t: number) { if (t <= 0 || t >= SWAY_S) return 0; const k = t/SWAY_S; return .13*Math.sin(t*Math.PI*2*1.8)*(1-k)**2; }
/** A sign's opening flash, 0..1, t seconds after the shop landed: two soft pulses, 0 after FLASH_S. */
export const FLASH_S = 1.2;
export function flashAt(t: number) { if (t <= 0 || t >= FLASH_S) return 0; return Math.sin(t/FLASH_S*Math.PI*2)**2*(1-t/FLASH_S*.4); }

export const MAX_PUFFS = 90, MAX_FLASHES = 16, MAX_SWAYS = 40, PUFFS_PER_LANDING = 6;
type Puff = { x: number; y: number; vx: number; vy: number; r: number; life: number };
type Flash = { x: number; y: number; t: number };
const DUST = 0xd6c3a3, LIT = 0xffe7a3;

export class Growth {
 private puffs: Puff[] = []; private flashes: Flash[] = []; private sways = new Map<number, number>();
 private seed = 41;
 landings = 0; skipped = 0; flashed = 0; swayed = 0; maxLean = 0;
 constructor(private g: Graphics) {}
 private rand() { this.seed = Math.imul(1664525, this.seed)+1013904223|0; return (this.seed>>>0)/4294967296; }
 get puffCount() { return this.puffs.length; }
 get flashCount() { return this.flashes.length; }
 get swayCount() { return this.sways.size; }
 get busy() { return this.puffs.length+this.flashes.length+this.sways.size > 0; }
 /** A building landed: dust along its front edges (world points), and its sign centres flash if it is a new shop. */
 land(base: { x: number; y: number }[], signs: { x: number; y: number }[]) {
  this.landings++;
  if (this.puffs.length+PUFFS_PER_LANDING > MAX_PUFFS) this.skipped++;
  else for (let i = 0; i < PUFFS_PER_LANDING; i++) {
   const a = base[i%base.length], b = base[(i+1)%base.length], k = this.rand(), dir = i%2 ? 1 : -1;
   this.puffs.push({ x: a.x+(b.x-a.x)*k, y: a.y+(b.y-a.y)*k, vx: dir*(10+this.rand()*14), vy: -(4+this.rand()*8), r: 3+this.rand()*2.5, life: 1 });
  }
  for (const p of signs) { if (this.flashes.length >= MAX_FLASHES) { this.skipped++; break; } this.flashes.push({ ...p, t: 0 }); this.flashed++; }
 }
 /** A tree was planted: it sways for a moment. */
 plant(id: number, now: number) { if (this.sways.size >= MAX_SWAYS) { this.skipped++; return; } this.sways.set(id, now); this.swayed++; }
 /** The lean of a tree now (0 when it is not swaying); ends its sway when done. */
 lean(id: number, now: number) {
  const t0 = this.sways.get(id); if (t0 === undefined) return 0;
  const t = (now-t0)/1000; if (t >= SWAY_S) { this.sways.delete(id); return 0; }
  const a = swayAt(t); this.maxLean = Math.max(this.maxLean, Math.abs(a)); return a;
 }
 /** Drop everything (city replaced, reduced motion turned on). */
 clear() { this.puffs = []; this.flashes = []; this.sways.clear(); this.g.clear(); }
 frame(dt: number) {
  if (!this.puffs.length && !this.flashes.length) { if (this.drawn) { this.g.clear(); this.drawn = false; } return; }
  const g = this.g; g.clear(); this.drawn = true;
  this.puffs = this.puffs.filter(p => { p.x += p.vx*dt; p.y += p.vy*dt; p.vx *= 1-dt*2.5; p.vy *= 1-dt*1.5; p.r += dt*6; p.life -= dt*1.6; return p.life > 0; });
  for (const p of this.puffs) g.circle(p.x, p.y, p.r).fill({ color: DUST, alpha: .7*p.life });
  this.flashes = this.flashes.filter(f => (f.t += dt) < FLASH_S);
  for (const f of this.flashes) { const a = flashAt(f.t); if (a <= 0) continue;
   g.circle(f.x, f.y, 9+a*5).fill({ color: LIT, alpha: .38*a });
   const r = 6+a*6; g.moveTo(f.x-r, f.y).lineTo(f.x+r, f.y).moveTo(f.x, f.y-r).lineTo(f.x, f.y+r).stroke({ color: 0xfff6d6, width: 1.4, alpha: .8*a }); }
 }
 private drawn = false;
}
