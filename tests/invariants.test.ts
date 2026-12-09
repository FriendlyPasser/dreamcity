import test from 'node:test';
import assert from 'node:assert/strict';
import { City, uses, occOf, housesPeople, ZONE_OF } from '../src/core';
import { newState, step, addFloor, apportion, pinFree, type SimState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { normalizeAge, defaultAgeOf } from '../src/age';
import { LOAN_TIER_ORDER, LOAN_TIERS, settleLoansMonthEnd, installmentFor, type ActiveLoan } from '../src/loans';
import { addInstallment, settleInstallments, INSTALLMENT_MONTHS } from '../src/installments';
import { planTransit } from '../src/transit';

const exactPop = (city: City) => {
 let p = 0;
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) p += uses(b).r * occOf(b);
 return p;
};

const avenue = (size = 32) => {
 const city = new City(size);
 for (let x = 0; x < size; x++) city.roads[(size / 2) * size + x] = 1;
 return city;
};

test('apportion: non-negative integer parts sum to round(target) when some weight is positive', () => {
 for (const [t, w] of [[10, [1, 2, 3]], [1, [0, 0, 0]], [7, [0, 0, 1]], [100, [1, 1, 1]], [5, [2, 3, 5, 7]], [0, [1, 2]]] as [number, number[]][]) {
  const out = apportion(t, w);
  assert.equal(out.length, w.length);
  assert.ok(out.every(n => Number.isInteger(n) && n >= 0 && Number.isFinite(n)));
  if (t > 0 && w.some(x => x > 0)) assert.equal(out.reduce((a, b) => a + b, 0), Math.round(t));
 }
});

test('normalizeAge: finite non-negative shares sum to 1', () => {
 for (const [c, a, s] of [[0, 0, 0], [1, 0, 0], [0.2, 0.5, 0.3], [2, 3, 5], [-1, 0.5, 0.5]]) {
  const n = normalizeAge(c, a, s);
  assert.ok(n.every(v => Number.isFinite(v) && v >= -1e-12));
  assert.ok(Math.abs(n[0] + n[1] + n[2] - 1) < 1e-12);
 }
});

test('loans: scheduled principal payments sum to the original principal', () => {
 for (const tier of LOAN_TIER_ORDER) {
  const spec = LOAN_TIERS[tier];
  let loan: ActiveLoan = { id: 1, tier, remaining: spec.principal, monthsLeft: spec.months, borrowedDay: 0 };
  let paid = 0;
  for (let m = 0; m < spec.months + 2; m++) {
   const inst = installmentFor(loan);
   assert.ok(Number.isInteger(inst.principal) && inst.principal >= 0);
   assert.ok(Number.isInteger(inst.interest) && inst.interest >= 0);
   const settled = settleLoansMonthEnd([loan]);
   paid += settled.principalPaid;
   if (!settled.remaining.length) {
    assert.equal(paid, spec.principal, `${tier} principal conserved`);
    break;
   }
   assert.ok(settled.remaining[0].remaining > 0 && settled.remaining[0].monthsLeft > 0);
   loan = settled.remaining[0];
  }
 }
});

test('installments: payments sum to the marked-up total within the term', () => {
 for (const cost of [2600, 3000, 12345]) {
  const s = newState();
  addInstallment(s, 'x', cost);
  const total = s.installments[0].total;
  let paid = 0, months = 0;
  while (s.installments.length && months < INSTALLMENT_MONTHS + 3) {
   const r = settleInstallments(s.installments);
   paid += r.paid;
   s.installments = r.remaining;
   months++;
  }
  assert.equal(s.installments.length, 0);
  assert.equal(paid, total);
  assert.ok(months <= INSTALLMENT_MONTHS);
 }
});

test('erasing an occupied home records the residents as movedOut, and undo restores both', () => {
 const city = avenue();
 const home = city.place('home', 4, 14, 0, 0, { w: 2, d: 2, floors: 3 })!;
 home.occ = 1;
 home.age = defaultAgeOf('home');
 const sim = newState();
 const before = exactPop(city);
 const pre = beginUndo(city, sim, { t: 'erase', id: home.id });
 const r = applyEdit(city, sim, { t: 'erase', id: home.id });
 assert.equal(r.ok, true);
 assert.equal(exactPop(city), 0);
 assert.ok(Math.abs(sim.popFlow.movedOut - before) < 1e-9, `movedOut ${sim.popFlow.movedOut} vs pop ${before}`);
 assert.ok(Math.abs(sim.yearFlow.movedOut - before) < 1e-9);
 const rec = finishUndo(city, sim, pre!);
 const u = applyEdit(city, sim, { t: 'undo', rec });
 assert.equal(u.ok, true);
 assert.ok(city.buildings.has(home.id));
 assert.ok(Math.abs(exactPop(city) - before) < 1e-9);
 assert.equal(sim.popFlow.movedOut, 0);
 assert.equal(sim.yearFlow.movedOut, 0);
});

test('abandoning a low-occupancy home records the remaining residents as movedOut', () => {
 const city = new City(32);
 for (let x = 0; x < 32; x++) city.roads[16 * 32 + x] = 1;
 city.place('utility', 2, 14);
 const home = city.place('home', 8, 14, 0, 0, { w: 2, d: 2, floors: 2 })!;
 home.occ = 0.15;
 home.age = defaultAgeOf('home');
 const sim = newState(1);
 let removed = false, leak = 0;
 for (let i = 0; i < 500 && !removed; i++) {
  if (city.buildings.has(home.id)) home.occ = Math.min(home.occ ?? 1, 0.15);
  const before = exactPop(city), out0 = sim.yearFlow.movedOut, still = city.buildings.has(home.id);
  step(city, sim);
  if (still && !city.buildings.has(home.id)) {
   removed = true;
   leak = (before - exactPop(city)) - (sim.yearFlow.movedOut - out0);
  }
 }
 assert.equal(removed, true);
 assert.ok(Math.abs(leak) < 1e-6, `leak ${leak}`);
});

test('adding a floor keeps the current headcount; new rooms stay empty for newcomers', () => {
 const city = avenue(64);
 const home = city.place('home', 10, 30, 0, 0, { w: 2, d: 2, floors: 2 })!;
 home.occ = 0.95;
 home.age = defaultAgeOf('home');
 const head = exactPop(city);
 addFloor(home);
 assert.equal(home.floors, 3);
 assert.ok(Math.abs(exactPop(city) - head) < 1e-9, `pop ${head} -> ${exactPop(city)}`);
 assert.ok((home.occ ?? 1) < 0.95);
});

test('demolishing a stop drops it from its line; a rebuilt stop does not silently rejoin; undo restores the line', () => {
 const city = new City(32);
 for (let x = 2; x < 20; x++) city.roads[8 * 32 + x] = 1;
 const s1 = city.place('stop', 4, 7)!;
 const s2 = city.place('stop', 10, 7)!;
 const s3 = city.place('stop', 16, 7)!;
 const sim = newState();
 sim.money = 50000;
 sim.milestone = 10;
 sim.free = 1;
 pinFree(sim);
 assert.equal(applyEdit(city, sim, { t: 'line', line: { id: 0, name: '1', color: 0, stops: [s1.id, s2.id, s3.id] } }).ok, true);
 const pre = beginUndo(city, sim, { t: 'erase', id: s2.id });
 assert.equal(applyEdit(city, sim, { t: 'erase', id: s2.id }).ok, true);
 assert.deepEqual(sim.lines[0].stops, [s1.id, s3.id]);
 const plan = planTransit(city, sim.lines, 1, sim.lanes, sim.tracks, sim.tunnels);
 assert.equal(plan.lines[0].ok, true);
 const neo = city.place('stop', 10, 7)!;
 assert.equal(sim.lines[0].stops.includes(neo.id), false);
 city.remove(neo.id);
 const rec = finishUndo(city, sim, pre!);
 assert.equal(applyEdit(city, sim, { t: 'undo', rec }).ok, true);
 assert.ok(city.buildings.has(s2.id));
 assert.deepEqual(sim.lines[0].stops, [s1.id, s2.id, s3.id]);
});

test('tree/zone/road apply then undo restores roads, zones, cells, buildings and money', () => {
 const snap = (city: City, sim: SimState) => JSON.stringify({
  roads: [...city.roads], zones: [...city.zones], cells: [...city.cells],
  buildings: [...city.buildings.values()].map(b => ({ id: b.id, kind: b.kind, x: b.x, y: b.y })),
  money: sim.money, lines: sim.lines, loans: sim.loans,
 });
 const city = avenue();
 const sim = newState();
 sim.money = 50000;
 for (const e of [
  { t: 'tree', p: { x: 4, y: 14 } },
  { t: 'zone', a: { x: 4, y: 18 }, b: { x: 7, y: 20 }, z: 1 },
  { t: 'road', a: { x: 2, y: 12 }, b: { x: 8, y: 12 } },
 ] as Edit[]) {
  const before = snap(city, sim);
  const pre = beginUndo(city, sim, e);
  const r = applyEdit(city, sim, e);
  assert.equal(r.ok, true, r.msg);
  const rec = finishUndo(city, sim, pre!);
  const u = applyEdit(city, sim, { t: 'undo', rec });
  assert.equal(u.ok, true, u.msg);
  assert.equal(snap(city, sim), before, e.t);
 }
});
