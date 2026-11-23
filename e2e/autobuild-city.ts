import { createBareCity } from '../src/terrain';
import { newState } from '../src/sim';
import { roadAccess } from '../src/traffic';
import type { Land } from '../src/core';

export function autoBuildCity(developed=false,land?:Land) {
 const city=createBareCity(undefined,land),sim=newState(17);
 sim.money=100000;sim.demand={r:1,c:.2,i:.5};sim.cityName=developed?'自动扩路验收':'自动起步验收';sim.tutorial=99;
 if(developed){
  const access=roadAccess(city,3),n=city.size;
  for(let i=0;i<n*n;i++)if(access[i]>=0 && city.isOpen(i%n,(i/n)|0) && !city.roads[i])city.zones[i]=2;
  for(let y=124;y<=126;y++)city.zones[y*n+128]=0;
  for(let y=124;y<126;y++)for(let x=132;x<134;x++)city.zones[y*n+x]=0;
  city.place('utility',132,124,1);
 }
 return {city,sim};
}
