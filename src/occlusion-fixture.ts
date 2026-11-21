import { City } from './core';
import { computeTraffic, roadAccess } from './traffic';

// Presentation fixture only: deliberately not a building kind or a save-file format.
export function occlusionFixture(size: 4 | 6 | 8) {
 const city = new City();
 const x = 120, y = 120, n = city.size;
 city.place('home', x, y, 1, 0, { w: size, d: size, floors: 3 });
 for (let i = -1; i <= size; i++) {
  for (const [a, b] of [[x+i,y-1],[x+i,y+size],[x-1,y+i],[x+size,y+i]]) city.roads[b*n+a] = 1;
 }
 for (const [a, b, s] of [[x-4,y,2],[x,y-5,3],[x+size+2,y,1],[x,y+size+2,2]]) {
  city.place('home', a, b, s, 0, { w: s, d: s, floors: 2 });
 }
 const traffic = computeTraffic(city, roadAccess(city, 4));
 const corners = [[x-1,y-1],[x+size,y-1],[x+size,y+size],[x-1,y+size]].map(([a,b])=>b*n+a);
 traffic.trips = corners.map((from,i)=>({from,to:corners[(i+1)%4],n:100}));
 traffic.commuters = 700;
 return { city, traffic };
}
