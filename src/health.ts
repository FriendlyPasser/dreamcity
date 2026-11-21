import { clamp01, housesPeople, ZONE_OF, type Building, type City } from './core';

export const HEALTH = { base: .35, medical: .45, park: .15, pollution: .5, noise: .2, rate: .025, absenceCap: .15, bonus: .03 } as const;
export const healthOf = (b: Pick<Building, 'health'>): number => clamp01(b.health ?? 0);
export const attendanceOf = (b: Pick<Building, 'health'>): number => 1-HEALTH.absenceCap*(1-healthOf(b));
export const healthBonus = (b: Pick<Building, 'health'>): number => HEALTH.bonus*clamp01((healthOf(b)-.7)/.3);
export const healthTarget = (medical: number, park: number, pollution: number, noise: number): number =>
 clamp01(HEALTH.base+HEALTH.medical*medical+HEALTH.park*park-HEALTH.pollution*pollution-HEALTH.noise*noise);

export function settleHealth(city: City, medical: Float32Array, park: Float32Array, pollution: Float32Array, noise: Float32Array) {
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const i = b.y*city.size+b.x, current = healthOf(b);
  b.health = current+(healthTarget(medical[i], park[i], pollution[i], noise[i])-current)*HEALTH.rate;
 }
}

export function computeHealthLayer(city: City) {
 const layer = new Float32Array(city.size*city.size).fill(-1);
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) {
  for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) layer[y*city.size+x] = healthOf(b);
 }
 return layer;
}
