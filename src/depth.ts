import { viewFootprint, type Facing } from './camera';
import { depthKey, drawOrder, iso, type Building } from './core';

type Footprint = Pick<Building,'x'|'y'|'w'|'d'>;
type Column = { box:Footprint; left:number; right:number };
export type DepthItem<T extends Footprint = Building> = Column & { building:T; key:number };

export const needsDepthColumns = ({w,d}:Footprint) => w!==d&&Math.max(w,d)>2;

// Height doesn't change screen X. Give each strip of the flattened art the 1×1 column at
// the *front* of its projection through the footprint. Along the two visible edges these
// are the +y then +x edge tiles, with a double strip at the shared corner.
function columns(box:Footprint):Column[]{
 const {x,y,w,d}=box, edge=iso(w,d).x+iso(x,y).x, step=iso(1,0).x, out:Column[]=[];
 for(let i=0;i<w-1;i++)out.push({box:{x:x+i,y:y+d-1,w:1,d:1},left:i===0?-Infinity:edge-(w-i)*step,right:edge-(w-i-1)*step});
 out.push({box:{x:x+w-1,y:y+d-1,w:1,d:1},left:w===1?-Infinity:edge-step,right:d===1?Infinity:edge+step});
 for(let i=1;i<d;i++)out.push({box:{x:x+w-1,y:y+d-1-i,w:1,d:1},left:edge+i*step,right:i===d-1?Infinity:edge+(i+1)*step});
 return out;
}

// Buildings come in their original draw order; only sort again when a footprint was split.
export function depthItems<T extends Footprint>(ordered:readonly T[],facing:Facing):DepthItem<T>[] {
 const out:DepthItem<T>[]=[];
 const sliced=ordered.some(needsDepthColumns);
 for(const building of ordered){
  const box=facing?viewFootprint(building,facing):building;
  if(!needsDepthColumns(building)){
   out.push({building,box,left:-Infinity,right:Infinity,key:depthKey(box)});
   continue;
  }
  for(const column of columns(box))out.push({...column,building,key:depthKey(column.box)});
 }
 if(sliced)out.sort((a,b)=>drawOrder(a.box,b.box));
 return out;
}

// First building column strictly in front of the mover. A tie puts the mover in front.
export function depthSlot(items:readonly Pick<DepthItem,'key'>[],depth:number){
 let lo=0,hi=items.length;
 while(lo<hi){const mid=(lo+hi)>>1;if(items[mid].key<=depth)lo=mid+1;else hi=mid;}
 return lo;
}
