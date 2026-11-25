import type { Graphics } from 'pixi.js';
import { LIGHTHOUSE_BEAM_COLOR, LIGHTHOUSE_FANS } from './art';
import { project, type Facing } from './camera';
import type { City, Point } from './core';

type Footprint = { x: number; y: number; w: number; d: number };
export type WaterLight = { base: Point; light: Point; width: number; color: number; beam?: boolean };
type WaterTile = Point & { distance: number };

export function shoreTiles(city: City, b: Footprint, facing: Facing): WaterTile[] {
 const tiles: WaterTile[] = [], iso = project(facing);
 const right = b.x+b.w-1, bottom = b.y+b.d-1;
 for(let y=Math.max(0,b.y-3);y<=Math.min(city.size-1,bottom+3);y++){
  for(let x=Math.max(0,b.x-3);x<=Math.min(city.size-1,right+3);x++){
   const distance=Math.max(b.x-x,x-right,0)+Math.max(b.y-y,y-bottom,0);
   if(distance<=3&&city.water(x,y)&&!city.roads[y*city.size+x])tiles.push({...iso(x+.5,y+.5),distance});
  }
 }
 return tiles;
}

export function reflectedLight(g: Graphics, source: WaterLight, tiles: WaterTile[], time: number, alpha: number) {
 const { base, light, width, color, beam } = source, mirrorY = 2*base.y-light.y;
 for(const tile of tiles){
  const inset = Math.abs(tile.x-light.x), spread = Math.min(60,width*.6+22);
  const strength = alpha*(1-tile.distance*.19);
  const core = strength*Math.max(0,1-inset/(spread+25))*Math.max(0,1-Math.abs(tile.y-mirrorY)/105);
  if(core>.01)for(let k=-2;k<=2;k++){
   const y=tile.y+k*5, dx=Math.sin(time*3+y*.15)*4;
   ripple(g,tile,y,light.x*.55+tile.x*.45+dx,(8+spread*.38)*(1-Math.abs(k)*.22),color,core*.32);
  }
  if(beam)for(const {dx,top,bottom,alpha:opacity} of LIGHTHOUSE_FANS)for(let k=-1;k<=1;k++){
   const y=tile.y+k*7, dy=y-base.y;
   const near=Math.max(0,(dy-.7)/-bottom,(dy+.7)/-top);
   if(near>=1)continue;
   const start=base.x+dx*near, end=base.x+dx, edge=30-2*Math.abs(y-tile.y);
   const left=Math.max(Math.min(start,end),tile.x-edge),right=Math.min(Math.max(start,end),tile.x+edge);
   if(right-left>1)ripple(g,tile,y,(left+right)/2,Math.min(23,right-left),LIGHTHOUSE_BEAM_COLOR,strength*opacity);
  }
 }
}

// Clip both ends and the stroke thickness to the water diamond so a ripple never paints dry ground.
function ripple(g: Graphics, tile: Point, y: number, x: number, width: number, color: number, alpha: number) {
 const edge=30-2*Math.abs(y-tile.y), left=Math.max(x-width/2,tile.x-edge), right=Math.min(x+width/2,tile.x+edge);
 if(right-left>1)g.rect(left,y-.7,right-left,1.4).fill({color,alpha});
}
