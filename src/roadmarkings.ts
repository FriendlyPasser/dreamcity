import { roadShape, type City, type Point } from './core';

export const BUS_LANE_INNER_EDGES = [.33,.67] as const;
export const AVENUE_TRACK_HALF_WIDTH = .21;

export function approachesRoadCrossing(city:City,x:number,y:number,alongX:boolean){
 const cross=(x:number,y:number)=>city.road(x,y)&&roadShape(city,x,y).cross;
 return alongX?cross(x-1,y)||cross(x+1,y):cross(x,y-1)||cross(x,y+1);
}

export function onBusLanePaint(city:City,p:Point,x:number,y:number){
 const {alongX,alongY,cross}=roadShape(city,x,y);
 if(cross||(!alongX&&!alongY)||approachesRoadCrossing(city,x,y,alongX))return false;
 const d=alongX?p.y-y:p.x-x,dx=alongX?0:1,dy=alongX?1:0;
 const near=Math.min(BUS_LANE_INNER_EDGES[0],.5-AVENUE_TRACK_HALF_WIDTH),far=Math.max(BUS_LANE_INNER_EDGES[1],.5+AVENUE_TRACK_HALF_WIDTH);
 return d<near&&!city.road(x-dx,y-dy)||d>far&&!city.road(x+dx,y+dy);
}
