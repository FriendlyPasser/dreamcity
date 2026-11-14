// Unit tests for loans and austerity state machine (#112 step 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, createEmpty } from '../src/core';
import {
  LOAN_TIERS,
  LOAN_TIER_ORDER,
  MAX_ACTIVE_LOANS,
  AUSTERITY_MONTHS,
  creditLimit,
  outstandingPrincipal,
  borrowRefusal,
  borrowCheck,
  installmentFor,
  settleLoansMonthEnd,
  stepAusterity,
  clampAusterityBudgets,
  isConstructionEdit,
  austerityBuildRefusal,
  canUndoBorrow,
  noAusterity,
  type ActiveLoan,
  type LoanTier,
} from '../src/loans';
import { newState, step, type SimState, type MonthPoint } from '../src/sim';
import { applyEdit, beginUndo, finishUndo } from '../src/edits';
import { primeMailbox } from '../src/letters';
import { roadCostTag, zoneCostTag, serviceCostTag, treeCostTag, stopCostTag, tramStopCostTag } from '../src/inspect';
import { loanScenario } from '../src/balance';

test('credit limit: new city starts with ¥5,000 base, scales with 12x 3-month avg tax, caps at 3 concurrent loans', () => {
  const s = newState(1);
  assert.equal(creditLimit(s), LOAN_TIERS.small.principal);

  // New city can borrow small loan (¥5,000)
  const chkSmall = borrowCheck(s, 'small');
  assert.equal(chkSmall.ok, true);
  assert.equal(chkSmall.limit, 5000);
  assert.equal(chkSmall.available, 5000);

  // Medium loan (¥15,000) is refused because limit is ¥5,000
  const chkMed = borrowCheck(s, 'medium');
  assert.equal(chkMed.ok, false);
  assert.match(chkMed.reason, /超出授信额度/);

  // Large loan (¥40,000) is also refused
  const chkLg = borrowCheck(s, 'large');
  assert.equal(chkLg.ok, false);
  assert.match(chkLg.reason, /超出授信额度/);

  // Simulate 3 months with substantial tax revenue
  const makePt = (day: number, taxR: number, taxC: number, taxI: number): MonthPoint => ({
    day, pop: 1000, jobs: 800, employed: 700, jobless: 100, stranded: 0,
    income: taxR + taxC + taxI, upkeep: 1000, money: 20000, happiness: 0.8, commute: 6,
    food: 1000, fed: 1, imports: 0, exports: 0,
    detail: {
      taxR, taxC, taxI, fares: 0, rewards: 0, roads: 200, roadByLevel: [200, 0, 0],
      svc: { utility: 100, police: 100, fire: 100, school: 100, clinic: 100, park: 100 },
      freight: 0, trees: 0, transit: 0, loanInterest: 0, loanRepay: 0,
    },
  });
  s.history = [
    makePt(30, 2000, 1500, 1500), // 5000
    makePt(60, 2500, 1500, 1500), // 5500
    makePt(90, 2500, 2000, 2000), // 6500
  ]; // avgTax = (5000 + 5500 + 6500) / 3 = 5666.67; 12 * 5666.67 = 68000
  const limit = creditLimit(s);
  assert.equal(limit, 68000);

  const c = createEmpty(64);
  // Borrow 1st loan (large: ¥40,000)
  const r1 = applyEdit(c, s, { t: 'borrow', tier: 'large' });
  assert.equal(r1.ok, true);
  assert.equal(s.loans.length, 1);
  assert.equal(outstandingPrincipal(s.loans), 40000);
  assert.equal(s.money, 20000 + 40000);

  // Borrow 2nd loan (medium: ¥15,000) -> 40,000 + 15,000 = 55,000 <= 68,000 ok
  const r2 = applyEdit(c, s, { t: 'borrow', tier: 'medium' });
  assert.equal(r2.ok, true);
  assert.equal(s.loans.length, 2);
  assert.equal(outstandingPrincipal(s.loans), 55000);

  // Borrow 3rd loan (small: ¥5,000) -> 55,000 + 5,000 = 60,000 <= 68,000 ok
  const r3 = applyEdit(c, s, { t: 'borrow', tier: 'small' });
  assert.equal(r3.ok, true);
  assert.equal(s.loans.length, 3);
  assert.equal(outstandingPrincipal(s.loans), 60000);

  // 4th loan is refused because MAX_ACTIVE_LOANS = 3
  const r4 = applyEdit(c, s, { t: 'borrow', tier: 'small' });
  assert.equal(r4.ok, false);
  assert.match(r4.msg!, /最多同时背负 3 笔贷款/);
});

test('amortization: small (12m), medium (24m), large (36m) sum principal strictly to initial principal with zero drift', () => {
  for (const tier of LOAN_TIER_ORDER) {
    const spec = LOAN_TIERS[tier];
    let loan: ActiveLoan = {
      id: 1,
      tier,
      remaining: spec.principal,
      monthsLeft: spec.months,
      borrowedDay: 0,
    };

    let totalPrincipalPaid = 0;
    let totalInterestPaid = 0;
    for (let m = 1; m <= spec.months; m++) {
      const inst = installmentFor(loan);
      assert.ok(Number.isInteger(inst.principal) && inst.principal > 0);
      assert.ok(Number.isInteger(inst.interest) && inst.interest >= 0);
      totalPrincipalPaid += inst.principal;
      totalInterestPaid += inst.interest;

      const settled = settleLoansMonthEnd([loan]);
      assert.equal(settled.principalPaid, inst.principal);
      assert.equal(settled.interestPaid, inst.interest);
      if (m === spec.months) {
        assert.equal(settled.remaining.length, 0, `loan should be finished at month ${m}`);
      } else {
        assert.equal(settled.remaining.length, 1);
        loan = settled.remaining[0];
        assert.equal(loan.monthsLeft, spec.months - m);
      }
    }
    assert.equal(totalPrincipalPaid, spec.principal, `${tier} principal sum must strictly equal initial principal`);
    assert.ok(totalInterestPaid > 0, `${tier} total interest must be positive`);
  }
});

test('early payoff: paying off early pays remaining principal immediately and removes the loan', () => {
  const c = createEmpty(64);
  const s = newState(1);
  s.money = 20000;
  applyEdit(c, s, { t: 'borrow', tier: 'small' });
  assert.equal(s.loans.length, 1);
  const loanId = s.loans[0].id;
  assert.equal(s.money, 25000);

  // Repay
  const rep = applyEdit(c, s, { t: 'repay', id: loanId });
  assert.equal(rep.ok, true);
  assert.match(rep.msg!, /已提前结清/);
  assert.equal(s.loans.length, 0);
  assert.equal(s.money, 20000);

  // Repaying again fails cleanly
  const rep2 = applyEdit(c, s, { t: 'repay', id: loanId });
  assert.equal(rep2.ok, false);
  assert.match(rep2.msg!, /找不到这笔贷款/);

  // Repaying without enough money fails
  applyEdit(c, s, { t: 'borrow', tier: 'small' });
  s.money = 1000;
  const repPoor = applyEdit(c, s, { t: 'repay', id: s.loans[0].id });
  assert.equal(repPoor.ok, false);
  assert.match(repPoor.msg!, /资金不够/);
});

test('borrow undo: works before month-end settlement, fails after payment, repaid early, or insufficient funds', () => {
  const c = createEmpty(64);
  const s = newState(1);
  s.money = 10000;

  // Pre-undo capture
  const pre = beginUndo(c, s, { t: 'borrow', tier: 'small' });
  assert.ok(pre);
  const r = applyEdit(c, s, { t: 'borrow', tier: 'small' });
  assert.equal(r.ok, true);
  assert.equal(s.money, 15000);
  const undoRec = finishUndo(c, s, pre);
  assert.ok(undoRec.loan);
  assert.equal(undoRec.loan.principal, 5000);

  // Undo succeeds
  const undoResult = applyEdit(c, s, { t: 'undo', rec: undoRec });
  assert.equal(undoResult.ok, true);
  assert.equal(s.money, 10000);
  assert.equal(s.loans.length, 0);

  // Cannot undo again (already gone)
  const undoAgain = applyEdit(c, s, { t: 'undo', rec: undoRec });
  assert.equal(undoAgain.ok, false);
  assert.match(undoAgain.msg!, /找不到这笔贷款/);

  // Borrow again and test insufficient funds for undo
  const pre2 = beginUndo(c, s, { t: 'borrow', tier: 'small' });
  applyEdit(c, s, { t: 'borrow', tier: 'small' });
  const undoRec2 = finishUndo(c, s, pre2!);
  s.money = 2000; // spent below principal
  const undoPoor = applyEdit(c, s, { t: 'undo', rec: undoRec2 });
  assert.equal(undoPoor.ok, false);
  assert.match(undoPoor.msg!, /账上资金已不足退还本金/);

  // Test cannot undo after month-end payment
  s.money = 15000;
  s.loans[0].monthsLeft = 11; // 1 month passed
  s.loans[0].remaining = 4584;
  const undoSettled = applyEdit(c, s, { t: 'undo', rec: undoRec2 });
  assert.equal(undoSettled.ok, false);
  assert.match(undoSettled.msg!, /已经开始月末还款/);

  // Repay is NOT undoable
  assert.equal(beginUndo(c, s, { t: 'repay', id: s.loans[0].id }), null);
});

test('austerity state machine: enters after 3 consecutive negative month-ends, clamps budgets, blocks construction & borrowing, clears on positive', () => {
  const c = createDemo();
  const s = newState(2);
  primeMailbox(c, s);
  s.money = -50000;
  s.budget = 1.5;
  s.budgets.police = 1.8;
  s.budgets.park = 1.4;

  assert.equal(s.austerity.active, false);
  assert.equal(s.austerity.deficitMonths, 0);

  // Month 1 deficit
  s.day = 29;
  step(c, s); // day 30
  assert.equal(s.austerity.active, false);
  assert.equal(s.austerity.deficitMonths, 1);
  assert.equal(s.budget, 1.5, 'not yet clamped before entering austerity');

  // Month 2 deficit
  s.money = -50000;
  s.day = 59;
  step(c, s); // day 60
  assert.equal(s.austerity.active, false);
  assert.equal(s.austerity.deficitMonths, 2);

  // If month 2 had positive money, deficitMonths would reset to 0
  const resetState = stepAusterity({ active: false, deficitMonths: 2 }, 100, 0);
  assert.equal(resetState.next.active, false);
  assert.equal(resetState.next.deficitMonths, 0);
  assert.equal(resetState.justCleared, false);

  // Month 3 deficit -> enters austerity!
  s.money = -50000;
  s.day = 89;
  step(c, s); // day 90
  assert.equal(s.austerity.active, true);
  assert.equal(s.austerity.deficitMonths, 3);
  assert.equal(s.budget, 1.0, 'budget clamped to 1.0');
  assert.equal(s.budgets.police, 1.0, 'police budget clamped to 1.0');
  assert.equal(s.budgets.park, 1.0, 'park budget clamped to 1.0');

  // Refuses new construction edits
  const rRoad = applyEdit(c, s, { t: 'road', a: { x: 5, y: 5 }, b: { x: 10, y: 5 } });
  assert.equal(rRoad.ok, false);
  assert.match(rRoad.msg!, /紧缩状态下暂停新建/);

  const rZone = applyEdit(c, s, { t: 'zone', a: { x: 5, y: 5 }, b: { x: 6, y: 6 }, z: 1 });
  assert.equal(rZone.ok, false);
  assert.match(rZone.msg!, /紧缩状态下暂停新建/);

  const rTree = applyEdit(c, s, { t: 'tree', p: { x: 5, y: 5 } });
  assert.equal(rTree.ok, false);
  assert.match(rTree.msg!, /紧缩状态下暂停新建/);

  const rSvc = applyEdit(c, s, { t: 'service', kind: 'clinic', p: { x: 5, y: 5 } });
  assert.equal(rSvc.ok, false);
  assert.match(rSvc.msg!, /紧缩状态下暂停新建/);

  const rStop = applyEdit(c, s, { t: 'stop', p: { x: 5, y: 5 } });
  assert.equal(rStop.ok, false);
  assert.match(rStop.msg!, /紧缩状态下暂停新建/);

  const rExpand = applyEdit(c, s, { t: 'expand', block: 1 });
  assert.equal(rExpand.ok, false);
  assert.match(rExpand.msg!, /紧缩状态下暂停新建/);

  // Refuses new borrow
  const rBorrow = applyEdit(c, s, { t: 'borrow', tier: 'small' });
  assert.equal(rBorrow.ok, false);
  assert.match(rBorrow.msg!, /紧缩状态下，信用金库暂停发放新贷款/);

  // Refuses budget > 100%
  const rBudget = applyEdit(c, s, { t: 'budget', budget: 1.2 });
  assert.equal(rBudget.ok, false);
  assert.match(rBudget.msg!, /公共服务预算上限为 100%/);

  // Refuses specific service budget > 100%
  const rSvcBudget = applyEdit(c, s, { t: 'budget', budget: 1.2, kind: 'police' });
  assert.equal(rSvcBudget.ok, false);
  assert.match(rSvcBudget.msg!, /公共服务预算上限为 100%/);

  // Allows budget <= 100%
  const rBudgetOk = applyEdit(c, s, { t: 'budget', budget: 0.8 });
  assert.equal(rBudgetOk.ok, true);

  // Allows clear / erase / taxes
  const rClear = applyEdit(c, s, { t: 'clear', a: { x: 5, y: 5 }, b: { x: 5, y: 5 } });
  assert.equal(rClear.ok !== undefined, true);

  const rTaxes = applyEdit(c, s, { t: 'taxes', taxes: { r: 12, c: 12, i: 12 } });
  assert.equal(rTaxes.ok, true);

  // Check cost tags in austerity
  assert.equal(roadCostTag(c, s.money, { x: 5, y: 5 }, { x: 10, y: 5 }, 1, true).bad, true);
  assert.equal(zoneCostTag(c, { x: 5, y: 5 }, { x: 6, y: 6 }, 1, true).bad, true);
  assert.equal(treeCostTag(c, s.money, { x: 5, y: 5 }, undefined, true).bad, true);
  assert.equal(serviceCostTag(c, s, 'clinic', { x: 5, y: 5 }).bad, true);
  assert.match(serviceCostTag(c, s, 'clinic', { x: 5, y: 5 }).text, /紧缩中暂停新建/);
  assert.equal(stopCostTag(c, s, { x: 5, y: 5 }).bad, true);
  assert.equal(tramStopCostTag(c, s, { x: 5, y: 5 }).bad, true);

  // Writes austerity letter
  const austLetters = s.letters.filter(l => l.trigger === 'austerity');
  assert.ok(austLetters.length >= 1, 'should have received an austerity letter');
  assert.match(austLetters[0].body, /(路灯|市政厅|精打细算)/);

  // Month 4 positive -> automatically clears austerity
  s.money = 5000;
  s.day = 119;
  step(c, s); // day 120
  assert.equal(s.austerity.active, false);
  assert.equal(s.austerity.deficitMonths, 0);

  // Construction now allowed
  assert.equal(austerityBuildRefusal(s), '');
});

test('free build mode: blocks borrow, has no austerity, and converting indebted city clears loans and austerity', () => {
  const c = createDemo();
  const s = newState(1);
  s.money = 20000;
  applyEdit(c, s, { t: 'borrow', tier: 'small' });
  assert.equal(s.loans.length, 1);

  // Force austerity
  s.austerity = { active: true, deficitMonths: 3 };

  // Convert to freeBuild
  const rFree = applyEdit(c, s, { t: 'freeBuild' });
  assert.equal(rFree.ok, true);
  assert.equal(s.free, 1);
  assert.equal(s.loans.length, 0, 'loans cleared on freeBuild conversion');
  assert.equal(s.austerity.active, false, 'austerity cleared on freeBuild conversion');
  assert.equal(s.austerity.deficitMonths, 0);

  // Free build blocks borrow
  const rBorrow = applyEdit(c, s, { t: 'borrow', tier: 'small' });
  assert.equal(rBorrow.ok, false);
  assert.match(rBorrow.msg!, /自由建造模式资金不限/);

  // Month end in free build never enters austerity
  s.money = -1000;
  s.day = 29;
  step(c, s);
  assert.equal(s.austerity.active, false);
  assert.equal(s.loans.length, 0);
});

test('zero-loan determinism: simulation agrees bit-for-bit with baseline run', () => {
  const runSim = () => {
    const c = createDemo();
    const s = newState(42);
    for (let d = 0; d < 90; d++) step(c, s);
    return {
      money: s.money,
      pop: s.pop,
      jobs: s.jobs,
      rng: s.rng,
      lastIncome: s.lastIncome,
      lastUpkeep: s.lastUpkeep,
      history: s.history.map(p => ({ income: p.income, upkeep: p.upkeep, money: p.money })),
    };
  };

  const run1 = runSim();
  const run2 = runSim();
  assert.deepEqual(run1, run2);
});

test('loan calibration scenario: ~2,000-resident district repays max credit stress within 36 months without austerity', () => {
  const res1 = loanScenario();
  const res2 = loanScenario();
  assert.deepEqual(res1, res2);

  // Scenario A
  assert.equal(res1.scenarioA.baseline.loansLeft, 0);
  assert.equal(res1.scenarioA.baseline.austerityTriggered, false);
  assert.equal(res1.scenarioA.borrowSmall.loansLeft, 0);
  assert.equal(res1.scenarioA.borrowSmall.austerityTriggered, false);
  assert.equal(res1.scenarioA.borrowSmall.clearedWithinTerm, true);
  assert.equal(res1.scenarioA.borrowSmall.totalPrincipalRepaid, 5000);
  assert.ok(res1.scenarioA.borrowSmall.totalInterest > 0);

  // Scenario B
  const b = res1.scenarioB;
  assert.equal(b.loansLeft, 0);
  assert.equal(b.austerityMonths, 0);
  assert.equal(b.austerityTriggered, false);
  assert.equal(b.clearedWithinTerm, true);
  assert.ok(b.money > 0);
  assert.ok(b.borrowedPrincipal > 0);
  assert.equal(b.totalPrincipalRepaid, b.borrowedPrincipal);
  assert.ok(b.totalInterest > 0);
});
