import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER, ZONE_OF, type Kind } from '../src/core';
import { newState, newBudgets, analyze, step, utilitySupply, GROW_MIN_DEMAND, POLLUTED_LOT, POLLUTION_EMISSIONS, lotBlock } from '../src/sim';
import { applyEdit, roadPlan, serviceSpot } from '../src/edits';
import { autoStep } from '../src/autobuild';
import { developmentRoad, roadReservations } from '../src/autobuildroads';
import { autoBuildCity } from '../e2e/autobuild-city';
import { createBareCity, createNew } from '../src/terrain';
import { roadAccess } from '../src/traffic';
import { CHALLENGES, createChallenge, startChallenge, zoneRule, roadPlanRule, limitsOf, expandRule } from '../src/challenges';

// Land that is really taken: protected heritage shops stand on every zoned tile so pause-reason fixtures stay unremovable.
const taken=(city:City)=>{for(let i=0;i<city.zones.length;i++)if(city.zones[i] && !city.cells[i] && !city.roads[i]){const b=city.place('home',i%city.size,(i/city.size)|0,1);if(b)b.occ=1;}};
function setup(){const city=new City(16),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};for(let x=0;x<8;x++)city.roads[8*16+x]=1;city.place('utility',0,6,1);return {city,sim};}
test('standard stays unchanged; low-medium starts with low density and fills in with medium density',()=>{
 const {city,sim}=setup(),first=autoStep(city,sim,'low-medium');
 assert.deepEqual(autoStep(city,sim,'standard'),autoStep(city,sim));
 assert.ok('edit' in first && first.edit.t==='zone');
 assert.equal(first.edit.z,4);
 assert.ok(applyEdit(city,sim,first.edit).ok);
 const extension=autoStep(city,sim,'low-medium');
 assert.deepEqual(extension,{edit:{t:'zone',z:4,a:{x:4,y:6},b:{x:5,y:7}}});
 city.zones[5*city.size+4]=4;
 city.zones[5*city.size+5]=4;
 let medium=false;
 for(let i=0;i<12;i++){
  const next=autoStep(city,sim,'low-medium');
  assert.ok('edit' in next);
  if(next.edit.t==='zone'){assert.ok(next.edit.z===4 || next.edit.z===1);medium ||= next.edit.z===1;}
  assert.ok(applyEdit(city,sim,next.edit).ok);
  if(medium)break;
 }
 assert.ok(medium);
});

test('green strategy adds a reachable pocket park by homes without spending the utility reserve',()=>{
 const {city,sim}=setup(),first=autoStep(city,sim,'green');
 assert.ok('edit' in first && first.edit.t==='zone');
 assert.ok(applyEdit(city,sim,first.edit).ok);
 const money=sim.money;
 sim.money=800;
 const tight=autoStep(city,sim,'green');
 assert.ok('edit' in tight && tight.edit.t==='zone');
 sim.money=money;
 const green=autoStep(city,sim,'green');
 assert.ok('edit' in green && green.edit.t==='service');
 assert.equal(green.edit.kind,'park');
 assert.ok(applyEdit(city,sim,green.edit).ok);
 const next=autoStep(city,sim,'green');
 assert.ok('edit' in next && next.edit.t==='zone');
});

test('industry stays beyond the full pollution reach of homes and reserved mixed land',()=>{
 for(const built of [false,true]){
  const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:0,c:0,i:1};
  for(let x=0;x<32;x++)city.roads[16*32+x]=1;
  city.place('utility',20,17,1);
  if(built)city.place('home',20,14,1);else for(let y=14;y<16;y++)for(let x=20;x<22;x++)city.zones[y*32+x]=6;
  const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');
  if(r.edit.t!=='zone')continue;assert.equal(r.edit.z,3);
  assert.ok(r.edit.b.x<20-POLLUTION_EMISSIONS.factory!.radius || r.edit.a.x>21+POLLUTION_EMISSIONS.factory!.radius);
  city.place('factory',r.edit.a.x,r.edit.a.y,1);
  const a=analyze(city,sim);for(let y=14;y<16;y++)for(let x=20;x<22;x++)assert.ok(a.pollution[y*32+x]<POLLUTED_LOT);
 }
});
test('homes avoid existing polluters and industrial land that has not grown yet',()=>{
 for(const kind of ['factory','lab','landfill','incinerator',null] as (Kind|null)[]){
  const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
  for(let x=0;x<32;x++)city.roads[16*32+x]=1;
  city.place('utility',20,17,1);
  if(kind)city.place(kind,20,13,1);else city.zones[15*32+20]=3;
  const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');
  if(r.edit.t!=='zone')continue;assert.equal(r.edit.z,1);
  const a=analyze(city,sim);for(let y=r.edit.a.y;y<=r.edit.b.y;y++)for(let x: number=r.edit.a.x;x<=r.edit.b.x;x++)assert.ok(a.pollution[y*32+x]<POLLUTED_LOT);
  const radius=POLLUTION_EMISSIONS[kind??'factory']!.radius;
  const b=kind?city.at(20,13)!:{x:20,y:15,w:1,d:1};
  assert.ok(r.edit.b.x<b.x-radius || r.edit.a.x>b.x+b.w-1+radius || r.edit.b.y<b.y-radius || r.edit.a.y>b.y+b.d-1+radius);
 }
});
test('falls back to a zone without chimneys when no industrial patch is safe',()=>{
 const {city,sim}=setup();for(let x=8;x<16;x++)city.roads[8*16+x]=1;
 city.zones[7*16+7]=6;city.zones[7*16+8]=6;sim.demand={r:.4,c:.5,i:1};
 const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');if(r.edit.t==='zone')assert.ok(![3,7].includes(r.edit.z),`zone ${r.edit.z}`);
});
test('grows beside the existing town instead of the edge gate',()=>{
 const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
 for(let x=0;x<32;x++)city.roads[16*32+x]=1;
 city.zones[15*32+25]=1;city.place('home',25,14,1);
 city.place('utility',25,17,1);
 const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');
 if(r.edit.t==='zone'){assert.ok(r.edit.a.x>=23);assert.ok(Math.abs(r.edit.a.y-16)<=3);}
 assert.deepEqual(autoStep(city,sim),r);
});
test('zones shops by the frontage their buildings will use, not a closer corner of the patch',()=>{
 const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:0,c:1,i:0};
 for(let x=0;x<32;x++)city.roads[16*32+x]=1;
 city.place('utility',0,17);
 const home=city.place('home',27,15,0,0,{w:1,d:1,floors:1})!;
 for(let y=13;y<=15;y++)for(let x=0;x<10;x++)city.zones[y*32+x]=3;
 const a=analyze(city,sim);
 assert.ok(a.shopping.missing.has(home.id));
 const r=autoStep(city,sim,'standard',a);
 assert.ok('edit' in r && r.edit.t==='zone' && r.edit.z===2);
 const shop=city.place('shop',r.edit.a.x,r.edit.a.y)!;
 assert.ok(!analyze(city,sim).shopping.missing.has(home.id));
});
test('autobuild prefers commercial lots that can serve households with sold-out shops',()=>{
 const city=new City(64),sim=newState(1);sim.money=10000;sim.demand={r:0,c:1,i:0};
 for(let x=0;x<64;x++)city.roads[32*64+x]=1;
 city.place('utility',27,33);
 const shop=city.place('shop',44,31,0,0,{w:1,d:1,floors:1})!;
 const home=city.place('highrise',45,31,0,0,{w:1,d:1,floors:8})!;
 const a=analyze(city,sim);
 assert.equal(a.shopping.missing.size,0);
 assert.ok(a.shopping.shortHomes.has(home.id));
 const r=autoStep(city,sim,'standard',a);
 assert.ok('edit' in r && r.edit.t==='zone' && r.edit.z===2);
 assert.ok(Math.abs(r.edit.a.x-home.x)<=16);
 const extra=city.place('shop',r.edit.a.x,r.edit.a.y,0,0,{w:1,d:1,floors:3})!;
 const after=analyze(city,sim);
 assert.ok(after.shopping.customers.get(extra.id)?.includes(home.id));
 assert.ok(after.food.share.get(home.id)!>a.food.share.get(home.id)!);
 assert.ok(after.shopping.customers.get(shop.id)?.includes(home.id));
});
test('local sold-out demand zones and grows shops even without citywide commercial demand',()=>{
 const city=new City(64),sim=newState(1);sim.money=10000;sim.demand={r:0,c:0,i:0};
 for(let x=0;x<64;x++)city.roads[32*64+x]=1;
 city.place('utility',27,33);
 city.place('shop',4,31,0,0,{w:2,d:2,floors:3});
 city.place('shop',44,31,0,0,{w:1,d:1,floors:1});
 const home=city.place('highrise',45,31,0,0,{w:1,d:1,floors:8})!;
 city.zones[31*64+8]=2;
 const a=analyze(city,sim);
 assert.ok(a.shopping.shortHomes.has(home.id));
 const r=autoStep(city,sim,'standard',a);
 assert.ok('edit' in r && r.edit.t==='zone' && r.edit.z===2);
 assert.ok(Math.abs(r.edit.a.x-home.x)<=16);
 assert.ok(applyEdit(city,sim,r.edit).ok);
 assert.equal(lotBlock(city,a,sim,r.edit.a.y*64+r.edit.a.x),null);
 assert.equal(lotBlock(city,a,sim,31*64+8),'demand');
 let grew=false;
 for(let day=0;day<90 && !grew;day++){
  sim.demand={r:0,c:0,i:0};
  grew=step(city,sim).grown.some(b=>b.kind==='shop' && Math.abs(b.x-home.x)<=16);
 }
 assert.ok(grew);
 assert.equal(city.at(8,31),undefined);
});
test('zones residential land by an outside-connected road without mutation',()=>{
 const {city,sim}=setup(), before=city.serialize(),r=autoStep(city,sim);
 assert.deepEqual(city.serialize(),before);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');
 if(r.edit.t==='zone'){assert.equal(r.edit.z,1);assert.ok(Math.abs(r.edit.a.y-8)<=3);}
 assert.ok(applyEdit(city,sim,r.edit).ok);
});
test('extends streets when all roadside land is occupied',()=>{
 const {city,sim}=setup();for(let y=0;y<16;y++)for(let x=0;x<16;x++)if(Math.abs(y-8)+Math.max(0,x-7)<=3&&!city.roads[y*16+x]&&y!==8)city.zones[y*16+x]=2;
 const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'road');assert.ok(applyEdit(city,sim,r.edit).ok);
});
test('pauses for money, land and demand; bootstraps instead of refusing a disconnected map',()=>{
 const {city,sim}=setup();sim.money=0;assert.match((autoStep(city,sim) as {pause:string}).pause,/资金/);
 sim.money=10000;city.zones.fill(1);taken(city);assert.equal((autoStep(city,sim) as {pause:string}).pause,'地块已用完');
 sim.demand.r=0;assert.match((autoStep(city,sim) as {pause:string}).pause,/需求/);
 sim.demand.r=1;for(const b of [...city.buildings.values()])if(b.kind==='home')city.remove(b.id);city.zones.fill(0);city.roads[8*16]=0;const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'road');
});

test('bootstraps an empty map through ordinary road rules and reserves water/power money',()=>{
 const city=new City(32),sim=newState(3);sim.money=4000;sim.demand={r:1,c:0,i:0};
 const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);
 assert.ok('edit' in r);assert.equal(r.edit.t,'road');if(r.edit.t!=='road')return;
 assert.ok([r.edit.a,r.edit.b].some(p=>p.x===0 || p.y===0 || p.x===31 || p.y===31));
 assert.ok(applyEdit(city,sim,r.edit).ok);assert.ok(sim.money>=3200);
 const service=autoStep(city,sim);assert.ok('edit' in service);assert.equal(service.edit.t,'service');assert.ok(applyEdit(city,sim,service.edit).ok);
 assert.equal([...city.buildings.values()].filter(b=>b.kind==='utility').length,1);
 const zone=autoStep(city,sim);assert.ok('edit' in zone);assert.equal(zone.edit.t,'zone');assert.ok(applyEdit(city,sim,zone.edit).ok);
});

test('new city installs required water/power before branching from the supplied gate and zoning',()=>{
 const city=createNew(),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
 const first=autoStep(city,sim);assert.ok('edit' in first);assert.equal(first.edit.t,'service');assert.ok(applyEdit(city,sim,first.edit).ok);
 const second=autoStep(city,sim);assert.ok('edit' in second);assert.equal(second.edit.t,'road');assert.ok(applyEdit(city,sim,second.edit).ok);
 const third=autoStep(city,sim);assert.ok('edit' in third);assert.equal(third.edit.t,'zone');
});

test('powers the only road network with room to zone before extending roads',()=>{
 const city=new City(32),sim=newState();sim.money=10000;sim.demand={r:1,c:0,i:0};
 city.terrain.fill(WATER);
 for(const y of [8,24]){
  city.terrain.fill(0,y*32,(y+1)*32);
  city.roads.fill(1,y*32,(y+1)*32);
 }
 for(const y of [6,7])city.terrain.fill(0,y*32+3,y*32+5);
 for(let y=20;y<24;y++)city.terrain.fill(0,y*32+3,y*32+24);
 assert.ok(city.place('utility',3,6,1));
 assert.ok(city.zones.every(z=>z===0));

 const power=autoStep(city,sim);
 assert.ok('edit' in power && power.edit.t==='service' && power.edit.kind==='utility',JSON.stringify(power));
 assert.ok(power.edit.p.y>=20);
 assert.ok(applyEdit(city,sim,power.edit).ok);
 const zone=autoStep(city,sim);
 assert.ok('edit' in zone && zone.edit.t==='zone' && zone.edit.a.y>=20,JSON.stringify(zone));
});

test('new city auto-build clears wild trees for its water/power plant and first street',()=>{
 const city=createNew(),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
 const site=autoStep(city,sim);assert.ok('edit' in site && site.edit.t==='service');
 const {x,y}=site.edit.p,tree=city.place('tree',x,y);assert.ok(tree);
 tree.wild=true;
 const plant=autoStep(city,sim);assert.deepEqual(plant,site);
 assert.ok(applyEdit(city,sim,site.edit).ok);
 assert.equal(city.at(x,y)?.kind,'utility');assert.equal(city.buildings.has(tree.id),false);
 const street=autoStep(city,sim);assert.ok('edit' in street && street.edit.t==='road');
 const {a,b,level}=street.edit;
 const trees=roadPlan(city,sim.money,a,b,level??1).fresh.map(p=>city.at(p.x,p.y)).filter(b=>b?.wild);
 assert.ok(trees.length>0);
 assert.ok(applyEdit(city,sim,street.edit).ok);
 for(const t of trees){assert.ok(city.road(t!.x,t!.y));assert.equal(city.buildings.has(t!.id),false);}
});

test('branches into newly reachable lots and repeatedly expands without consuming continuation lanes',()=>{
 const {city,sim}=autoBuildCity(true);let rounds=0,zonedSinceRoad=0,first=true;
 const oldRoads=city.roads.slice(),oldZones=city.zones.slice(),oldBuildings=city.serialize().buildings,grown=new Set<number>();
 for(let k=0;k<160;k++){
  const r=autoStep(city,sim);assert.ok('edit' in r,JSON.stringify(r));
  if(r.edit.t!=='road' && r.edit.t!=='zone'){assert.ok(applyEdit(city,sim,r.edit).ok);continue;}
  if(r.edit.t==='road'){
   const access=roadAccess(city,3),before=city.roads.reduce((sum,v)=>sum+Number(!!v),0);
   if(first){assert.equal(r.edit.a.x,128);assert.equal(r.edit.b.x,128);assert.ok(Math.abs(r.edit.a.y-r.edit.b.y)>4);}
   if(!first)assert.ok(zonedSinceRoad>0);first=false;zonedSinceRoad=0;rounds++;
   assert.ok(applyEdit(city,sim,r.edit).ok);
   const after=roadAccess(city,3);let opened=0;
   for(let i=0;i<after.length;i++)if(after[i]>=0 && access[i]<0 && !city.roads[i] && !city.zones[i] && city.isOpen(i%city.size,(i/city.size)|0))opened++;
   assert.ok(opened>0);assert.ok(city.roads.reduce((sum,v)=>sum+Number(!!v),0)>before);
  }else{
   assert.equal(r.edit.t,'zone');assert.ok(applyEdit(city,sim,r.edit).ok);zonedSinceRoad++;
   if(r.edit.t==='zone'){const g=city.place('home',r.edit.a.x,r.edit.a.y,1,0,{w:2,d:2,floors:1});if(g)grown.add(g.id);}
  }
 }
 assert.ok(rounds>=4);
 for(let i=0;i<oldRoads.length;i++){if(oldRoads[i])assert.equal(city.roads[i],oldRoads[i]);if(oldZones[i])assert.equal(city.zones[i],oldZones[i]);}
 const oldIds=new Set(oldBuildings.map(b=>b.id));
 assert.deepEqual(city.serialize().buildings.filter(b=>oldIds.has(b.id)),oldBuildings,'what stood before is untouched');
});

test('budget pauses quote development costs, terrain pauses suggest expansion, and roads avoid bridges',()=>{
 const city=new City(32),sim=newState(1);sim.demand={r:1,c:0,i:0};sim.money=3200;
 const r=autoStep(city,sim);assert.ok('pause' in r);assert.equal(r.pause,'资金不足');assert.match(r.detail,/3,\d+.*道路/);
 sim.money=3000;const utility=autoStep(city,sim);assert.ok('pause' in utility);assert.equal(utility.pause,'资金不足');assert.match(utility.detail,/3,200.*水电/);
 sim.money=10000;city.terrain.fill(1);const terrain=autoStep(city,sim);assert.ok('pause' in terrain);assert.equal(terrain.pause,'水面阻挡');assert.match(terrain.detail,/水面.*架桥/);
 city.terrain.fill(0);city.open.fill(0);const closed=autoStep(city,sim);assert.ok('pause' in closed);assert.equal(closed.pause,'地块已用完，需要扩张地图');assert.match(closed.detail,/未开放.*扩张/);
});

test('does not add plants with existing clean power, and restores disabled water/power funding instead',()=>{
 const {city,sim}=setup();const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');
 city.remove(city.at(0,6)!.id);city.place('solar',3,7,1);
 const clean=autoStep(city,sim);assert.ok('edit' in clean);assert.equal(clean.edit.t,'zone');
 city.remove(city.at(3,7)!.id);sim.budgets.utility=0;
 const restore=autoStep(city,sim);assert.deepEqual(restore,{edit:{t:'budget',kind:'utility',budget:1}});
});
test('incinerators only replace utility construction when actual waste power exceeds demand',()=>{
 for(const trash of [0,1,32/3,100]){
  const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
  for(let x=0;x<32;x++)city.roads[16*32+x]=1;
  city.place('home',8,14,1);
  city.place('garbage',14,14,1)!.store=trash;city.place('incinerator',20,13,1);
  const supply=analyze(city,sim).utility;
  assert.equal(supply.capacity>supply.demand,trash===100);
  const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);assert.ok('edit' in r);
  assert.equal(r.edit.t,trash===100?'zone':'service');
  if(r.edit.t==='service'){assert.equal(r.edit.kind,'utility');assert.ok(applyEdit(city,sim,r.edit).ok);}
 }
});
test('reconnects the whole occupied component and restores a garbage station with no frontage',()=>{
 const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
 for(let x=0;x<28;x++)city.roads[16*32+x]=1;
 city.place('home',8,14,1);city.place('garbage',17,14,1)!.store=100;city.place('incinerator',22,13,1);
 const lot=15*32+26;city.zones[lot]=1;
 for(const x of [17,18])city.roads[16*32+x]=0;
 assert.equal(analyze(city,sim).utility.capacity,0);assert.equal(lotBlock(city,analyze(city,sim),sim,lot),'outside');
 const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);
 assert.ok('edit' in r);assert.equal(r.edit.t,'road');assert.ok(applyEdit(city,sim,r.edit).ok);
 const restored=analyze(city,sim);assert.ok(restored.utility.capacity>restored.utility.demand);
 assert.equal(lotBlock(city,restored,sim,lot),null);
 const next=autoStep(city,sim);assert.ok('edit' in next);assert.equal(next.edit.t,'zone');
});
test('an unaffordable reconnection falls through to zoning on ready lots',()=>{
 const city=new City(32),sim=newState(1);sim.money=220;sim.demand={r:1,c:0,i:0};
 for(const [a,b] of [[0,8],[20,28]])for(let x=a;x<b;x++)city.roads[16*32+x]=1;
 city.place('utility',0,14,1);city.place('home',22,14,1);
 const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');assert.ok(applyEdit(city,sim,r.edit).ok);
});
test('repairs an incinerator connection without reserving the price of an unnecessary plant',()=>{
 const city=new City(32),sim=newState(1);sim.money=221;sim.demand={r:1,c:0,i:0};
 for(let x=0;x<28;x++)city.roads[16*32+x]=1;
 city.place('home',8,14,1);city.place('garbage',14,14,1)!.store=100;city.place('incinerator',20,13,1);
 city.roads[16*32+16]=0;
 assert.equal(analyze(city,sim).utility.capacity,0);
 const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);
 assert.ok('edit' in r);assert.equal(r.edit.t,'road');assert.ok(applyEdit(city,sim,r.edit).ok);
 assert.equal(sim.money,201);const supply=analyze(city,sim).utility;assert.ok(supply.capacity>supply.demand);
 const next=autoStep(city,sim);assert.ok('edit' in next);assert.equal(next.edit.t,'zone');
});
test('reconnects ungrown zoned lots at the simulation growth threshold without leaving a stub',()=>{
 for(const demand of [GROW_MIN_DEMAND,(GROW_MIN_DEMAND+.1)/2]){
  const city=new City(32),sim=newState(1);sim.money=1000;sim.demand={r:demand,c:0,i:0};
  for(const [a,b] of [[0,8],[20,28]])for(let x=a;x<b;x++)city.roads[16*32+x]=1;
  city.place('utility',0,14,1);const lot=14*32+22;city.zones[lot]=1;
  assert.equal(lotBlock(city,analyze(city,sim),sim,lot),'outside');
  const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);
  if(demand===GROW_MIN_DEMAND){assert.ok('pause' in r);assert.match(r.pause,/需求/);continue;}
  assert.ok('edit' in r);assert.equal(r.edit.t,'road');assert.ok(applyEdit(city,sim,r.edit).ok);
  assert.equal(lotBlock(city,analyze(city,sim),sim,lot),null);
 }
});
test('large disconnected waste-power repairs stay below a 50 ms CPU budget',t=>{
 for(const zoned of [false,true]){
 const city=new City(256),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
 for(let x=0;x<33;x++){city.roads[128*256+x]=1;city.roads[130*256+x+8]=1;}
 if(zoned)for(let y=60;y<200;y++)for(let x=80;x<220;x++)city.zones[y*256+x]=1;
 city.place('home',8,126,1);city.place('garbage',20,131,1)!.store=100;city.place('incinerator',20,125,1);
 const a=analyze(city,sim);autoStep(city,sim,'standard',a);
 const cpu:number[]=[],wall:number[]=[];
 for(let k=0;k<3;k++){
  const start=process.cpuUsage(),at=performance.now(),r=autoStep(city,sim,'standard',a),used=process.cpuUsage(start);
  cpu.push((used.user+used.system)/1000);wall.push(performance.now()-at);
  assert.ok('edit' in r);assert.equal(r.edit.t,'road');
 }
 t.diagnostic(`repair step (${zoned?'large zoning drag':'streets'}) best of 3: ${Math.min(...cpu).toFixed(1)} ms CPU, ${Math.min(...wall).toFixed(1)} ms wall`);
 assert.ok(Math.min(...cpu)<50,`${cpu.join(', ')} ms CPU`);
 }
});
test('a neighborhood without a power source cannot spend the plant reserve on repairs',()=>{
 for(const money of [3200,3262]){
 const city=new City(32),sim=newState(1);sim.money=money;sim.demand={r:1,c:0,i:0};
 for(const [a,b] of [[0,8],[11,16]])for(let x=a;x<b;x++)city.roads[16*32+x]=1;
 city.place('home',12,14,1);
 const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);
 assert.ok('edit' in r);assert.equal(r.edit.t,money===3200?'service':'road');
 if(r.edit.t==='service')assert.equal(r.edit.kind,'utility');
 assert.ok(applyEdit(city,sim,r.edit).ok);assert.ok(sim.money>=(money===3200?200:3200));
 }
});
test('a garbage station feeding an outside incinerator may use the plant reserve for reconnection',()=>{
 const city=new City(32),sim=newState(1);sim.money=221;sim.demand={r:1,c:0,i:0};
 for(let x=0;x<28;x++)city.roads[16*32+x]=1;
 city.place('home',2,14,1);city.place('incinerator',8,13,1);city.place('garbage',20,14,1)!.store=100;
 city.roads[16*32+16]=0;assert.equal(analyze(city,sim).utility.capacity,0);
 const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'road');assert.ok(applyEdit(city,sim,r.edit).ok);
 const supply=analyze(city,sim).utility;assert.ok(supply.capacity>supply.demand);
});
test('empty road components are not repair targets',()=>{
 for(const plant of ['utility','incinerator'] as const){
  const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
  for(let y=0;y<32;y++)for(let x=17;x<32;x++)city.terrain[y*32+x]=1;
  for(let x=0;x<28;x++){city.terrain[16*32+x]=0;if(x<8 || x>=20)city.roads[16*32+x]=1;}
  city.place(plant,0,13,1);
  const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,plant==='utility'?'zone':'service');
 }
});
test('does not lay a parallel stub into a one-tile strip with no developable lots',()=>{
 const {city,sim}=setup();city.zones.fill(1);
 for(let x=2;x<14;x++)city.zones[9*16+x]=0;
 taken(city);
 const r=autoStep(city,sim);assert.ok('pause' in r);assert.equal(r.pause,'建设受阻');assert.match(r.detail,/已开放空地仍在/);
});
test('repairs a one- or two-tile entrance gap rather than asking to buy land',()=>{
 for(const width of [1,2]){
  const city=createNew(),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
  city.place('utility',132,125,1);city.zones[126*256+130]=1;
  for(let x=160-width;x<160;x++)for(const y of [127,128])city.roads[y*256+x]=0;
  assert.equal(lotBlock(city,analyze(city,sim),sim,126*256+130),'outside');
  const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);
  assert.ok('edit' in r);assert.equal(r.edit.t,'road');if(r.edit.t!=='road')continue;
  assert.equal(Math.abs(r.edit.a.x-r.edit.b.x)+Math.abs(r.edit.a.y-r.edit.b.y)+1,width);
  assert.ok(applyEdit(city,sim,r.edit).ok);
  assert.equal(lotBlock(city,analyze(city,sim),sim,126*256+130),null);
  for(let i=0;i<city.roads.length;i++)if(before.roads[i])assert.equal(city.roads[i],before.roads[i]);
 }
});
test('preserves existing zones, roads, buildings, trees, water and closed land',()=>{
 const {city,sim}=setup();city.zones[5*16]=2;city.place('tree',1,5,1);city.place('home',4,5,1);city.terrain[5*16+2]=1;
 const before=city.serialize();
 for(let k=0;k<25;k++){const r=autoStep(city,sim);if('pause' in r)break;assert.ok(applyEdit(city,sim,r.edit).ok);}
 assert.equal(city.zones[5*16],2);assert.deepEqual(city.serialize().buildings,before.buildings);for(let i=0;i<before.roads.length;i++)if(before.roads[i])assert.equal(city.roads[i],before.roads[i]);assert.equal(city.zones[5*16+2],0);
 city.open.fill(0);assert.ok('pause' in autoStep(city,sim));
});

test('supplies already-zoned land even without new demand, and adds capacity before more zoning',()=>{
 for(const short of [false,true]){
  const {city,sim}=setup();
  if(short){
   city.place('home',4,6,1,0,{w:2,d:2,floors:2})!.occ=1;
   sim.budgets.utility=.01;
   const supply=utilitySupply(city,.01);assert.ok(supply.capacity>0 && supply.capacity<supply.demand);
  }else{
   city.remove(city.at(0,6)!.id);city.zones[7*16+4]=1;sim.demand={r:0,c:0,i:0};
  }
  const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);
  if(short){assert.deepEqual(r,{edit:{t:'budget',kind:'utility',budget:1}});continue;}
  assert.ok('edit' in r);assert.equal(r.edit.t,'service');
  if(r.edit.t==='service')assert.equal(r.edit.kind,'utility');
  assert.ok(applyEdit(city,sim,r.edit).ok);
 }
});

test('opens a roadside utility site for existing zones without requiring new zoning demand',()=>{
 for(const mode of ['funded','forbidden-demand','unaffordable','blocked'] as const){
  const city=new City(32),sim=newState(1);sim.money=mode==='unaffordable'?3200:3500;
  sim.demand={r:0,c:0,i:mode==='forbidden-demand'?1:0};
  if(mode==='forbidden-demand')sim.challenge='nosmoke';
  for(let x=0;x<8;x++)city.roads[16*32+x]=1;
  const access=roadAccess(city,3);
  for(let i=0;i<access.length;i++)if(access[i]>=0 && !city.roads[i])city.zones[i]=1;
  for(let x=8;x<20;x++)city.zones[16*32+x]=0;
  if(mode==='blocked'){
   for(let i=0;i<city.terrain.length;i++)if(!city.zones[i] && !city.roads[i])city.terrain[i]=1;
   for(let x=8;x<20;x++)city.terrain[16*32+x]=0;
  }
  const before=city.serialize(),r=autoStep(city,sim);assert.deepEqual(city.serialize(),before);
  if(mode==='unaffordable' || mode==='blocked'){
   assert.ok('edit' in r && r.edit.t==='service' && r.edit.kind==='utility',JSON.stringify(r));
   const {x,y}=r.edit.p;assert.ok(city.zones[y*32+x] && !city.cells[y*32+x],'plant on a zoned lot nothing grew on');
   assert.ok(applyEdit(city,sim,r.edit).ok);continue;
  }
  assert.ok('edit' in r);assert.equal(r.edit.t,'road');assert.ok(applyEdit(city,sim,r.edit).ok);assert.ok(sim.money>=3200);
  const plant=autoStep(city,sim);assert.ok('edit' in plant);assert.equal(plant.edit.t,'service');
  if(plant.edit.t==='service')assert.equal(plant.edit.kind,'utility');
  assert.ok(applyEdit(city,sim,plant.edit).ok);assert.ok(sim.money>=200);assert.deepEqual(city.zones,before.zones);
  const next=autoStep(city,sim);
  if(mode==='forbidden-demand'){assert.ok('edit' in next && next.edit.t==='zone');if(next.edit.t==='zone')assert.equal(zoneRule(sim,next.edit.z),'');continue;}
  assert.ok('pause' in next);assert.equal(next.pause,'暂时没有建设需求');
 }
});

test('opens the only utility site when it touches a single tile at a street dead end',()=>{
 const city=new City(32),sim=newState(1);city.terrain.fill(1);sim.money=3500;sim.demand={r:0,c:0,i:0};
 for(let x=0;x<12;x++){city.terrain[12*32+x]=0;if(x<7)city.roads[12*32+x]=1;}
 city.zones[11*32+5]=1;city.terrain[11*32+5]=0;
 for(let y=13;y<15;y++)for(let x=11;x<13;x++)city.terrain[y*32+x]=0;
 const p={x:11,y:13},before=city.serialize();assert.equal(serviceSpot(city,sim,'utility',p).ok,false);
 const road=autoStep(city,sim);assert.deepEqual(city.serialize(),before);assert.ok('edit' in road);assert.equal(road.edit.t,'road');
 assert.ok(applyEdit(city,sim,road.edit).ok);assert.ok(sim.money>=3200);assert.ok(serviceSpot(city,sim,'utility',p).ok);
 assert.equal([city.road(11,12),city.road(12,12),city.road(10,13),city.road(10,14),city.road(13,13),city.road(13,14),city.road(11,15),city.road(12,15)].filter(Boolean).length,1);
 const plant=autoStep(city,sim);assert.ok('edit' in plant);assert.deepEqual(plant.edit,{t:'service',kind:'utility',p});
 assert.ok(applyEdit(city,sim,plant.edit).ok);assert.deepEqual(city.zones,before.zones);
});

test('rejects prospective utility roads whose sites fail the actual next-pass finder',()=>{
 for(const mode of ['continuation','disconnected'] as const){
  const city=new City(32),sim=newState(1);city.terrain.fill(1);sim.money=3500;sim.demand={r:0,c:0,i:0};
  for(let y=0;y<=20;y++){city.terrain[y*32+6]=0;city.roads[y*32+6]=1;}
  city.zones[11*32+5]=1;city.terrain[11*32+5]=0;
  for(let x=7;x<=(mode==='continuation'?11:9);x++)city.terrain[12*32+x]=0;
  if(mode==='continuation')for(let x=10;x<12;x++)city.terrain[13*32+x]=0;
  else{
   for(let y=13;y<15;y++)for(let x=9;x<11;x++)city.terrain[y*32+x]=0;
   city.roads[13*32+11]=1;city.terrain[13*32+11]=0;
  }
  const before=city.serialize(),state=structuredClone(sim),r=autoStep(city,sim);
  assert.ok('pause' in r);assert.equal(r.pause,'缺水电');assert.deepEqual(city.serialize(),before);assert.deepEqual(sim,state);
  assert.ok(applyEdit(city,sim,{t:'road',a:{x:7,y:12},b:{x:9,y:12},level:1}).ok);
  assert.ok(serviceSpot(city,sim,'utility',mode==='continuation'?{x:10,y:12}:{x:9,y:13}).ok);
  if(mode==='continuation'){
   const roads=Array.from(city.roads.keys()).filter(i=>city.roads[i]);
   const reserved=roadReservations(city,roads,(x,y)=>city.inside(x,y) && !city.terrain[y*32+x] && !city.roads[y*32+x] && !city.zones[y*32+x]);
   assert.equal(reserved[12*32+10],1);
  }else assert.equal(roadAccess(city,3)[13*32+10],13*32+11);
  const after=autoStep(city,sim);assert.ok('pause' in after);assert.equal(after.pause,'缺水电');
 }
});

test('caps expensive prospective-road validation at the best eight candidates',()=>{
 const city=new City(32),sim=newState(1);sim.money=10000;city.roads[16*32]=1;let checked=0;
 const empty=(x:number,y:number)=>city.inside(x,y) && !city.road(x,y);
 const r=developmentRoad(city,sim,[16*32],empty,()=>false,()=>true,new Uint8Array(32*32),()=>0,3200,()=>{checked++;return false;});
 assert.equal(checked,8);assert.equal(r.edit,undefined);
});

test('prospective utility roads on a 256 map stay below a 50 ms CPU budget',t=>{
 const city=new City(256),sim=newState(1);sim.money=3500;sim.demand={r:0,c:0,i:0};
 for(let x=0;x<33;x++)city.roads[128*256+x]=1;
 const access=roadAccess(city,3);
 for(let i=0;i<access.length;i++)if(access[i]>=0 && !city.roads[i])city.zones[i]=1;
 for(let x=33;x<45;x++)city.zones[128*256+x]=0;
 // The game hands auto build the worker's analysis (autobuildui), so the budget covers the planner alone.
 const before=city.serialize(),state=structuredClone(sim),a=analyze(city,sim);autoStep(city,sim,'standard',a);
 const cpu:number[]=[],wall:number[]=[];
 for(let k=0;k<3;k++){
  const start=process.cpuUsage(),at=performance.now(),r=autoStep(city,sim,'standard',a),used=process.cpuUsage(start);
  cpu.push((used.user+used.system)/1000);wall.push(performance.now()-at);
  assert.ok('edit' in r);assert.equal(r.edit.t,'road');
 }
 assert.deepEqual(city.serialize(),before);assert.deepEqual(sim,state);
 t.diagnostic(`utility-road step best of 3: ${Math.min(...cpu).toFixed(1)} ms CPU, ${Math.min(...wall).toFixed(1)} ms wall`);
 assert.ok(Math.min(...cpu)<50,`${cpu.join(', ')} ms CPU`);
});

test('every short pause reason describes its matching city state without mutation',()=>{
 const cases:[string,(v:ReturnType<typeof setup>)=>void,RegExp][]=[
  ['资金不足',({sim})=>{sim.money=2999;},/需 ¥3,200.*水电站/],
  ['暂时没有建设需求',({sim})=>{sim.demand={r:0,c:0,i:0};},/需求均未达到/],
  ['紧缩暂停建设',({sim})=>{sim.austerity.active=true;sim.budgets=newBudgets(.8);},/紧缩状态下暂停新建/],
  ['地块已用完，需要扩张地图',v=>{
   const city=v.city=createBareCity();city.place('utility',132,125,1);
   for(let i=0;i<city.zones.length;i++)if(city.isOpen(i%256,(i/256)|0) && !city.roads[i] && !city.cells[i])city.zones[i]=1;
  },/未开放.*扩张/],
  ['地块已用完',({city})=>{for(let i=0;i<city.zones.length;i++)if(!city.roads[i] && !city.cells[i])city.zones[i]=1;},/整张地图已开放/],
  ['水面阻挡',({city})=>{for(let i=0;i<city.terrain.length;i++)if(!city.roads[i] && !city.cells[i])city.terrain[i]=1;},/水面.*架桥/],
  ['建设受阻',({city})=>{
   for(let i=0;i<city.zones.length;i++)if(!city.roads[i] && !city.cells[i])city.zones[i]=1;
   for(let x=2;x<14;x++)city.zones[9*16+x]=0;
  },/已开放空地仍在.*已有布局/],
 ];
 for(const [reason,change,detail] of cases){
  const v=setup();
  if(reason==='资金不足')v.city.remove(v.city.at(0,6)!.id);
  change(v);taken(v.city);const city=v.city.serialize(),sim=structuredClone(v.sim),r=autoStep(v.city,v.sim);
  assert.ok('pause' in r,reason);assert.equal(r.pause,reason);assert.match(r.detail,detail);
  assert.deepEqual(v.city.serialize(),city);assert.deepEqual(v.sim,sim);
 }
});

test('full starter blocks recommend expansion, but never claim exhaustion while open land remains',()=>{
 const city=createBareCity(),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};city.place('utility',132,125,1);
 for(let i=0;i<city.zones.length;i++)if(city.isOpen(i%256,(i/256)|0) && !city.roads[i] && !city.cells[i])city.zones[i]=1;
 taken(city);
 const full=autoStep(city,sim);assert.ok('pause' in full);assert.equal(full.pause,'地块已用完，需要扩张地图');
 city.remove(city.at(100,100)!.id);city.zones[100*256+100]=0;
 const remaining=autoStep(city,sim);assert.ok('pause' in remaining);assert.doesNotMatch(remaining.pause,/地块已用完/);assert.match(remaining.detail,/已开放空地仍在/);
 city.remove(city.at(132,125)!.id);
 for(let y=125;y<127;y++)for(let x=132;x<134;x++)city.zones[y*256+x]=2;
 const unpowered=autoStep(city,sim);assert.ok('edit' in unpowered && unpowered.edit.t==='service' && unpowered.edit.kind==='utility');
 const {x,y}=unpowered.edit.p;assert.ok(city.zones[y*256+x] && !city.cells[y*256+x],'plant on a zoned lot nothing grew on');
});

for(const preset of ['plain','valley','bay'] as const){
 test(`${preset}: grows residents within 60 days and never zones beyond the starter blocks`,()=>{
  const city=createNew(256,{preset,seed:17}),sim=newState(17);sim.money=100000;
  for(let day=0;day<60 && !sim.pop;day++){
   const r=autoStep(city,sim);assert.ok('edit' in r,JSON.stringify(r));assert.ok(applyEdit(city,sim,r.edit).ok);step(city,sim);
  }
  assert.ok(sim.pop>0);assert.ok(sim.day<=60);assert.ok(city.zones.some(Boolean));
  assert.deepEqual([...city.buildings.values()].filter(b=>!ZONE_OF[b.kind] && b.kind!=='tree').map(b=>b.kind),['utility'],'no facility but the plant in the first days');
  for(let k=0;k<120;k++){
   sim.demand={r:1,c:.2,i:.5};const r=autoStep(city,sim);if('pause' in r)break;
   if(r.edit.t==='zone')for(let y=r.edit.a.y;y<=r.edit.b.y;y++)for(let x: number=r.edit.a.x;x<=r.edit.b.x;x++)assert.ok(city.isOpen(x,y));
   assert.ok(applyEdit(city,sim,r.edit).ok);
  }
  let zoned=0;
  for(let i=0;i<city.zones.length;i++)if(city.zones[i]){zoned++;assert.ok(city.isOpen(i%256,(i/256)|0));}
  assert.ok(zoned>100);
  for(let x=160;x<256;x++)for(const y of [127,128]){assert.ok(city.roads[y*256+x]);assert.equal(city.zones[y*256+x],0);}
 });
 test(`${preset}: cannot afford the plant, so nothing is built or zoned`,()=>{
  const city=createNew(256,{preset,seed:17}),sim=newState(17);sim.money=2999;const before=city.serialize();
  const r=autoStep(city,sim);assert.ok('pause' in r);assert.equal(r.pause,'资金不足');assert.match(r.detail,/3,200.*水电站/);assert.deepEqual(city.serialize(),before);
 });
}

for(const ch of CHALLENGES)test(`automatic edits obey every rule of ${ch.name}`,()=>{
 const city=createChallenge(ch.id),sim=newState(17);startChallenge(sim,ch.id);const open=city.open.slice();
 for(let day=0;day<30;day++){
  sim.demand={r:1,c:.5,i:1.5};const r=autoStep(city,sim);
  if('edit' in r){
   const e=r.edit;
   if(e.t==='zone'){
    assert.equal(zoneRule(sim,e.z),'');
    for(let y=e.a.y;y<=e.b.y;y++)for(let x: number=e.a.x;x<=e.b.x;x++)assert.ok(city.isOpen(x,y));
   }
   if(e.t==='road'){
    const level=e.level??1,plan=roadPlan(city,sim.money,e.a,e.b,level);
    assert.equal(roadPlanRule(city,sim,plan,level),'');
   }
   if(e.t==='expand')assert.equal(expandRule(sim),'');
   assert.ok(applyEdit(city,sim,e).ok);
  }
  step(city,sim);
 }
 assert.deepEqual(city.open,open);assert.ok(city.zones.some(Boolean));
 for(let i=0;i<city.zones.length;i++)if(city.zones[i])assert.equal(zoneRule(sim,city.zones[i] as 1|2|3),'');
 if(limitsOf(sim).noExpand){
  for(let i=0;i<city.zones.length;i++)if(city.isOpen(i%256,(i/256)|0) && !city.roads[i] && !city.cells[i] && !city.water(i%256,(i/256)|0))city.zones[i]=2;
  let r=autoStep(city,sim);
  for(let k=0;k<5 && 'edit' in r && ['taxes','budget','funding'].includes(r.edit.t);k++){assert.ok(applyEdit(city,sim,r.edit).ok);r=autoStep(city,sim);}
  assert.ok('pause' in r,JSON.stringify(r));assert.equal(r.pause,'挑战规则不允许');assert.match(r.detail,/不能扩张地图/);
 }
});

test('a zone sitting on far more empty lots than it fills gives land to a wanted zone that has none (#372)',()=>{
 const make=(shopRows:number)=>{
  const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:1,c:.2,i:0};
  for(let x=0;x<32;x++)city.roads[16*32+x]=1;
  city.place('utility',0,12,1);
  for(let y=16-shopRows;y<16+shopRows+1;y++)for(let x=0;x<32;x++)if(!city.roads[y*32+x] && !city.cells[y*32+x])city.zones[y*32+x]=2;
  for(let i=0;i<city.zones.length;i++)if(!city.zones[i] && !city.cells[i] && !city.roads[i])city.terrain[i]=WATER;
  return {city,sim};
 };
 const homeEdit=(city:City,sim:ReturnType<typeof newState>)=>{
  for(let k=0;k<6;k++){const r=autoStep(city,sim);if(!('edit' in r))return false;if(r.edit.t==='zone' && (r.edit.z===1 || r.edit.z===4 || r.edit.z===5))return true;if(!applyEdit(city,sim,r.edit).ok)return false;}
  return false;
 };
 const crowded=make(4);
 const waiting=analyze(crowded.city,crowded.sim);
 let lots=0;for(let i=0;i<crowded.city.zones.length;i++)if(crowded.city.zones[i]===2 && !crowded.city.cells[i] && !crowded.city.roads[i] && !lotBlock(crowded.city,waiting,crowded.sim,i))lots++;
 assert.ok(lots>=96,`fixture has a shop surplus (${lots} lots can grow)`);
 assert.ok(homeEdit(crowded.city,crowded.sim),'surplus shop land is rezoned for homes');
 const tight=make(1);
 assert.equal(homeEdit(tight.city,tight.sim),false,'a few shop lots stay shops while their demand is above the threshold');
});

test('new industrial land goes to the side with farms, so the workshops\' trucks reach them (#369)',()=>{
 const site=(farmSide:boolean)=>{
  const city=new City(64),sim=newState(1);sim.money=10000;sim.demand={r:0,c:0,i:1};
  for(let x=0;x<64;x++)city.roads[16*64+x]=1;
  city.place('utility',31,17,1);
  for(let y=17;y<19;y++)for(let x=0;x<4;x++){city.zones[y*64+6+x]=2;city.zones[y*64+54+x]=farmSide?8:2;}
  const r=autoStep(city,sim);assert.ok('edit' in r && r.edit.t==='zone' && r.edit.z===3);
  return r.edit.t==='zone'?r.edit.a.x:-1;
 };
 assert.ok(site(false)<31,'without farms the tie goes to the first site');
 assert.ok(site(true)>31,'the farm side wins');
});
