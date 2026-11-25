import { iso, type Building, type Point } from './core';
import { project, viewDepth, viewFootprint, type Facing } from './camera';
import { heightOf } from './art';

// See-through tall buildings (#233 B.3): while building, erasing or holding X, tall buildings standing between the camera
// and the cell under the cursor fade so the player can see what they are aiming at. Display only: draw order and hit tests stay.
export const XRAY_ALPHA = .28, XRAY_FLOORS = 4, XRAY_MS = 90;

// The building's on-screen outline in world pixels (the same hexagon clicks use, input.ts hitBuilding).
export function silhouette(b: Pick<Building,'x'|'y'|'w'|'d'|'floors'>, facing: Facing = 0, z = 0): Point[] {
 const box = facing ? viewFootprint(b, facing) : b, o = iso(box.x, box.y, z), h = heightOf(b), {w, d} = box;
 return [iso(0,0,h),iso(w,0,h),iso(w,0),iso(w,d),iso(0,d),iso(0,d,h)].map(p => ({x:o.x+p.x,y:o.y+p.y}));
}
function inside(poly: Point[], p: Point) {
 let hit = false;
 for (let j = 0, k = poly.length-1; j < poly.length; k = j++) {
  const a = poly[j], v = poly[k];
  if ((a.y > p.y) !== (v.y > p.y) && p.x < (v.x-a.x)*(p.y-a.y)/(v.y-a.y)+a.x) hit = !hit;
 }
 return hit;
}
// True when `b` is tall, stands in front of `cell` from this camera angle and covers part of that cell on screen.
export function hidesCell(b: Pick<Building,'x'|'y'|'w'|'d'|'floors'>, cell: Point, facing: Facing = 0, bz = 0, cz = 0) {
 if (b.floors < XRAY_FLOORS) return false;
 if (cell.x >= b.x && cell.x < b.x+b.w && cell.y >= b.y && cell.y < b.y+b.d) return false;
 if (viewDepth(b.x+b.w/2, b.y+b.d/2, facing) <= viewDepth(cell.x+.5, cell.y+.5, facing)) return false;
 const p = project(facing), c = p(cell.x+.5, cell.y+.5, cz), poly = silhouette(b, facing, bz);
 // The cell's centre and its corners pulled a little inward, so a wall that only grazes the cell's tip does not count.
 return [c, p(cell.x,cell.y,cz), p(cell.x+1,cell.y,cz), p(cell.x,cell.y+1,cz), p(cell.x+1,cell.y+1,cz)]
  .some(q => inside(poly, {x:c.x+(q.x-c.x)*.8, y:c.y+(q.y-c.y)*.8}));
}

// Per-building fade toward its target, eased over about XRAY_MS; settled buildings are dropped.
export class XRay {
 private alpha = new Map<number, number>();
 private last = 0;
 private jump = false;
 get size() { return this.alpha.size; }
 faded() { return [...this.alpha].filter(([,a]) => a < .99).map(([id]) => id); }
 // Advance the clock once per paint; `snap` (reduced motion) jumps straight to the target.
 step(ms: number, snap: boolean) { const dt = Math.min(100, Math.max(0, ms-this.last)), jump = snap || this.jump; this.last = ms; this.jump = false; return jump ? 1 : 1-Math.exp(-dt/XRAY_MS); }
 // The next step lands on the target (photos and album shots must not catch a fade midway).
 settle() { this.jump = true; }
 // The alpha multiplier for one building this frame.
 of(id: number, fade: boolean, k: number) {
  const now = this.alpha.get(id) ?? 1, target = fade ? XRAY_ALPHA : 1, next = now+(target-now)*k;
  if (!fade && next > .995) { this.alpha.delete(id); return 1; }
  this.alpha.set(id, next);
  return next;
 }
 // Forget buildings that scrolled out of view or were removed.
 keep(ids: ReadonlySet<number>) { for (const id of this.alpha.keys()) if (!ids.has(id)) this.alpha.delete(id); }
}
