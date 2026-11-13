// #112 step 1: understandable ledger, exact category reconciliation, MTD projection, 3-month forecast & depletion alert, and v28 save migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, SERVICE_KINDS, type Building } from '../src/core';
import { analyze, newState, step, type MonthPoint, type SimState } from '../src/sim';
import { ROAD_LEVELS } from '../src/roads';
import { ledgerReport, cashForecast } from '../src/ledger';
import { readSave, toStored, migrate, encodeSaveFile, decodeSaveFile, SAVE_VERSION, SaveContentError } from '../src/savefile';

const N = 64;
const put = (c: City, ...a: Parameters<City['place']>): Building => { const b = c.place(...a); assert.ok(b); return b; };
const days = (c: City, s: SimState, n: number) => { for (let i = 0; i < n; i++) step(c, s); };

function townWithVariety() {
 const c = new City(N);
 for (let x = 0; x < 64; x++) c.roads[30 * N + x] = x < 20 ? 2 : x < 45 ? 1 : 3;
 put(c, 'utility', 2, 31);
 put(c, 'powerplant', 6, 31);
 put(c, 'police', 12, 31);
 put(c, 'fire', 15, 31);
 put(c, 'school', 18, 31);
 put(c, 'clinic', 22, 31);
 put(c, 'park', 26, 31);
 put(c, 'tree', 30, 31); put(c, 'tree', 31, 31); put(c, 'tree', 32, 31);
 for (let x = 8; x < 34; x += 2) { c.zones[27 * N + x] = 1; c.zones[28 * N + x] = 1; c.zones[29 * N + x] = 1; }
 for (let x = 8; x < 20; x += 2) { c.zones[31 * N + x] = 2; c.zones[32 * N + x] = 2; }
 for (let x = 22; x < 36; x += 2) { c.zones[31 * N + x] = 3; c.zones[32 * N + x] = 3; }
 const s = newState(9);
 s.budgets.police = 1.4;
 s.budgets.park = 0.7;
 return { c, s };
}

test('categorized income and expenses sum strictly to ledger totals and itemized rows reconcile', () => {
 const { c, s } = townWithVariety();
 days(c, s, 60);
 const rep = ledgerReport(c, s, analyze(c, s));
 assert.equal(rep.settled, true);
 const incSum = rep.incomeRows.reduce((a, r) => a + r.amount, 0);
 const expSum = rep.expenseRows.reduce((a, r) => a + r.amount, 0);
 assert.equal(incSum, rep.totalIncome);
 assert.equal(rep.recurringIncome, s.lastIncome);
 assert.equal(rep.totalIncome, s.lastIncome + rep.rewardsIncome);
 assert.equal(expSum, rep.totalExpense);
 assert.equal(expSum, s.lastUpkeep);

 const roadRow = rep.expenseRows.find(r => r.id === 'roads')!;
 assert.equal(roadRow.items.reduce((a, it) => a + it.amount, 0), roadRow.amount);
 const expectedRoadFloat = 20 * ROAD_LEVELS[2].upkeep + 25 * ROAD_LEVELS[1].upkeep + 19 * ROAD_LEVELS[3].upkeep;
 assert.ok(Math.abs(roadRow.amount - Math.round(expectedRoadFloat)) <= 1);

 const svcSum = SERVICE_KINDS.reduce((a, k) => {
  const row = rep.expenseRows.find(r => r.id === k)!;
  assert.equal(row.items.reduce((x, it) => x + it.amount, 0), row.amount, `service ${k} items sum matches row`);
  return a + row.amount;
 }, 0) + (rep.expenseRows.find(r => r.id === 'freight')?.amount ?? 0);
 assert.equal(svcSum, s.ledger.services);

 // 12-month sparkline series matches up to 12 recorded months.
 assert.equal(rep.incomeRows[0].spark.length, 2);
});

test('month-to-date tracks accrued tax/days and projects month-end balance', () => {
 const c = createDemo(), s = newState(7);
 days(c, s, 45);
 const rep = ledgerReport(c, s, analyze(c, s));
 assert.equal(rep.mtd.elapsedDays, 15);
 assert.equal(rep.mtd.totalDays, 30);
 assert.ok(rep.mtd.incomeSoFar >= 0 && rep.mtd.upkeepSoFar >= 0);
 assert.equal(rep.mtd.projectedNet, rep.mtd.projectedIncome - rep.mtd.projectedUpkeep);
 assert.equal(rep.mtd.projectedEndMoney, s.money + rep.mtd.projectedNet);

 const freeSim = { ...s, free: 1 };
 assert.equal(ledgerReport(c, freeSim).mtd.projectedEndMoney, null);
});

test('3-month average forecast projects 6-month balance and flags depletion within 6 months (excluding free build)', () => {
 const makePt = (day: number, income: number, upkeep: number): MonthPoint => ({
  day, pop: 50, jobs: 40, employed: 40, jobless: 0, stranded: 0,
  income, upkeep, money: 5000, happiness: 0.7, commute: 5, food: 50, fed: 1, imports: 0, exports: 0,
 });
 const s = newState(1);
 s.day = 90;
 s.money = 1000;
 s.history = [makePt(30, 100, 300), makePt(60, 100, 400), makePt(90, 100, 500)]; // avgNet = (-200 -300 -400)/3 = -300
 const fDef = cashForecast(s);
 assert.equal(fDef.avgNet, -300);
 assert.equal(fDef.projectedMoney6m, 1000 - 1800);
 assert.equal(fDef.alreadyOut, false);
 assert.equal(fDef.depletionMonths, 4); // ceil(1000 / 300) = 4
 assert.match(fDef.depletionMonthLabel, /月$/);

 // Surplus yields no depletion alert.
 const sOk = { ...s, history: [makePt(30, 500, 200), makePt(60, 500, 200), makePt(90, 500, 200)] };
 assert.equal(cashForecast(sOk).depletionMonths, null);
 assert.equal(cashForecast(sOk).projectedMoney6m, 1000 + 1800);

 // Deficit beyond 6 months stays silent on alert.
 const sSlow = { ...s, money: 5000 };
 assert.equal(cashForecast(sSlow).depletionMonths, null);

 // Already <= 0 sets alreadyOut.
 const sZero = { ...s, money: 0 };
 assert.equal(cashForecast(sZero).alreadyOut, true);

 // Free build disables forecast alert and end-money projection.
 const sFree = { ...s, free: 1 };
 assert.equal(cashForecast(sFree).projectedMoney6m, null);
 assert.equal(cashForecast(sFree).depletionMonths, null);
 assert.equal(cashForecast(sFree).alreadyOut, false);
});

test('changeNote highlights the category with the largest change between settled months', () => {
 const { c, s } = townWithVariety();
 days(c, s, 60);
 // Add 2 large hospitals (+600/mo -> massive clinic delta) for the third month (past month-1 milestones).
 put(c, 'hospital', 40, 31);
 put(c, 'hospital', 44, 31);
 days(c, s, 30);
 const rep = ledgerReport(c, s, analyze(c, s));
 assert.match(rep.changeNote, /医疗支出/);
});

test('SAVE_VERSION 28 migrates v27 saves cleanly and round-trips history.detail while rejecting invalid detail fields', () => {
 const c = createDemo(), s = newState(7);
 days(c, s, 60);
 assert.ok(s.history[1].detail, 'v28 records MonthBreakdown detail');

 const back = decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 1 }));
 assert.deepEqual(back.sim.history, s.history);

 const v27 = structuredClone(toStored({ city: c.serialize(), sim: s, savedAt: 1 }));
 v27.version = 27;
 delete (v27.sim as Partial<SimState>).bookMore;
 (v27.sim.history[0] as MonthPoint).detail = undefined;
 const migrated = migrate(v27, SAVE_VERSION) as { version: number; sim: SimState };
 assert.equal(migrated.version, SAVE_VERSION);
 const loaded = readSave(v27);
 assert.equal(loaded.sim.history.length, 2);
 // Fallback breakdown still reconciles on v27 saves without MonthPoint.detail
 const fallbackRep = ledgerReport(City.from(loaded.city), loaded.sim);
 assert.equal(fallbackRep.expenseRows.reduce((a, r) => a + r.amount, 0), loaded.sim.lastUpkeep);

 const bad = structuredClone(toStored({ city: c.serialize(), sim: s, savedAt: 1 }));
 (bad.sim.history[0].detail as { roads: unknown }).roads = -5;
 assert.throws(() => readSave(bad), (e: unknown) => e instanceof SaveContentError && e.kind === 'corrupt' && /detail\.roads/.test(e.detail));
});
