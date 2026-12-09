import type { Building, City, Kind } from './core';

const RISE: Partial<Record<Kind, number>> = { highrise: 4, mixed: 5, tower: 4, home: 1, shop: 3 };
const RADIUS = 6;
const CENTRE_RADIUS = 19;

export function skylineFloors(city: Pick<City, 'size' | 'buildings'>, landValue: ArrayLike<number>): Map<number, number> {
 const lots = [...city.buildings.values()].filter(b => RISE[b.kind] && (b.occ ?? 1) > .15), out = new Map<number, number>();
 const grown = Math.min(1, (lots.length-200)/400);
 if (grown <= 0) return out;
 const S = city.size, W = S+1, sat = new Float64Array(W*W);
 // Score a neighbourhood of occupied homes and shops, not isolated high-value plots.
 for (const b of lots) {
  const value = (.25+(landValue[b.y*S+b.x] ?? 0))*(b.occ ?? 1);
  for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) sat[(y+1)*W+x+1] = value;
 }
 for (let y = 1; y <= S; y++) for (let x = 1; x <= S; x++) sat[y*W+x] += sat[(y-1)*W+x]+sat[y*W+x-1]-sat[(y-1)*W+x-1];
 const candidates = lots.map(b => ({ b, x: Math.floor(b.x+b.w/2), y: Math.floor(b.y+b.d/2) }));
 let cx = 0, cy = 0, peak = 0;
 for (const { x, y } of candidates) {
  const x0 = Math.max(0, x-RADIUS), y0 = Math.max(0, y-RADIUS), x1 = Math.min(S, x+RADIUS+1), y1 = Math.min(S, y+RADIUS+1);
  const score = sat[y1*W+x1]-sat[y0*W+x1]-sat[y1*W+x0]+sat[y0*W+x0];
  if (score > peak || (score === peak && (y < cy || (y === cy && x < cx)))) { cx = x; cy = y; peak = score; }
 }
 for (const { b, x, y } of candidates) {
  const strength = Math.max(0, 1-Math.hypot(x-cx, y-cy)/CENTRE_RADIUS);
  const extra = Math.round(RISE[b.kind]!*grown*strength);
  if (extra > 0) out.set(b.id, extra);
 }
 return out;
}
