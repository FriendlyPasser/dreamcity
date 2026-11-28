// A skyline for the city centre (#271), in the picture only: where land value is high across a whole neighbourhood, apartment
// blocks, mixed-use and towers are shown a few floors taller, and the best-placed homes and shops gain a floor. The saved floors
// and every rule that reads them are unchanged; the picking and see-through checks use the shown height so they match.
import type { Building, City, Kind } from './core';

const RISE: Partial<Record<Kind, number>> = { highrise: 4, mixed: 4, tower: 4, home: 1, shop: 1 };
// Land value averaged over this many tiles each way, so one lucky lot next to a park does not sprout a tower.
const RADIUS = 6;
// Share of each kind that stays at its own height; above it the extra floors ramp up to RISE at the very top.
const FROM: Partial<Record<Kind, number>> = { highrise: .7, mixed: .7, tower: .7, home: .85, shop: .85 };

export function skylineFloors(city: Pick<City, 'size' | 'buildings'>, landValue: ArrayLike<number>): Map<number, number> {
 const S = city.size, W = S+1, sat = new Float64Array(W*W);
 for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) sat[(y+1)*W+x+1] = landValue[y*S+x]+sat[y*W+x+1]+sat[(y+1)*W+x]-sat[y*W+x];
 const area = (b: Building) => {
  const cx = Math.floor(b.x+b.w/2), cy = Math.floor(b.y+b.d/2);
  const x0 = Math.max(0, cx-RADIUS), y0 = Math.max(0, cy-RADIUS), x1 = Math.min(S, cx+RADIUS+1), y1 = Math.min(S, cy+RADIUS+1);
  return (sat[y1*W+x1]-sat[y0*W+x1]-sat[y1*W+x0]+sat[y0*W+x0])/((x1-x0)*(y1-y0));
 };
 const byKind = new Map<Kind, { b: Building; v: number }[]>();
 for (const b of city.buildings.values()) {
  if (!RISE[b.kind]) continue;
  const row = byKind.get(b.kind) ?? [];
  row.push({ b, v: area(b) }); byKind.set(b.kind, row);
 }
 // A town grows its skyline as it grows: none below ~200 homes and shops, the full rise from ~1,000 (about 4,000 people).
 let count = 0; for (const row of byKind.values()) count += row.length;
 const grown = Math.max(0, Math.min(1, (count-200)/800)), out = new Map<number, number>();
 for (const [kind, row] of byKind) {
  row.sort((p, q) => p.v-q.v);
  const from = FROM[kind]!, rise = RISE[kind]!;
  row.forEach(({ b }, i) => {
   const rank = row.length > 1 ? i/(row.length-1) : 0;
   const extra = rank < from ? 0 : Math.round((rank-from)/(1-from)*rise*grown);
   if (extra > 0) out.set(b.id, extra);
  });
 }
 return out;
}
