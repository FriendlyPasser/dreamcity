import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, createDemo, lPath, roadShape } from '../src/core';
import { newState, step, computeDemand, roadDistance, START_MONEY } from '../src/sim';
// Empty map with residential and industrial strips flanking the avenue (rows 63–64).
function zonedCity() {
 const c = createEmpty();
 for (let x = 40; x < 100; x++) { for (const y of [60, 61, 62]) c.zones[y*128+x] = 1; for (const y of [65, 66, 67]) c.zones[y*128+x] = x < 70 ? 3 : 2; }
 return c;
}
test('L-shaped road path runs along x then y and handles single tiles', () => {
 assert.deepEqual(lPath({x:2,y:2},{x:4,y:0}), [{x:2,y:2},{x:3,y:2},{x:4,y:2},{x:4,y:1},{x:4,y:0}]);
 assert.deepEqual(lPath({x:5,y:5},{x:5,y:5}), [{x:5,y:5}]);
});
test('road shape tells lanes, crossings and straight segments apart', () => {
 const c = new City();
 for (let x = 0; x < 10; x++) for (const y of [4, 5]) c.roads[y*128+x] = 1; // two-lane avenue
 for (let y = 0; y < 10; y++) c.roads[y*128+7] = 1; // single-lane cross street
 assert.deepEqual(roadShape(c, 2, 4), { alongX: true, alongY: false, cross: false });
 assert.equal(roadShape(c, 7, 4).cross, true);
 assert.equal(roadShape(c, 7, 5).cross, true);
 assert.deepEqual(roadShape(c, 7, 1), { alongX: false, alongY: true, cross: false });
});
test('road distance is capped grid distance from any road tile', () => {
 const d = roadDistance(createEmpty());
 assert.equal(d[63*128+50], 0); assert.equal(d[61*128+50], 2); assert.equal(d[50*128+50], 4);
});
test('zoned land near roads grows into a city deterministically', () => {
 const run = () => { const c = zonedCity(), s = newState(3); for (let i = 0; i < 360; i++) step(c, s); return { c, s }; };
 const a = run(), b = run();
 assert.ok(a.c.buildings.size > 20, `grew ${a.c.buildings.size}`);
 assert.ok(a.s.pop > 0 && a.s.jobs > 0);
 assert.deepEqual([...a.c.buildings.values()], [...b.c.buildings.values()]);
 assert.equal(a.s.money, b.s.money); assert.notEqual(a.s.money, START_MONEY);
 for (const v of a.c.buildings.values()) for (let y = v.y; y < v.y+v.d; y++) for (let x = v.x; x < v.x+v.w; x++) { assert.equal(a.c.roads[y*128+x], 0); assert.ok(a.c.zones[y*128+x] > 0); }
});
test('nothing grows outside zones or beyond road reach', () => {
 const c = createEmpty(), s = newState(1);
 for (let x = 40; x < 60; x++) c.zones[40*128+x] = 1; // 23 tiles from the avenue
 for (let i = 0; i < 120; i++) step(c, s);
 assert.equal(c.buildings.size, 0);
});
test('demand follows the balance of residents, shops and jobs', () => {
 const homesOnly = computeDemand({ pop: 400, cJobs: 0, iJobs: 0 });
 assert.ok(homesOnly.r < 0 && homesOnly.c > 0 && homesOnly.i > 0);
 const jobsOnly = computeDemand({ pop: 0, cJobs: 100, iJobs: 300 });
 assert.ok(jobsOnly.r > .5 && jobsOnly.c < 0 && jobsOnly.i < 0);
});
test('city data round-trips through serialize / from', () => {
 const a = createDemo(), b = City.from(structuredClone(a.serialize()));
 assert.deepEqual(b.serialize(), a.serialize());
 assert.deepEqual([...b.cells], [...a.cells]);
 assert.ok(b.place('tree', 0, 0)!.id > Math.max(...a.buildings.keys()));
});
