import { readAge } from './age';
import { unproject, type Camera } from './camera';
import { BLOCK, housesPeople, residentsOf, ZONE_OF, type City } from './core';
import { zh } from './i18n';

export const DISTRICT_NAME_MAX = 16;
export const DISTRICT_NAMES = {
 academy: zh('学园町'),
 oldTown: zh('汤屋老街'),
 market: zh('中央商店街'),
 village: zh('里山村落'),
 harbor: zh('创科港湾'),
};
export type DistrictKind = keyof typeof DISTRICT_NAMES;
export type DistrictName = { block: number; name: string };
export type District = { block: number; kind: DistrictKind; x: number; y: number };

export const cleanDistrictName = (raw: string) =>
 [...raw.replace(/\s+/g, ' ').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').trim()].slice(0, DISTRICT_NAME_MAX).join('').trimEnd();

export function districtName(block: number, districts: readonly District[], names: readonly DistrictName[]) {
 const custom = names.find(d => d.block === block);
 const automatic = districts.find(d => d.block === block);
 return custom?.name ?? (automatic ? DISTRICT_NAMES[automatic.kind] : '');
}

export function districtAtScreen(city: City, camera: Camera, x: number, y: number, districts: readonly District[], names: readonly DistrictName[]) {
 const p = unproject((x-camera.x)/camera.zoom, (y-camera.y)/camera.zoom, camera.facing);
 return city.isOpen(p.x, p.y) ? districtName(city.blockOf(p.x, p.y), districts, names) : '';
}

export function districtBounds(city: City, block: number) {
 const x0 = (block % city.blocks)*BLOCK, y0 = Math.floor(block/city.blocks)*BLOCK;
 return { x0, y0, x1: Math.min(x0+BLOCK, city.size), y1: Math.min(y0+BLOCK, city.size) };
}

function commercialStrip(city: City, block: number) {
 const { x0, y0, x1, y1 } = districtBounds(city, block);
 const width = x1-x0, height = y1-y0, tiles = new Uint8Array(width*height);
 for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  const i = (y+y0)*city.size+x+x0;
  const z = city.zones[i] || (city.cells[i] ? ZONE_OF[city.buildings.get(city.cells[i])!.kind] : 0);
  tiles[y*width+x] = city.roads[i] === 4 ? 2 : z === 2 || z === 6 ? 1 : 0;
 }
 for (let i = 0; i < tiles.length; i++) {
  const kind = tiles[i];
  if (!kind) continue;
  const queue = [i]; tiles[i] = 0;
  for (let j = 0; j < queue.length; j++) {
   const here = queue[j], x = here%width;
   const next = [x ? here-1 : -1, x+1 < width ? here+1 : -1, here-width, here+width];
   for (const n of next) if (tiles[n] === kind) {
    if (queue.length === 3) return true;
    tiles[n] = 0; queue.push(n);
   }
  }
 }
 return false;
}

const empty = () => ({ schools: 0, greens: 0, baths: 0, shrines: 0, transit: 0, farms: 0, woods: 0, cottages: 0, labs: 0, freight: 0, shops: 0, pop: 0, seniors: 0, count: 0, x: 0, y: 0 });

export function analyzeDistricts(city: City): District[] {
 const blocks: (ReturnType<typeof empty> | undefined)[] = [];
 for (const b of city.buildings.values()) {
  if (b.wild || b.kind === 'tree' || b.kind === 'decor') continue;
  const x = b.x+b.w/2, y = b.y+b.d/2, block = city.blockOf(x, y);
  if (!city.open[block]) continue;
  const d = blocks[block] ?? (blocks[block] = empty());
  d.x += x; d.y += y; d.count++;
  if (housesPeople(ZONE_OF[b.kind])) {
   const pop = residentsOf(b);
   d.pop += pop;
   d.seniors += pop*readAge(b)[2];
  }
  switch (b.kind) {
   case 'university': case 'highschool': case 'school': d.schools++; break;
   case 'library': case 'park': case 'citypark': d.greens++; break;
   case 'bathhouse': d.baths++; break;
   case 'shrine': d.shrines++; break;
   case 'tramstop': case 'metrostation': d.transit++; break;
   case 'farm': d.farms++; break;
   case 'forest': d.woods++; break;
   case 'cottage': if (residentsOf(b)) d.cottages++; break;
   case 'lab': d.labs++; break;
   case 'depot': case 'dock': d.freight++; break;
   case 'shop': case 'mixed': d.shops++; break;
  }
 }
 const districts: District[] = [];
 blocks.forEach((d, block) => {
  if (!d) return;
  const scores: [DistrictKind, number][] = [
   ['academy', d.schools && d.greens ? d.schools+d.greens : 0],
   ['oldTown', d.baths && d.shrines && d.pop && d.seniors/d.pop >= .35 ? d.baths+d.shrines : 0],
   ['market', d.transit && commercialStrip(city, block) ? d.transit+Math.max(1, d.shops) : 0],
   ['village', d.farms && d.woods && d.cottages ? d.farms+d.woods+d.cottages : 0],
   ['harbor', d.labs && d.freight ? d.labs+d.freight : 0],
  ];
  let kind: DistrictKind | undefined, highest = 0;
  for (const [k, score] of scores) if (score > highest) { kind = k; highest = score; }
  if (kind) districts.push({ block, kind, x: d.x/d.count, y: d.y/d.count });
 });
 return districts;
}
