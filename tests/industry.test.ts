import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, ZONE_OF, type Zone } from '../src/core';
import { newState, step, census, uses, maxFloors, demandOf, analyze } from '../src/sim';
import { zoneFor, INDUSTRIES } from '../src/tools';
// Homes north of the avenue; south of it, one strip each of workshops, tech park and farmland.
function industryCity() {
 const c = createEmpty(128);
 for (let x = 40; x < 100; x++) {
  for (const y of [60, 61, 62]) c.zones[y*128+x] = 1;
  for (const y of [65, 66, 67]) c.zones[y*128+x] = (x < 60 ? 3 : x < 80 ? 7 : 8) as Zone;
 }
 c.place('utility', 34, 61);
 return c;
}
test('the 工业区 tool paints workshops, tech parks, farmland or forestry, all on industrial demand', () => {
 assert.deepEqual(INDUSTRIES.map(([z]) => z), [3, 7, 8, 9]);
 for (const z of [3, 7, 8, 9] as const) { assert.equal(zoneFor('zoneI', 1, z), z); assert.equal(demandOf({ r: 0, c: 0, i: .4 }, z), .4); }
 const lot = { w: 2, d: 2, floors: 2 };
 assert.deepEqual(uses({ ...lot, kind: 'lab' }), { r: 0, c: 0, i: 32 });
 assert.deepEqual(uses({ ...lot, kind: 'farm', floors: 1 }), { r: 0, c: 0, i: 12 });
 assert.equal(maxFloors({ w: 2, d: 2, kind: 'lab' }), 3);
 assert.equal(maxFloors({ w: 2, d: 2, kind: 'farm' }), 1);
});
test('tech parks and farms grow their own buildings and offer industrial jobs', () => {
 const c = industryCity(), s = newState(5);
 for (let i = 0; i < 360; i++) step(c, s);
 const kinds = new Set([...c.buildings.values()].map(b => b.kind));
 assert.ok(kinds.has('lab') && kinds.has('farm'), [...kinds].join());
 for (const b of c.buildings.values()) if (ZONE_OF[b.kind]) assert.equal(ZONE_OF[b.kind], c.zones[b.y*128+b.x], `${b.kind} on its own zone`);
 assert.ok(census(c).iJobs > 0);
});
test('farms and tech parks pollute less than workshops', () => {
 const near = (kind: 'factory' | 'lab' | 'farm') => { const c = new City(32); c.place(kind, 10, 10); return analyze(c).pollution[10*32+13]; };
 assert.ok(near('lab') < near('factory') && near('farm') < near('lab'), `${near('factory')} ${near('lab')} ${near('farm')}`);
});
test('farmland cleans up pollution around it, so a farm belt shields homes from a workshop', () => {
 const at = (farm: boolean) => { const c = new City(32); c.place('factory', 4, 10); if (farm) c.place('farm', 8, 10); return analyze(c).pollution[10*32+11]; };
 assert.ok(at(true) < at(false)*.75, `${at(false)} -> ${at(true)}`);
});
