// #27: the four housing types trade off against each other, dense districts load their schools and clinics, and mixed-use
// districts keep growing. Scenarios come from src/balance.ts (the same ones `npm run balance` prints).
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, type Building } from '../src/core';
import { analyze, newState, demandOf, serviceLoad, serviceCoverage, SERVICES, SERVICE_LOAD, SERVICE_MIN_SHARE, MIXED_HOME_SHARE } from '../src/sim';
import { inspectBuilding } from '../src/inspect';
import { densityScenario, runScenario, type Housing } from '../src/balance';
import { GARBAGE } from '../src/garbage';

const N = 64;
test('extra service lots in the density comparison do not overlap station access roads', () => {
 for (const h of ['medium', 'high'] as const) {
  const { city } = densityScenario(h, { twoSided: true, extraRoad: true, extra: ['school', 'clinic'] });
  const extras = [...city.buildings.values()].filter(b => b.y === 54);
  assert.deepEqual(extras.map(b => b.kind), ['school', 'clinic']);
  for (const b of extras) for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) {
   assert.equal(city.roads[y*city.size+x], 0, `${b.kind} overlaps a road at ${x},${y}`);
  }
 }
});

const put = (c: City, ...a: Parameters<City['place']>): Building => { const b = c.place(...a); assert.ok(b, `placed ${a[0]}`); return b; };
// A street with one school beside a row of full 10-floor Zone-1 residential blocks (each 2×2 × 10 floors), all well inside its reach.
function schoolStreet(towers: number) {
 const c = new City(N); for (let x = 0; x < N; x++) c.roads[20*N+x] = 1;
 put(c, 'utility', 0, 21, 0, 0); put(c, 'utility', 2, 21, 0, 0); put(c, 'utility', 4, 21, 0, 0);
 const school = put(c, 'school', 30, 21, 0, 0);
 const homes: Building[] = []; for (let i = 0; i < towers; i++) homes.push(put(c, 'home', 14+i*3, 18, 0, 0, { w: 2, d: 2, floors: 10 }));
 return { c, school, homes };
}

test('an overloaded school spreads thinner, and a second school restores its coverage', () => {
 const { c, homes } = schoolStreet(6), a = analyze(c), l = a.serviceLoad.school!;
 assert.equal(l.capacity, SERVICE_LOAD.school);
 assert.ok(l.residents > l.capacity, `residents ${l.residents} exceed capacity ${l.capacity}`);
 assert.ok(l.share < 1 && l.share >= SERVICE_MIN_SHARE);
 const h = homes[0], i = h.y*N+h.x, before = a.coverage.school[i];
 // The same homes with half the people: no overload, so coverage at the same tile is higher.
 for (const b of homes) b.occ = .2;
 const light = analyze(c); assert.equal(light.serviceLoad.school!.share, 1); assert.ok(light.coverage.school[i] > before);
 for (const b of homes) b.occ = 1;
 put(c, 'school', 40, 21, 0, 0);
 const two = analyze(c).serviceLoad.school!;
 assert.equal(two.capacity, 2*SERVICE_LOAD.school!); assert.ok(two.share > l.share, 'a second school relieves the load');
});

test('a school with no street does not add capacity', () => {
 const { c } = schoolStreet(6), base = analyze(c).serviceLoad.school!;
 put(c, 'school', 50, 40, 0, 0); // far from any road
 const after = serviceLoad(c, analyze(c).coverage).school!;
 assert.equal(after.capacity, base.capacity);
});

test('the inspect card names the overloaded school and the fix', () => {
 const { c, homes } = schoolStreet(6), s = newState(), a = analyze(c, s);
 const r = inspectBuilding(c, s, a, homes[0]);
 assert.ok(r.reasons.some(t => t.includes('小学超负荷') && t.includes('再建一座小学')), r.reasons.join(' | '));
 put(c, 'school', 40, 21, 0, 0); put(c, 'school', 10, 21, 0, 0);
 const ok = inspectBuilding(c, s, analyze(c, s), homes[0]);
 assert.ok(!ok.reasons.some(t => t.includes('超负荷')), ok.reasons.join(' | '));
});

test('mixed-use demand follows homes even when its own shops out-supply shoppers', () => {
 assert.ok(demandOf({ r: 1, c: -1, i: 0 }, 6) > 0, 'a shop surplus no longer stalls mixed-use');
 assert.equal(demandOf({ r: 1, c: -1, i: 0 }, 6), MIXED_HOME_SHARE);
 assert.ok(demandOf({ r: 1, c: 1, i: 0 }, 6) > demandOf({ r: 1, c: -1, i: 0 }, 6), 'wanted shops lift it');
 assert.ok(demandOf({ r: -.5, c: 1, i: 0 }, 6) < demandOf({ r: 1, c: 1, i: 0 }, 6));
});

// One 12-month run per type on the same district (same roads, services, plants, seed).
const year = new Map<Housing, ReturnType<typeof runScenario>>();
const at12 = (h: Housing) => { if (!year.has(h)) { const { city, sim } = densityScenario(h, { maintainedGarbage: true }); year.set(h, runScenario(city, sim, 12)); } return year.get(h)![11]; };

test('density comparisons keep average trash below five percent of the cap every day of the year', t => {
 for (const h of ['low', 'medium', 'high', 'mixed'] as const) {
  const last = at12(h), rows = year.get(h)!;
  for (const r of rows) {
   assert.ok(r.trash < GARBAGE.trashCap*.05, `${h} month ${r.month}: city trash peak ${r.trash}`);
   assert.ok(r.homeTrash < GARBAGE.trashCap*.05, `${h} month ${r.month}: home trash peak ${r.homeTrash}`);
  }
  t.diagnostic(`${h}: peak city trash ${Math.max(...rows.map(r => r.trash))}, peak home trash ${Math.max(...rows.map(r => r.homeTrash))}, commute ${last.commute}`);
 }
});

test('maintained density pairs retain the same roads and housing zoning', () => {
 for (const extraRoad of [false, true]) for (const twoSided of [false, true]) {
  const mid = densityScenario('medium', { extraRoad, twoSided, maintainedGarbage: true }), mixed = densityScenario('mixed', { extraRoad, twoSided, maintainedGarbage: true });
  assert.deepEqual(mid.city.roads, mixed.city.roads);
  for (let i = 0; i < mid.city.zones.length; i++) assert.equal(mixed.city.zones[i], mid.city.zones[i] === 1 ? 6 : mid.city.zones[i]);
  for (const { city, sim } of [mid, mixed]) {
   assert.equal(sim.budgets.garbage, 1.5); assert.equal(sim.budget, 1);
   const stations = [...city.buildings.values()].filter(b => b.kind === 'garbage'); assert.equal(stations.length, 6);
   for (const b of stations) for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) assert.equal(city.roads[y*city.size+x], 0);
  }
 }
});

test('an empty scenario has zero trash peaks', () => {
 const r = runScenario(new City(64), newState(), 1)[0];
 assert.equal(r.trash, 0); assert.equal(r.homeTrash, 0);
});

test('same district, four housing types: each has its own strength', () => {
 const low = at12('low'), mid = at12('medium'), high = at12('high'), mixed = at12('mixed');
 assert.ok(high.pop > mid.pop && mid.pop > low.pop, `pop low ${low.pop} < medium ${mid.pop} < high ${high.pop}`);
 assert.ok(high.money > mid.money && mid.money > low.money, 'denser housing pays more tax');
 assert.ok(low.happiness > mid.happiness && mid.happiness > high.happiness, 'quieter housing is happier');
 assert.ok(low.utility < high.utility && low.clinic < high.clinic, 'low density loads utilities and clinics least');
 assert.ok(low.school > high.school, 'family cottages have a higher child share than single-heavy highrises');
 assert.ok(high.jobless > mid.jobless, 'high density leaves more workers without a job');
 assert.ok(mixed.commute < mid.commute, `mixed commute ${mixed.commute} < medium ${mid.commute}`);
 assert.ok(mixed.jobs > mid.jobs, 'mixed-use adds its own jobs');
 assert.ok(mixed.pop < mid.pop, 'but houses fewer people than medium density');
 for (const r of [low, mid, high, mixed]) { assert.ok(r.money > 0); assert.equal(r.removed, 0); }
});

test('a mixed-use-only district keeps growing and stays solvent for two years', () => {
 // Before #27 its shop surplus pulled demand negative and it stalled at ~70 residents.
 const { city, sim } = densityScenario('mixed', { jobs: false }), rows = runScenario(city, sim, 24);
 assert.ok(rows[11].pop > 300 && rows[23].pop >= rows[11].pop, `pop m12 ${rows[11].pop} → m24 ${rows[23].pop}`);
 assert.ok(rows.every(r => r.money > 0), 'never bankrupt');
 assert.ok(rows[23].employed > 150, 'its residents work in its own shops');
 // Plain housing with no jobs anywhere does stall: mixed-use is what makes a homes-only district work.
 const plain = densityScenario('medium', { jobs: false }), p = runScenario(plain.city, plain.sim, 12)[11];
 assert.ok(p.pop < rows[11].pop/4, `medium-only ${p.pop} vs mixed-only ${rows[11].pop}`);
});

test('two-sided cottage district overloads its one school; building another relieves it', () => {
 const o = { twoSided: true, extraRoad: true };
 const one = densityScenario('low', o), two = densityScenario('low', { ...o, extra: ['school', 'clinic'] });
 const a = runScenario(one.city, one.sim, 24)[23], b = runScenario(two.city, two.sim, 24)[23];
 assert.ok(a.school > 1, `school load ${a.school.toFixed(2)} over capacity`);
 assert.ok(b.school < 1, `school load ${b.school.toFixed(2)} after a second school`);
 // Relief shows up as a happier city or, since newcomers fill what the new school frees up (#53), as more people at about the
 // same mood: count happy residents.
 assert.ok(b.pop*b.happiness > a.pop*a.happiness, `relief: ${a.pop}×${a.happiness.toFixed(3)} → ${b.pop}×${b.happiness.toFixed(3)}`);
});

test('load is pooled per catchment: a crowded district across town does not thin out a quiet one (PR #38 review)', () => {
 const M = 128, c = new City(M);
 for (let x = 0; x < M; x++) { c.roads[20*M+x] = 1; c.roads[100*M+x] = 1; } // two streets far apart, not connected
 put(c, 'utility', 0, 21, 0, 0); put(c, 'utility', 0, 101, 0, 0);
 put(c, 'school', 30, 21, 0, 0); put(c, 'school', 30, 101, 0, 0);
 const busy: Building[] = []; for (let i = 0; i < 6; i++) busy.push(put(c, 'home', 14+i*3, 18, 0, 0, { w: 2, d: 2, floors: 10 }));
 const quiet = put(c, 'home', 32, 98, 0, 0, { w: 2, d: 2, floors: 2 });
 const s = newState(), a = analyze(c, s), l = a.serviceLoad.school!;
 assert.equal(l.groups.filter(g => g.capacity).length, 2, 'two separate catchments');
 assert.ok(l.share < 1, 'the busy street is over capacity');
 const q = quiet.y*M+quiet.x, raw = serviceCoverage(c, 'school', Math.round(SERVICES.school.radius));
 assert.ok(Math.abs(a.coverage.school[q]-raw[q]) < 1e-6, 'the quiet street keeps its full coverage');
 const b = busy[0].y*M+busy[0].x; assert.ok(a.coverage.school[b] < raw[b], 'the busy street is thinned');
 assert.ok(!inspectBuilding(c, s, a, quiet).reasons.some(t => t.includes('超负荷')), 'no overload warning on the quiet street');
 assert.ok(inspectBuilding(c, s, a, busy[0]).reasons.some(t => t.includes('小学超负荷')));
});
