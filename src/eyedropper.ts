import { ZONE_OF, housesPeople, isIndustry, type Building, type City, type Point, type Zone } from './core';
import type { Facility } from './edits';
import { canUse } from './progress';
import { isLevel, type RoadLevel } from './roads';
import type { SimState } from './sim';
import { isTrackRoad, LANE_LEVEL } from './transit';

type PickTarget =
 | { tool:'road'; level:RoadLevel }
 | { tool:'transit'; mode:'track'|'lane'|'tunnel'|'stop'|'tramstop'|'metrostation' }
 | { tool:'zoneR'|'zoneI'; zone:Zone }
 | { tool:'zoneC' }
 | { tool:'service'; kind:Facility };

export function eyedropperTarget(city:City,sim:SimState,p:Point,building:Building|undefined,underground:boolean):PickTarget|'locked'|undefined {
 const i=p.y*city.size+p.x,inside=city.inside(p.x,p.y);
 if(underground && inside && sim.tunnels.includes(i))return canUse(sim,'metro')?{tool:'transit',mode:'tunnel'}:'locked';
 if(building){
  const k=building.kind,z=ZONE_OF[k];
  if(housesPeople(z))return {tool:'zoneR',zone:z};
  if(isIndustry(z))return {tool:'zoneI',zone:z};
  if(z===2)return {tool:'zoneC'};
  if(k==='stop'||k==='tramstop'||k==='metrostation')return canUse(sim,k==='stop'?'bus':k==='tramstop'?'tram':'metro')?{tool:'transit',mode:k}:'locked';
  if(k==='tree'||k==='decor')return;
  if(!Object.hasOwn(ZONE_OF,k))return;
  const kind=k as Facility;
  return canUse(sim,kind)?{tool:'service',kind}:'locked';
 }
 if(!inside)return;
 const level=city.roads[i];
 if(isTrackRoad(level) && sim.tracks.includes(i))return canUse(sim,'tram')?{tool:'transit',mode:'track'}:'locked';
 if(level===LANE_LEVEL && sim.lanes.includes(i))return canUse(sim,'bus')?{tool:'transit',mode:'lane'}:'locked';
 if(isLevel(level))return {tool:'road',level};
}
