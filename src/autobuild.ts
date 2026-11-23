import { City, ZONE_OF, housesPeople, yuan, specs, type Point, type Zone } from './core';
import { demandOf, GROW_MIN_DEMAND, POLLUTION_EMISSIONS, ROAD_REACH, SERVICES, utilitySupply, serviceBudget, type SimState } from './sim';
import { landReason, serviceSpot, type Edit } from './edits';
import { garbagePower } from './garbage';
import { zoneRule } from './challenges';
import { austerityBuildRefusal } from './loans';
import { neighbours, roadAccess, roadComponents } from './traffic';
import { developmentRoad, roadReservations } from './autobuildroads';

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
 const zones = ([1, 2, 3] as Zone[]).filter(z => !zoneRule(sim, z) && demandOf(sim.demand,z)>GROW_MIN_DEMAND).sort((a, b) => demandOf(sim.demand, b)-demandOf(sim.demand, a));
 if (!zones.length) return { pause: '暂时没有建设需求' };
 const moneyPause=(cost:number,why:string)=>({pause:`资金不足，需 ${yuan(cost)}（${why}）`});
 const n = city.size, connected = new Uint8Array(n*n), roads: number[] = [];
 for (let i = 0; i < n*n; i++) if (city.roads[i] && (i%n===0 || i%n===n-1 || i<n || i>=n*(n-1))) { connected[i]=1; roads.push(i); }
 for (let h=0; h<roads.length; h++) for (const j of neighbours(roads[h], n)) if (j>=0 && city.roads[j] && !connected[j]) { connected[j]=1; roads.push(j); }
 const access = roadAccess(city, ROAD_REACH),comp=roadComponents(city);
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
 const reserved=roadReservations(city,roads,empty);
 let cx=0,cy=0,count=0;
 for(let i=0;i<n*n;i++)if(city.zones[i]){cx+=i%n;cy+=(i/n)|0;count++;}
 for(const b of city.buildings.values())if(b.kind!=='tree' && b.kind!=='decor'){cx+=b.x+(b.w-1)/2;cy+=b.y+(b.d-1)/2;count++;}
 if(!count)for(const i of roads)if(city.isOpen(i%n,(i/n)|0)){cx+=i%n;cy+=(i/n)|0;count++;}
 if(!count){cx=n/2;cy=n/2;count=1;}
 cx/=count||1;cy/=count||1;
 const distance=(x:number,y:number)=>(x-cx)**2+(y-cy)**2;
 const safe=(patch:number[])=>zones.some(z=>patch.every(i=>z===3?!unsafeIndustry[i]:z===1?!unsafeHome[i]:true));
 const wastePower=[...city.buildings.values()].some(b=>b.kind==='incinerator');
 const supply=utilitySupply(city,serviceBudget(sim,'utility'));
 const plantCapacity=supply.capacity,wasteBudget=serviceBudget(sim,'garbage');
 if(wastePower)supply.capacity+=garbagePower(city,wasteBudget,sim.sorting,access,comp);
 const needsUtility=supply.capacity<=supply.demand;
 const reserve=SERVICES.utility.upkeep+(needsUtility?SERVICES.utility.cost:0);
 const growth=new Set<number>(),zonedLots:number[]=[];
 for(let i=0;i<n*n;i++){
  const x=i%n,y=(i/n)|0,z=city.zones[i] as Zone;
  const root=access[i];if(root>=0 && connected[root])continue;
  if(z && demandOf(sim.demand,z)>GROW_MIN_DEMAND && !city.cells[i] && !city.roads[i] && !landReason(city,{x,y})){
   zonedLots.push(i);if(root>=0)growth.add(comp[root]);
  }
  if(root<0)continue;
  if(x+1>=n || y+1>=n)continue;
  const patch=[i,i+1,i+n,i+n+1];
  if(safe(patch) && patch.every(j=>empty(j%n,(j/n)|0) && !reserved[j] && access[j]>=0 && comp[access[j]]===comp[root]))growth.add(comp[root]);
 }
 const powerByNetwork=new Map<string,number>();
 const repairReserve=(a:Point,b:Point,joined:ReadonlySet<number>,component:number)=>{
  const connectsLots=[...joined].some(c=>growth.has(c)) || zonedLots.some(i=>{
   const x=i%n,y=(i/n)|0;
   return Math.max(Math.min(a.x,b.x)-x,0,x-Math.max(a.x,b.x))+Math.max(Math.min(a.y,b.y)-y,0,y-Math.max(a.y,b.y))<=ROAD_REACH;
  });
  if(!connectsLots && !(wastePower && needsUtility))return;
  let capacity=supply.capacity;
  if(wastePower && needsUtility && joined.size){
   const merged=new Set(joined);if(component>=0)merged.add(component);
   const key=[...merged].sort((a,b)=>a-b).join(',');
   let power=powerByNetwork.get(key);
   if(power===undefined){const root=merged.values().next().value!;power=garbagePower(city,wasteBudget,sim.sorting,access,comp,c=>merged.has(c)?root:c);powerByNetwork.set(key,power);}
   capacity=plantCapacity+power;
  }
  const needsPlant=capacity<=supply.demand;
  if(!connectsLots && needsPlant)return;
  return SERVICES.utility.upkeep+(needsPlant?SERVICES.utility.cost:0);
 };
 if(growth.size || zonedLots.length || wastePower && needsUtility){
  const repair=developmentRoad(city,sim,roads,empty,available,safe,reserved,distance,reserve,comp,repairReserve);
  if(repair.edit)return {edit:repair.edit};
 }
 if(sim.money<reserve)return moneyPause(reserve,needsUtility?'水电站及维护':'水电维护');
 if(needsUtility && serviceBudget(sim,'utility')<=0)return {pause:'水电经费为零，请先恢复水电经费'};
 const freshStreet=!!city.land && !city.zones.some(z=>z!==0) && roads.every(i=>((i/n)|0)===n/2 || ((i/n)|0)===n/2-1);
 if(needsUtility && roads.length && !freshStreet){
  let best=-1,score=Infinity;const {w,d}=specs.utility;
  for(let i=0;i<n*n;i++){
   const x=i%n,y=(i/n)|0;
   if(!Array.from({length:w*d},(_,j)=>({x:x+j%w,y:y+((j/w)|0)})).every(p=>available(p.x,p.y) && !reserved[p.y*n+p.x]))continue;
   const s=serviceSpot(city,sim,'utility',{x,y});if(!s.ok || landReason(city,{x,y},w,d))continue;
   const value=distance(x,y);if(value<score){score=value;best=i;}
  }
  if(best>=0)return {edit:{t:'service',kind:'utility',p:{x:best%n,y:(best/n)|0}}};
 }
 for(const z of freshStreet || !roads.length?[]:zones){
  let best=-1,score=Infinity;
  const unsafe=z===3?unsafeIndustry:z===1?unsafeHome:null;
  for (let i=0; i<n*n; i++) {
   const x=i%n,y=(i/n)|0;
   if (!available(x,y) || !available(x+1,y) || !available(x,y+1) || !available(x+1,y+1)) continue;
   if(reserved[i] || reserved[i+1] || reserved[i+n] || reserved[i+n+1])continue;
   if(unsafe && (unsafe[i] || unsafe[i+1] || unsafe[i+n] || unsafe[i+n+1]))continue;
   const d=distance(x+.5,y+.5);if(d<score){score=d;best=i;}
  }
  if(best>=0 && !needsUtility){const x=best%n,y=(best/n)|0;return {edit:{t:'zone',z,a:{x,y},b:{x:x+1,y:y+1}}};}
 }
 const next=developmentRoad(city,sim,roads,empty,available,safe,reserved,distance,reserve,comp);
 if(next.edit)return {edit:next.edit};
 if(Number.isFinite(next.needed))return moneyPause(next.needed,'道路及后续水电维护');
 if(next.closed && next.water)return {pause:'空地受水面/未开放地块阻挡，请在「扩张」购地'};
 if(next.closed)return {pause:'附近地块未开放，请在「扩张」购地'};
 if(next.water)return {pause:'附近空地被水面阻挡，请在「扩张」选干地'};
 return {pause:'没有合适空地：已有布局或污染间距阻挡'};
}
