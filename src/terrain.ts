// Terrain and map expansion (#58). Pure and deterministic: the same preset and seed always give the same map.
import { claimsAt } from './progress';
import { City, BLOCK, WATER, TERRACE1, TERRACE2, terrainStep, MAP_SIZE, avenueStart, seeded, type Land } from './core';

// Smooth 1D value noise in [-1, 1] from a seeded lattice, for meanders and coastlines.
export function noise1(seed: number, step: number) {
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
// area, plus a lake; 海湾: sea along the south-west with a wavy shore; 平原: flat or dotted with ponds.
export function generateTerrain(size: number, land: Land) {
 const t = new Uint8Array(size*size), r = seeded(land.seed*7919+13), c = size/2;
 const dryLo = c-BLOCK-2, dryHi = c+BLOCK+1; // start blocks plus a margin
 const dry = (x: number, y: number) => x >= dryLo && x <= dryHi && y >= dryLo && y <= dryHi;
 const wet = (x: number, y: number, keepDry = true) => { if (x>=0 && y>=0 && x<size && y<size && (!keepDry || !dry(x, y))) t[y*size+x] = WATER; };
 if (land.preset === 'valley') {
  const mid = noise1(land.seed+1, 40), wide = noise1(land.seed+2, 24), base = c+BLOCK+12+Math.floor(r()*12);
  for (let y = 0; y < size; y++) {
   const old = base+mid(y)*10, close = c+BLOCK-2+(mid(y)-mid(c))*8;
   const blend = land.nature ? Math.max(0, 1-Math.abs(y-c)/52)**2 : 0;
   const x0 = Math.round(old+(close-old)*blend), w = 3+Math.round((wide(y)+1)*1.5);
   for (let x = x0; x < x0+w; x++) wet(x, y, !land.nature);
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
  const shore = (along: number) => k+Math.sin(Math.PI*along/(2*size))*size*.12-big(along)*12-small(along)*3;
  const inlet = size-BLOCK-12-shore(size-BLOCK+10);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
   const along = x+y, bay = land.nature ? Math.max(0, 1-((along-(size-BLOCK+10))/58)**2)**2 : 0;
   if ((size-1-y)+x < shore(along)+inlet*bay) wet(x, y, !land.nature);
  }
 } else if (land.preset === 'terrace') {
  // Terraced hill town (#233 D.3): broad 1-step and 2-step plateaus rising north-west from the starting avenue,
  // with a lowland stream to the south-east and guaranteed 1-step aprons so roads can climb everywhere.
  const n1 = noise1(land.seed+11, 38), n2 = noise1(land.seed+12, 22), n3 = noise1(land.seed+13, 30);
  const start = avenueStart(size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
   const along = (c - y) * .72 + (c - x) * .38;
   const ridge = n1(x + y * .45) * 14 + n2(y - x * .35) * 9 + n3(x * .6 - y * .5) * 7;
   const h = along + ridge;
   if (h > 20) t[y*size+x] = TERRACE2;
   else if (h > 4) t[y*size+x] = TERRACE1;
  }
  // A gentle foothill stream in the south-east lowland, kept clear of the starting avenue.
  const stream = noise1(land.seed+14, 34), sw = noise1(land.seed+15, 20);
  for (let y = Math.floor(c + 12); y < size; y++) {
   const x0 = Math.round(c + 26 + stream(y) * 12), w = 3 + Math.round((sw(y) + 1) * 1.2);
   for (let x = x0; x < x0 + w; x++) if (x >= 0 && x < size && t[y*size+x] === 0) t[y*size+x] = WATER;
  }
  // Keep the starting avenue clear of water.
  for (let x = start; x < size; x++) for (const y of [c-1, c]) if (t[y*size+x] === WATER) t[y*size+x] = 0;
  // Enforce a 1-step apron around every step-2 terrace so no step-2 tile directly touches step 0 or water.
  for (let pass = 0; pass < 2; pass++) {
   const prev = t.slice();
   for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y*size+x;
    if (prev[i] !== TERRACE2) continue;
    let drops = false;
    for (let dy = -1; dy <= 1 && !drops; dy++) for (let dx = -1; dx <= 1 && !drops; dx++) {
     const nx = x+dx, ny = y+dy;
     if (nx >= 0 && ny >= 0 && nx < size && ny < size && terrainStep(prev[ny*size+nx]) === 0) drops = true;
    }
    if (drops) t[i] = TERRACE1;
   }
  }
 } else if (land.nature) {
  const ponds = 1+Math.floor(r()*3);
  for (let j = 0; j < ponds; j++) {
   const x0 = j===0 ? c+1+Math.floor(r()*6) : Math.round(size*(j===1 ? .24+r()*.1 : .68+r()*.1));
   const y0 = j===0 ? c-10-Math.floor(r()*4) : Math.round(size*(j===1 ? .24+r()*.1 : .68+r()*.1));
   const rx = 2.5+r()*1.5, ry = 2+r()*1.5, wob = noise1(land.seed+j, 3);
   for (let y = y0-5; y <= y0+5; y++) for (let x = x0-5; x <= x0+5; x++) {
    const dx = (x-x0)/rx, dy = (y-y0)/ry;
    if (dx*dx+dy*dy < 1+.24*wob(Math.atan2(dy, dx)*6+20)) wet(x, y, false);
   }
  }
 }
 return t;
}
// The fixed layouts used by challenges and fixtures, with the original terrain and no wild nature.
export function createBareCity(size = MAP_SIZE, land: Land = { preset: 'plain', seed: 1 }) {
 const city = new City(size), c = size/2;
 city.terrain.set(generateTerrain(size, land)); city.land = { ...land };
 for (let x = avenueStart(size); x < size; x++) for (const y of [c-1, c]) city.roads[y*size+x] = 1;
 city.open.fill(0); for (const k of startBlocks(size)) city.open[k] = 1;
 return city;
}
export function startView(size: number, land: Land | null) {
 const c = size/2;
 if (land?.nature && land.preset === 'valley') return { x: c+22, y: c };
 if (land?.nature && land.preset === 'bay') return { x: c-22, y: c+4 };
 return { x: c, y: c };
}
function landscape(size: number, land: Land) {
 const r = seeded(land.seed*2791+23), cover = new Uint8Array(size*size);
 const trees: { x: number; y: number; color: number; variant: number }[] = [];
 const plot = (x: number, y: number, treeChance: number) => {
  if (x<0 || y<0 || x>=size || y>=size || Math.abs(y+.5-size/2)<5) return;
  cover[y*size+x] = r()<.16 ? 2 : 1;
  if (r()<treeChance) trees.push({ x, y, color: r()<.35 ? 1 : 3, variant: Math.floor(r()*3) });
 };
 const grove = (x0: number, y0: number, rx: number, ry: number, density: number) => {
  for (let y = y0-ry; y <= y0+ry; y++) for (let x = x0-rx; x <= x0+rx; x++) {
   if (((x-x0)/rx)**2+((y-y0)/ry)**2 < .72+r()*.5) plot(x, y, density);
  }
 };
 const density = land.preset === 'valley' ? .46 : land.preset === 'plain' ? .34 : .28;
 const focus = startView(size, land);
 grove(focus.x-7, size/2+10, 5, 4, .52);
 grove(focus.x-6, size/2-9, 4, 4, .42);
 for (let y = 0; y < size; y += 20) for (let x = 0; x < size; x += 20) {
  const gx = x+3+Math.floor(r()*14), gy = y+3+Math.floor(r()*14);
  if (Math.abs(gx-focus.x)<12 && Math.abs(gy-size/2)<16) continue;
  grove(gx, gy, 3+Math.floor(r()*4), 3+Math.floor(r()*3), r()<.7 ? density : 0);
  plot(x+Math.floor(r()*20), y+Math.floor(r()*20), 1);
 }
 return { trees, cover };
}
export function wildGround(size: number, land: Land | null) {
 return land?.nature ? landscape(size, land).cover : undefined;
}
export function createNew(size = MAP_SIZE, land: Land = { preset: 'plain', seed: 1 }) {
 const city = createBareCity(size, { ...land, nature: 1 });
 for (const { x, y, color, variant } of landscape(size, city.land!).trees) {
  const tree = city.place('tree', x, y, color, variant);
  if (tree) tree.wild = true;
 }
 return city;
}
// Expansion: a closed block next to an open one (four-neighbour).
export function canExpand(city: City, k: number) {
 const B = city.blocks, bx = k%B, by = Math.floor(k/B);
 if (k < 0 || k >= B*B || city.open[k]) return false;
 return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const x = bx+dx, y = by+dy; return x>=0 && y>=0 && x<B && y<B && city.open[y*B+x] === 1; });
}
export const openCount = (city: City) => city.open.reduce((a, v) => a+v, 0);
// Price of the next block: rises with every block already open beyond the start four, up to the cap.
export const EXPAND = { base: 4000, step: 2000, max: 36000 };
// Extra cost of a road tile laid on water (a bridge), on top of the road level's price.
export const BRIDGE_EXTRA = 80;
// Blocks bought beyond the start area, and how many more the milestones allow.
export const bought = (city: City) => Math.max(0, openCount(city)-startBlocks(city.size).length);
export const expandLeft = (city: City, milestone: number) => claimsAt(milestone)-bought(city);
export const expandPrice = (city: City) => Math.min(EXPAND.max, EXPAND.base+EXPAND.step*bought(city));
// What a block holds, for the expansion view: share of water, and road tiles already there.
export function blockInfo(city: City, k: number) {
 const B = city.blocks, n = city.size, x0 = (k%B)*BLOCK, y0 = Math.floor(k/B)*BLOCK;
 let water = 0, roads = 0, all = 0;
 for (let y = y0; y < Math.min(n, y0+BLOCK); y++) for (let x = x0; x < Math.min(n, x0+BLOCK); x++) { all++; const i = y*n+x; if (city.terrain[i] === WATER) water++; if (city.roads[i]) roads++; }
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
