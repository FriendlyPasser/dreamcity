import test from 'node:test';
import assert from 'node:assert/strict';
import { Graphics } from 'pixi.js';
import { transitDistrict } from '../src/balance';
import { City, createDemo } from '../src/core';
import { analyze, newState, step } from '../src/sim';
import { sampleStreetTrips, stopDemand, StreetQueue, tripEndAlpha, tripPool } from '../src/streetmotion';
import { streetTripsOf } from '../src/traffic';
import { inStreetViewport, MAX_TRUCKS, Vehicles } from '../src/vehicles';

test('commuting car directions and counts follow the typical day, independent of transit', () => {
 const trips = tripPool([{ from: 2, to: 8, n: 140 }]);
 const sample = (hour: number) => sampleStreetTrips(trips, hour/24, 260, 'commute');
 assert.ok(sample(8).length > 0 && sample(8).every(t => t.from === 2 && t.to === 8));
 assert.ok(sample(18).length > 0 && sample(18).every(t => t.from === 8 && t.to === 2));
 assert.ok(sample(3).length < sample(12).length && sample(12).length < sample(8).length);
 assert.deepEqual(sample(12), sample(12));
 assert.equal(new Set(sample(12).map(t => t.from)).size, 2);
 assert.deepEqual(sampleStreetTrips(tripPool([]), 8/24, 60, 'commute'), []);
 const visitors = sampleStreetTrips(tripPool([{ from: 1, to: 12, n: 4 }]), 18/24, 260, 'visitor');
 assert.deepEqual(visitors, [{ from: 1, to: 12, back: false, kind: 'visitor' }]);
});

test('live commute cars peak in both rush hours after equal warm-up', () => {
 const { city, sim } = transitDistrict(4000, 'bus'), analysis = analyze(city, sim);
 const { traffic, moves, transit, freight, garbage } = analysis, street = streetTripsOf(traffic);
 const g = new Graphics(), vehicles = new Vehicles(g);
 for (const dt of [1/60, .1]) {
  const [day, morning, evening, night] = [10+56/60, 7+58/60, 17+58/60, 23+58/60].map(hour => {
   vehicles.clear();
   for (let i = 0; i < 6/dt; i++) vehicles.update(city, traffic, dt, 1, moves, transit.plan, freight, garbage.trips, 0, hour/24, undefined, street);
   return vehicles['movers'].filter(m => m.commute && !m.walker && (m.blocked ?? 0) < 7).length;
  });
  assert.ok(morning > day && evening > day && day > night && night > 0, JSON.stringify({ dt, day, morning, evening, night }));
 }
 g.destroy();
});

test('stop demand is inferred from load changes on the adjoining edges', () => {
 const loads = Uint32Array.of(40, 40, 16, 16);
 assert.deepEqual([0, 1, 2, 4].map(i => stopDemand(loads,i)), [40,0,24,16]);
});

test('street viewport culls distant geometry but keeps sprites near a zoomed edge', () => {
 const view = {x:-400,y:-100,zoom:2,width:1000,height:600};
 assert.equal(inStreetViewport({x:0,y:300},view),false);
 assert.equal(inStreetViewport({x:150,y:300},view),true);
 assert.equal(inStreetViewport({x:500,y:300},view),true);
 assert.equal(inStreetViewport({x:500,y:900},view),false);
});

test('changing photo time preserves frozen traffic until the city resumes', () => {
 const city = createDemo(false), sim = newState(7), g = new Graphics(), vehicles = new Vehicles(g);
 const traffic = step(city, sim).analysis.traffic;
 const street = { visitorCars:[traffic.trips[0]], homeToStop:[] };
 const update = (hour: number, pace: number) => vehicles.update(city, traffic, .05, pace, [], undefined, undefined, [], 0, hour/24, undefined, street);
 for (let i = 0; i < 120; i++) update(8, 1);
 const morning = vehicles.count;
 assert.ok(morning > 3);
 update(3, 0);
 assert.equal(vehicles.count, morning);
 update(8, 0);
 assert.equal(vehicles.count, morning);
 update(3, 0);
 const roadCars = vehicles['movers'].filter(m => m.commute && !m.walker || m.visitor);
 update(3, 1);
 assert.ok(roadCars.filter(m => m.pos < m.path.length-1).every(m => vehicles['movers'].includes(m)));
 g.destroy();
});

function straightStreet() {
 const city = new City(64), row = 20*city.size;
 for (let x = 0; x < city.size; x++) city.roads[row+x] = 1;
 return { city, row, traffic: analyze(city,newState()).traffic };
}

test('rush hour departures start at the origin; the same commute and visitor cars finish after 9', () => {
 const {city,row,traffic} = straightStreet();
 traffic.trips = [{from:row+2,to:row+9,n:700}];
 const street = { visitorCars:[{from:row+20,to:row+25,n:700}], homeToStop:[] };
 const run = () => {
  const vehicles = new Vehicles(new Graphics());
  const update = (hour: number, dt: number, refill = true) => vehicles.update(city,refill?traffic:null,dt,1,[],undefined,undefined,[],0,hour/24,undefined,street);
  update(8,0);
  const active = vehicles['movers'].slice();
  assert.equal(active.length,2);
  assert.ok(active.every(m=>m.pos===0));
  assert.equal(active.find(m=>m.commute)!.path[0],row+2);
  assert.equal(active.find(m=>m.visitor)!.path[0],row+20);
  update(8,.8);
  update(9,.1);
  assert.ok(active.every(m=>vehicles['movers'].includes(m) && m.pos>0));
  const poses = active.map(m=>m.pos);
  for (let i=0;i<60 && active.some(m=>vehicles['movers'].includes(m));i++) {
   update(9,.1,false);
   for (const m of active) assert.equal(vehicles['movers'].includes(m),m.pos<m.path.length-1);
  }
  assert.ok(active.every(m=>!vehicles['movers'].includes(m)));
  return poses;
 };
 assert.deepEqual(run(),run());
});

test('freight and garbage trucks turn around in place and leave at their original departure', () => {
 const {city,row,traffic} = straightStreet(), vehicles = new Vehicles(new Graphics());
 const freight = {trips:[{from:row+2,to:row+5,n:150}]};
 const garbage = [{from:row+10,to:row+12,n:150,path:[row+10,row+11,row+12]}];
 vehicles.update(city,traffic,0,1,[],undefined,freight,garbage);
 const active = vehicles['movers'].slice();
 assert.equal(active.length,2);
 const turned = new Set();
 for (let i=0;i<120 && vehicles.count;i++) {
  vehicles.update(city,traffic,.1,1);
  for (const [j,m] of active.entries()) {
   if (m.returning) {
    turned.add(m);
    assert.equal(m.path.at(-1),j===0?row+2:row+10);
   }
   if (!vehicles['movers'].includes(m)) {
    assert.ok(m.returning);
    assert.equal(m.pos,m.path.length-1);
   }
  }
 }
 assert.equal(turned.size,2);
 assert.equal(vehicles.count,0);
});

test('a returning truck fades out in gridlock instead of restarting its delivery', () => {
 const {city,row,traffic} = straightStreet(), vehicles = new Vehicles(new Graphics());
 const freight = {trips:[{from:row+2,to:row+5,n:150}]};
 vehicles.update(city,traffic,0,1,[],undefined,freight);
 const [truck] = vehicles['movers'];
 for (let i=0;i<50 && !truck.returning;i++) vehicles.update(city,traffic,.1,1);
 assert.ok(truck.returning);
 vehicles['queue']!.seed({path:truck.path,pos:.55});
 vehicles.update(city,traffic,6.5,1);
 assert.ok(vehicles.followSubjects.some(s=>s.id===truck));
 vehicles.update(city,traffic,.5,1);
 assert.equal(vehicles.trucks,0);
 assert.equal(vehicles.followSubjects.length,0);
 assert.ok(truck.returning);
});

test('simulated returns preserve truck identity and share the freight drawing budget', () => {
 const {city,row,traffic} = straightStreet(), vehicles = new Vehicles(new Graphics());
 const factory = city.place('factory',3,21)!;
 const path = [row+1,row+2,row+3];
 const trucks = Array.from({length:MAX_TRUCKS},(_,i)=>({id:i+1,factory:factory.id,commodity:'food' as const,amount:20,path,position:.5}));
 const fleet = [{id:1,owner:factory.id,factory:factory.id,target:0,cargo:'export' as const,commodity:'food' as const,amount:20,
  path:[...path,row+2,row+1],position:.5,drop:2,loads:[{at:0,amount:20}],unloaded:false}];
 const freight = {trips:[{from:row+5,to:row+10,n:300}]};
 vehicles.update(city,traffic,0,1,[],undefined,freight,[],0,.5,{trucks,fleet,day:1,dayMs:500});
 assert.equal(vehicles.trucks,MAX_TRUCKS);
 const first = vehicles['fleetMovers'].get(1)!;
 assert.ok(vehicles.followSubjects.some(s=>s.id===first));
 vehicles.update(city,traffic,0,1,[],undefined,freight,[],0,.5,{trucks,fleet:[{...fleet[0],position:2.5,unloaded:true}],day:2,dayMs:500});
 assert.equal(vehicles.trucks,MAX_TRUCKS);
 assert.equal(vehicles.followSubjects.length,MAX_TRUCKS);
 assert.ok(vehicles.followSubjects.some(s=>s.id===first && s.kind==='truck' && s.returning && s.loaded===false));
 vehicles.update(city,traffic,0,1,[],undefined,undefined,[],0,.5,{trucks,fleet:[],day:3,dayMs:500});
 assert.ok(!vehicles.followSubjects.some(s=>s.id===first));
});

test('fully faded trucks are not follow targets, including same-tile deliveries', () => {
 const {city,row,traffic} = straightStreet(), vehicles = new Vehicles(new Graphics());
 const factory = city.place('factory',3,21)!;
 const trucks = [
  {id:1,path:[row+1],position:0},
  {id:2,path:[row+5,row+6],position:0},
  {id:3,path:[row+8,row+9],position:.25},
 ].map(t=>({...t,factory:factory.id,commodity:'food' as const,amount:20}));
 vehicles.update(city,traffic,0,1,[],undefined,undefined,[],0,.5,{trucks,day:1,dayMs:500});
 assert.equal(vehicles.trucks,3);
 assert.deepEqual(vehicles.followSubjects.map(s=>s.id),[vehicles['rawMovers'].get(3)!.mover]);
});

test('road vehicles fade for a half tile at the trip ends, not at a truck turnaround', () => {
 assert.deepEqual([0,.25,.5,1.5,1.75,2].map(p=>tripEndAlpha(p,2,false,false)),[0,.5,1,1,.5,0]);
 assert.equal(tripEndAlpha(2,2,true,false),1);
 assert.equal(tripEndAlpha(0,2,true,true),1);
 assert.equal(tripEndAlpha(2,2,true,true),0);
});

test('crossing traffic yields until the first direction clears', () => {
 const city = new City(16), n = city.size, center = 2*n+2;
 for (const i of [center-1,center,center+1,center-n,center+n]) city.roads[i] = 1;
 const east = {path:[center-1,center,center+1],pos:.9}, south = {path:[center-n,center,center+n],pos:.9};
 const queue = new StreetQueue(city);
 queue.seed(east); queue.seed(south);
 assert.equal(queue.advance(east,1.15),true);
 assert.equal(queue.advance(south,1.15),false);
 assert.ok(south.pos < 1);
 queue.advance(east,2); queue.leave(east);
 assert.equal(queue.advance(south,1.15),true);
});

test('a fast or long-blocked follower cannot jump an occupied half-cell', () => {
 const city = new City(16), path = [1,2,3,4,5];
 for (const i of path) city.roads[i] = 1;
 const queue = new StreetQueue(city), leader = {path,pos:1.6}, follower = {path,pos:.2};
 queue.seed(leader); queue.seed(follower);
 for (let i = 0; i < 50; i++) assert.equal(queue.advance(follower,2.8),false);
 assert.ok(follower.pos < 1.5);
});
