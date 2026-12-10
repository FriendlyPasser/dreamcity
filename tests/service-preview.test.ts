import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, SERVICE_KINDS } from '../src/core';
import { analyze, newState, roadDistance, serviceCoverage, kindLoad, SERVICE_MIN_SHARE } from '../src/sim';
import { servicePreview } from '../src/inspect';
import { serviceSpot } from '../src/edits';
import { LAYERS } from '../src/tools';
import { effectiveCoverage } from '../src/sim';
import { isIncidentKind } from '../src/incidents';

// One street, one school, a row of tall homes along it: 2400 residents in the school's catchment.
function overloaded() {
 const c = new City(64);
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 c.place('school', 10, 18);
 const homes = [];
 for (let x = 0; x <= 26; x += 2) homes.push(c.place('home', x, 21, 0, 0, { w: 2, d: 2, floors: 12 })!);
 const raw = serviceCoverage(c, 'school', 18);
 const dist = roadDistance(c);
 const total = kindLoad(c, 'school', raw, dist)!.residents;
 for (const h of homes) h.occ = 2400/total;
 return c;
}
const near = (a: number, b: number, eps = 1e-5) => Math.abs(a-b) < eps;

test('reviewer case: one overloaded school is cut to 50%, a second lifts it to about 67%, and the preview says so', () => {
 const c = overloaded(), s = newState(1);
 const a = analyze(c, s), load = a.serviceLoad.school!;
 assert.ok(Math.abs(load.residents-2400) <= 1, `residents ${load.residents}`);
 assert.equal(load.share, SERVICE_MIN_SHARE);
 const raw = serviceCoverage(c, 'school', 18), home = 21*64+4;
 assert.ok(near(a.coverage.school[home], raw[home]*.5));

 const p = servicePreview(c, 'school', s.budget, a.dist, { x: 12, y: 18 }, a.coverage.school);
 assert.equal(p.load!.capacity, 1600);
 assert.ok(near(p.load!.share, 1600/p.load!.residents, 1e-3));
 assert.ok(Math.abs(p.load!.share-2/3) < .01, `share ${p.load!.share}`);
 // Old school's area improves too (it was the bug: max(current, raw new reach) missed this).
 assert.ok(p.cov[home] > a.coverage.school[home]+.05);
 assert.ok(p.changed.includes(home));
 // Not the unscaled reach of the new facility.
 const fresh = serviceCoverage(c, 'school', 18, [{ x: 12, y: 18, w: 2, d: 2 }], false);
 assert.ok(p.cov[21*64+12] < fresh[21*64+12]-.2);

 c.place('school', 12, 18);
 const after = analyze(c, s);
 assert.ok(Math.abs(after.serviceLoad.school!.share-2/3) < .01);
 for (let i = 0; i < p.cov.length; i++) assert.ok(near(p.cov[i], after.coverage.school[i]), `cell ${i}: ${p.cov[i]} vs ${after.coverage.school[i]}`);
});

test('secondary preview uses its own coverage channel and leaves primary coverage untouched', () => {
 const c = new City(64), s = newState(1);
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 c.place('school', 4, 18);
 const a = analyze(c, s), primary = a.coverage.school.slice();
 const p = servicePreview(c, 'highschool', 1, a.dist, { x: 42, y: 17 }, a.coverage.highschool);
 assert.equal(p.kind, 'highschool');
 assert.equal(LAYERS.find(([kind]) => kind === p.kind)![1], '中学覆盖');
 assert.deepEqual(a.coverage.school, primary);
 assert.ok(primary[18*64+4] > p.cov[18*64+4]);
 c.place('highschool', 42, 17);
 const after = analyze(c, s);
 assert.deepEqual(after.coverage.school, primary);
 assert.deepEqual(p.cov, after.coverage.highschool);
});

test('preview equals the simulated coverage after placement, for every capped service on the demo city', () => {
 const c = createDemo(), s = newState(3);
 const a = analyze(c, s), n = c.size;
 let checked = 0;
 for (const kind of SERVICE_KINDS) {
  if (kind === 'utility') continue;
  s.money = 1e9; s.milestone = 5;
  // First free street-front spot scanning from the centre outwards along rows.
  let spot: { x: number; y: number } | null = null;
  for (let y = n/2|0; y < n-2 && !spot; y++) for (let x = 0; x < n-2; x++) if (serviceSpot(c, s, kind, { x, y }).ok) { spot = { x, y }; break; }
  assert.ok(spot, kind);
  const p = servicePreview(c, kind, s.budget, a.dist, spot!, a.coverage[kind], a.traffic.cost);
  const copy = City.from(c.serialize());
  copy.place(kind, spot!.x, spot!.y);
  const after = isIncidentKind(kind) ? effectiveCoverage(copy, kind, s.budget, a.dist, [], undefined, a.traffic.cost).cov : analyze(copy, s).coverage[kind];
  for (let i = 0; i < p.cov.length; i++) if (!near(p.cov[i], after[i])) assert.fail(`${kind} cell ${i}: ${p.cov[i]} vs ${after[i]}`);
  checked++;
 }
 assert.equal(checked, 6);
});
