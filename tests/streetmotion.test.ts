import test from 'node:test';
import assert from 'node:assert/strict';
import { Graphics } from 'pixi.js';
import { transitDistrict } from '../src/balance';
import { City, createDemo } from '../src/core';
import { analyze, newState, step } from '../src/sim';
import { sampleStreetTrips, stopDemand, StreetQueue, tripPool } from '../src/streetmotion';
import { streetTripsOf } from '../src/traffic';
import { inStreetViewport, Vehicles } from '../src/vehicles';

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
  vehicles.clear();
  const [day, morning, evening, night] = [10+56/60, 7+58/60, 17+58/60, 23+58/60].map(hour => {
   for (let i = 0; i < 60; i++) vehicles.update(city, traffic, dt, 1, moves, transit.plan, freight, garbage.trips, 0, hour/24, undefined, street);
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
 update(3, 1);
 assert.ok(vehicles.count < morning);
 g.destroy();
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
