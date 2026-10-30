// Terrain and map expansion (#58). Pure and deterministic: the same preset and seed always give the same map.
import { claimsAt } from './progress';
import { City, BLOCK, WATER, MAP_SIZE, avenueStart, seeded, type Land, type Preset } from './core';

// Smooth 1D value noise in [-1, 1] from a seeded lattice, for meanders and coastlines.
function noise1(seed: number, step: number) {
 const r = seeded(seed), pts = Array.from({ length: 64 }, () => r()*2-1);
 return (t: number) => { const u = t/step, i = Math.floor(u), f = u-i, s = f*f*(3-2*f), a = pts[((i%64)+64)%64], b = pts[(((i+1)%64)+64)%64]; return a+(b-a)*s; };
}
// The starting area of a new city: the middle 2×2 blocks.
export function startBlocks(size: number) {
 const B = Math.ceil(size/BLOCK), lo = Math.floor(B/2)-1, out: number[] = [];
 for (let by = lo; by <= lo+1; by++) for (let bx = lo; bx <= lo+1; bx++) out.push(by*B+bx);
 return out;
}
// Water per tile for a preset. 河谷: a winding river, 3–6 tiles wide, from the north edge to the south edge east of the start
// area, plus a lake; 海湾: sea along the south-west with a wavy shore; 平原: flat. The start blocks stay dry.
export function generateTerrain(size: number, land: Land) {
 const t = new Uint8Array(size*size), r = seeded(land.seed*7919+13), c = size/2;
 const dryLo = c-BLOCK-2, dryHi = c+BLOCK+1; // start blocks plus a margin
 const dry = (x: number, y: number) => x >= dryLo && x <= dryHi && y >= dryLo && y <= dryHi;
 const wet = (x: number, y: number) => { if (x>=0 && y>=0 && x<size && y<size && !dry(x, y)) t[y*size+x] = WATER; };
 if (land.preset === 'valley') {
  const mid = noise1(land.seed+1, 40), wide = noise1(land.seed+2, 24), base = c+BLOCK+12+Math.floor(r()*12);
  for (let y = 0; y < size; y++) {
   const x0 = Math.round(base+mid(y)*10), w = 3+Math.round((wide(y)+1)*1.5);
   for (let x = x0; x < x0+w; x++) wet(x, y);
  }
  // A lake in one of the western corners, away from the start area.
  const lx = Math.round(size*(.15+r()*.1)), ly = Math.round(r() < .5 ? size*(.15+r()*.1) : size*(.75+r()*.1)), rad = 7+Math.floor(r()*6), wob = noise1(land.seed+3, 3);
  for (let y = ly-rad-3; y <= ly+rad+3; y++) for (let x = lx-rad-3; x <= lx+rad+3; x++) {
   const a = Math.atan2(y-ly, x-lx), d = Math.hypot(x-lx, y-ly);
   if (d <= rad*(1+.25*wob(a*6+10))) wet(x, y);
  }
 } else if (land.preset === 'bay') {
  // The shore runs SE–NW (along x+y), wiggles on two scales and bows inland in the middle, so it reads as a bay.
  const big = noise1(land.seed+4, 40), small = noise1(land.seed+5, 9), k = Math.round(size*.5+r()*size*.05);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
   const along = x+y, bow = Math.sin(Math.PI*along/(2*size))*size*.12;
   if ((size-1-y)+x+big(along)*12+small(along)*3 < k+bow) wet(x, y);
  }
 }
 return t;
}
// A new city (#58): terrain from the preset, the avenue from the start area to the east edge (bridged where it crosses water),
// and only the start blocks open.
export function createNew(size = MAP_SIZE, land: Land = { preset: 'plain', seed: 1 }) {
 const city = new City(size), c = size/2;
 city.terrain.set(generateTerrain(size, land)); city.land = { ...land };
 for (let x = avenueStart(size); x < size; x++) for (const y of [c-1, c]) city.roads[y*size+x] = 1;
 city.open.fill(0); for (const k of startBlocks(size)) city.open[k] = 1;
 return city;
}
// Expansion: a closed block next to an open one (four-neighbour).
export function canExpand(city: City, k: number) {
 const B = city.blocks, bx = k%B, by = Math.floor(k/B);
 if (k < 0 || k >= B*B || city.open[k]) return false;
 return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const x = bx+dx, y = by+dy; return x>=0 && y>=0 && x<B && y<B && city.open[y*B+x] === 1; });
}
export const openCount = (city: City) => city.open.reduce((a, v) => a+v, 0);
// Price of the next block: rises with every block already open beyond the start four.
export const EXPAND = { base: 4000, step: 2000 };
// Extra cost of a road tile laid on water (a bridge), on top of the road level's price.
export const BRIDGE_EXTRA = 80;
// Blocks bought beyond the start area, and how many more the milestones allow.
export const bought = (city: City) => Math.max(0, openCount(city)-startBlocks(city.size).length);
export const expandLeft = (city: City, milestone: number) => claimsAt(milestone)-bought(city);
export const expandPrice = (city: City) => EXPAND.base+EXPAND.step*Math.max(0, openCount(city)-4);
// What a block holds, for the expansion view: share of water, and road tiles already there.
export function blockInfo(city: City, k: number) {
 const B = city.blocks, n = city.size, x0 = (k%B)*BLOCK, y0 = Math.floor(k/B)*BLOCK;
 let water = 0, roads = 0, all = 0;
 for (let y = y0; y < Math.min(n, y0+BLOCK); y++) for (let x = x0; x < Math.min(n, x0+BLOCK); x++) { all++; const i = y*n+x; if (city.terrain[i]) water++; if (city.roads[i]) roads++; }
 return { water: water/all, roads, x0, y0 };
}
// Water within reach tiles, as a 0..1 closeness per tile (1 next to the shore); all zero on a dry map.
export function nearWater(city: City, reach: number) {
 const n = city.size, N = n*n, out = new Float32Array(N);
 if (!city.terrain.some(v => v === WATER)) return out;
 const d = new Uint8Array(N).fill(255), q: number[] = [];
 for (let i = 0; i < N; i++) if (city.terrain[i] === WATER) { d[i] = 0; q.push(i); }
 for (let h = 0; h < q.length; h++) { const i = q[h], k = d[i]+1; if (k > reach) continue; const x = i%n;
  for (const j of [x>0?i-1:-1, x<n-1?i+1:-1, i-n, i+n]) if (j>=0 && j<N && d[j]===255) { d[j] = k; q.push(j); } }
 for (let i = 0; i < N; i++) if (d[i] > 0 && d[i] <= reach) out[i] = 1-(d[i]-1)/reach;
 return out;
}
