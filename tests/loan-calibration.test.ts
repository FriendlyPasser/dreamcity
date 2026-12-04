// Kept apart from loans.test.ts: it is the slowest loan test, and the runner only runs separate files in parallel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loanScenario } from '../src/balance';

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
