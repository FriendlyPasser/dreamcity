import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmpty, createDemo } from '../src/core';
import { newState, step, upgradeState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, facilityInfo, type Edit } from '../src/edits';
import { canInstall, installmentTotal, installmentPart, settleInstallments, addInstallment, reserveInterest, INSTALLMENT_THRESHOLD, RESERVE_MONTHLY_CAP } from '../src/installments';
import { LARGE } from '../src/large';
import { LANDMARKS } from '../src/landmarks';
import { MODES } from '../src/transit';
import { encodeSaveFile, decodeSaveFile, readSave, toStored } from '../src/savefile';
import { ledgerReport } from '../src/ledger';
import { FESTIVAL } from '../src/festivals';

function town() {
 const c = createEmpty(32), s = newState(7); s.milestone = 6;
 c.roads.fill(1, 10*32, 11*32);
 return { c, s };
}
test('threshold covers every large facility, landmark, metro, rail station and airport, never small projects or free build', () => {
 const s = newState();
 for (const cost of [...Object.values(LARGE).map(x => x.cost), ...Object.values(LANDMARKS).map(x => x.cost), MODES.metro.stopCost, facilityInfo('station').cost, facilityInfo('airport').cost]) assert.ok(canInstall(s, cost));
 assert.equal(canInstall(s, INSTALLMENT_THRESHOLD-1), false);
 s.free = 1; assert.equal(canInstall(s, 36000), false);
});
test('total includes 8%; twelve integer parts sum exactly, including uneven amounts', () => {
 for (const cost of [2600, 5500, 6000, 12000, 36000, 2601]) {
  const s = newState(); addInstallment(s, '工程', cost);
  const total = Math.round(cost*1.08); assert.equal(installmentTotal(cost), total);
  let sum = 0;
  for (let m = 0; m < 12; m++) {
   assert.equal(s.installments[0].monthsLeft, 12-m);
   const result = settleInstallments(s.installments); sum += result.paid; s.installments = result.remaining;
  }
  assert.equal(sum, total); assert.deepEqual(s.installments, []);
 }
 assert.deepEqual(settleInstallments([]), { paid: 0, remaining: [] });
});
test('placement defers all cost, demolition keeps paying, austerity still settles plans and ledger reconciles', () => {
 const { c, s } = town(); s.money = 0;
 assert.equal(applyEdit(c, s, { t: 'service', kind: 'citypark', p: { x: 4, y: 11 }, installments: true }).ok, true);
 assert.equal(s.money, 0); assert.equal(s.installments.length, 1);
 assert.equal(applyEdit(c, s, { t: 'erase', id: c.at(4, 11)!.id }).ok, true);
 const part = installmentPart(s.installments[0]); s.austerity.active = true; s.day = 29;
 step(c, s);
 assert.equal(s.installments[0].monthsLeft, 11); assert.equal(s.ledger.installments, part);
 assert.equal(s.history.at(-1)!.detail!.installments, part);
 const report = ledgerReport(c, s, null);
 assert.equal(report.expenseRows.find(r => r.id === 'installments')!.amount, part);
 assert.equal(report.totalExpense, s.lastUpkeep);
});
test('undo removes the plan and refunds only paid parts, even after all twelve settlements', () => {
 for (const months of [0, 3, 12]) {
  const { c, s } = town();
  const e: Edit = { t: 'service', kind: 'citypark', p: { x: 4, y: 11 }, installments: true };
  const pre = beginUndo(c, s, e)!; assert.ok(applyEdit(c, s, e).ok); const rec = finishUndo(c, s, pre);
  let paid = 0;
  for (let m = 0; m < months; m++) { const r = settleInstallments(s.installments); s.installments = r.remaining; s.money -= r.paid; paid += r.paid; }
  const before = s.money;
  assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok);
  assert.equal(s.money, before+paid); assert.equal(s.money, 20000); assert.deepEqual(s.installments, []);
  assert.ok(!c.at(4, 11));
 }
});
test('ineligible or failed placement never creates debt; upfront remains available', () => {
 const { c, s } = town();
 assert.equal(applyEdit(c, s, { t: 'service', kind: 'park', p: { x: 4, y: 11 }, installments: true }).ok, false);
 s.free = 1;
 assert.equal(applyEdit(c, s, { t: 'service', kind: 'citypark', p: { x: 4, y: 11 }, installments: true }).ok, false);
 s.free = 0;
 assert.equal(applyEdit(c, s, { t: 'service', kind: 'citypark', p: { x: 4, y: 4 }, installments: true }).ok, false);
 assert.deepEqual(s.installments, []);
 const before = s.money;
 assert.ok(applyEdit(c, s, { t: 'service', kind: 'citypark', p: { x: 4, y: 11 } }).ok);
 assert.equal(s.money, before-2600);
});
test('reserve interest uses the pre-settlement excess, floors to yuan, has a monthly cap and is absent in free build', () => {
 for (const [money, expected] of [[-10, 0], [30000, 0], [30499, 0], [30500, 1], [40000, 20], [130000, 200], [1e9, 200]]) {
  assert.equal(reserveInterest(money), expected); assert.ok(reserveInterest(money) <= RESERVE_MONTHLY_CAP);
  assert.equal(reserveInterest(money, 1), 0);
 }
 const { c, s } = town(); s.money = 40000; s.day = 29; step(c, s);
 assert.equal(s.ledger.reserveInterest, 20); assert.equal(s.history.at(-1)!.detail!.reserveInterest, 20);
 assert.equal(ledgerReport(c, s, null).incomeRows.find(r => r.id === 'reserveInterest')!.amount, 20);
 assert.equal(s.lastIncome, s.ledger.tax+s.ledger.fares+20);
});
test('v42 saves migrate without plans; plans and ledger survive export/import and upgrade owns its plan objects', () => {
 const { c, s } = town(); const old = structuredClone(toStored({ city: c.serialize(), sim: s, savedAt: 0 })) as any;
 old.version = 42; delete old.sim.installments; delete old.sim.nextInstallmentId;
 assert.deepEqual(readSave(old).sim.installments, []);
 addInstallment(s, '城市公园', 2600); s.money = 40000; s.day = 29; step(c, s);
 const back = decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 0 }));
 assert.deepEqual(back.sim, s);
 const copy = upgradeState(s); copy.installments[0].remaining--;
 assert.notEqual(copy.installments[0].remaining, s.installments[0].remaining);
 const corrupt = toStored(back) as any; corrupt.sim.installments[0].remaining = -1;
 assert.throws(() => readSave(corrupt));
});
test('imported plans paid off before their final month remain saveable after settlement', () => {
 const { c, s } = town();
 s.installments = [{ id: 1, label: '城市公园', total: 2808, remaining: 1, monthsLeft: 2 }];
 s.nextInstallmentId = 2; s.day = 29;
 const imported = decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 0 }));
 assert.equal(imported.sim.installments[0].remaining, 1);
 step(c, imported.sim);
 assert.equal(imported.sim.ledger.installments, 1);
 assert.deepEqual(imported.sim.installments, []);
 const reopened = decodeSaveFile(encodeSaveFile({ ...imported, sim: imported.sim }));
 assert.deepEqual(reopened.sim, imported.sim);
});
test('reserve interest has its own deterministic daily golden fingerprint', () => {
 const c = createDemo(), s = newState(7); let hash = 0;
 FESTIVAL.effects = false;
 try {
  for (let day = 0; day < 90; day++) {
   step(c, s, true, undefined, () => 0);
   const value = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
   for (const ch of value) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  }
  // Re-pinned: residential floor upgrades keep headcount (new rooms fill via newcomers). Was { hash: 245989885, money: 30433, pop: 831, rng: -1683171937 }.
  // Rotating emergency response estimates changes the daily happiness series (#358).
  assert.deepEqual({ hash, money: s.money, pop: s.pop, rng: s.rng }, { hash: 536655905, money: 29743, pop: 864, rng: 1790919090 });
 } finally { FESTIVAL.effects = true; }
});
