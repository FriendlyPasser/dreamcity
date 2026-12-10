import type { Building, City } from './core';
import { roadComponents } from './traffic';
import { motorRoad } from './roads';
import { sideTouches } from './freight';
import type { ChainBalance } from './goods';
import { fullStaff } from './publicwork';

export const AIRPORT = { cost: 36000, upkeep: 900, cap: 1500, noiseReach: 12, noise: .65, cargo: 12, premium: .48 } as const;
export function airportIn(city: City): Building | undefined {
 for (const b of city.buildings.values()) if (b.kind === 'airport') return b;
 return undefined;
}
export function airportAir(city: City, appl: ChainBalance, comp: Int32Array = roadComponents(city, motorRoad), staff = fullStaff) {
 const b = airportIn(city); let road = -1;
 if (b) sideTouches(b.x, b.y, b.w, b.d, (x, y) => {
  if (!motorRoad(city.level(x, y))) return false;
  road = y*city.size+x; return true;
 });
 const group = road >= 0 ? appl.groups.find(g => g.comp === comp[road]) : undefined;
 const amount = Math.min(b ? AIRPORT.cargo*staff(b.id) : 0, group?.exported ?? 0);
 return { amount, premium: amount*AIRPORT.premium, group };
}
