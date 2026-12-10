import { zh } from './i18n';
import { specs, type Building, type City, type CleanKind, type CultureKind, type Kind, type Point } from './core';
import { sideTouches } from './freight';
import { fullStaff } from './publicwork';

export const CULTURE_KINDS: readonly CultureKind[] = ['shrine', 'bathhouse', 'community'];
export const CLEAN_KINDS: readonly CleanKind[] = ['solar', 'windmill'];
export const isCulture = (k: Kind): k is CultureKind => (CULTURE_KINDS as readonly Kind[]).includes(k);
export const isClean = (k: Kind): k is CleanKind => (CLEAN_KINDS as readonly Kind[]).includes(k);
export const CULTURE = {
 shrine: { label: specs.shrine.label, cost: 1600, upkeep: 55, reach: 8, cheer: .055, desc: zh('鸟居前的街坊一起过节，也有旅人来参拜') },
 bathhouse: { label: specs.bathhouse.label, cost: 1300, upkeep: 55, reach: 4, cheer: .055, desc: zh('一池热水，住在附近的人下班后能歇一歇') },
 community: { label: specs.community.label, cost: 1800, upkeep: 70, reach: 5, cheer: .065, desc: zh('傍晚亮着灯，附近的邻居来这里做手工、聊聊天') },
} as const;
export const CLEAN = {
 solar: { label: specs.solar.label, cost: 400, upkeep: 28, capacity: 120, desc: zh('悄悄晒着太阳，可以挨着铺成一片') },
 windmill: { label: specs.windmill.label, cost: 1500, upkeep: 95, capacity: 420, desc: zh('在水边或地图边缘迎风转，水电供给更足') },
} as const;
export const WIND_EXPOSED = 1.5;
export const NURSERY = { label: specs.nursery.label, cost: 1200, upkeep: 45, reach: 4, desc: zh('把小手交给老师，街坊也能安心出门上班') } as const;
export const LIBRARY = { label: specs.library.label, cost: 1500, upkeep: 50, reach: 5, bonus: .02, desc: zh('借一本书，在窗边坐一会儿；读书让学习更快，也让街坊更开心') } as const;
export const libraryGrowthMultiplier = (coverage: number): number => 1+coverage;
export const SHRINE_FESTIVAL_BOOST = .25;
export const SHRINE_ATTRACTION = 45;
export const cultureOpen = (city: City, b: Pick<Building, 'x' | 'y' | 'w' | 'd'>) =>
 sideTouches(b.x, b.y, b.w, b.d, (x, y) => city.road(x, y));
export const windExposed = (city: City, b: Point & { w: number; d: number }) =>
 b.x === 0 || b.y === 0 || b.x+b.w === city.size || b.y+b.d === city.size ||
 sideTouches(b.x, b.y, b.w, b.d, (x, y) => city.water(x, y));
export const cleanCapacity = (city: City, kind: CleanKind, p: Point) =>
 CLEAN[kind].capacity*(kind === 'windmill' && windExposed(city, { ...p, ...specs.windmill }) ? WIND_EXPOSED : 1);

export const cultureAt = (b: Pick<Building, 'x' | 'y' | 'w' | 'd'>, p: Point, reach: number) => {
 const dx = Math.max(0, b.x-p.x, p.x-b.x-b.w+1), dy = Math.max(0, b.y-p.y, p.y-b.y-b.d+1);
 return Math.max(0, 1-Math.max(dx, dy)/(reach+1));
};

export function nurseryCoverage(city: City, staff = fullStaff) {
 const coverage = new Map<number, number>(), n = city.size;
 for (const b of city.buildings.values()) if (b.kind === 'nursery' && cultureOpen(city, b)) {
  for (let y = Math.max(0, b.y-NURSERY.reach); y < Math.min(n, b.y+b.d+NURSERY.reach); y++) {
   for (let x = Math.max(0, b.x-NURSERY.reach); x < Math.min(n, b.x+b.w+NURSERY.reach); x++) {
    const i = y*n+x, strength = cultureAt(b, { x, y }, NURSERY.reach)*staff(b.id);
    coverage.set(i, Math.max(coverage.get(i) ?? 0, strength));
   }
  }
 }
 return coverage;
}

export function libraryCoverage(city: City, budget = 1, planned?: Pick<Building, 'x' | 'y' | 'w' | 'd'>, staff = fullStaff) {
 const coverage = new Map<number, number>();
 if (budget <= 0) return coverage;
 const reach = LIBRARY.reach*Math.sqrt(budget), radius = Math.ceil(reach), n = city.size;
 const add = (b: Pick<Building, 'x' | 'y' | 'w' | 'd'>, factor = 1) => {
  if (!cultureOpen(city, b)) return;
  for (let y = Math.max(0, b.y-radius); y < Math.min(n, b.y+b.d+radius); y++) {
   for (let x = Math.max(0, b.x-radius); x < Math.min(n, b.x+b.w+radius); x++) {
    const i = y*n+x, strength = Math.min(1, budget)*cultureAt(b, { x, y }, reach)*factor;
    if (strength > (coverage.get(i) ?? 0)) coverage.set(i, strength);
   }
  }
 };
 for (const b of city.buildings.values()) if (b.kind === 'library') add(b, staff(b.id));
 if (planned) add(planned);
 return coverage;
}

export function libraryLayer(city: City, budget = 1, planned?: Pick<Building, 'x' | 'y' | 'w' | 'd'>) {
 const layer = new Float32Array(city.size*city.size);
 for (const [i, strength] of libraryCoverage(city, budget, planned)) layer[i] = strength;
 return layer;
}

export function shrineCoverage(city: City) {
 const shrines = [...city.buildings.values()].filter(b => b.kind === 'shrine' && cultureOpen(city, b));
 if (!shrines.length) return null;
 const n = city.size, reach = CULTURE.shrine.reach, coverage = new Map<number, number>();
 for (const b of shrines) for (let y = Math.max(0, b.y-reach); y < Math.min(n, b.y+b.d+reach); y++) {
  for (let x = Math.max(0, b.x-reach); x < Math.min(n, b.x+b.w+reach); x++) {
   const i = y*n+x, strength = cultureAt(b, { x, y }, reach);
   if (strength > (coverage.get(i) ?? 0)) coverage.set(i, strength);
  }
 }
 return coverage;
}
