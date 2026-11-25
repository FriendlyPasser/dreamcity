import { ZONE_OF, housesPeople, isIndustry, type Building, type City, type Point, type Zone } from './core';
import type { Facility } from './edits';
import { canUse } from './progress';
import { isLevel, type RoadLevel } from './roads';
import type { SimState } from './sim';
import { isTrackRoad, LANE_LEVEL } from './transit';
import { onBusLanePaint } from './roadmarkings';

type PickTarget =
 | { tool:'road'; level:RoadLevel }
 | { tool:'transit'; mode:'track'|'lane'|'tunnel'|'stop'|'tramstop'|'metrostation' }
 | { tool:'zoneR'|'zoneI'; zone:Zone }
 | { tool:'zoneC' }
 | { tool:'service'; kind:Facility };

export function eyedropperTarget(city:City,sim:SimState,p:Point,building:Building|undefined,underground:boolean):PickTarget|'locked'|undefined {
 const x=Math.floor(p.x),y=Math.floor(p.y),i=y*city.size+x,inside=city.inside(x,y);
 const station=underground?city.at(x,y):building;
 if(station?.kind==='metrostation')return canUse(sim,'metro')?{tool:'transit',mode:'metrostation'}:'locked';
 if(underground && inside && sim.tunnels.includes(i))return canUse(sim,'metro')?{tool:'transit',mode:'tunnel'}:'locked';
 if(building&&building.kind!=='metrostation'){
  const k=building.kind,z=ZONE_OF[k];
  if(housesPeople(z))return {tool:'zoneR',zone:z};
  if(isIndustry(z))return {tool:'zoneI',zone:z};
  if(z===2)return {tool:'zoneC'};
  if(k==='stop'||k==='tramstop')return canUse(sim,k==='stop'?'bus':'tram')?{tool:'transit',mode:k}:'locked';
  if(k==='tree'||k==='decor')return;
  if(!Object.hasOwn(ZONE_OF,k))return;
  const kind=k as Facility;
  return canUse(sim,kind)?{tool:'service',kind}:'locked';
 }
 if(!inside)return;
 const level=city.roads[i],track=isTrackRoad(level)&&sim.tracks.includes(i),lane=level===LANE_LEVEL&&sim.lanes.includes(i);
 if(lane&&(!track||onBusLanePaint(city,p,x,y)))return canUse(sim,'bus')?{tool:'transit',mode:'lane'}:'locked';
 if(track)return canUse(sim,'tram')?{tool:'transit',mode:'track'}:'locked';
 if(isLevel(level))return {tool:'road',level};
}
