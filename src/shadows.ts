// Cast shadows on the ground (#273). Drawn as one layer under the buildings so their length and direction follow the time of
// day; the baked building art keeps only the contact darkening at the wall foot. Picture only.
import type { Graphics } from 'pixi.js';
import { iso, type Building, type Point } from './core';
import { viewTile, type Facing } from './camera';
import { SHADOW, type Caster } from './art';
import type { sunShadow } from './seasons';

type Sun = ReturnType<typeof sunShadow>;
type Ground = { elev: (x: number, y: number) => number };

function hull(pts: Point[]): Point[] {
 const s = [...pts].sort((a, b) => a.x-b.x || a.y-b.y);
 const cross = (o: Point, a: Point, b: Point) => (a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x);
 const lower: Point[] = [], upper: Point[] = [];
 for (const p of s) { while (lower.length >= 2 && cross(lower[lower.length-2], lower[lower.length-1], p) <= 0) lower.pop(); lower.push(p); }
 for (let i = s.length-1; i >= 0; i--) { const p = s[i]; while (upper.length >= 2 && cross(upper[upper.length-2], upper[upper.length-1], p) <= 0) upper.pop(); upper.push(p); }
 return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

const MAX_TILES = 4, TREE_HEIGHT = 34;

export function paintShadows(g: Graphics, casters: readonly { b: Building; cast: Caster }[], sun: Sun, facing: Facing, ground: Ground) {
 g.clear();
 if (sun.alpha < .01) return;
 const fill = { color: SHADOW, alpha: sun.alpha };
 for (const { b, cast } of casters) {
  if (!cast) continue;
  const z = ground.elev(b.x, b.y);
  if (cast === 'tree') {
   const c = viewTile(b.x+.5, b.y+.5, facing), len = Math.min(MAX_TILES, TREE_HEIGHT*sun.length);
   const pts: Point[] = [];
   for (let k = 0; k < 10; k++) {
    const a = k*Math.PI/5, ou = Math.cos(a)*.28, ov = Math.sin(a)*.28;
    pts.push({ x: c.x+ou+sun.du*len*.35, y: c.y+ov+sun.dv*len*.35 }, { x: c.x+ou*.9+sun.du*len, y: c.y+ov*.9+sun.dv*len });
   }
   g.poly(hull(pts).flatMap(p => { const q = iso(p.x, p.y, z); return [q.x, q.y]; })).fill(fill);
   continue;
  }
  const m = .08, a = viewTile(b.x+m, b.y+m, facing), e = viewTile(b.x+b.w-m, b.y+b.d-m, facing);
  const u0 = Math.min(a.x, e.x), u1 = Math.max(a.x, e.x), v0 = Math.min(a.y, e.y), v1 = Math.max(a.y, e.y);
  const len = Math.min(MAX_TILES, cast*sun.length), du = sun.du*len, dv = sun.dv*len;
  const box = [{ x: u0, y: v0 }, { x: u1, y: v0 }, { x: u1, y: v1 }, { x: u0, y: v1 }];
  const pts = hull([...box, ...box.map(p => ({ x: p.x+du, y: p.y+dv }))]);
  g.poly(pts.flatMap(p => { const q = iso(p.x, p.y, z); return [q.x, q.y]; })).fill(fill);
 }
}
