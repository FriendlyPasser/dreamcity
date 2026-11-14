import test from 'node:test';
import assert from 'node:assert/strict';
import { City, uses, type Building } from '../src/core';
import {
 ADULT_LABOR_PARTICIPATION,
 BASELINE_WORKER_SHARE,
 CLINIC_LOAD_WEIGHT,
 DEFAULT_AGE_BY_ZONE,
 SCHOOL_LOAD_SCALE,
 dotAge,
 readAge,
 serviceDemandOf,
 workersOf,
 workforceShareOf,
} from '../src/age';
import { analyze, census, computeDemand, newState } from '../src/sim';
import { APPL_CHAIN, DAILY_CHAIN, balanceChains } from '../src/chains';
import { chainRole } from '../src/goods';
import { gateRoutes, roadAccess, roadComponents } from '../src/traffic';
import { ECON } from '../src/wages';

const N = 64;
const road = (c: City, x0: number, x1: number, y: number) => { for (let x = x0; x <= x1; x++) c.roads[y * c.size + x] = 1; };
const put = (c: City, ...a: Parameters<City['place']>): Building => { const b = c.place(...a); assert.ok(b, `placed ${a[0]}`); return b; };

test('cohort kernel constants, readAge zero-alloc path, and worker math', () => {
 assert.equal(ADULT_LABOR_PARTICIPATION, 11 / 12);
 assert.ok(Math.abs(BASELINE_WORKER_SHARE - 0.55) < 1e-15);
 assert.equal(SCHOOL_LOAD_SCALE * DEFAULT_AGE_BY_ZONE[1][0], 1);
 assert.ok(Math.abs(dotAge(DEFAULT_AGE_BY_ZONE[1], CLINIC_LOAD_WEIGHT) - 1) < 1e-12);

 const custom: readonly [number, number, number] = [0.4, 0.4, 0.2];
 const valid = { kind: 'home' as const, age: [0.4, 0.4, 0.2] as [number, number, number] };
 assert.equal(readAge(valid), valid.age);
 assert.deepEqual(readAge({ kind: 'home', age: undefined }), DEFAULT_AGE_BY_ZONE[1]);
 assert.deepEqual(readAge({ kind: 'home', age: [2, 2, 0] }), [0.5, 0.5, 0]);
 assert.deepEqual(readAge({ kind: 'home', age: [Number.NaN, -1, 0] }), DEFAULT_AGE_BY_ZONE[1]);

 const c = new City(N); road(c, 0, N - 1, 20);
 const senior = put(c, 'home', 4, 18, 0, 0, { w: 2, d: 2, floors: 4 }); senior.age = [0, 0, 1]; senior.occ = 1;
 const adult = put(c, 'home', 8, 18, 0, 0, { w: 2, d: 2, floors: 4 }); adult.age = [0, 1, 0]; adult.occ = 1;
 assert.equal(workforceShareOf(senior), 0);
 assert.equal(workersOf(senior), 0);
 assert.equal(workersOf(adult), Math.round(uses(adult).r * (11 / 12)));
 assert.equal(dotAge(custom, [1, 2, 3]), 0.4 + 0.8 + 0.6);
});

test('school and clinic serviceLoad scale by cohort and match across cached and uncached analyze', () => {
 const runCohort = (age: [number, number, number], floors = 10, count = 4) => {
  const c = new City(N); road(c, 0, N - 1, 20);
  put(c, 'utility', 2, 21, 0, 0);
  put(c, 'school', 26, 21, 0, 0);
  put(c, 'clinic', 28, 21, 0, 0);
  const homes: Building[] = [];
  for (let i = 0; i < count; i++) {
   const h = put(c, 'home', 14 + i * 3, 18, 0, 0, { w: 2, d: 2, floors });
   h.occ = 1; h.age = age;
   homes.push(h);
  }
  const s = newState(7);
  const cached = analyze(c, s, true);
  const uncached = analyze(c, s, false);
  return { c, homes, cached, uncached };
 };

 const children = runCohort([0.50, 0.40, 0.10]);
 const balanced = runCohort([0.22, 0.60, 0.18]);
 const seniors = runCohort([0.05, 0.25, 0.70]);

 // Cached and uncached analyze() compute identical school & clinic loads and coverages.
 for (const run of [children, balanced, seniors]) {
  assert.deepEqual(run.cached.serviceLoad.school, run.uncached.serviceLoad.school);
  assert.deepEqual(run.cached.serviceLoad.clinic, run.uncached.serviceLoad.clinic);
  assert.deepEqual(run.cached.coverage.school, run.uncached.coverage.school);
  assert.deepEqual(run.cached.coverage.clinic, run.uncached.coverage.clinic);
 }

 const schoolRes = (r: ReturnType<typeof runCohort>) => r.cached.serviceLoad.school!.residents;
 const clinicRes = (r: ReturnType<typeof runCohort>) => r.cached.serviceLoad.clinic!.residents;
 assert.ok(schoolRes(children) > schoolRes(balanced) && schoolRes(balanced) > schoolRes(seniors));
 assert.ok(clinicRes(seniors) > clinicRes(balanced) && clinicRes(balanced) > clinicRes(children));

 // At identical resident count (640 pop < 800 base clinic capacity), only the senior-heavy district overloads its clinic.
 assert.equal(balanced.cached.serviceLoad.clinic!.share, 1);
 assert.ok(seniors.cached.serviceLoad.clinic!.share < 1, 'senior cohort clinic load exceeds 800 capacity');
 const tile = seniors.homes[0].y * N + seniors.homes[0].x;
 assert.ok(seniors.cached.coverage.clinic[tile] < balanced.cached.coverage.clinic[tile]);
 assert.equal(serviceDemandOf(balanced.homes[0], 'fire'), uses(balanced.homes[0]).r);
});

test('senior-heavy district has fewer workers, lower demand ratio against jobs, zero wages, and lower residential tax', () => {
 const runEcon = (age: [number, number, number]) => {
  const c = new City(N); road(c, 0, N - 1, 20);
  put(c, 'utility', 2, 21, 0, 0);
  const h = put(c, 'home', 8, 18, 0, 0, { w: 2, d: 2, floors: 4 }); h.occ = 1; h.age = age;
  const shop = put(c, 'shop', 14, 21, 0, 0, { w: 2, d: 2, floors: 2 }); shop.occ = 1;
  const s = newState(7), a = analyze(c, s), cen = census(c);
  return { h, a, cen, dem: computeDemand(cen, s.taxes, 0.5) };
 };

 const adult = runEcon([0, 1, 0]), senior = runEcon([0, 0, 1]);
 assert.equal(senior.cen.pop, adult.cen.pop);
 assert.equal(senior.cen.workers, 0);
 assert.equal(senior.a.traffic.employment.workers, 0);
 assert.equal(adult.cen.workers, adult.a.traffic.employment.workers);
 assert.ok(adult.cen.workers > 0);
 assert.ok(senior.dem.i < adult.dem.i);

 const seniorHome = senior.a.econ.homes.get(senior.h.id)!;
 const adultHome = adult.a.econ.homes.get(adult.h.id)!;
 assert.equal(seniorHome.wages, 0);
 assert.ok(Math.abs(seniorHome.income - uses(senior.h).r * ECON.base) < 1e-9);
 assert.ok(adultHome.wages > 0);
 assert.ok(senior.a.econ.stats.taxR < adult.a.econ.stats.taxR);
});

test('daily and appl commodity demand scale with ageWeights in chainRole and balanceChains', () => {
 const c = new City(N); road(c, 0, N - 1, 20);
 const adultHome = put(c, 'highrise', 4, 18, 0, 0, { w: 2, d: 2, floors: 2 }); adultHome.age = [0.1, 0.8, 0.1];
 const childHome = put(c, 'highrise', 8, 18, 0, 0, { w: 2, d: 2, floors: 2 }); childHome.age = [0.6, 0.3, 0.1];
 const seniorHome = put(c, 'highrise', 12, 18, 0, 0, { w: 2, d: 2, floors: 2 }); seniorHome.age = [0.1, 0.2, 0.7];

 for (const chain of [DAILY_CHAIN, APPL_CHAIN]) {
  const aNeed = chainRole(chain, adultHome).need;
  const cNeed = chainRole(chain, childHome).need;
  const sNeed = chainRole(chain, seniorHome).need;
  assert.ok(aNeed > sNeed && aNeed > cNeed, `${chain.id}: adult ${aNeed} > senior ${sNeed} & child ${cNeed}`);
 }

 const bal = (age: [number, number, number]) => {
  const city = new City(N); road(city, 0, N - 1, 20);
  const h = put(city, 'highrise', 6, 18, 0, 0, { w: 2, d: 2, floors: 2 }); h.age = age;
  put(city, 'shop', 12, 21, 0, 0, { w: 2, d: 2, floors: 1 });
  const g = gateRoutes(city);
  return balanceChains(city, roadComponents(city), roadAccess(city, 3), r => g.dist[r] >= 0, true);
 };
 const bAdult = bal([0.1, 0.8, 0.1]), bChild = bal([0.6, 0.3, 0.1]), bSenior = bal([0.1, 0.2, 0.7]);
 assert.ok(bAdult.daily.stats.need > bChild.daily.stats.need && bAdult.daily.stats.need > bSenior.daily.stats.need);
 assert.ok(bAdult.appl.stats.need > bChild.appl.stats.need && bAdult.appl.stats.need > bSenior.appl.stats.need);
 assert.equal(bAdult.food.stats.need, bChild.food.stats.need);
});
