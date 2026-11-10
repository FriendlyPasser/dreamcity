import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, census, computeDemand, step, analyze, openDemo } from '../src/sim';
import { levelFor } from '../src/progress';
import { collectProblems } from '../src/inspect';
// The demo district as the game opens it (main.ts: openDemo, then freshSim).
function open() {
 const c = openDemo(), s = newState(7), k = census(c);
 s.demand = computeDemand(k, s.taxes, s.happiness); s.pop = k.pop; s.jobs = k.cJobs+k.iJobs; s.milestone = levelFor(s.pop);
 return { c, s, k };
}
test('the demo district opens balanced and grows instead of shrinking', () => {
 const { c, s, k } = open();
 assert.ok(k.cJobs+k.iJobs > k.pop*.4, `${k.cJobs+k.iJobs} jobs for ${k.pop} residents`);
 let low = k.pop;
 for (let d = 0; d < 180; d++) { step(c, s); low = Math.min(low, s.pop); }
 assert.ok(low >= k.pop*.95, `dipped to ${low} from ${k.pop}`);
 assert.ok(s.pop > k.pop, `${s.pop} after half a year vs ${k.pop}`);
});
// #80: the first city a new player sees is a thriving one. For four months its mood stays at 70% or more, the top bar shows
// no 无水电 / 空置 reminder, and residents and jobs hold steady: no day loses more than 2% of the residents, and jobs never
// fall below 95% of what it opened with (it used to open with workshops at full staff that drifted down by a third).
test('the demo district opens happy, with no reminders, and holds steady for four months', () => {
 const { c, s, k } = open(), jobs0 = k.cJobs+k.iJobs;
 assert.deepEqual(collectProblems(c, analyze(c, s)).map(p => `${p.kind} ${p.label}`), [], 'reminders on opening');
 let prev = k.pop;
 for (let d = 1; d <= 120; d++) {
  const r = step(c, s);
  assert.ok(s.happiness >= .7, `day ${d}: mood ${(s.happiness*100).toFixed(1)}%`);
  assert.deepEqual(collectProblems(c, r.analysis).map(p => `${p.kind} ${p.label}`), [], `day ${d}: reminders`);
  assert.ok(s.pop >= prev*.98, `day ${d}: residents ${prev} → ${s.pop}`);
  assert.ok(s.jobs >= jobs0*.95, `day ${d}: jobs ${jobs0} → ${s.jobs}`);
  prev = s.pop;
 }
});
