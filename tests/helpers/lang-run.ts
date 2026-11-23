// Runs the demo district for a year in the language given by DREAMCITY_LANG and prints its state (i18n.test.ts).
import { newState, census, computeDemand, step, openDemo } from '../../src/sim';
import { levelFor } from '../../src/progress';
import { cityNames } from '../../src/names';

const c = openDemo(), s = newState(7), k = census(c);
s.demand = computeDemand(k, s.taxes, s.happiness); s.pop = k.pop; s.jobs = k.cJobs+k.iJobs; s.milestone = levelFor(s.pop);
const days: string[] = [];
const plain = (_: string, v: unknown) => v instanceof Map ? [...v] : v instanceof Set ? [...v] : ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v;
for (let d = 1; d <= Number(process.argv[2] ?? 360); d++) {
 step(c, s);
 days.push(JSON.stringify({ pop: s.pop, money: s.money, jobs: s.jobs, happiness: s.happiness }));
}
const names = cityNames(c);
process.stdout.write(JSON.stringify({ shops: [...names.shops], streets: names.streets.list.map(t => t.name), addr: [...names.addr].map(([id, a]) => [id, a.text]), days, sim: JSON.stringify(s, plain), city: JSON.stringify(c.serialize(), plain) }));
