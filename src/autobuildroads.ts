import { type City, type Point } from './core';
import { type SimState, ROAD_REACH } from './sim';
import { roadPlan, type Edit } from './edits';
import { roadPlanRule } from './challenges';
import { ROAD_LEVELS } from './roads';
import { neighbours } from './traffic';

const DIRECTIONS=[[1,0],[0,1],[-1,0],[0,-1]];
const STREET_LENGTH=12, STREET_SPACING=8;

export function roadReservations(city:City, roads:number[], empty:(x:number,y:number)=>boolean){
 const n=city.size,out=new Uint8Array(n*n);
 // Leave one-tile cross streets and dead-end continuations unzoned.
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(x%STREET_SPACING===0 || y%STREET_SPACING===0)out[y*n+x]=1;
 for(const i of roads){const x=i%n,y=(i/n)|0;
  for(const [dx,dy] of DIRECTIONS)if(city.road(x-dx,y-dy) && !city.road(x+dy,y-dx) && !city.road(x-dy,y+dx)){
   for(let k=1;k<=STREET_LENGTH && empty(x+dx*k,y+dy*k);k++)out[(y+dy*k)*n+x+dx*k]=1;
  }
 }
 return out;
}

export function developmentRoad(city:City,sim:SimState,roads:number[],empty:(x:number,y:number)=>boolean,
 available:(x:number,y:number)=>boolean,safe:(patch:number[])=>boolean,reserved:Uint8Array,distance:(x:number,y:number)=>number,reserve:number,comp:Int32Array,
 repairReserve?:(a:Point,b:Point,joined:ReadonlySet<number>,component:number)=>number|undefined){
 const n=city.size,origins:{a:Point;dx:number;dy:number}[]=[],groups:number[][]=[];
 for(let i=0;i<comp.length;i++)if(comp[i]>=0)(groups[comp[i]]??=[]).push(i);
 for(const i of roads)for(const [dx,dy] of DIRECTIONS)origins.push({a:{x:i%n+dx,y:((i/n)|0)+dy},dx,dy});
 if(!roads.length)for(let k=0;k<n;k++){
  origins.push({a:{x:0,y:k},dx:1,dy:0},{a:{x:n-1,y:k},dx:-1,dy:0},{a:{x:k,y:0},dx:0,dy:1},{a:{x:k,y:n-1},dx:0,dy:-1});
 }
 let best:Edit|undefined,score=0,needed=Infinity,water=false,closed=false;
 for(const {a,dx,dy} of origins){
  const component=city.inside(a.x-dx,a.y-dy)?comp[(a.y-dy)*n+a.x-dx]:-1;
  const path:number[]=[];
  for(let k=0;k<STREET_LENGTH;k++){
   const x=a.x+dx*k,y=a.y+dy*k;
   if(!empty(x,y)){
    if(city.inside(x,y)){water ||= city.water(x,y);closed ||= !city.isOpen(x,y);}
    break;
   }
   if(k>=2 && [1,2].some(d=>city.road(x+dy*d,y-dx*d)||city.road(x-dy*d,y+dx*d)))break;
   path.push(y*n+x);
  }
  if(!path.length)continue;
  const lengths=repairReserve?Array.from({length:path.length},(_,i)=>i+1):[1,2,3,6,STREET_LENGTH,path.length,Math.floor((sim.money-reserve)/(ROAD_LEVELS[1].cost+ROAD_LEVELS[1].upkeep))];
  for(const length of new Set(lengths)){
   if(length<1 || length>path.length)continue;
   const b={x:a.x+dx*(length-1),y:a.y+dy*(length-1)},newRoad=new Set(path.slice(0,length)),reach=new Set<number>();
   const joined=new Set<number>();
   for(const i of newRoad)for(const j of neighbours(i,n))if(j>=0 && comp[j]>=0 && comp[j]!==component)joined.add(comp[j]);
   if(!repairReserve && length<3 && !joined.size)continue;
   const nextReserve=repairReserve?repairReserve(a,b,joined,component):reserve;
   if(nextReserve===undefined)continue;
   const queue=repairReserve?[]:[...newRoad,...[...joined].flatMap(c=>groups[c])];
   if(!repairReserve)for(const i of queue)for(let oy=-ROAD_REACH;oy<=ROAD_REACH;oy++)for(let ox=-ROAD_REACH;ox<=ROAD_REACH;ox++){
    const x=i%n+ox,y=((i/n)|0)+oy;
    if(Math.abs(ox)+Math.abs(oy)<=ROAD_REACH && empty(x,y) && !newRoad.has(y*n+x))reach.add(y*n+x);
   }
   const usable=new Set<number>();
   for(const i of reach){
    const x=i%n,y=(i/n)|0;if(x+1>=n || y+1>=n)continue;
    const patch=[i,i+1,i+n,i+n+1];
    if(safe(patch) && patch.every(j=>!reserved[j] && !newRoad.has(j) && empty(j%n,(j/n)|0) && (reach.has(j)||available(j%n,(j/n)|0))))
     for(const j of patch)if(!available(j%n,(j/n)|0))usable.add(j);
   }
   if(!repairReserve && !usable.size)continue;
   const plan=roadPlan(city,sim.money,a,b,1);
   if(plan.blocked || plan.closed || plan.bridges || roadPlanRule(city,sim,plan,1))continue;
   const cost=plan.cost+nextReserve+Math.ceil(length*ROAD_LEVELS[1].upkeep);
   if(cost>sim.money){needed=Math.min(needed,cost);continue;}
   const joinedSize=[...joined].reduce((sum,c)=>sum+groups[c].length,0);
   const value=Math.max(1,usable.size+joinedSize)/(1+distance((a.x+b.x)/2,(a.y+b.y)/2)/256)/(repairReserve?length:1);
   if(value>score){score=value;best={t:'road',a,b,level:1};}
  }
 }
 return {edit:best,needed,water,closed};
}
