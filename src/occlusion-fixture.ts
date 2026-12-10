import { City } from './core';
import { computeTraffic, roadAccess } from './traffic';
import { planTransit } from './transit';

// Presentation fixture only: deliberately not a building kind or a save-file format.
export function occlusionFixture(size: 4 | 6 | 8, depth: number = size) {
 const city = new City();
 const x = 120, y = 120, n = city.size;
 city.place('home', x, y, 1, 0, { w: size, d: depth, floors: size===depth?3:5 });
 for (let i = -1; i <= size; i++) city.roads[(y-1)*n+x+i] = city.roads[(y+depth)*n+x+i] = 1;
 for (let i = -1; i <= depth; i++) city.roads[(y+i)*n+x-1] = city.roads[(y+i)*n+x+size] = 1;
 for (const [a, b, s] of [[x-4,y,2],[x,y-5,3],[x+size+2,y,1],[x,y+depth+2,2]]) {
  city.place('home', a, b, s, 0, { w: s, d: s, floors: 2 });
 }
 if(size!==depth){
  city.roads[(y+depth)*n+x]=0;
  city.place('home',x,y+depth,1,3,{w:1,d:1,floors:3});
 }
 const traffic = computeTraffic(city, roadAccess(city, 4));
 const corners = [[x-1,y-1],[x+size,y-1],[x+size,y+depth],[x-1,y+depth]].map(([a,b])=>b*n+a);
 traffic.trips = corners.map((from,i)=>({from,to:corners[(i+1)%4],n:100}));
 traffic.walks = corners.map((from,i)=>({from,to:corners[(i+1)%4],n:40}));
 traffic.commuters = 700;
 if(size===depth)return { city, traffic };
 const stops = (kind: 'stop' | 'tramstop', row: number, reverse = false) =>
  (reverse ? [size-2,1] : [1,size-2]).map(i=>city.place(kind,x+i,row,1,0)!.id);
 const tramStops=stops('tramstop',y+depth+1),busStops=stops('stop',y-2,true);
 const tracks=Array.from({length:size},(_,i)=>(y+depth)*n+x+i);
 const transit = planTransit(city,[
  {id:1,name:'',color:0xe42d95,stops:tramStops,vehicles:1,mode:'tram'},
  {id:2,name:'',color:0x3b46ef,stops:busStops,vehicles:1},
 ],1,[],tracks);
 return { city, traffic, transit };
}
