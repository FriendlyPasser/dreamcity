import type { Graphics } from 'pixi.js';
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
  if(beam){
   const angle=time*.8, rayX=Math.cos(angle),rayY=Math.sin(angle);
   const dx=tile.x-light.x,dy=(tile.y-base.y)/.48,along=dx*rayX+dy*rayY;
   const cross=Math.abs(dx*rayY-dy*rayX);
   if(along>0&&along<170&&cross<24)for(let k=-1;k<=1;k++){
    ripple(g,tile,tile.y+k*7,tile.x+Math.sin(time*2+k)*5,23,color,strength*.29*(1-cross/24)*(1-along/190));
   }
  }
 }
}

// Clip both ends and the stroke thickness to the water diamond so a ripple never paints dry ground.
function ripple(g: Graphics, tile: Point, y: number, x: number, width: number, color: number, alpha: number) {
 const edge=30-2*Math.abs(y-tile.y), left=Math.max(x-width/2,tile.x-edge), right=Math.min(x+width/2,tile.x+edge);
 if(right-left>1)g.rect(left,y-.7,right-left,1.4).fill({color,alpha});
}
