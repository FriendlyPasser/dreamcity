import { occOf, type Building, type City } from './core';
import type { FoodBalance } from './food';
import type { Street } from './names';
import { hasShop } from './shops';

export const THRIVING_DAYS = 24, MAX_THRIVING_DAYS = 30;

export function recordShopDay(b: Building, food: Pick<FoodBalance, 'role' | 'sales' | 'customers'>) {
 if (!hasShop(b.kind)) return;
 const retail = food.role.get(b.id)?.retail ?? 0, sold = food.sales.get(b.id) ?? 0;
 const thriving = occOf(b) >= .6 && retail > 0 && sold >= retail*.25
  && sold >= Math.min(food.customers.get(b.id) ?? 0, retail)*.8;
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
  let most = 0;
  for (const tiles of hits.values()) most = Math.max(most, tiles.length);
  for (const [i, tiles] of hits) {
   if (tiles.length !== most) continue;
   const tile = tiles[Math.floor(tiles.length/2)];
   rows[i].push({ id: b.id, tile, along: streets[i].axis === 'x' ? tile%n : Math.floor(tile/n) });
  }
 }
 const out: ShoppingCluster[] = [];
 for (const [i, row] of rows.entries()) {
  row.sort((a, b) => a.along-b.along || a.id-b.id);
  // Plan from the far end so growing one cluster cannot cost another viable cluster.
  const count = new Uint16Array(row.length+1), dressed = new Uint16Array(row.length+1), next = new Int32Array(row.length).fill(-1);
  for (let start = row.length-1; start >= 0; start--) {
   count[start] = count[start+1];
   dressed[start] = dressed[start+1];
   for (let end = start+2; end < row.length && row[end].along-row[start].along <= 6; end++) {
    const groups = 1+count[end+1], fronts = Math.min(4, end-start+1)+dressed[end+1];
    if (groups < count[start] || (groups === count[start] && fronts < dressed[start])) continue;
    count[start] = groups;
    dressed[start] = fronts;
    next[start] = end;
   }
  }
  for (let start = 0; start+2 < row.length;) {
   const end = next[start];
   if (end < 0) { start++; continue; }
   const middle = row[Math.floor((start+end)/2)], shops = row.slice(start, end+1)
    .sort((a, b) => Math.abs(a.along-middle.along)-Math.abs(b.along-middle.along) || a.id-b.id).slice(0, 4).map(b => b.id);
   out.push({ street: streets[i], tile: middle.tile, first: row[start].along, last: row[end].along, shops });
   start = end+1;
  }
 }
 return out;
}
