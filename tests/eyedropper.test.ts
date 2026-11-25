import test from 'node:test';
import assert from 'node:assert/strict';
import { City, iso, type Kind } from '../src/core';
import { applyEdit } from '../src/edits';
import { eyedropperTarget } from '../src/eyedropper';
import { hitBuilding, mapPoint } from '../src/input';
import { newState } from '../src/sim';

test('eyedropper picks road tiers and visible transit overlays, not stale markings',()=>{
 const city=new City(16),sim=newState(1),p={x:2,y:2},i=34;
 const pick=(underground=false)=>eyedropperTarget(city,sim,p,undefined,underground);
 for(const level of [1,2,3]){
  city.roads[i]=level;
  assert.deepEqual(pick(),{tool:'road',level});
 }
 sim.lanes=[i];assert.equal(pick(),'locked');
 sim.free=1;assert.deepEqual(pick(),{tool:'transit',mode:'lane'});
 sim.tracks=[i];assert.deepEqual(pick(),{tool:'transit',mode:'track'});
 sim.tunnels=[i];assert.deepEqual(pick(true),{tool:'transit',mode:'tunnel'});
 city.roads[i]=2;assert.deepEqual(pick(),{tool:'road',level:2});
 city.roads[i]=0;assert.equal(pick(),undefined);
});

test('on a shared avenue the red outer curb picks bus lane and the median picks tram track',()=>{
 const city=new City(16),sim=newState(1);sim.free=1;
 for(const y of [8,9])for(let x=0;x<city.size;x++)city.roads[y*city.size+x]=3;
 sim.lanes=[8*16+5,9*16+5];sim.tracks=[...sim.lanes];
 const pick=(y:number)=>eyedropperTarget(city,sim,{x:5.5,y},undefined,false);
 assert.deepEqual(pick(8.15),{tool:'transit',mode:'lane'});
 assert.deepEqual(pick(8.5),{tool:'transit',mode:'track'});
 assert.deepEqual(pick(8.85),{tool:'transit',mode:'track'});
 assert.deepEqual(pick(9.85),{tool:'transit',mode:'lane'});
 for(let y=5;y<=7;y++)city.roads[y*city.size+6]=1;
 assert.deepEqual(pick(8.15),{tool:'transit',mode:'track'});
});

test('underground, a clicked metro station wins over its tunnel but a ghosted building does not',()=>{
 const city=new City(16),sim=newState(1);sim.free=1;
 const station=city.place('metrostation',5,6)!,home=city.place('home',7,6)!;
 sim.tunnels=[6*16+5,6*16+7];
 assert.deepEqual(eyedropperTarget(city,sim,{x:5.5,y:6.5},station,true),{tool:'transit',mode:'metrostation'});
 assert.deepEqual(eyedropperTarget(city,sim,{x:7.5,y:6.5},home,true),{tool:'transit',mode:'tunnel'});
});

test('underground, a station hit box does not intercept the adjacent exposed tunnel',()=>{
 const city=new City(16),sim=newState(1),camera={x:0,y:0,zoom:1};sim.free=1;
 assert.ok(applyEdit(city,sim,{t:'road',a:{x:5,y:8},b:{x:6,y:8},level:1}).ok);
 assert.ok(applyEdit(city,sim,{t:'tunnel',a:{x:3,y:7},b:{x:6,y:7}}).ok);
 assert.ok(applyEdit(city,sim,{t:'stop',p:{x:5,y:6},mode:'metro'}).ok);
 const station=city.at(5,6)!,screen=iso(4.9,7.5),p=mapPoint(camera,screen.x,screen.y);
 const hit=hitBuilding(camera,[station],screen.x,screen.y);
 assert.equal(hit,station);
 assert.deepEqual(eyedropperTarget(city,sim,p,hit,true),{tool:'transit',mode:'tunnel'});
 assert.deepEqual(eyedropperTarget(city,sim,{x:5.5,y:7.5},undefined,true),{tool:'transit',mode:'metrostation'});
});

test('eyedropper picks the visible building subtype and respects facility unlocks',()=>{
 const sim=newState(1);
 const pick=(kind:Kind)=>{
  const city=new City(16),building=city.place(kind,2,2)!;
  return eyedropperTarget(city,sim,{x:0,y:0},building,false);
 };
 for(const [kind,zone] of [['cottage',4],['tower',1],['highrise',5],['mixed',6]] as const)
  assert.deepEqual(pick(kind),{tool:'zoneR',zone});
 assert.deepEqual(pick('shop'),{tool:'zoneC'});
 for(const [kind,zone] of [['factory',3],['lab',7],['farm',8],['forest',9]] as const)
  assert.deepEqual(pick(kind),{tool:'zoneI',zone});
 assert.deepEqual(pick('utility'),{tool:'service',kind:'utility'});
 assert.equal(pick('police'),'locked');
 sim.free=1;
 assert.deepEqual(pick('police'),{tool:'service',kind:'police'});
 assert.deepEqual(pick('tramstop'),{tool:'transit',mode:'tramstop'});
 assert.equal(pick('tree'),undefined);
});
