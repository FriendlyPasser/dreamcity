import { type City, type Point } from './core';
import { type SimState, ROAD_REACH } from './sim';
import { roadPlan, type Edit } from './edits';
import { roadPlanRule } from './challenges';
import { ROAD_LEVELS } from './roads';
import { neighbours } from './traffic';
import { isClean } from './neighborhood';

const DIRECTIONS=[[1,0],[0,1],[-1,0],[0,-1]];
export const STREET_LENGTH=12, STREET_SPACING=8;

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
 available:(x:number,y:number)=>boolean,safe:(patch:number[])=>boolean,reserved:Uint8Array,distance:(x:number,y:number)=>number,reserve:number,
 accept?:(path:readonly Point[],cost:number)=>boolean){
 const n=city.size,origins:{a:Point;dx:number;dy:number}[]=[];
 for(const i of roads)for(const [dx,dy] of DIRECTIONS)origins.push({a:{x:i%n+dx,y:((i/n)|0)+dy},dx,dy});
 if(!roads.length)for(let k=0;k<n;k++){
  origins.push({a:{x:0,y:k},dx:1,dy:0},{a:{x:n-1,y:k},dx:-1,dy:0},{a:{x:k,y:0},dx:0,dy:1},{a:{x:k,y:n-1},dx:0,dy:-1});
 }
 const candidates:{edit:Edit;score:number;path:Point[];cost:number}[]=[];
 let needed=Infinity,water=false,closed=false;
 for(const {a,dx,dy} of origins){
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
  const lengths=[3,6,STREET_LENGTH,path.length,Math.floor((sim.money-reserve)/(ROAD_LEVELS[1].cost+ROAD_LEVELS[1].upkeep))];
  for(const length of new Set(lengths)){
   if(length<3 || length>path.length)continue;
   const b={x:a.x+dx*(length-1),y:a.y+dy*(length-1)},newRoad=new Set(path.slice(0,length)),reach=new Set<number>();
   for(const i of newRoad)for(let oy=-ROAD_REACH;oy<=ROAD_REACH;oy++)for(let ox=-ROAD_REACH;ox<=ROAD_REACH;ox++){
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
   if(!usable.size)continue;
   const plan=roadPlan(city,sim.money,a,b,1);
   if(plan.blocked || plan.closed || plan.bridges || plan.steep || roadPlanRule(city,sim,plan,1))continue;
   const cost=plan.cost+reserve+Math.ceil(length*ROAD_LEVELS[1].upkeep);
   if(cost>sim.money){needed=Math.min(needed,cost);continue;}
   const value=usable.size/(1+distance((a.x+b.x)/2,(a.y+b.y)/2)/256);
   if(!candidates.length || value>candidates[candidates.length-1].score || candidates.length<(accept?8:1)){
    candidates.push({edit:{t:'road',a,b,level:1},score:value,path:plan.path,cost:plan.cost});
    candidates.sort((a,b)=>b.score-a.score);candidates.length=Math.min(candidates.length,accept?8:1);
   }
  }
 }
 return {edit:candidates.find(c=>!accept || accept(c.path,c.cost))?.edit,needed,water,closed};
}

export function repairTargets(city:City,connected:Uint8Array,comp:Int32Array):{targets:Uint8Array;power:Uint8Array;any:boolean} {
 const n=city.size,N=n*n,near=new Uint8Array(N).fill(ROAD_REACH+1),targets=new Uint8Array(N);
 const power=new Uint8Array(N),stations=new Set<number>();let outsideIncinerator=false;
 for(const b of city.buildings.values()){
  if(b.kind!=='utility' && b.kind!=='powerplant' && b.kind!=='incinerator' && b.kind!=='garbage' && !isClean(b.kind))continue;
  for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++)for(const j of neighbours(y*n+x,n)){
   if(j<0 || comp[j]<0)continue;
   if(b.kind==='garbage')stations.add(comp[j]);else power[comp[j]]=1;
   if(b.kind==='incinerator' && connected[j])outsideIncinerator=true;
  }
 }
 if(outsideIncinerator)for(const c of stations)power[c]=1;
 for(let i=0;i<N;i++){
  const b=city.cells[i]?city.at(i%n,(i/n)|0):undefined;
  if(city.zones[i] || b && b.kind!=='tree' && b.kind!=='decor')near[i]=0;
 }
 for(let i=0;i<N;i++)near[i]=Math.min(near[i],i%n?near[i-1]+1:near[i],i>=n?near[i-n]+1:near[i]);
 for(let i=N-1;i>=0;i--){
  near[i]=Math.min(near[i],i%n<n-1?near[i+1]+1:near[i],i<N-n?near[i+n]+1:near[i]);
  if(comp[i]>=0 && !connected[i] && near[i]<=ROAD_REACH)targets[comp[i]]=1;
 }
 return {targets,power,any:targets.some(Boolean)};
}

export function repairRoad(city:City,sim:SimState,roads:number[],connected:Uint8Array,comp:Int32Array,empty:(x:number,y:number)=>boolean,reserve:number,powerReserve=reserve):Edit|undefined {
 if(!roads.length || sim.money<powerReserve+ROAD_LEVELS[1].cost)return;
 const n=city.size,N=n*n,{targets,power,any}=repairTargets(city,connected,comp);
 if(!any)return;
 const dist=new Int8Array(N).fill(-1),prev=new Int32Array(N).fill(-1),queue=[...roads];
 for(const i of roads)dist[i]=0;
 for(let h=0;h<queue.length;h++){
  const i=queue[h];
  for(const j of neighbours(i,n)){
   if(j<0)continue;
   if(comp[j]>=0){
    if(!dist[i] || connected[j] || !targets[comp[j]])continue;
    const path:number[]=[];for(let k=i;dist[k]>0;k=prev[k])path.push(k);
    const first=path[path.length-1],last=path[0],cells=new Set(path);
    for(const [a,b] of [[first,last],[last,first]]){
     const start={x:a%n,y:(a/n)|0},end={x:b%n,y:(b/n)|0},plan=roadPlan(city,sim.money,start,end,1);
     if(plan.path.length!==path.length || !plan.path.every(p=>cells.has(p.y*n+p.x)))continue;
     if(!plan.ok || plan.bridges || plan.changed.length || roadPlanRule(city,sim,plan,1))continue;
     const keep=power[comp[j]]?powerReserve:reserve;
     if(plan.cost+keep+Math.ceil(path.length*ROAD_LEVELS[1].upkeep)>sim.money)continue;
     return {t:'road',a:start,b:end,level:1};
    }
   }else if(dist[i]<STREET_LENGTH && dist[j]<0 && empty(j%n,(j/n)|0)){
    dist[j]=dist[i]+1;prev[j]=i;queue.push(j);
   }
  }
 }
}

const MAX_BRIDGE=16,LANDING=4,FAR_BANK_MIN=24,BRIDGE_SPACING=16,DRY_DETOUR=14;
/** A straight road from the network across water to dry open land that nothing has claimed, shortest crossing first. */
export function bridgeRoad(city:City,sim:SimState,roads:readonly number[],empty:(x:number,y:number)=>boolean,reserve:number):Edit|undefined{
 const n=city.size;let best:Edit|undefined,score=Infinity;
 for(const i of roads)for(const [dx,dy] of DIRECTIONS){
  const x0=i%n+dx,y0=((i/n)|0)+dy;
  if(!city.inside(x0,y0) || !city.water(x0,y0) || city.road(x0,y0))continue;
  let k=0;while(k<MAX_BRIDGE && city.inside(x0+dx*k,y0+dy*k) && city.water(x0+dx*k,y0+dy*k))k++;
  if(k>=MAX_BRIDGE || k>=score)continue;
  let land=0;while(land<LANDING && empty(x0+dx*(k+land),y0+dy*(k+land)))land++;
  if(land<LANDING)continue;
  const a={x:x0,y:y0},b={x:x0+dx*(k+land-1),y:y0+dy*(k+land-1)},plan=roadPlan(city,sim.money,a,b,1);
  if(!plan.ok || !plan.bridges || plan.closed || plan.steep || roadPlanRule(city,sim,plan,1))continue;
  if(!sim.free && plan.cost+reserve+Math.ceil((k+land)*ROAD_LEVELS[1].upkeep)>sim.money)continue;
  score=k;best={t:'road',a,b,level:1};
 }
 return best;
}

/** Proactively bridge across water when an unreached far bank has at least FAR_BANK_MIN open dry tiles
 *  and cannot be reached around the water within DRY_DETOUR dry steps (skips small ponds). */
export function proactiveBridge(
 city: City, sim: SimState, roads: readonly number[],
 empty: (x: number, y: number) => boolean,
 access: Int32Array, connected: Uint8Array,
 spare: number, reserve: number,
): Edit | undefined {
 if (sim.pop < 200 || !roads.length || (!sim.free && spare < 1000)) return;
 const n = city.size;
 const existing: number[] = [];
 for (const i of roads) if (city.water(i % n, (i / n) | 0)) existing.push(i);
 const isReached = (x: number, y: number) => access[y * n + x] >= 0 && !!connected[access[y * n + x]];
 const unreached = (x: number, y: number) => empty(x, y) && !isReached(x, y);
 const farBankSeparated = (sx: number, sy: number): boolean => {
  const start = sy * n + sx;
  const q: number[] = [start], dist = new Map<number, number>([[start, 0]]);
  let unreachedCount = 1;
  for (let h = 0; h < q.length; h++) {
   const cur = q[h], d = dist.get(cur)!, cx = cur % n, cy = (cur / n) | 0;
   if (d >= DRY_DETOUR && unreachedCount >= FAR_BANK_MIN) break;
   for (const [dx, dy] of DIRECTIONS) {
    const nx = cx + dx, ny = cy + dy, ni = ny * n + nx;
    if (!city.inside(nx, ny) || !city.isOpen(nx, ny) || city.water(nx, ny) || dist.has(ni)) continue;
    if (d + 1 <= DRY_DETOUR && (city.roads[ni] ? !!connected[ni] : isReached(nx, ny))) return false;
    if (!empty(nx, ny)) continue;
    dist.set(ni, d + 1);
    q.push(ni);
    if (!isReached(nx, ny)) unreachedCount++;
   }
  }
  return unreachedCount >= FAR_BANK_MIN;
 };
 let best: Edit | undefined, score = Infinity;
 for (const i of roads) for (const [dx, dy] of DIRECTIONS) {
  const x0 = i % n + dx, y0 = ((i / n) | 0) + dy;
  if (!city.inside(x0, y0) || !city.water(x0, y0) || city.road(x0, y0)) continue;
  if (existing.some(b => Math.abs((b % n) - x0) + Math.abs(((b / n) | 0) - y0) < BRIDGE_SPACING)) continue;
  let k = 0;
  while (k < MAX_BRIDGE && city.inside(x0 + dx * k, y0 + dy * k) && city.water(x0 + dx * k, y0 + dy * k)) k++;
  if (!k || k >= MAX_BRIDGE || k >= score) continue;
  let land = 0;
  while (land < LANDING && empty(x0 + dx * (k + land), y0 + dy * (k + land))) land++;
  if (land < LANDING) continue;
  const lx = x0 + dx * k, ly = y0 + dy * k;
  if (!unreached(lx, ly) || !farBankSeparated(lx, ly)) continue;
  const a = { x: x0, y: y0 }, b = { x: x0 + dx * (k + land - 1), y: y0 + dy * (k + land - 1) };
  const plan = roadPlan(city, sim.money, a, b, 1);
  if (!plan.ok || !plan.bridges || plan.closed || plan.steep || roadPlanRule(city, sim, plan, 1)) continue;
  if (!sim.free && (plan.cost + reserve + Math.ceil((k + land) * ROAD_LEVELS[1].upkeep) > sim.money || spare < plan.cost + 1000)) continue;
  score = k; best = { t: 'road', a, b, level: 1 };
 }
 return best;
}
