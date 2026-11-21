import { BLOCK, housesPeople, residentsOf, ZONE_OF, type City } from './core';
import { readAge } from './age';

export const CHILD_DISTRICT_SHARE = .3, ELDER_DISTRICT_SHARE = .4, DISTRICT_GROUP_MIN = 8;
export type DistrictAge = { population: number; children: number; adults: number; seniors: number };
export const districtKey = (city: City, x: number, y: number) => Math.floor(y/BLOCK)*Math.ceil(city.size/BLOCK)+Math.floor(x/BLOCK);
export function districtAges(city: City): Map<number, DistrictAge> {
 const out = new Map<number, DistrictAge>();
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) {
  const key = districtKey(city, b.x, b.y), d = out.get(key) ?? { population: 0, children: 0, adults: 0, seniors: 0 };
  const pop = residentsOf(b), age = readAge(b);
  d.population += pop; d.children += pop*age[0]; d.adults += pop*age[1]; d.seniors += pop*age[2]; out.set(key, d);
 }
 return out;
}
