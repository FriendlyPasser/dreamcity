import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo } from '../src/core';
import { newState, census, computeDemand, step } from '../src/sim';
test('the demo district opens balanced and grows instead of shrinking', () => {
 const c = createDemo(), s = newState(7), k = census(c);
 s.demand = computeDemand(k, s.taxes, s.happiness); s.pop = k.pop;
 assert.ok(k.cJobs+k.iJobs > k.pop*.4, `${k.cJobs+k.iJobs} jobs for ${k.pop} residents`);
 let low = k.pop;
 for (let d = 0; d < 180; d++) { step(c, s); low = Math.min(low, s.pop); }
 assert.ok(low >= k.pop*.95, `dipped to ${low} from ${k.pop}`);
 assert.ok(s.pop > k.pop, `${s.pop} after half a year vs ${k.pop}`);
});
