import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, ZONE_OF, type Zone } from '../src/core';
import { newState, step, census, uses, maxFloors, demandOf } from '../src/sim';
import { applyEdit } from '../src/edits';
// The avenue runs along rows 63–64. North of it: low, medium, high and mixed-use strips; south: shops and workshops for jobs.
function densityCity() {
 const c = createEmpty(128);
 for (let x = 40; x < 100; x++) {
  for (const y of [60, 61, 62]) c.zones[y*128+x] = (x < 55 ? 4 : x < 70 ? 1 : x < 85 ? 5 : 6) as Zone;
  for (const y of [65, 66, 67]) c.zones[y*128+x] = x < 70 ? 3 : 2;
 }
 c.place('utility', 34, 61);
 return c;
}
test('each residential density grows its own building kind', () => {
 const c = densityCity(), s = newState(3);
 for (let i = 0; i < 360; i++) step(c, s);
 const kinds = new Map<Zone, Set<string>>();
 for (const b of c.buildings.values()) { const z = c.zones[b.y*128+b.x] as Zone; if (!kinds.has(z)) kinds.set(z, new Set()); kinds.get(z)!.add(b.kind); }
 for (const [z, kind] of [[4, 'cottage'], [5, 'highrise'], [6, 'mixed']] as const) assert.ok(kinds.get(z)?.has(kind), `zone ${z} grew ${kind}`);
 for (const b of c.buildings.values()) {
  if (!ZONE_OF[b.kind]) continue;
  assert.equal(ZONE_OF[b.kind], c.zones[b.y*128+b.x], `${b.kind} stands on its own zone`);
  assert.ok(b.floors <= maxFloors(b), `${b.kind} ${b.floors} floors within its cap`);
  if (b.kind==='mixed') assert.ok(b.floors >= 2, 'mixed-use keeps homes above the shops');
 }
});
test('density sets residents per floor; mixed-use houses people and offers shop jobs', () => {
 const lot = { w: 2, d: 2, floors: 2 };
 assert.deepEqual(uses({ ...lot, kind: 'cottage' }), { r: 24, c: 0, i: 0 });
 assert.deepEqual(uses({ ...lot, kind: 'home' }), { r: 32, c: 0, i: 0 });
 assert.deepEqual(uses({ ...lot, kind: 'highrise' }), { r: 40, c: 0, i: 0 });
 assert.deepEqual(uses({ ...lot, kind: 'mixed', floors: 3 }), { r: 32, c: 12, i: 0 });
 assert.equal(maxFloors({ w: 2, d: 2, kind: 'cottage' }), 2);
 assert.equal(maxFloors({ w: 2, d: 2, kind: 'home' }), 5);
 assert.equal(maxFloors({ w: 2, d: 2, kind: 'highrise' }), 10);
 assert.equal(maxFloors({ w: 2, d: 2, kind: 'mixed' }), 4);
 const c = new City(64); c.place('mixed', 10, 10, 0, 0, { w: 2, d: 2, floors: 3 });
 const k = census(c); assert.equal(k.pop, 32); assert.equal(k.cJobs, 12);
 assert.ok(Math.abs(demandOf({ r: .6, c: .2, i: 0 }, 6) - (.6*.6+.2*.4)) < 1e-9, 'mixed-use: 60% residential + 40% of positive commercial demand (#27)');
 assert.equal(demandOf({ r: .6, c: .2, i: 0 }, 4), .6);
});
test('the zone edit paints any of the new zones', () => {
 const c = createEmpty(128), s = newState();
 for (const z of [4, 5, 6] as const) {
  const r = applyEdit(c, s, { t: 'zone', a: { x: 40+z*4, y: 60 }, b: { x: 42+z*4, y: 62 }, z });
  assert.ok(r.ok); assert.equal(c.zones[61*128+41+z*4], z);
 }
});
