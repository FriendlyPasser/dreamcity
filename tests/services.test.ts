import { test } from 'node:test';
import assert from 'node:assert/strict';
import { City, SERVICE_KINDS, createDemo } from '../src/core';
import { analyze, census, newBudgets, newState, serviceBudget, step, SERVICES, UTILITY_CAPACITY } from '../src/sim';
import { applyEdit } from '../src/edits';
import { SAVE_VERSION, migrate, readSave, toStored } from '../src/savefile';
import { inspectBuilding } from '../src/inspect';
import { serviceRows } from '../src/services';

const stripRoad = (c: City, x0: number, y: number, x1: number) => {
 for (let x = x0; x <= x1; x++) c.roads[y * c.size + x] = 1;
};

test('per-service budgets: changing one service affects only its own coverage and monthly upkeep', () => {
 const c = createDemo();
 const base = newState(1);
 const split = newState(1);
 split.budgets = { ...newBudgets(1), police: 1.5, fire: 0.5 };

 const aBase = analyze(c, base, false);
 const aSplit = analyze(c, split, false);

 // Police coverage increases, fire coverage decreases, others stay bit-identical.
 let polDiff = 0, fireDiff = 0;
 for (let i = 0; i < c.size * c.size; i++) {
  if (aSplit.coverage.police[i] !== aBase.coverage.police[i]) polDiff++;
  if (aSplit.coverage.fire[i] !== aBase.coverage.fire[i]) fireDiff++;
  assert.equal(aSplit.coverage.school[i], aBase.coverage.school[i]);
  assert.equal(aSplit.coverage.clinic[i], aBase.coverage.clinic[i]);
  assert.equal(aSplit.coverage.park[i], aBase.coverage.park[i]);
  assert.equal(aSplit.coverage.utility[i], aBase.coverage.utility[i]);
 }
 assert.ok(polDiff > 0, 'raising police budget changes police coverage');
 assert.ok(fireDiff > 0, 'cutting fire budget changes fire coverage');

 // Utility budget independently changes capacity.
 const hiUtil = newState(1);
 hiUtil.budgets = { ...newBudgets(1), utility: 1.5 };
 const aUtil = analyze(c, hiUtil, false);
 assert.equal(aUtil.utility.capacity, Math.round(analyze(c, base, false).utility.capacity * 1.5));

 // Month-end upkeep reflects per-service budget changes accurately.
 const c1 = new City(32), c2 = new City(32);
 stripRoad(c1, 10, 15, 22); stripRoad(c2, 10, 15, 22);
 c1.place('police', 12, 13, 0, 0); c2.place('police', 12, 13, 0, 0);
 c1.place('clinic', 16, 13, 0, 0); c2.place('clinic', 16, 13, 0, 0);
 const s1 = newState(2), s2 = newState(2);
 s2.budgets.police = 1.5;
 for (let d = 0; d < 30; d++) { step(c1, s1); step(c2, s2); }
 const expectedDiff = Math.round(SERVICES.police.upkeep * 0.5);
 assert.equal(s2.ledger.services - s1.ledger.services, expectedDiff);
});

test('budget edit: targeted kind edits only that service; untargeted keeps syncing all', () => {
 const c = createDemo(), s = newState(3);
 const r1 = applyEdit(c, s, { t: 'budget', kind: 'clinic', budget: 1.4 });
 assert.equal(r1.ok, true);
 assert.equal(s.budgets.clinic, 1.4);
 assert.equal(s.budgets.police, 1);
 assert.equal(s.budget, 1);

 const r2 = applyEdit(c, s, { t: 'budget', budget: 0.8 });
 assert.equal(r2.ok, true);
 assert.equal(s.budget, 0.8);
 for (const k of SERVICE_KINDS) assert.equal(s.budgets[k], 0.8);
});

test('facility card reads that service kind budget instead of overall budget', () => {
 const c = new City(32);
 stripRoad(c, 8, 16, 20);
 const util = c.place('utility', 10, 14, 0, 0)!;
 const s = newState(1);
 s.budgets.utility = 1.5;
 const a = analyze(c, s, false);
 const rep = inspectBuilding(c, s, a, util);
 const supplyRow = rep.facility?.find(([k]) => k === '供给');
 assert.equal(supplyRow?.[1], String(Math.round(UTILITY_CAPACITY * 1.5 / 2)));
});

test('save v25 without budgets migrates to unified budget across all services', () => {
 assert.ok(SAVE_VERSION >= 26);
 const c = createDemo(), s = newState(5);
 s.budget = 1.2; s.budgets = newBudgets(1.2);
 const stored = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
 const { budgets: _drop, ...sim25 } = stored.sim as Record<string, unknown>;
 const v25 = { ...stored, version: 25, sim: sim25 };
 const migrated = migrate(v25, SAVE_VERSION) as { version: number; sim: typeof s };
 assert.equal(migrated.version, SAVE_VERSION);
 for (const k of SERVICE_KINDS) assert.equal(serviceBudget(migrated.sim, k), k === 'garbage' ? 1 : 1.2);

 const checked = readSave(v25);
 for (const k of SERVICE_KINDS) assert.equal(checked.sim.budgets[k], k === 'garbage' ? 1 : 1.2);

 const bad = toStored({ city: c.serialize(), sim: { ...s, budgets: { ...s.budgets, police: 99 } }, savedAt: 1 });
 assert.throws(() => readSave(bad));
});

test('serviceRows: education includes secondary coverage and capacity without double counting covered homes', () => {
 const c = new City(64), s = newState(1);
 stripRoad(c, 0, 20, 63);
 const h = c.place('home', 18, 18)!; h.occ = 1;
 c.place('home', 25, 21, 0, 0, { w: 2, d: 2, floors: 4 })!.edu = 1;
 c.place('highschool', 12, 17);
 const row = () => serviceRows(c, s, analyze(c, s, false)).find(r => r.kind === 'school')!;
 const secondary = row();
 assert.equal(secondary.count, 1);
 assert.equal(secondary.capacity, 2400);
 assert.equal(secondary.covered, secondary.total);
 assert.ok(secondary.loadResidents! > 0);
 c.place('school', 20, 18);
 const both = row();
 assert.equal(both.count, 2);
 assert.equal(both.capacity, 3200);
 assert.equal(both.covered, secondary.covered);
 const empty = serviceRows(new City(32), s, null).find(r => r.kind === 'school')!;
 assert.equal(empty.count, 0);
 assert.equal(empty.covered, 0);
 assert.equal(empty.capacity, null);
});

test('serviceRows: reports coverage, capacity/upkeep, and locates underserved district', () => {
 const c = new City(64);
 c.open.fill(1);
 stripRoad(c, 0, 20, 63);
 c.place('utility', 8, 18, 0, 0);
 c.place('police', 12, 18, 0, 0);
 const coveredHome = c.place('home', 14, 18, 0, 0)!;
 coveredHome.occ = 1;
 const farHome = c.place('home', 54, 18, 0, 0)!;
 farHome.occ = 1;

 const s = newState(1);
 const a = analyze(c, s, false);
 const rows = serviceRows(c, s, a);
 const pol = rows.find(r => r.kind === 'police')!;
 assert.equal(pol.count, 1);
 assert.ok(pol.total > 0);
 assert.ok(pol.covered < pol.total, 'farHome is out of police reach');
 assert.equal(pol.upkeep, census(c).upkeepByService.police);
 assert.ok(pol.worst, 'should identify underserved district');
 assert.equal(pol.worst!.spot.id, farHome.id);

 const util = rows.find(r => r.kind === 'utility')!;
 assert.equal(util.layer, null);
 assert.equal(util.capacity, UTILITY_CAPACITY);
 assert.equal(util.covered, util.total);
 assert.equal(util.worst, null);
});
