import { housesPeople, ZONE_OF, type Building, type City } from './core';

export const EDUCATION = { rise: .035, fall: .008 } as const;
export const educationOf = (b: Pick<Building, 'edu'>): number => b.edu ?? 0;
export const techWorkers = (workers: number, edu: number): number => Math.ceil(workers*(.3+.7*edu));

export function settleEducation(city: City, primary: Float32Array, secondary: Float32Array, rateMultiplier: (b: Building) => number = () => 1) {
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const i = b.y*city.size+b.x, p = primary[i];
  const target = .5*p+.5*Math.min(p, secondary[i]), current = educationOf(b);
  b.edu = current+(target-current)*(target > current ? Math.min(1, Math.max(0, EDUCATION.rise*rateMultiplier(b))) : EDUCATION.fall);
 }
}
