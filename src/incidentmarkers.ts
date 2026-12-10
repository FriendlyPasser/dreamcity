import type { Graphics } from 'pixi.js';
import { surfaceElev, type City } from './core';
import type { SimState } from './sim';
import { incidentOutcome, type IncidentKind } from './incidents';

type Project = (x: number, y: number, z: number) => { x: number; y: number };

const INCIDENT_COLOR:Record<IncidentKind,number>={fire:0xbf5b48,police:0x4a6797,clinic:0x458575};
export function paintIncidentMarkers(incidentMarkers: Graphics, city: City, sim: Pick<SimState, 'day' | 'recentIncidents'>, iso: Project){
 incidentMarkers.clear();
 const marked=new Set<number>();
 for(let i=sim.recentIncidents.length-1;i>=0;i--){
  const e=sim.recentIncidents[i],age=sim.day-e.day-1,index=e.y*city.size+e.x;
  if(age>=3||marked.has(index))continue;
  marked.add(index);
  const b=city.buildings.get(e.id),x=e.x+(b?.w??1)/2,y=e.y+(b?.d??1)/2;
  const p=iso(x,y,surfaceElev(city,x,y)),h=p.y-30-(b?.floors??0)*24;
  const alpha=age===0&&incidentOutcome(e)!=='burned'&&e.minutes!==null?1:.6;
  const g=incidentMarkers;
  g.circle(p.x,h,8).fill({color:INCIDENT_COLOR[e.kind],alpha}).stroke({color:0xfff9ec,width:1.5,alpha});
  if(e.kind==='fire')g.moveTo(p.x-3,h+3).lineTo(p.x-4,h).lineTo(p.x+1,h-5).lineTo(p.x+4,h+1).lineTo(p.x+2,h+4).closePath().fill({color:0xfff9ec,alpha});
  else if(e.kind==='police')g.moveTo(p.x-4,h-4).lineTo(p.x+4,h-4).lineTo(p.x+3,h+1).lineTo(p.x,h+5).lineTo(p.x-3,h+1).closePath().fill({color:0xfff9ec,alpha});
  else g.moveTo(p.x-4,h).lineTo(p.x+4,h).moveTo(p.x,h-4).lineTo(p.x,h+4).stroke({color:0xfff9ec,width:2,alpha});
 }
}
