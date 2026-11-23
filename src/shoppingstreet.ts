import { occOf, type Building, type City } from './core';
import type { FoodBalance } from './food';
import type { Street } from './names';
import { hasShop } from './shops';

export const THRIVING_DAYS = 24, MAX_THRIVING_DAYS = 30;

export function recordShopDay(b: Building, food: Pick<FoodBalance, 'group' | 'groups'>) {
 if (!hasShop(b.kind)) return;
 const group = food.groups[food.group.get(b.id) ?? -1];
 const thriving = occOf(b) >= .6 && group && group.retail > 0 && group.sold >= group.retail*.25
  && group.sold >= Math.min(group.need, group.retail)*.8;
 const days = b.thrivingDays ?? 0;
 if (thriving) b.thrivingDays = Math.min(MAX_THRIVING_DAYS, days+1);
 else if (days > 2) b.thrivingDays = days-2;
 else if (days) delete b.thrivingDays;
}

type Frontage = { id: number; tile: number; along: number };
export type ShoppingCluster = { street: Street; tile: number; first: number; last: number; shops: number[] };

export function shoppingClusters(city: City, streets: Street[]): ShoppingCluster[] {
 const fronts = [...city.buildings.values()].filter(b => hasShop(b.kind) && (b.thrivingDays ?? 0) >= THRIVING_DAYS);
 if (fronts.length < 3) return [];
 const n = city.size, byTile = new Map<number, number[]>(), rows: Frontage[][] = streets.map(() => []);
 streets.forEach((s, i) => {
  for (const t of s.tiles) {
   const ids = byTile.get(t);
   if (ids) ids.push(i); else byTile.set(t, [i]);
  }
 });
 for (const b of fronts) {
  const hits = new Map<number, number[]>();
  const touch = (x: number, y: number, axis: Street['axis']) => {
   if (x < 0 || x >= n || y < 0 || y >= n) return;
   const tile = y*n+x;
   for (const i of byTile.get(tile) ?? []) {
    if (streets[i].axis !== axis) continue;
    const tiles = hits.get(i);
    if (tiles) tiles.push(tile); else hits.set(i, [tile]);
   }
  };
  for (let x = b.x; x < b.x+b.w; x++) { touch(x, b.y-1, 'x'); touch(x, b.y+b.d, 'x'); }
  for (let y = b.y; y < b.y+b.d; y++) { touch(b.x-1, y, 'y'); touch(b.x+b.w, y, 'y'); }
  const main = [...hits].sort(([i, a], [j, b]) => b.length-a.length || streets[j].tiles.length-streets[i].tiles.length || i-j)[0];
  if (!main) continue;
  const [i, tiles] = main, tile = tiles[Math.floor(tiles.length/2)];
  rows[i].push({ id: b.id, tile, along: streets[i].axis === 'x' ? tile%n : Math.floor(tile/n) });
 }
 const out: ShoppingCluster[] = [];
 for (const [i, row] of rows.entries()) {
  row.sort((a, b) => a.along-b.along || a.id-b.id);
  let end = 0;
  for (let start = 0; start+2 < row.length;) {
   end = Math.max(start, end);
   while (end+1 < row.length && row[end+1].along-row[start].along <= 6) end++;
   if (end-start < 2) { start++; continue; }
   const middle = row[Math.floor((start+end)/2)], shops = row.slice(start, end+1)
    .sort((a, b) => Math.abs(a.along-middle.along)-Math.abs(b.along-middle.along) || a.id-b.id).slice(0, 4).map(b => b.id);
   out.push({ street: streets[i], tile: middle.tile, first: row[start].along, last: row[end].along, shops });
   start = end+1;
  }
 }
 return out;
}
