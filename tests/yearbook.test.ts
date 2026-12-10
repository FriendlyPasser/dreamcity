import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, step, census, type MonthPoint } from '../src/sim';
import { buildYearReport, ENTRY_SHARE, noYearFlow, schoolEntrants, yearParagraph } from '../src/yearbook';
import { applyEdit, beginUndo, finishUndo } from '../src/edits';
import { decodeSaveFile, encodeSaveFile, migrate, readSave, SAVE_VERSION, toStored } from '../src/savefile';
import { noFundingSpend } from '../src/funding';

const point = (day: number): MonthPoint => ({ day, pop: 20, jobs: 0, employed: 0, jobless: 0, stranded: 0, income: 100, upkeep: 60, money: 1000, happiness: .5, commute: 0, food: 0, fed: 1, imports: 0, exports: 0,
 detail: { taxR: 30, taxC: 40, taxI: 20, fares: 10, rewards: 5, roads: 10, roadByLevel: [10, 0, 0], svc: { garbage: 0, utility: 20, police: 0, fire: 0, school: 0, clinic: 0, park: 0 }, freight: 5, trees: 5, transit: 5, loanInterest: 5, loanRepay: 10 } });
const annual = { day: 540, births: 3, grewUp: 4, left: 2 };
function report() {
 const s = newState(7); s.history = Array.from({ length: 14 }, (_, i) => point(150 + i * 30));
 s.yearFlow = { movedIn: 30.2, movedOut: 10.4, borrowed: 5000, earlyRepaid: 100, movedWithin: 0 };
 return buildYearReport(s, annual, 5, 100);
}

test('school entry estimate observes children without changing houses', () => {
 const c = new City(16); c.open.fill(1);
 assert.equal(schoolEntrants(c), 0);
 const b = c.place('home', 4, 4)!; b.occ = 1; b.age = [.3, .5, .2];
 const before = c.serialize();
 assert.equal(schoolEntrants(c), Math.round(census(c).pop * .3 * ENTRY_SHARE));
 assert.deepEqual(c.serialize(), before);
});

test('finance sums only the last settlement year, reconciles categories and keeps debt separate', () => {
 const r = report();
 assert.equal(r.months, 12); assert.equal(r.income, 1260); assert.equal(r.spend, 820);
 assert.deepEqual(r.biggestIncome, { label: '商业税', amount: 480 });
 assert.deepEqual(r.biggestSpend, { label: '公共设施', amount: 240 });
 assert.equal(r.borrowed, 5000); assert.equal(r.repaid, 220);
 assert.equal(r.movedIn, 30); assert.equal(r.movedOut, 10);
 const s = newState(); s.history = [{ ...point(180), detail: undefined }];
 assert.equal(buildYearReport(s, { ...annual, day: 180 }, 0, 0).income, 100);
 assert.equal(buildYearReport(s, { ...annual, day: 180 }, 0, 0).biggestIncome.label, '未分类收入');
 assert.equal(buildYearReport(newState(), annual, 0, 0).biggestSpend.label, '暂无');
});

test('annual finance ranks funded expenses by their separate ledger categories', () => {
 const s = newState();
 s.history = [point(180), point(210), point(240)];
 for (const [i, month] of s.history.entries()) {
  const festival = i === 0 ? 0 : 45, childcare = i === 0 ? 500 : 15;
  month.detail!.funding = { ...noFundingSpend(), festival, childcare };
  month.upkeep += festival+childcare;
 }
 const r = buildYearReport(s, annual, 0, 0);
 assert.equal(r.months, 2);
 assert.equal(r.spend, 240);
 assert.deepEqual(r.biggestSpend, { label: '节日经费', amount: 90 });
 assert.match(yearParagraph(r, null), /支出最多的是节日经费（¥90）/);
});

test('paragraph covers first year, gains, losses and unchanged values', () => {
 const r = report();
 assert.match(yearParagraph(r, null), /还没有去年的记录可以比较/);
 assert.match(yearParagraph(r, null), /5 个孩子入学/);
 assert.match(yearParagraph(r, { ...r, population: 90, income: 1300, spend: 800 }), /比去年多 10 人/);
 assert.match(yearParagraph(r, { ...r, income: 1300 }), /比去年少 40 元/);
 assert.match(yearParagraph(r, r), /和去年一样/);
});

test('unsettled ledger is quiet and zero debt is omitted', () => {
 const r = { ...report(), months: 0, income: 0, spend: 0, borrowed: 0, repaid: 0 };
 const text = yearParagraph(r, report());
 assert.match(text, /账本里还没有结算过的月份/);
 assert.doesNotMatch(text, /已结算的|收入|支出|借入|偿还本金/);
 assert.match(yearParagraph({ ...r, borrowed: 5000 }, null), /借入 ¥5,000/);
 assert.match(yearParagraph({ ...r, repaid: 100 }, null), /偿还本金 ¥100/);
 assert.doesNotMatch(yearParagraph({ ...r, months: 12 }, null), /借入|偿还本金/);
});

test('daily flows are accumulated, settlement matches natural totals and retains the previous report', () => {
 const c = new City(16); c.open.fill(1); c.place('home', 4, 4);
 const s = newState(7); s.day = 179;
 step(c, s); assert.equal(s.yearReport, null);
 const beforeFlow = { ...s.yearFlow };
 step(c, s);
 const r = s.yearReport!;
 assert.equal(r.day, 180); assert.equal(r.births, s.popYear.births); assert.equal(r.grewUp, s.popYear.grewUp); assert.equal(r.left, s.popYear.left);
 assert.equal(r.population, census(c).pop);
 assert.equal(r.movedIn, Math.round(beforeFlow.movedIn + s.movedIn));
 assert.equal(r.movedOut, Math.round(beforeFlow.movedOut + s.popFlow.movedOut));
 assert.deepEqual(s.yearFlow, noYearFlow());
 s.day = 540; step(c, s);
 assert.deepEqual(s.yearPrev, r); assert.equal(s.yearReport!.day, 540);
});

test('borrowing, undo across settlement, early repayment and monthly repayment observe actual principal', () => {
 const c = new City(16), s = newState(7); s.day = 180;
 const edit = { t: 'borrow', tier: 'small' } as const;
 const before = beginUndo(c, s, edit)!; assert.ok(applyEdit(c, s, edit).ok);
 const undo = finishUndo(c, s, before)!;
 assert.equal(s.yearFlow.borrowed, 5000);
 step(c, s); assert.equal(s.yearReport!.borrowed, 5000);
 assert.ok(applyEdit(c, s, { t: 'undo', rec: undo }).ok);
 assert.equal(s.yearReport!.borrowed, 0); assert.equal(s.yearFlow.borrowed, 0);
 assert.ok(applyEdit(c, s, edit).ok);
 const id = s.loans[0].id;
 assert.ok(applyEdit(c, s, { t: 'repay', id }).ok);
 assert.equal(s.yearFlow.earlyRepaid, 5000);
 assert.ok(applyEdit(c, s, edit).ok); s.day = 209; step(c, s);
 assert.ok(s.ledger.loanRepay > 0);
 assert.equal(buildYearReport(s, { ...annual, day: 210 }, 0, 0).repaid, 5000 + s.ledger.loanRepay);
});

test('v33 migration, validation, import/export and replay preserve reports without inventing old counters', () => {
 const c = new City(16), s = newState(7); s.day = 180; step(c, s);
 const game = { city: c.serialize(), sim: s, savedAt: 123 };
 assert.equal(toStored(game).version, SAVE_VERSION);
 const back = decodeSaveFile(encodeSaveFile(game)); assert.deepEqual(back.sim, s);
 const raw = { ...toStored(game), version: 33 };
 const old = readSave(raw); assert.deepEqual(old.sim.yearFlow, noYearFlow()); assert.equal(old.sim.yearReport, null); assert.equal(old.sim.yearPrev, null);
 assert.equal(migrate(raw).version, SAVE_VERSION);
 for (const mutate of [
  (v: typeof s) => { v.yearFlow.movedIn = -1; },
  (v: typeof s) => { v.yearReport!.income = NaN; },
  (v: typeof s) => { v.yearReport!.biggestSpend.amount = -1; },
  (v: typeof s) => { v.yearSeen = -2; },
 ]) { const bad = structuredClone(game); mutate(bad.sim); assert.throws(() => readSave(toStored(bad))); }
 const a = structuredClone(s), b = back.sim, ca = City.from(c.serialize(), 16), cb = City.from(back.city, 16);
 a.day = b.day = 540; step(ca, a); step(cb, b);
 assert.deepEqual(a, b); assert.deepEqual(ca.serialize(), cb.serialize());
});
