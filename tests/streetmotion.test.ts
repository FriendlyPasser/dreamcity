import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { sampleStreetTrips, stopDemand, StreetQueue, tripPool } from '../src/streetmotion';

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

test('stop demand is inferred from load changes on the adjoining edges', () => {
 const loads = Uint32Array.of(40, 40, 16, 16);
 assert.deepEqual([0, 1, 2, 4].map(i => stopDemand(loads,i)), [40,0,24,16]);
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
