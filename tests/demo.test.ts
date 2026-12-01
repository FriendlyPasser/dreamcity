import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, census, computeDemand, step, analyze, openDemo, seedRawSupplies } from '../src/sim';
import { levelFor } from '../src/progress';
import { collectProblems } from '../src/inspect';
// The demo district as the game opens it (main.ts: openDemo, then freshSim).
function open() {
 const c = openDemo(), s = newState(7), k = census(c);
 s.demand = computeDemand(k, s.taxes, s.happiness); s.pop = k.pop; s.jobs = k.cJobs+k.iJobs; s.milestone = levelFor(s.pop);
 seedRawSupplies(c, s);
 return { c, s, k };
}
test('the demo district opens balanced, happy, with no reminders, and grows over six months', () => {
 const { c, s, k } = open(), jobs0 = k.cJobs+k.iJobs;
 assert.ok(jobs0 > k.pop*.4, `${jobs0} jobs for ${k.pop} residents`);
 assert.deepEqual(collectProblems(c, analyze(c, s)).map(p => `${p.kind} ${p.label}`), [], 'reminders on opening');
 let prev = k.pop, low = k.pop;
 for (let d = 1; d <= 180; d++) {
  const r = step(c, s);
  low = Math.min(low, s.pop);
  if (d <= 120) {
   assert.ok(s.happiness >= .7, `day ${d}: mood ${(s.happiness*100).toFixed(1)}%`);
   assert.deepEqual(collectProblems(c, r.analysis).map(p => `${p.kind} ${p.label}`), [], `day ${d}: reminders`);
   assert.ok(s.pop >= prev*.98, `day ${d}: residents ${prev} → ${s.pop}`);
   assert.ok(s.jobs >= jobs0*.95, `day ${d}: jobs ${jobs0} → ${s.jobs}`);
  }
  prev = s.pop;
 }
 assert.ok(low >= k.pop*.95, `dipped to ${low} from ${k.pop}`);
 assert.ok(s.pop > k.pop, `${s.pop} after half a year vs ${k.pop}`);
});
