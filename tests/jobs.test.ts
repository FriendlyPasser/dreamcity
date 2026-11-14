// #26: jobs have capacity; workers fill them by commute cost, and the rest are counted as jobless with a cause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, type Building } from '../src/core';
import { BASELINE_WORKER_SHARE, workforceShareOf } from '../src/age';
import { computeTraffic, roadAccess, type Traffic } from '../src/traffic';
import { analyze, census, computeDemand, newState, step, homePenalty, commutePenalty } from '../src/sim';
import { inspectBuilding, formatBuildingCard, explainDemand, jobsTip } from '../src/inspect';

const N = 64;
const road = (c: City, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y*N+x] = 1; };
// Explicit residents / job counts per building so each scenario states its numbers.
const run = (c: City, residents: Record<number, number>, jobs: Record<number, number>) =>
 computeTraffic(c, roadAccess(c, 3), b => residents[b.id] ?? 0, 3, b => jobs[b.id] ?? 0);
const put = (c: City, ...a: Parameters<City['place']>): Building => { const b = c.place(...a); assert.ok(b, `placed ${a[0]}`); return b; };
const workersFor = (r: number, b?: Pick<Building, 'kind' | 'age'>) => Math.round(r*(b ? workforceShareOf(b) : BASELINE_WORKER_SHARE));
const sumTrips = (t: Traffic) => t.trips.reduce((s, x) => s+x.n, 0);
const filledTotal = (t: Traffic) => [...t.employment.filled.values()].reduce((s, x) => s+x, 0);

// Eight Zone-1 residential blocks on a street and one tiny shop: 880 workers / 3 jobs.
function towersAndOneShop() {
 const c = new City(N); road(c, 0, 20, N-1, 20);
 const homes: Building[] = []; for (let i = 0; i < 8; i++) homes.push(put(c, 'home', 2+i*3, 18, 0, 0, { w: 2, d: 2, floors: 10 }));
 const shop = put(c, 'shop', 40, 21, 0, 0, { w: 1, d: 1, floors: 1 });
 const residents: Record<number, number> = {}; for (const h of homes) residents[h.id] = 200; // 110 workers each, 880 in total
 return { c, homes, shop, residents, jobs: { [shop.id]: 3 } as Record<number, number> };
}

test('880 workers and 3 jobs: 3 employed, 877 jobless for lack of jobs, only 3 on the road', () => {
 const { c, residents, jobs, shop } = towersAndOneShop(), t = run(c, residents, jobs), e = t.employment;
 assert.equal(e.workers, 880); assert.equal(e.jobs, 3);
 assert.equal(e.employed, 3); assert.equal(e.noJob, 877); assert.equal(e.noRoute+e.noRoad, 0);
 assert.equal(t.commuters, 3); assert.equal(sumTrips(t), 3);
 assert.equal(e.filled.get(shop.id), 3);
 assert.ok(Math.max(...t.flow) <= 3, 'flow carries only the employed');
 assert.equal(t.stranded, 0, 'short of jobs is not the same as cut off');
 // Adding a workplace cuts joblessness by exactly its jobs.
 const factory = put(c, 'factory', 50, 21, 0, 0, { w: 2, d: 2, floors: 2 });
 const more = run(c, residents, { ...jobs, [factory.id]: 200 });
 assert.equal(more.employment.employed, 203); assert.equal(more.employment.noJob, 677);
});

test('enough jobs: everyone works, no workplace exceeds its capacity, trips match commuters', () => {
 const { c, residents, shop } = towersAndOneShop();
 const factory = put(c, 'factory', 50, 21, 0, 0, { w: 2, d: 2, floors: 2 });
 const t = run(c, residents, { [shop.id]: 300, [factory.id]: 700 }), e = t.employment;
 assert.equal(e.employed, 880); assert.equal(e.noJob+e.noRoute+e.noRoad, 0);
 assert.ok(e.filled.get(shop.id)! <= 300 && e.filled.get(factory.id)! <= 700);
 assert.equal(filledTotal(t), 880); assert.equal(sumTrips(t), t.commuters);
 for (const h of e.homes.values()) { assert.equal(h.jobless, 0); assert.ok(isFinite(h.minutes)); }
});

test('the nearer workplace fills first and the overflow commutes further', () => {
 const c = new City(N); road(c, 0, 20, N-1, 20);
 const home = put(c, 'home', 2, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 const near = put(c, 'shop', 8, 21, 0, 0, { w: 1, d: 1, floors: 1 }), far = put(c, 'factory', 55, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 const t = run(c, { [home.id]: 100 }, { [near.id]: 20, [far.id]: 100 }), e = t.employment;
 assert.equal(e.filled.get(near.id), 20); assert.equal(e.filled.get(far.id), workersFor(100)-20);
 const onlyNear = run(c, { [home.id]: 100 }, { [near.id]: 200, [far.id]: 100 });
 assert.equal(onlyNear.employment.filled.get(far.id), 0, 'with room nearby nobody drives far');
 assert.ok(t.commute.get(home.id)! > onlyNear.commute.get(home.id)!, 'overflow raises the average commute');
});

test('a cut road strands homes on the other side; a home off the road is reported separately', () => {
 const c = new City(N); road(c, 0, 20, 30, 20); road(c, 34, 20, N-1, 20); // gap at 31..33
 const cut = put(c, 'home', 2, 18, 0, 0, { w: 2, d: 2, floors: 4 }), linked = put(c, 'home', 40, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 const offRoad = put(c, 'home', 10, 40, 0, 0, { w: 2, d: 2, floors: 4 });
 const shop = put(c, 'shop', 50, 21, 0, 0, { w: 1, d: 1, floors: 1 });
 const t = run(c, { [cut.id]: 40, [linked.id]: 40, [offRoad.id]: 40 }, { [shop.id]: 500 }), e = t.employment;
 assert.equal(e.homes.get(cut.id)!.gap, 'noRoute'); assert.equal(e.homes.get(offRoad.id)!.gap, 'noRoad');
 assert.equal(e.homes.get(linked.id)!.gap, null);
 assert.equal(e.noRoute, workersFor(40)); assert.equal(e.noRoad, workersFor(40)); assert.equal(e.noJob, 0);
 assert.equal(t.stranded, 2*workersFor(40));
 for (let x = 0; x <= 30; x++) assert.equal(t.flow[20*N+x], 0, `no flow on the cut-off stretch at x=${x}`);
 road(c, 31, 20, 33, 20); // repair
 const fixed = run(c, { [cut.id]: 40, [linked.id]: 40, [offRoad.id]: 40 }, { [shop.id]: 500 });
 assert.equal(fixed.employment.homes.get(cut.id)!.gap, null);
});

test('mixed-use residents take their own shop jobs first, without commuting', () => {
 const c = new City(N); road(c, 0, 20, N-1, 20);
 const mixed = put(c, 'mixed', 10, 18, 0, 0, { w: 2, d: 2, floors: 3 }), home = put(c, 'home', 20, 18, 0, 0, { w: 2, d: 2, floors: 3 });
 const t = run(c, { [mixed.id]: 40, [home.id]: 40 }, { [mixed.id]: 12 }), m = t.employment.homes.get(mixed.id)!, h = t.employment.homes.get(home.id)!;
 assert.equal(m.internal, 12); assert.equal(m.commuting, 0); assert.equal(m.jobless, workersFor(40, mixed)-12);
 assert.equal(h.internal+h.commuting, 0, 'the shop is full with its own residents');
 assert.equal(t.commuters, 0); assert.equal(t.trips.length, 0);
 assert.equal(t.employment.employed, 12); assert.equal(t.employment.internal, 12);
});

test('allocation is deterministic regardless of building insertion order', () => {
 const a = towersAndOneShop(), jobs = { ...a.jobs, [a.shop.id]: 333 };
 const once = run(a.c, a.residents, jobs), again = run(a.c, a.residents, jobs);
 // Same city, buildings re-inserted in reverse order.
 const b = new City(N); b.roads.set(a.c.roads); for (const x of [...a.c.buildings.values()].reverse()) b.buildings.set(x.id, { ...x });
 const reversed = run(b, a.residents, jobs);
 const key = (t: Traffic) => JSON.stringify([[...t.employment.homes].sort((p, q) => p[0]-q[0]), [...t.employment.filled].sort((p, q) => p[0]-q[0]), t.trips.map(x => `${x.from}>${x.to}:${x.n}`).sort()]);
 assert.equal(key(once), key(again)); assert.equal(key(once), key(reversed));
 assert.equal(once.employment.employed, 333);
});

test('mood: jobless share costs in proportion, employed workers only pay for long commutes', () => {
 const base = { workers: 100, internal: 0, commuting: 100, minutes: 10, gap: null, jobless: 0, bus: 0, by: [] as number[] };
 assert.equal(homePenalty(base, true), 0);
 assert.equal(homePenalty({ ...base, commuting: 0, minutes: Infinity, gap: 'noJob', jobless: 100 }, true), commutePenalty(Infinity, true));
 const quarter = homePenalty({ ...base, commuting: 75, gap: 'noJob', jobless: 25 }, true);
 assert.ok(Math.abs(quarter-.25*commutePenalty(Infinity, true)) < 1e-9);
});

test('sim, building card, HUD tip and demand tip report employment apart from job supply', () => {
 const { c, homes, shop } = towersAndOneShop();
 put(c, 'utility', 30, 21);
 for (const h of homes) h.occ = 1; shop.occ = 1;
 const s = newState(7), a = analyze(c, s);
 const e = a.traffic.employment;
 assert.ok(e.jobs > 0 && e.jobs < e.workers, `${e.jobs} jobs for ${e.workers} workers`);
 const r = inspectBuilding(c, s, a, homes[0]);
 assert.equal(r.employment!.workers, e.homes.get(homes[0].id)!.workers);
 assert.ok(r.reasons.some(x => x.startsWith('岗位不足')), r.reasons.join('|'));
 const card = formatBuildingCard(r);
 assert.match(card, /劳动力就业/); assert.match(card, /待业/);
 const shopCard = formatBuildingCard(inspectBuilding(c, s, a, shop));
 assert.match(shopCard, new RegExp(`在岗 / 岗位</span><b>${e.filled.get(shop.id)} / `));
 // A shop's card shows only what fills it (land value, pollution, commercial tax), not the residents' mood and services.
 assert.match(shopCard, /地价/); assert.match(shopCard, /商业税<\/span><b>\d+%/);
 for (const t of ['满意度', '教育', '医疗', '公园', '治安']) assert.ok(!shopCard.includes(t), t);
 assert.match(card, /教育/); assert.ok(!card.includes('商业税'));
 const res = step(c, s), se = res.analysis.traffic.employment;
 assert.equal(s.employed, se.employed); assert.equal(s.jobless, se.noJob+se.noRoute+se.noRoad);
 assert.ok(s.employed <= se.jobs, `employment ${s.employed} never exceeds job supply ${se.jobs}`);
 assert.ok(s.jobless > 0 && s.employed > 0);
 assert.equal(jobsTip(s.pop, se), `居民 ${s.pop} · 劳动力 ${se.workers} · 岗位供给 ${se.jobs} · 实际就业 ${se.employed} · 待业 ${s.jobless}`);
 assert.ok(se.employed <= se.jobs && se.employed+s.jobless === se.workers, 'tip numbers add up');
 assert.equal(jobsTip(s.pop, null), `居民 ${s.pop} · 岗位供给统计中`);
 const tip = explainDemand(1, { pop: s.pop, cJobs: s.jobs, iJobs: 0 }, s.taxes, s.happiness, s.demand, s).lines.join('|');
 assert.match(tip, new RegExp(`实际就业 ${s.employed} 人，待业 ${s.jobless} 人`));
});

test('in the sim, a home whose workers find no job is less happy than the same home with jobs', () => {
 const make = (shopOcc: number) => {
  const c = new City(N); road(c, 0, 20, N-1, 20); put(c, 'utility', 30, 21);
  const home = put(c, 'home', 10, 18, 0, 0, { w: 2, d: 2, floors: 2 }); home.occ = 1;
  const shop = put(c, 'shop', 14, 21, 0, 0, { w: 1, d: 1, floors: 1 }); shop.occ = shopOcc;
  const a = analyze(c, newState(7)); return { a, home, job: a.traffic.employment.homes.get(home.id)! };
 };
 const none = make(.1), plenty = make(1);
 assert.ok(none.job.jobless > 0 && plenty.job.jobless < none.job.jobless, `${none.job.jobless} vs ${plenty.job.jobless}`);
 const at = (x: typeof none) => x.a.happiness[x.home.y*N+x.home.x];
 assert.ok(at(none) < at(plenty), `${at(none)} < ${at(plenty)}`);
});

test('replaying the same saved city gives the same employment day by day', async () => {
 const { createDemo } = await import('../src/core');
 const c0 = createDemo(), s0 = newState(7); for (let d = 0; d < 10; d++) step(c0, s0);
 const saved = c0.serialize(), sim = structuredClone(s0);
 const replay = () => {
  const c = City.from(structuredClone(saved)), s = structuredClone(sim), out: string[] = [];
  for (let d = 0; d < 20; d++) { const e = step(c, s).analysis.traffic.employment; out.push(`${e.employed}/${e.noJob}/${e.noRoute}/${e.noRoad}/${[...e.filled.values()].join(',')}`); }
  return out.join('|');
 };
 assert.equal(replay(), replay());
});

test('a big home among many small shops gets every reachable job, however many rounds that takes (PR #37 review)', () => {
 const M = 128, c = new City(M); for (let x = 0; x < M; x++) c.roads[20*M+x] = 1;
 const home = put(c, 'home', 2, 18, 0, 0, { w: 2, d: 2, floors: 10 });
 const jobs: Record<number, number> = {};
 for (let k = 0; k < 40; k++) jobs[put(c, 'shop', 6+k*2, 21, 0, 0, { w: 1, d: 1, floors: 1 }).id] = 3; // 120 jobs, one tile each
 const t = computeTraffic(c, roadAccess(c, 3), b => b.id === home.id ? 200 : 0, 3, b => jobs[b.id] ?? 0), e = t.employment;
 assert.equal(e.workers, workersFor(200, home)); // 110 workers: more than 24 shops' worth
 assert.equal(e.employed, e.workers, `${e.noJob} counted jobless while ${e.jobs-e.employed} jobs are open`);
 assert.equal(e.noJob, 0);
});

test('adult-only workforce scales with building cohort across cottage, highrise, custom senior homes, and demand', () => {
 const make = (kind: 'cottage' | 'highrise', age?: [number, number, number]) => {
  const c = new City(N); road(c, 0, 20, N-1, 20); put(c, 'utility', 30, 21);
  const h = put(c, kind, 4, 18, 0, 0, { w: 2, d: 2, floors: 2 }); h.occ = 1;
  if (age) h.age = age;
  const shop = put(c, 'shop', 10, 21, 0, 0, { w: 2, d: 2, floors: 1 }); shop.occ = 1;
  const s = newState(7), a = analyze(c, s), cen = census(c);
  return { c, s, h, a, cen, e: a.traffic.employment };
 };
 const cot = make('cottage'), hi = make('highrise');
 assert.equal(cot.cen.workers, cot.e.workers);
 assert.equal(hi.cen.workers, hi.e.workers);
 assert.ok(workforceShareOf(cot.h) < BASELINE_WORKER_SHARE && workforceShareOf(hi.h) > BASELINE_WORKER_SHARE);

 const adult = make('highrise', [0, 1, 0]), senior = make('highrise', [0, 0, 1]);
 assert.equal(senior.cen.workers, 0);
 assert.equal(senior.e.workers, 0);
 assert.ok(adult.cen.workers > 0);
 const dAdult = computeDemand(adult.cen, { r: 9, c: 9, i: 9 }, .5);
 const dSenior = computeDemand(senior.cen, { r: 9, c: 9, i: 9 }, .5);
 assert.ok(dSenior.r > dAdult.r, `fewer workers leaves more unfilled jobs: r ${dSenior.r} > ${dAdult.r}`);
 assert.ok(dSenior.i < dAdult.i, `fewer workers lowers industrial staff demand: i ${dSenior.i} < ${dAdult.i}`);
 assert.match(explainDemand(1, senior.cen, { r: 9, c: 9, i: 9 }, .5, dSenior, senior.s).lines[0] ?? '', /劳动力约 0/);
});
