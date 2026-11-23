import test from 'node:test';
import assert from 'node:assert/strict';
import { City, type Kind } from '../src/core';
import { newState, analyze, GROW_MIN_DEMAND, POLLUTED_LOT, POLLUTION_EMISSIONS, lotBlock } from '../src/sim';
import { applyEdit } from '../src/edits';
import { autoStep } from '../src/autobuild';
import { autoBuildCity } from '../e2e/autobuild-city';
import { createNew } from '../src/terrain';
import { roadAccess } from '../src/traffic';

function setup(){const city=new City(16),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};for(let x=0;x<8;x++)city.roads[8*16+x]=1;city.place('utility',0,6,1);return {city,sim};}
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
  const a=analyze(city,sim);for(let y=r.edit.a.y;y<=r.edit.b.y;y++)for(let x=r.edit.a.x;x<=r.edit.b.x;x++)assert.ok(a.pollution[y*32+x]<POLLUTED_LOT);
  const radius=POLLUTION_EMISSIONS[kind??'factory']!.radius;
  const b=kind?city.at(20,13)!:{x:20,y:15,w:1,d:1};
  assert.ok(r.edit.b.x<b.x-radius || r.edit.a.x>b.x+b.w-1+radius || r.edit.b.y<b.y-radius || r.edit.a.y>b.y+b.d-1+radius);
 }
});
test('falls back to commercial demand when no industrial patch is safe',()=>{
 const {city,sim}=setup();for(let x=8;x<16;x++)city.roads[8*16+x]=1;
 city.zones[7*16+7]=6;city.zones[7*16+8]=6;sim.demand={r:.4,c:.5,i:1};
 const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');if(r.edit.t==='zone')assert.equal(r.edit.z,2);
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
 sim.money=10000;city.zones.fill(2);assert.match((autoStep(city,sim) as {pause:string}).pause,/空地/);
 sim.demand.r=0;assert.match((autoStep(city,sim) as {pause:string}).pause,/需求/);
 sim.demand.r=1;city.zones.fill(0);city.roads[8*16]=0;const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'road');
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

test('new city branches from the supplied gate, installs only required water/power, then zones',()=>{
 const city=createNew(),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
 const first=autoStep(city,sim);assert.ok('edit' in first);assert.equal(first.edit.t,'road');assert.ok(applyEdit(city,sim,first.edit).ok);
 const second=autoStep(city,sim);assert.ok('edit' in second);assert.equal(second.edit.t,'service');assert.ok(applyEdit(city,sim,second.edit).ok);
 const third=autoStep(city,sim);assert.ok('edit' in third);assert.equal(third.edit.t,'zone');
});

test('branches into newly reachable lots and repeatedly expands without consuming continuation lanes',()=>{
 const {city,sim}=autoBuildCity(true);let rounds=0,zonedSinceRoad=0,first=true;
 const oldRoads=city.roads.slice(),oldZones=city.zones.slice(),oldBuildings=city.serialize().buildings;
 for(let k=0;k<160;k++){
  const r=autoStep(city,sim);assert.ok('edit' in r,JSON.stringify(r));
  if(r.edit.t==='road'){
   const access=roadAccess(city,3),before=city.roads.reduce((sum,v)=>sum+Number(!!v),0);
   if(first){assert.equal(r.edit.a.x,128);assert.equal(r.edit.b.x,128);assert.ok(Math.abs(r.edit.a.y-r.edit.b.y)>4);}
   if(!first)assert.ok(zonedSinceRoad>0);first=false;zonedSinceRoad=0;rounds++;
   assert.ok(applyEdit(city,sim,r.edit).ok);
   const after=roadAccess(city,3);let opened=0;
   for(let i=0;i<after.length;i++)if(after[i]>=0 && access[i]<0 && !city.roads[i] && !city.zones[i] && city.isOpen(i%city.size,(i/city.size)|0))opened++;
   assert.ok(opened>0);assert.ok(city.roads.reduce((sum,v)=>sum+Number(!!v),0)>before);
  }else{assert.equal(r.edit.t,'zone');assert.ok(applyEdit(city,sim,r.edit).ok);zonedSinceRoad++;}
 }
 assert.ok(rounds>=4);
 for(let i=0;i<oldRoads.length;i++){if(oldRoads[i])assert.equal(city.roads[i],oldRoads[i]);if(oldZones[i])assert.equal(city.zones[i],oldZones[i]);}
 assert.deepEqual(city.serialize().buildings,oldBuildings);
});

test('budget pauses quote development costs, terrain pauses suggest expansion, and roads avoid bridges',()=>{
 const city=new City(32),sim=newState(1);sim.demand={r:1,c:0,i:0};sim.money=3200;
 const r=autoStep(city,sim);assert.ok('pause' in r);assert.match(r.pause,/资金不足.*3,\d+.*道路/);
 sim.money=3000;const utility=autoStep(city,sim);assert.ok('pause' in utility);assert.match(utility.pause,/3,200.*水电/);
 sim.money=10000;city.terrain.fill(1);const terrain=autoStep(city,sim);assert.ok('pause' in terrain);assert.match(terrain.pause,/水面.*扩张/);
 city.terrain.fill(0);city.open.fill(0);const closed=autoStep(city,sim);assert.ok('pause' in closed);assert.match(closed.pause,/未开放.*扩张/);
});

test('does not add plants with existing clean power, or when water/power funding is disabled',()=>{
 const {city,sim}=setup();const r=autoStep(city,sim);assert.ok('edit' in r);assert.equal(r.edit.t,'zone');
 city.remove(city.at(0,6)!.id);city.place('solar',3,7,1);
 const clean=autoStep(city,sim);assert.ok('edit' in clean);assert.equal(clean.edit.t,'zone');
 city.remove(city.at(3,7)!.id);sim.budgets.utility=0;
 const blocked=autoStep(city,sim);assert.ok('pause' in blocked);assert.match(blocked.pause,/水电经费/);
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
 autoStep(city,sim);
 const cpu:number[]=[],wall:number[]=[];
 for(let k=0;k<3;k++){
  const start=process.cpuUsage(),at=performance.now(),r=autoStep(city,sim),used=process.cpuUsage(start);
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
 const {city,sim}=setup();city.zones.fill(2);
 for(let x=2;x<14;x++)city.zones[9*16+x]=0;
 const r=autoStep(city,sim);assert.ok('pause' in r);assert.match(r.pause,/空地/);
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
