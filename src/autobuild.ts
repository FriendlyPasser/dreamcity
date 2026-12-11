import { zh } from './i18n';
import { City, ZONE_OF, housesPeople, roadConnected, uses, yuan, specs, type Zone } from './core';
import { analyze, demandOf, lotBlock, GROW_MIN_DEMAND, POLLUTION_EMISSIONS, ROAD_REACH, SERVICES, utilitySupply, serviceBudget, soldOutShopSites, type AnalysisView, type SimState } from './sim';
import { landReason, serviceSpot, type Edit } from './edits';
import { garbagePower } from './garbage';
import { expandRule, zoneRule } from './challenges';
import { austerityBuildRefusal } from './loans';
import { neighbours, roadAccess, roadComponents } from './traffic';
import { motorRoad } from './roads';
import { bridgeRoad, developmentRoad, proactiveBridge, repairRoad, roadReservations } from './autobuildroads';
import { CHORES, CLEAN, borrowFor, facilities, fillSevereFireGap, first, hasCoverageGap, isPowerHold, liveSurplus, localShopSites, powerSource, recordSkip, relieveVacancy, shouldHealCoverage, spare, type AutoCtx } from './autobuildneeds';
import { BASE_ZONE, REDEV_WAIT_LOTS, austerityTrim, clearForCorridor, clearForRedevelop, clearForRepair, clearForUtility, clearPolluter, type RemodelCtx } from './autobuildremodel';
import { transitStep } from './autobuildtransit';
import { canExpand, expandLeft, expandPrice } from './terrain';
import { canUse } from './progress';
import { BLOCK } from './core';

export const AUTO_BUILD_STRATEGIES = ['standard', 'green', 'low-medium'] as const;
export type AutoBuildStrategy = typeof AUTO_BUILD_STRATEGIES[number];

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

type AutoPause = { pause: '资金不足' | '缺水电' | '暂时没有建设需求' | '挑战规则不允许' | '紧缩暂停建设' | '地块已用完，需要扩张地图' | '地块已用完' | '水面阻挡' | '建设受阻' | '等待生长'; detail: string };
const pause=(reason:AutoPause['pause'],detail:string):AutoPause=>({pause:reason,detail});

function developmentLand(city:City){
 const n=city.size,connected=new Uint8Array(n*n),roads:number[]=[];
 for(let i=0;i<n*n;i++)if(city.roads[i] && (i%n===0 || i%n===n-1 || i<n || i>=n*(n-1))){connected[i]=1;roads.push(i);}
 for(let h=0;h<roads.length;h++)for(const j of neighbours(roads[h],n))if(j>=0 && city.roads[j] && !connected[j] && roadConnected(city,roads[h],j)){connected[j]=1;roads.push(j);}
 const access=roadAccess(city,ROAD_REACH);
 const empty=(x:number,y:number)=>{
  if(!city.inside(x,y) || landReason(city,{x,y}) || city.roads[y*n+x] || city.zones[y*n+x])return false;
  const b=city.at(x,y);return !b || !!b.wild;
 };
 const available=(x:number,y:number)=>empty(x,y) && access[y*n+x]>=0 && !!connected[access[y*n+x]];
 return {connected,roads,access,empty,available,reserved:roadReservations(city,roads,empty)};
}

function utilitySite(city:City,sim:SimState,land:ReturnType<typeof developmentLand>,distance:(x:number,y:number)=>number,network?: (i:number)=>boolean){
 const n=city.size,{available,reserved,access,connected}=land,{w,d}=specs.utility;
 let best=-1,score=Infinity;
 for(let i=0;i<n*n;i++){
  if(access[i]<0 || !connected[access[i]] || reserved[i] || (network && !network(i)))continue;
  const x=i%n,y=(i/n)|0;let free=true;
  for(let oy=0;oy<d && free;oy++)for(let ox=0;ox<w;ox++)if(!available(x+ox,y+oy) || reserved[(y+oy)*n+x+ox]){free=false;break;}
  if(!free || !serviceSpot(city,sim,'utility',{x,y}).ok || landReason(city,{x,y},w,d))continue;
  const value=distance(x,y);if(value<score){score=value;best=i;}
 }
 return best;
}

function pocketPark(city:City,sim:SimState,land:ReturnType<typeof developmentLand>,unsafe:Uint8Array,reserve:number,distance:(x:number,y:number)=>number):Edit|undefined{
 const park=SERVICES.park;
 if(!sim.free && (sim.money<reserve+park.cost+park.upkeep || serviceBudget(sim,'park')<=0))return;
 const n=city.size,{w,d}=specs.park,nearHomes=buffer(n),nearParks=buffer(n),{available,reserved}=land;
 const reach=Math.floor(park.radius/2);
 for(let i=0;i<n*n;i++)if(housesPeople(city.zones[i] as Zone))nearHomes.add(i%n,(i/n)|0,1,1,reach);
 for(const b of city.buildings.values()){
  if(housesPeople(ZONE_OF[b.kind]))nearHomes.add(b.x,b.y,b.w,b.d,reach);
  if(b.kind==='park'||b.kind==='citypark')nearParks.add(b.x,b.y,b.w,b.d,reach);
 }
 const homes=nearHomes.finish(),covered=nearParks.finish();
 let best:Edit|undefined,score=Infinity;
 for(let y=0;y<=n-d;y++)for(let x=0;x<=n-w;x++){
  const i=y*n+x,dist=distance(x+(w-1)/2,y+(d-1)/2);
  if(dist>=score || !homes[i] || covered[i])continue;
  let free=true;
  for(let dy=0;dy<d && free;dy++)for(let dx=0;dx<w;dx++){
   const j=i+dy*n+dx;
   if(unsafe[j]||covered[j]||reserved[j]||!available(x+dx,y+dy)){free=false;break;}
  }
  if(!free || !serviceSpot(city,sim,'park',{x,y}).ok)continue;
  score=dist;best={t:'service',kind:'park',p:{x,y}};
 }
 return best;
}

function residentialDensity(city:City,i:number):Zone{
 const x=i%city.size,y=(i/city.size)|0;
 const home=(x:number,y:number)=>city.inside(x,y)&&housesPeople(city.zones[y*city.size+x] as Zone);
 const sides=[home(x-1,y)||home(x-1,y+1),home(x+2,y)||home(x+2,y+1),
  home(x,y-1)||home(x+1,y-1),home(x,y+2)||home(x+1,y+2)];
 return sides.filter(Boolean).length>=2?1:4;
}

// Every kind of zone auto build lays; homes and shops pick their density per lot (zoneFor).
const ZONES:readonly Zone[]=[1,2,3,7,8,9];
// Residential land value sits around .29-.40 in auto-built towns (docs/autobuild/README.md).
const HIGH_VALUE=.34,LOW_VALUE=.297,MIXED_DENSITY_POP=400,WAIT_LOTS=24,ZONE_BUFFER=24,SURPLUS_LOTS=4*ZONE_BUFFER,SURPLUS_MARGIN=.1;
// Zoned lots that would grow today, per base zone. Every one rolls for a building each day, so these are what keeps a city
// growing while no new lot can be found.
function waitingLots(city:City,sim:SimState,a:AnalysisView){
 const out=new Array<number>(10).fill(0),n=city.size;
 for(let i=0;i<n*n;i++){const z=city.zones[i] as Zone;if(z && !city.cells[i] && !city.roads[i] && !lotBlock(city,a,sim,i))out[BASE_ZONE[z]]++;}
 return out;
}
function zoneFor(city:City,sim:SimState,a:AnalysisView,z:Zone,i:number,strategy:AutoBuildStrategy,holdHomes=false):Zone{
 if(z===1 && strategy==='low-medium')return zoneRule(sim,4)?1:residentialDensity(city,i);
 if(z===1 && sim.pop<MIXED_DENSITY_POP)return 1;
 if(z===1){const v=a.landValue[i];return v>HIGH_VALUE && canUse(sim,'tower') && !zoneRule(sim,5)?5:v<LOW_VALUE && !zoneRule(sim,4)?4:1;}
 if(z===2 && !holdHomes && demandOf(sim.demand,1)>GROW_MIN_DEMAND && residentialDensity(city,i)===1 && !zoneRule(sim,6))return 6;
 return z;
}
// The block to buy next: beside the open land, most dry land, nearest the town.
function expansion(city:City,sim:SimState,spare:number,distance:(x:number,y:number)=>number):Edit|undefined{
 if(expandRule(sim) || expandLeft(city,sim.milestone)<=0 || spare<expandPrice(city))return;
 const B=city.blocks;let best=-1,score=-Infinity;
 for(let k=0;k<B*B;k++){
  if(!canExpand(city,k))continue;
  const x0=(k%B)*BLOCK,y0=((k/B)|0)*BLOCK;let dry=0;
  for(let y=y0;y<y0+BLOCK;y+=2)for(let x=x0;x<x0+BLOCK;x+=2)if(!city.water(x,y))dry++;
  const value=dry/(1+Math.sqrt(distance(x0+BLOCK/2,y0+BLOCK/2)));
  if(dry && value>score){score=value;best=k;}
 }
 return best>=0?{t:'expand',block:best}:undefined;
}

export const ROOMY_HOMES=.7, STALL_MONTHS=12, HOLD_MIN_CASH=2000;
/** Mood rose by less than a point over the last STALL_MONTHS month ends. */
export function moodStalled(sim:Pick<SimState,'history'>):boolean{
 const h=sim.history;
 return h.length>=STALL_MONTHS && h[h.length-1].happiness-h[h.length-STALL_MONTHS].happiness<.01;
}
/** Residents over the homes' full capacity. */
export function homeOccupancy(city:City):number{
 let cap=0,res=0;
 for(const b of city.buildings.values()){const r=uses(b).r;if(!r)continue;cap+=r;res+=r*(b.occ??1);}
 return cap?res/cap:1;
}
const HAUL_FREE=6,HAUL_WEIGHT=4,FAR=1e4;
// Grid steps from each tile to the nearest tile zoned (or built) as a matching zone; FAR when there is none.
function nearField(city:City,match:(z:Zone)=>boolean){
 const n=city.size,dist=new Int32Array(n*n).fill(FAR),queue:number[]=[];
 for(let i=0;i<n*n;i++)if(match(city.zones[i] as Zone)){dist[i]=0;queue.push(i);}
 for(const b of city.buildings.values())if(match(ZONE_OF[b.kind]))for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++){const i=y*n+x;if(dist[i]){dist[i]=0;queue.push(i);}}
 for(let h=0;h<queue.length;h++){const i=queue[h];for(const j of neighbours(i,n))if(j>=0 && dist[j]>dist[i]+1){dist[j]=dist[i]+1;queue.push(j);}}
 return dist;
}
export function autoStep(city: City, sim: SimState, strategy:AutoBuildStrategy='standard', analysis?:AnalysisView): { edit: Edit } | AutoPause {
 const chore=first(CHORES,city,sim);
 if(chore)return {edit:chore};
 const a = analysis ?? analyze(city, sim);
 const trim = austerityTrim(city, sim, a);
 if (trim) return { edit: trim };
 const refusal = austerityBuildRefusal(sim);
 if (refusal) return pause('紧缩暂停建设',refusal);
 const demanded = ZONES.filter(z => demandOf(sim.demand,z)>GROW_MIN_DEMAND).sort((a, b) => demandOf(sim.demand, b)-demandOf(sim.demand, a));
 let waitingMemo:number[]|undefined;
 const waiting=()=>waitingMemo??=waitingLots(city,sim,a);
 const allowed = demanded.filter(z => !zoneRule(sim,z));
 const zones = allowed;
 const zoneOrder = allowed.length > 1
  ? [...allowed].sort((x, y) => Number(waiting()[BASE_ZONE[x]] >= ZONE_BUFFER) - Number(waiting()[BASE_ZONE[y]] >= ZONE_BUFFER))
  : allowed;
 const growing=()=>pause('等待生长',zh`已划好的空地有 ${allowed.reduce((sum:number,z)=>sum+waiting()[z],0)} 格可以生长，等它们住满再划新区。`);
 const noDemand=()=>demanded.length?pause('挑战规则不允许',zoneRule(sim,demanded[0])):pause('暂时没有建设需求',zh('住宅、商业和工业需求均未达到建设门槛，需求回升后会自动重试。'));
 const moneyPause=(cost:number,why:string)=>pause('资金不足',zh`资金不足，需 ${yuan(cost)}（${why}）。`);
 const n=city.size,land=developmentLand(city),{connected,roads,access,empty,available,reserved}=land,comp=roadComponents(city);
 const homes=buffer(n),wasteHomes=buffer(n),polluters=buffer(n),radius=POLLUTION_EMISSIONS.factory!.radius,wasteRadius=POLLUTION_EMISSIONS.landfill!.radius;
 for(let i=0;i<n*n;i++){
  const z=city.zones[i] as Zone,x=i%n,y=(i/n)|0;
  if(housesPeople(z)){homes.add(x,y,1,1,radius);wasteHomes.add(x,y,1,1,wasteRadius);}
  if(z===3 || z===7)polluters.add(x,y,1,1,POLLUTION_EMISSIONS[z===3?'factory':'lab']!.radius);
 }
 for(const b of city.buildings.values()){
  if(housesPeople(ZONE_OF[b.kind])){homes.add(b.x,b.y,b.w,b.d,radius);wasteHomes.add(b.x,b.y,b.w,b.d,wasteRadius);}
  const p=POLLUTION_EMISSIONS[b.kind];if(p)polluters.add(b.x,b.y,b.w,b.d,p.radius);
 }
 const unsafeIndustry=homes.finish(),unsafeWaste=wasteHomes.finish(),unsafeHome=polluters.finish();
 let cx=0,cy=0,count=0;
 for(let i=0;i<n*n;i++)if(city.zones[i]){cx+=i%n;cy+=(i/n)|0;count++;}
 for(const b of city.buildings.values())if(b.kind!=='tree' && b.kind!=='decor'){cx+=b.x+(b.w-1)/2;cy+=b.y+(b.d-1)/2;count++;}
 if(!count)for(const i of roads)if(city.isOpen(i%n,(i/n)|0)){cx+=i%n;cy+=(i/n)|0;count++;}
 if(!count){cx=n/2;cy=n/2;count=1;}
 cx/=count||1;cy/=count||1;
 const distance=(x:number,y:number)=>(x-cx)**2+(y-cy)**2;
 // Workshops sit near farms and forests, and new farms and forests near workshops, so the fleets reach them (#369).
 const rawField=nearField(city,z=>z===8 || z===9),workField=nearField(city,z=>z===3);
 const haulCost=(z:Zone,i:number)=>{const far=z===3?rawField[i]:z===8 || z===9?workField[i]:0;return far>=HAUL_FREE?HAUL_WEIGHT*(far-HAUL_FREE)**2:0;};
 const unsafeFor=(z:Zone)=>z===3 || z===7?unsafeIndustry:housesPeople(z)?unsafeHome:null;
 const safe=(patch:number[])=>needsUtility || zones.some(z=>patch.every(i=>!unsafeFor(z)?.[i]));
 const freshStreet=!!city.land && !sim.challenge && !city.zones.some(z=>z!==0) && roads.every(i=>((i/n)|0)===n/2 || ((i/n)|0)===n/2-1);
 const holdLots=sim.money>10000 && sim.pop>=400 && shouldHealCoverage({sim}) && hasCoverageGap({city,sim,a,n,distance});
 // While mood is low and homes stand far emptier than they could be, more home lots
 // only spread the same residents thinner across the stations. Jobs and shops still zone. A year of flat mood lets homes zone
 // again: the hold is not paying off, and a town that cannot afford stations needs the rent (plain-2 froze at 2,100 people).
 // A town short of cash needs the rent too (bay-2 slid into austerity in year 2 while its homes were held).
 const holdHomes=sim.money>=HOLD_MIN_CASH && shouldHealCoverage({sim}) && sim.pop>=400 && homeOccupancy(city)<ROOMY_HOMES && !moodStalled(sim);
 const canZone=roads.length>0 && !holdLots && !freshStreet;
 let localShops:ReturnType<typeof localShopSites>|undefined;
 const shopCustomers=(z:Zone,i:number)=>{
  if(z!==2 || !(a.shopping.missing.size || a.shopping.shortHomes.size))return 0;
  const nearby=localShops??=localShopSites(city,a,access);
  return nearby(i);
 };
 const localOnly = !zoneOrder.includes(2);
 const localSites = localOnly && canZone && a.shopping.shortHomes.size && !zoneRule(sim,2) ? soldOutShopSites(city,a) : null;
 const prioritizeShops = (!localOnly || !!localSites?.size) && !!a.shopping.shortHomes.size && !city.zones.some((z,i) =>
  (z===2 || z===6) && !city.cells[i] && !city.roads[i] && !lotBlock(city,a,sim,i)
   && (localOnly ? localSites!.has(i) : shopCustomers(2,i)>0));
 const zoneSite=(powered:boolean,local=false)=>{
  const priority = prioritizeShops && !localOnly;
  const order = local ? [2 as const] : priority ? [2 as const,...zoneOrder] : zoneOrder;
  for(const [rank,z] of order.entries()){
   if(holdHomes && housesPeople(z)){recordSkip(city,`zone:${z}`,{kind:'condition',code:'roomyHomes',have:Math.round(homeOccupancy(city)*100),need:ROOMY_HOMES*100});continue;}
   let best=-1,score=Infinity,customers=0;
   const unsafe=unsafeFor(z);
   for(let i=0;i<n*n;i++){
    const x=i%n,y=(i/n)|0;
    if(!available(x,y) || !available(x+1,y) || !available(x,y+1) || !available(x+1,y+1))continue;
    const patch=[i,i+1,i+n,i+n+1];
    if(patch.some(k=>reserved[k] || unsafe?.[k] || powered && a.coverage.utility[k]<=0))continue;
    const d=distance(x+.5,y+.5)+haulCost(z,i),want=local ? localSites!.get(i) ?? 0 : shopCustomers(z,i);
    if(want>customers || want===customers && d<score){customers=want;score=d;best=i;}
   }
   if(best>=0 && (!(local || priority && rank===0) || customers>0))return {z,best};
  }
  return null;
 };
 let poweredSite:ReturnType<typeof zoneSite>|undefined;
 const wastePower=[...city.buildings.values()].some(b=>b.kind==='incinerator');
 const supply=utilitySupply(city,serviceBudget(sim,'utility'));
 const wasteBudget=serviceBudget(sim,'garbage');
 if(wastePower){
  const promenades=city.roads.includes(4);
  supply.capacity+=garbagePower(city,wasteBudget,sim.sorting,promenades?roadAccess(city,ROAD_REACH,motorRoad):access,promenades?roadComponents(city,motorRoad):comp);
 }
 const shortage=new Set<number>();
 for(let i=0;i<n*n;i++){
  if(!city.zones[i] || !connected[access[i]])continue;
  const c=a.utilityComponent[i],u=a.utilityNetworks.get(c);
  if(!u || u.capacity<=u.demand)shortage.add(c);
 }
 if(!shortage.size && supply.capacity>supply.demand && canZone && zones.length && roads.some(i=>a.coverage.utility[i]<=0)){
  poweredSite=zoneSite(true);
  const candidate=poweredSite?null:zoneSite(false);
  if(candidate){
   const i=candidate.best;
   for(const k of [i,i+1,i+n,i+n+1])if(a.coverage.utility[k]<=0)shortage.add(a.utilityComponent[k]);
  }
 }
 const utilitySiteFilter=shortage.size ? (i:number)=>shortage.has(comp[access[i]]) : undefined;
 const needsUtility=!!shortage.size || supply.capacity<=supply.demand && (supply.demand>0 || city.zones.some(Boolean) || zones.length>0);
 const reserve=SERVICES.utility.upkeep+(needsUtility?SERVICES.utility.cost:0);
 const ctx:AutoCtx={city,sim,a,n,reserve,needsUtility,utility:supply,reserved,roads,access,connected,unsafeIndustry,unsafeWaste,distance,utilitySiteFilter};
 const remodelCtx:RemodelCtx={...ctx,zones,empty,available,unsafeIndustry,unsafeHome,unsafeFor,waiting,comp};
 const planTransit=()=>roads.length && !isPowerHold(ctx) ? transitStep(city,sim,a,spare(ctx),liveSurplus(ctx)) : undefined;
 const localSite = localSites && prioritizeShops && !needsUtility ? zoneSite(true,true) : null;
 if(!zones.length && !needsUtility){
  const edit=(roads.length?facilities(ctx)??relieveVacancy(ctx):undefined) ?? clearPolluter(remodelCtx,false) ?? planTransit() ?? fillSevereFireGap(ctx);
  if(edit)return {edit};
  if(!localSite)return noDemand();
 }
 const repair=repairRoad(city,sim,roads,connected,comp,empty,reserve,SERVICES.utility.upkeep) ?? clearForRepair(remodelCtx,SERVICES.utility.upkeep);
 if(repair)return {edit:repair};
 if(needsUtility && serviceBudget(sim,'utility')<1)return {edit:{t:'budget',kind:'utility',budget:1}};
 if(needsUtility && roads.length){
  const best=utilitySite(city,sim,land,distance,utilitySiteFilter);
  if(best>=0)return {edit:{t:'service',kind:'utility',p:{x:best%n,y:(best/n)|0}}};
  const plant=sim.money>=reserve?powerSource(ctx,false):undefined;
  if(plant)return {edit:plant};
 }
 if(sim.money<reserve){
  const loan=needsUtility && city.zones.some(Boolean)?borrowFor(sim,reserve):undefined;
  if(loan)return {edit:loan};
  return moneyPause(reserve,needsUtility?zh('水电站及维护'):zh('水电维护'));
 }
 if(!needsUtility){const clean=clearPolluter(remodelCtx,false);if(clean)return {edit:clean};}
 if(!needsUtility && roads.length){
  const built=facilities(ctx);
  if(built)return {edit:built};
  const vacant=relieveVacancy(ctx);
  if(vacant)return {edit:vacant};
  // Still allow transit while holding lots: commute drag (minutes past 14) is a large
  // bite out of happiness, and buses do not sprawl the map the way new zoning does.
  const more=planTransit() ?? (holdLots?undefined:proactiveBridge(city,sim,roads,empty,access,connected,spare(ctx),reserve));
  if(more)return {edit:more};
 }
 if(canZone && !needsUtility){
  const site=localSite ?? (poweredSite===undefined?zoneSite(true):poweredSite);
  if(site){
   const {z,best}=site;
   if(strategy==='green'){const park=pocketPark(city,sim,land,unsafeHome,reserve,distance);if(park)return {edit:park};}
   const x=best%n,y=(best/n)|0;
   const chosen = site===localSite ? 2 : zoneFor(city,sim,a,z,best,strategy,holdHomes);
   if (z === 1 && sim.pop >= MIXED_DENSITY_POP && chosen !== 4) {
    recordSkip(city, 'zone:4', { kind: 'condition', code: 'landValueMin', have: Math.round(a.landValue[best] * 1000) / 1000, need: LOW_VALUE });
   }
   return {edit:{t:'zone',z:chosen,a:{x,y},b:{x:x+1,y:y+1}}};
  }
 }
 const next=developmentRoad(city,sim,roads,empty,available,safe,reserved,distance,reserve,needsUtility?(path,cost)=>{
  const preview:City=Object.assign(Object.create(city),{roads:city.roads.slice()});
  for(const p of path)preview.roads[p.y*n+p.x]=1;
  const nextLand=developmentLand(preview);
  const nextComp=shortage.size?roadComponents(preview):undefined;
  const target=nextComp?new Set(roads.filter(i=>shortage.has(comp[i])).map(i=>nextComp[i])):undefined;
  return utilitySite(preview,{...sim,money:sim.money-cost},nextLand,distance,target && (i=>target.has(nextComp![nextLand.access[i]])))>=0;
 }:undefined);
 if(next.edit && !holdLots)return {edit:next.edit};
 const cleared=needsUtility && sim.money>=reserve?powerSource(ctx,true) ?? powerSource(ctx,false,CLEAN) ?? powerSource(ctx,true,CLEAN):undefined;
 if(cleared)return {edit:cleared};
 // Land zoned for what nobody wants (its demand at or below the growth threshold) and still empty goes to a zone that is wanted.
 if(!needsUtility)for(const z of zones){
  // A zone that already has a buffer of lots to grow gets no more: rezoning land to it only to hand it back later kept
  // plots flipping between shops and tech parks (#372).
  if(holdHomes && housesPeople(z) || waiting()[BASE_ZONE[z]]>=ZONE_BUFFER)continue;
  // Land is idle when nobody wants its zone, or when its zone has far more lots that can grow than it fills and z is wanted
  // clearly more (#372: plain-3 kept 360+ empty shop tiles for eight years while homes had no land).
  const unsafe=unsafeFor(z),idle=(i:number)=>{
   const w=city.zones[i] as Zone;
   return !!w && BASE_ZONE[w]!==BASE_ZONE[z] && !city.cells[i] && !city.roads[i]
    && (demandOf(sim.demand,w)<=GROW_MIN_DEMAND || waiting()[BASE_ZONE[w]]>=SURPLUS_LOTS && demandOf(sim.demand,w)+SURPLUS_MARGIN<=demandOf(sim.demand,z))
    && (w!==2 || !a.shopping.shortHomes.size || !soldOutShopSites(city,a).has(i))
    && access[i]>=0 && !!connected[access[i]] && !unsafe?.[i] && city.isOpen(i%n,(i/n)|0);
  };
  let best=-1,score=Infinity,customers=0;
  for(let i=0;i<n*(n-1);i++){
   if(i%n===n-1 || !idle(i) || !idle(i+1) || !idle(i+n) || !idle(i+n+1))continue;
   const d=distance(i%n+.5,((i/n)|0)+.5),want=shopCustomers(z,i);
   if(want>customers || want===customers && d<score){customers=want;score=d;best=i;}
  }
  if(best>=0){const x=best%n,y=(best/n)|0;return {edit:{t:'zone',z:zoneFor(city,sim,a,z,best,strategy,holdHomes),a:{x,y},b:{x:x+1,y:y+1}}};}
 }
 const more=expansion(city,sim,spare(ctx),distance) ?? bridgeRoad(city,sim,roads,empty,reserve);
 if(more)return {edit:more};
 if (!expandRule(sim)) {
  recordSkip(city, 'expand', expandLeft(city, sim.milestone) <= 0
   ? { kind: 'condition', code: 'noClaims' }
   : spare(ctx) < expandPrice(city)
    ? { kind: 'cash', have: Math.round(spare(ctx)), need: expandPrice(city) }
    : { kind: 'condition', code: 'openLandLeft' });
 }
 recordSkip(city, 'bridge', { kind: 'condition', code: 'noBridgeNeed' });
 if(Number.isFinite(next.needed))return moneyPause(next.needed,zh('道路及后续水电维护'));
 let vacant=false,closed=false,water=false;
 for(let i=0;i<n*n;i++){
  const x=i%n,y=(i/n)|0;
  if(!city.isOpen(x,y))closed=true;
  else if(empty(x,y))vacant=true;
  else if(city.water(x,y) && !city.roads[i] && !city.zones[i] && !city.at(x,y))water=true;
 }
 const waitCount=allowed.reduce((sum:number,z)=>sum+waiting()[z],0);
 const lots=!needsUtility && waitCount>=WAIT_LOTS;
 // Buying land is the one way on, and only money stands in the way.
 const claim=!expandRule(sim) && expandLeft(city,sim.milestone)>0 && closed;
 if(needsUtility && roads.length){const clear=clearForUtility(remodelCtx);if(clear)return {edit:clear};}
 if(!needsUtility && !lots){
  if(vacant){const clear=clearForCorridor(remodelCtx) ?? clearPolluter(remodelCtx,true);if(clear)return {edit:clear};}
  if(!claim){const clear=clearForRedevelop(remodelCtx,(z,i)=>zoneFor(city,sim,a,z,i,strategy),{low:LOW_VALUE,high:HIGH_VALUE,mixedPop:MIXED_DENSITY_POP});if(clear)return {edit:clear};}
 }
 if(!claim && !needsUtility && roads.length){
  const fire=fillSevereFireGap(ctx);
  if(fire)return {edit:fire};
 }
 if(vacant){
  if(lots)return growing();
  if(claim && !needsUtility)return moneyPause(expandPrice(city)+sim.money-spare(ctx),zh('扩张地块'));
  if(needsUtility)return pause('缺水电',zh('水电供给不足，已开放空地仍在，但当前路网旁放不下水电站；请接通道路或调整已有布局。'));
  return pause('建设受阻',zh`已开放空地仍在，但${next.water || next.closed?zh('水面或未开放地块、'):''}已有布局或污染间距阻挡了安全的临街地块；请接通道路或调整布局。`);
 }
 if(closed){
  const rule=expandRule(sim);
  return rule?pause('挑战规则不允许',zh`${rule}已开放的干地已用完，请调整已有布局。`):pause('地块已用完，需要扩张地图',zh('已开放的干地已用完，其余地块未开放；请在「扩张」购地。'));
 }
 if(lots)return growing();
 if(!needsUtility && waitCount>=REDEV_WAIT_LOTS)return growing();
 if(water)return pause('水面阻挡',zh('剩余空地被水面阻挡，附近找不到能架桥的岸；请手动接通可开发的干地。'));
 return pause('地块已用完',zh('整张地图已开放，空地已被已有布局占用；请调整布局释放空间。'));
}
