// #112 step 1 follow-up: ledgerReport paths not hit by ledger.test.ts — the first unsettled month, the fallback breakdown
// used when the last month has no (or stale) detail (pre-v28 saves), and the change note without per-category detail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, SERVICE_KINDS, type Building } from '../src/core';
import { analyze, newState, step, type MonthPoint, type SimState } from '../src/sim';
import { ledgerReport } from '../src/ledger';

const N = 64;
const put = (c: City, ...a: Parameters<City['place']>): Building => { const b = c.place(...a); assert.ok(b); return b; };
const days = (c: City, s: SimState, n: number) => { for (let i = 0; i < n; i++) step(c, s); };
const sum = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);
const pt = (day: number, income: number, upkeep: number): MonthPoint => ({
 day, pop: 50, jobs: 40, employed: 40, jobless: 0, stranded: 0,
 income, upkeep, money: 5000, happiness: .7, commute: 5, food: 50, fed: 1, imports: 0, exports: 0,
});

function town() {
 const c = new City(N);
 for (let x = 0; x < N; x++) c.roads[30 * N + x] = x < 20 ? 2 : x < 45 ? 1 : 3;
 put(c, 'utility', 2, 31); put(c, 'powerplant', 6, 31); put(c, 'police', 12, 31); put(c, 'fire', 15, 31);
 put(c, 'school', 18, 31); put(c, 'clinic', 22, 31); put(c, 'park', 26, 31); put(c, 'tree', 30, 31);
 for (let x = 8; x < 34; x += 2) for (const y of [27, 28, 29]) c.zones[y * N + x] = 1;
 for (let x = 8; x < 20; x += 2) for (const y of [31, 32]) c.zones[y * N + x] = 2;
 for (let x = 22; x < 36; x += 2) for (const y of [31, 32]) c.zones[y * N + x] = 3;
 const s = newState(9);
 s.budgets.police = 1.4;
 return { c, s };
}

function assertReconciles(rep: ReturnType<typeof ledgerReport>, s: SimState) {
 assert.equal(rep.rewardsIncome, 0, 'fallback has no rewards breakdown');
 assert.equal(sum(rep.incomeRows), s.lastIncome);
 assert.equal(rep.totalExpense, s.lastUpkeep);
 assert.equal(sum(rep.expenseRows), s.lastUpkeep);
 assert.equal(rep.incomeRows.find(r => r.id === 'taxR')!.amount, Math.min(s.ledger.tax, s.ledger.taxR));
 assert.equal(rep.incomeRows.find(r => r.id === 'taxC')!.amount + rep.incomeRows.find(r => r.id === 'taxI')!.amount, s.ledger.tax - Math.min(s.ledger.tax, s.ledger.taxR));
 for (const r of rep.expenseRows) assert.equal(sum(r.items), r.amount, `${r.id} items sum to the row`);
 const svc = SERVICE_KINDS.reduce((a, k) => a + rep.expenseRows.find(r => r.id === k)!.amount, 0) + (rep.expenseRows.find(r => r.id === 'freight')?.amount ?? 0);
 assert.equal(svc, s.ledger.services);
}

test('first month is unsettled: zero breakdown, "首月进行中", and the wait-two-months change note', () => {
 const { c, s } = town();
 days(c, s, 10);
 const rep = ledgerReport(c, s, analyze(c, s));
 assert.equal(rep.settled, false);
 assert.equal(rep.monthLabel, '首月进行中');
 assert.deepEqual([rep.totalIncome, rep.totalExpense, rep.net], [0, 0, 0]);
 for (const r of [...rep.incomeRows, ...rep.expenseRows]) assert.equal(r.amount, 0, r.id);
 assert.equal(rep.mtd.elapsedDays, 10);
 assert.equal(rep.changeNote, '满两个月后即可对照变化最大的一类收支。');
 // One settled month with detail: the change note compares it against this month's projection.
 days(c, s, 30);
 assert.match(ledgerReport(c, s, analyze(c, s)).changeNote, /^本月预计与\d+ 月相比/);
});

test('pre-v28 history without detail falls back to a breakdown that reconciles strictly to s.ledger', () => {
 const { c, s } = town();
 days(c, s, 60);
 const withDetail = ledgerReport(c, s, analyze(c, s));
 s.history = s.history.map(({ detail: _d, ...p }) => p);
 for (const a of [analyze(c, s), null]) {
  const rep = ledgerReport(c, s, a);
  assert.equal(rep.settled, true);
  assertReconciles(rep, s);
  // Taxes on residents, roads and trees are booked per category in s.ledger, so they match the detailed report exactly.
  for (const id of ['taxR', 'fares']) assert.equal(rep.incomeRows.find(r => r.id === id)!.amount, withDetail.incomeRows.find(r => r.id === id)!.amount, id);
  for (const id of ['roads', 'trees', 'transit']) assert.equal(rep.expenseRows.find(r => r.id === id)!.amount, withDetail.expenseRows.find(r => r.id === id)!.amount, id);
  assert.ok(rep.incomeRows.every(r => r.spark.length === 2 && r.spark[0] === 0), 'months without detail spark as 0, except the last one');
 }
});

test('stale detail (totals no longer match lastIncome/lastUpkeep) is ignored in favour of s.ledger', () => {
 const { c, s } = town();
 days(c, s, 60);
 s.ledger.tax += 120; s.ledger.taxR += 40; s.lastIncome += 120;
 s.ledger.roads += 30; s.lastUpkeep += 30;
 const rep = ledgerReport(c, s, analyze(c, s));
 assertReconciles(rep, s);
 assert.equal(rep.expenseRows.find(r => r.id === 'roads')!.amount, s.ledger.roads);
});

test('change note without per-category detail compares month totals', () => {
 const c = new City(N), s = newState(1);
 s.day = 60;
 const note = (a: MonthPoint, b: MonthPoint) => { s.history = [a, b]; return ledgerReport(c, s).changeNote; };
 assert.equal(note(pt(30, 500, 300), pt(60, 500, 300)), '近两个月总收支基本持平。');
 assert.equal(note(pt(30, 500, 300), pt(60, 1700, 400)), '上月与前月相比，变化最大的是「月总收入」：+¥1,200。');
 assert.equal(note(pt(30, 500, 300), pt(60, 450, 2300)), '上月与前月相比，变化最大的是「月总支出」：+¥2,000。');
 assert.equal(note(pt(30, 2000, 300), pt(60, 500, 300)), '上月与前月相比，变化最大的是「月总收入」：−¥1,500。');
});
