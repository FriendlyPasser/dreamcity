import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState } from '../src/sim';
import { applyEdit } from '../src/edits';
import { autoStep } from '../src/autobuild';

function setup(){const city=new City(16),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};for(let x=0;x<8;x++)city.roads[8*16+x]=1;return {city,sim};}
test('grows beside the existing town instead of the edge gate',()=>{
 const city=new City(32),sim=newState(1);sim.money=10000;sim.demand={r:1,c:0,i:0};
 for(let x=0;x<32;x++)city.roads[16*32+x]=1;
 city.zones[15*32+25]=1;city.place('home',25,14,1);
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
test('pauses for money, land, demand and disconnected roads',()=>{
 const {city,sim}=setup();sim.money=0;assert.match((autoStep(city,sim) as {pause:string}).pause,/资金/);
 sim.money=10000;city.zones.fill(2);assert.match((autoStep(city,sim) as {pause:string}).pause,/空地/);
 sim.demand.r=0;assert.match((autoStep(city,sim) as {pause:string}).pause,/需求/);
 sim.demand.r=1;city.zones.fill(0);city.roads[8*16]=0;assert.match((autoStep(city,sim) as {pause:string}).pause,/空地/);
});
test('preserves existing zones, roads, buildings, trees, water and closed land',()=>{
 const {city,sim}=setup();city.zones[5*16]=2;city.place('tree',1,5,1);city.place('home',4,5,1);city.terrain[5*16+2]=1;
 const before=city.serialize();
 for(let k=0;k<25;k++){const r=autoStep(city,sim);if('pause' in r)break;assert.ok(applyEdit(city,sim,r.edit).ok);}
 assert.equal(city.zones[5*16],2);assert.deepEqual(city.serialize().buildings,before.buildings);for(let i=0;i<before.roads.length;i++)if(before.roads[i])assert.equal(city.roads[i],before.roads[i]);assert.equal(city.zones[5*16+2],0);
 city.open.fill(0);assert.ok('pause' in autoStep(city,sim));
});
