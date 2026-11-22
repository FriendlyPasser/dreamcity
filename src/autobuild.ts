import { City, ZONE_OF, housesPeople, type Zone } from './core';
import { demandOf, POLLUTION_EMISSIONS, type SimState } from './sim';
import { landReason, roadPlan, type Edit } from './edits';
import { roadPlanRule, zoneRule } from './challenges';
import { austerityBuildRefusal } from './loans';
import { neighbours, roadAccess } from './traffic';

function buffer(n:number) {
 const stride=n+1, grid=new Int32Array(stride*stride);
 return {
  add(x:number,y:number,w:number,d:number,r:number){
   const x0=Math.max(0,x-r),y0=Math.max(0,y-r),x1=Math.min(n,x+w+r),y1=Math.min(n,y+d+r);
   grid[y0*stride+x0]++;grid[y0*stride+x1]--;grid[y1*stride+x0]--;grid[y1*stride+x1]++;
  },
  finish(){const out=new Uint8Array(n*n);for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const i=y*stride+x;grid[i]+=(x?grid[i-1]:0)+(y?grid[i-stride]:0)-(x&&y?grid[i-stride-1]:0);out[y*n+x]=grid[i]>0?1:0;
  }return out;}
 };
}

export function autoStep(city: City, sim: SimState): { edit: Edit } | { pause: string } {
 const refusal = austerityBuildRefusal(sim);
 if (refusal) return { pause: refusal };
 const zones = ([1, 2, 3] as Zone[]).filter(z => !zoneRule(sim, z) && demandOf(sim.demand,z)>.1).sort((a, b) => demandOf(sim.demand, b)-demandOf(sim.demand, a));
 if (!zones.length) return { pause: '暂时没有建设需求' };
 if (sim.money < 100) return { pause: '资金不足，保留周转金' };
 const n = city.size, connected = new Uint8Array(n*n), roads: number[] = [];
 for (let i = 0; i < n*n; i++) if (city.roads[i] && (i%n===0 || i%n===n-1 || i<n || i>=n*(n-1))) { connected[i]=1; roads.push(i); }
 for (let h=0; h<roads.length; h++) for (const j of neighbours(roads[h], n)) if (j>=0 && city.roads[j] && !connected[j]) { connected[j]=1; roads.push(j); }
 const access = roadAccess(city, 3);
 const homes=buffer(n),polluters=buffer(n),radius=POLLUTION_EMISSIONS.factory!.radius;
 for(let i=0;i<n*n;i++){
  const z=city.zones[i] as Zone,x=i%n,y=(i/n)|0;
  if(housesPeople(z))homes.add(x,y,1,1,radius);
  if(z===3 || z===7)polluters.add(x,y,1,1,POLLUTION_EMISSIONS[z===3?'factory':'lab']!.radius);
 }
 for(const b of city.buildings.values()){
  if(housesPeople(ZONE_OF[b.kind]))homes.add(b.x,b.y,b.w,b.d,radius);
  const p=POLLUTION_EMISSIONS[b.kind];if(p)polluters.add(b.x,b.y,b.w,b.d,p.radius);
 }
 const unsafeIndustry=homes.finish(),unsafeHome=polluters.finish();
 const empty = (x:number,y:number) => city.inside(x,y) && !landReason(city,{x,y}) && !city.roads[y*n+x] && !city.zones[y*n+x] && !city.at(x,y);
 const available = (x:number,y:number) => empty(x,y) && access[y*n+x]>=0 && !!connected[access[y*n+x]];
 let cx=0,cy=0,count=0;
 for(let i=0;i<n*n;i++)if(city.zones[i]){cx+=i%n;cy+=(i/n)|0;count++;}
 for(const b of city.buildings.values())if(b.kind!=='tree' && b.kind!=='decor'){cx+=b.x+(b.w-1)/2;cy+=b.y+(b.d-1)/2;count++;}
 if(!count)for(const i of roads){cx+=i%n;cy+=(i/n)|0;count++;}
 cx/=count||1;cy/=count||1;
 const distance=(x:number,y:number)=>(x-cx)**2+(y-cy)**2;
 for(const z of zones){
  let best=-1,score=Infinity;
  const unsafe=z===3?unsafeIndustry:z===1?unsafeHome:null;
  for (let i=0; i<n*n; i++) {
   const x=i%n,y=(i/n)|0;
   if (!available(x,y) || !available(x+1,y) || !available(x,y+1) || !available(x+1,y+1)) continue;
   if(unsafe && (unsafe[i] || unsafe[i+1] || unsafe[i+n] || unsafe[i+n+1]))continue;
   const d=distance(x+.5,y+.5);if(d<score){score=d;best=i;}
  }
  if(best>=0){const x=best%n,y=(best/n)|0;return {edit:{t:'zone',z,a:{x,y},b:{x:x+1,y:y+1}}};}
 }
 roads.sort((a,b)=>distance(a%n,(a/n)|0)-distance(b%n,(b/n)|0) || a-b);
 let poor=false;
 for (const i of roads) for (const [dx,dy] of [[1,0],[0,1],[-1,0],[0,-1]]) {
  const x=i%n,y=(i/n)|0, a={x:x+dx,y:y+dy};
  let length=0;
  while (length<4 && empty(x+dx*(length+1),y+dy*(length+1))) length++;
  if (!length) continue;
  const b={x:x+dx*length,y:y+dy*length}, plan=roadPlan(city,sim.money,a,b,1);
  if (plan.blocked || plan.closed || plan.bridges || roadPlanRule(city,sim,plan,1)) continue;
  if (plan.cost+100>sim.money) { poor=true; continue; }
  return {edit:{t:'road',a,b,level:1}};
 }
 return {pause:poor?'资金不足，无法延伸道路':'没有合适的空地'};
}
