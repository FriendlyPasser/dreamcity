import type { City } from './core';

export const SHORE_EDGES = [
 { bit: 1, dx: 0, dy: -1, ax: 0, ay: 0, bx: 1, by: 0 },
 { bit: 2, dx: -1, dy: 0, ax: 0, ay: 0, bx: 0, by: 1 },
 { bit: 4, dx: 0, dy: 1, ax: 0, ay: 1, bx: 1, by: 1 },
 { bit: 8, dx: 1, dy: 0, ax: 1, ay: 0, bx: 1, by: 1 },
] as const;

export function waterfrontEdges(city: Pick<City, 'water' | 'at'>, x: number, y: number, w = 1, d = 1, setback = false): number {
 let mask = 0;
 for (const edge of SHORE_EDGES) {
  const { bit, dx, dy } = edge;
  for (let k = 0; k < (dx ? d : w); k++) {
   const nx = x+(dx < 0 ? -1 : dx > 0 ? w : k), ny = y+(dy < 0 ? -1 : dy > 0 ? d : k);
   if (city.water(nx, ny) || (setback && city.water(nx+dx, ny+dy) && !city.at(nx, ny))) {
    mask |= bit;
    break;
   }
  }
 }
 return mask;
}
