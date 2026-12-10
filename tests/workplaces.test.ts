// #355: homes keep their workplaces from day to day; a few workers change jobs; unhappy residents move within the city first;
// newcomers weigh jobs and mood before the distance to the entrance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, occOf, uses, type AgeShare, type Building, type Workplace } from '../src/core';
import { applyOutMigration, readAge } from '../src/age';
import { JOB_SWITCH, computeTraffic, roadAccess, type FixedJobs } from '../src/traffic';
import { analyze, census, facilityJobs, newState, SERVICE_LOAD, SERVICES, step } from '../src/sim';
import { moveWithin, rankOpenings, type Opening } from '../src/moves';
import { decodeSaveFile, encodeSaveFile, readSave, toStored } from '../src/savefile';
import { WAGE } from '../src/wages';
import { PUBLIC_JOB, QUALIFIED_PUBLIC_JOB } from '../src/publicwork';
import { ledgerReport } from '../src/ledger';
import { formatBuildingCard, inspectBuilding } from '../src/inspect';

const N = 64;
const road = (c: City, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y*N+x] = 1; };
const put = (c: City, ...a: Parameters<City['place']>): Building => { const b = c.place(...a); assert.ok(b, `placed ${a[0]}`); return b; };
const records = (t: ReturnType<typeof computeTraffic>) => new Map([...t.employment.homes].filter(([, h]) => h.places).map(([id, h]) => [id, h.places!]));
const run = (c: City, residents: Record<number, number>, jobs: Record<number, number>, fixed?: FixedJobs) =>
 computeTraffic(c, roadAccess(c, 3), b => residents[b.id] ?? 0, 3, b => jobs[b.id] ?? 0, undefined, undefined, undefined, [], undefined, undefined, undefined, fixed);
const workersAt = (places: Map<number, Workplace[]>, id: number) => [...places.values()].flat().filter(p => p.id === id).reduce((s, p) => s+p.n, 0);

test('schools add commute jobs and household wages without increasing their maintenance', () => {
 const c = new City(N), s = newState(13); road(c, 0, 20, N-1, 20);
 const home = put(c, 'home', 10, 18, 0, 0, { w: 2, d: 2, floors: 2 }); home.edu = 1;
 const before = analyze(c, s), old = census(c, s);
 const school = put(c, 'school', 12, 21);
 const solar = put(c, 'solar', 20, 21), stop = put(c, 'stop', 24, 21);
 const withSchool = census(c, s), a = analyze(c, s);
 const jobs = facilityJobs('school', s);
 assert.equal(withSchool.jobs-old.jobs, jobs);
 assert.equal(a.traffic.employment.jobs-before.traffic.employment.jobs, jobs);
 assert.equal(a.traffic.employment.homes.get(home.id)?.by[QUALIFIED_PUBLIC_JOB], jobs);
 assert.equal(a.publicStaff.get(school.id)?.filled, jobs);
 assert.ok(a.econ.homes.get(home.id)!.wages > before.econ.homes.get(home.id)!.wages);
 assert.equal(withSchool.upkeepByService.school, SERVICES.school.upkeep);
 assert.equal(a.publicStaff.has(solar.id), false);
 assert.equal(a.publicStaff.has(stop.id), false);
 assert.match(formatBuildingCard(inspectBuilding(c, s, a, school)), new RegExp(`${jobs} / ${jobs}`));
 const lowBudget = { ...s, budgets: { ...s.budgets, school: .5 } };
 assert.ok(census(c, lowBudget).jobs < withSchool.jobs);
 assert.equal(census(c, lowBudget).facilityPayroll, withSchool.facilityPayroll/2);
 s.day = 29; step(c, s);
 const ledger = ledgerReport(c, s);
 assert.equal(ledger.totalExpense, s.lastUpkeep);
 assert.equal(ledger.expenseRows.find(r => r.id === 'facilityPayroll')?.amount, 72);
 assert.equal(s.ledger.services, Math.round(withSchool.serviceUpkeep));
});

test('public service capacity tracks staffing, with a half-capacity floor', () => {
 const c = new City(N), s = newState(); road(c, 0, 20, N-1, 20);
 const school = put(c, 'school', 12, 21);
 const vacant = analyze(c, s);
 assert.equal(vacant.publicStaff.get(school.id)?.filled, 0);
 assert.equal(vacant.serviceLoad.school?.capacity, SERVICE_LOAD.school!/2);
 const home = put(c, 'home', 10, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 home.occ = .04; home.edu = 1;
 const partial = analyze(c, s), post = partial.publicStaff.get(school.id)!;
 assert.ok(post.filled > 0 && post.filled < post.jobs);
 assert.equal(partial.serviceLoad.school?.capacity, SERVICE_LOAD.school!*Math.max(.5, post.filled/post.jobs));
 assert.match(formatBuildingCard(inspectBuilding(c, s, partial, school)), new RegExp(`${post.filled} / ${post.jobs}`));
});

test('public facilities hire from the workers left after private workplaces', () => {
 const c = new City(N), s = newState(); road(c, 0, 20, N-1, 20);
 const home = put(c, 'home', 10, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 const shop = put(c, 'shop', 30, 21);
 home.occ = .2;
 const privateOnly = analyze(c, s).traffic.employment;
 const utility = put(c, 'utility', 10, 21);
 const scarce = analyze(c, s);
 assert.ok(privateOnly.filled.get(shop.id)! > 0);
 assert.equal(scarce.traffic.employment.filled.get(shop.id), privateOnly.filled.get(shop.id));
 assert.equal(scarce.publicStaff.get(utility.id)?.filled, 0);
 home.occ = 1;
 assert.ok(analyze(c, s).publicStaff.get(utility.id)!.filled > 0);
});

test('public posts can hire on a road network without private vacancies', () => {
 const c = new City(N), s = newState();
 road(c, 0, 20, N-1, 20); road(c, 0, 40, N-1, 40);
 const west = put(c, 'home', 10, 18), south = put(c, 'home', 10, 38);
 const shop = put(c, 'shop', 30, 21);
 const westUtility = put(c, 'utility', 10, 21), southUtility = put(c, 'utility', 10, 41);
 west.occ = .2; south.occ = .2;
 const a = analyze(c, s);
 assert.ok(a.traffic.employment.filled.get(shop.id)! > 0);
 assert.equal(a.publicStaff.get(westUtility.id)?.filled, 0);
 assert.ok(a.publicStaff.get(southUtility.id)!.filled > 0);
});

test('public commutes add road load even when private hiring uses every estimate round', () => {
 const c = new City(N);
 road(c, 0, 20, N-1, 20);
 const home = put(c, 'home', 2, 18);
 home.age = [0, 1, 0];
 for (let x = 6; x <= 54; x += 2) put(c, 'shop', x, 21);
 const utility = put(c, 'utility', 58, 21);
 const posts = new Map([[utility.id, { id: utility.id, z: PUBLIC_JOB, jobs: 10, road: 20*N+58 }]]);
 const traffic = computeTraffic(c, roadAccess(c, 3), () => 100, 3, () => 1, undefined,
  undefined, undefined, [], undefined, undefined, undefined, undefined, posts);
 assert.equal(traffic.employment.filled.get(utility.id), 10);
 assert.equal(traffic.flow[20*N+5], 34);
});

test('retained public workers do not also load roads as private commuters', () => {
 const c = new City(N);
 road(c, 0, 20, N-1, 20);
 const home = put(c, 'home', 24, 18);
 home.age = [0, 1, 0];
 const shop = put(c, 'shop', 10, 21), utility = put(c, 'utility', 40, 21);
 const posts = new Map([[utility.id, { id: utility.id, z: PUBLIC_JOB, jobs: 10, road: 20*N+40 }]]);
 const fixed = { prior: new Map([[home.id, [{ id: utility.id, z: PUBLIC_JOB, n: 10, minutes: 10 }]]]) };
 const traffic = computeTraffic(c, roadAccess(c, 3), () => 10, 3, () => 10, undefined,
  undefined, undefined, [], undefined, undefined, undefined, fixed, posts);
 const filled = traffic.employment.filled.get(utility.id)!;
 assert.ok(filled > 0);
 assert.equal(traffic.employment.filled.get(shop.id), 0);
 assert.equal(traffic.flow[20*N+16], 0);
 assert.equal(traffic.flow[20*N+32], filled);
});

test('a budget cut to zero posts leaves the nursery and library at half staffing capacity', () => {
 const c = new City(N), s = newState(); road(c, 0, 20, N-1, 20);
 const nursery = put(c, 'nursery', 12, 21), library = put(c, 'library', 20, 21);
 for (const b of [nursery, library]) assert.ok(facilityJobs(b.kind, s) > 0);
 s.budgets.school = .5;
 const a = analyze(c, s);
 for (const b of [nursery, library]) {
  assert.equal(facilityJobs(b.kind, s), 0);
  assert.equal(a.publicStaff.get(b.id)?.factor, .5);
 }
 assert.equal(a.library.get(library.y*N+library.x), .25);
 assert.equal(a.traffic.employment.jobs, 0);
});

test('ordinary public jobs consider nearby workers still available after lab hiring', () => {
 const c = new City(N);
 road(c, 0, 20, N-1, 20);
 const far = put(c, 'home', 5, 18), near = put(c, 'home', 30, 18);
 far.age = near.age = [0, 1, 0];
 near.edu = .5;
 const farLab = put(c, 'lab', 5, 21), nearLab = put(c, 'lab', 32, 21);
 const spareLab = put(c, 'lab', 48, 21), utility = put(c, 'utility', 28, 21);
 const posts = new Map([[utility.id, { id: utility.id, z: PUBLIC_JOB, jobs: 1, road: 20*N+28 }]]);
 const traffic = computeTraffic(c, roadAccess(c, 3), () => 10, 3, b => b.id === farLab.id ? 3 : b.id === nearLab.id ? 1 : b.id === spareLab.id ? 1 : 0, undefined,
  undefined, undefined, [], undefined, undefined, undefined, undefined, posts);
 assert.equal(traffic.employment.homes.get(far.id)?.by[7], 3);
 assert.equal(traffic.employment.homes.get(near.id)?.by[7], 2);
 assert.equal(traffic.employment.homes.get(near.id)?.by[PUBLIC_JOB], 1);
});

for (const kind of ['school', 'hospital'] as const) test(`${kind} gives qualified jobs to more educated workers first`, () => {
 const c = new City(N), s = newState(); road(c, 0, 20, N-1, 20);
 const low = put(c, 'home', 15, 18, 0, 0, { w: 2, d: 2, floors: 8 });
 const high = put(c, 'home', 25, 18, 0, 0, { w: 2, d: 2, floors: 8 }); high.edu = 1;
 put(c, kind, 15, 21);
 const a = analyze(c, s);
 assert.ok(a.traffic.employment.homes.get(high.id)!.by[QUALIFIED_PUBLIC_JOB] > a.traffic.employment.homes.get(low.id)!.by[QUALIFIED_PUBLIC_JOB]);
});

// Four homes along a street and two workplaces, one at each end.
function street() {
 const c = new City(N); road(c, 0, 20, N-1, 20);
 const homes = [10, 20, 30, 40].map(x => put(c, 'home', x, 18, 0, 0, { w: 2, d: 2, floors: 2 }));
 const west = put(c, 'factory', 2, 21, 0, 0, { w: 2, d: 2, floors: 1 }), east = put(c, 'factory', 58, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 const residents = Object.fromEntries(homes.map(h => [h.id, 40]));
 return { c, homes, west, east, residents, jobs: { [west.id]: 50, [east.id]: 50 } as Record<number, number> };
}

test('an unrelated road or new home leaves existing workplaces as they were', () => {
 const { c, homes, residents, jobs } = street();
 const first = records(run(c, residents, jobs));
 road(c, 30, 21, 30, 40);
 const late = put(c, 'home', 31, 30, 0, 0, { w: 2, d: 2, floors: 2 });
 const later = run(c, { ...residents, [late.id]: 40 }, jobs, { prior: first });
 for (const h of homes) assert.deepEqual(later.employment.homes.get(h.id)!.places!.map(p => [p.id, p.n]), first.get(h.id)!.map(p => [p.id, p.n]), `home ${h.id}`);
 assert.ok(later.employment.homes.get(late.id)!.places?.length, 'the new home takes the jobs still open');
});

test('demolishing a workplace moves its workers to other jobs the same day', () => {
 const { c, residents, jobs, west, east } = street();
 const first = records(run(c, residents, { ...jobs, [east.id]: 200 }));
 assert.ok(workersAt(first, west.id) > 0);
 c.remove(west.id);
 const t = run(c, residents, { ...jobs, [east.id]: 200 }, { prior: first }), now = records(t);
 assert.equal(workersAt(now, west.id), 0);
 assert.equal(t.employment.employed, t.employment.workers, 'every worker found a job at the other end');
 assert.equal(workersAt(now, east.id), t.employment.workers);
});

test('each day at most the configured share of workers change jobs', () => {
 // Forty homes far from their factory; a nearer one opens and only a few switch each day.
 const c = new City(N); road(c, 0, 20, N-1, 20);
 const homes: Building[] = []; for (let x = 40; x < 60; x += 2) homes.push(put(c, 'home', x, 18, 0, 0, { w: 2, d: 2, floors: 2 }));
 const far = put(c, 'factory', 0, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 const residents = Object.fromEntries(homes.map(h => [h.id, 60]));
 let prior = records(run(c, residents, { [far.id]: 1000 }));
 const near = put(c, 'factory', 50, 21, 0, 0, { w: 2, d: 2, floors: 1 }), jobs = { [far.id]: 1000, [near.id]: 1000 };
 const total = workersAt(prior, far.id);
 assert.ok(total > 100 && Math.min(...[...prior.values()].flat().map(p => p.minutes)) > JOB_SWITCH.long);
 let moved = 0;
 for (let day = 0; day < 5; day++) {
  const now = records(run(c, residents, jobs, { prior, day, wage: WAGE }));
  const today = workersAt(now, near.id)-workersAt(prior, near.id);
  assert.ok(today > 0 && today <= Math.ceil(total*JOB_SWITCH.share), `day ${day}: ${today} of ${total}`);
  moved += today; prior = now;
 }
 assert.ok(moved < total/2, 'most workers keep their far job for now');
 // Without a day nobody changes jobs.
 assert.equal(workersAt(records(run(c, residents, jobs, { prior })), near.id), workersAt(prior, near.id));
});

// Two vacant homes on one street: the entrance at the west end, jobs at the east end.
function twoHomes() {
 const c = new City(N); road(c, 0, 20, N-1, 20);
 const unhappy = put(c, 'home', 30, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 const byGate = put(c, 'home', 2, 18, 0, 0, { w: 2, d: 2, floors: 2 }), byJobs = put(c, 'home', 56, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 put(c, 'factory', 58, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 for (const b of [byGate, byJobs]) b.occ = 0;
 unhappy.occ = 1;
 const s = newState(3), a = analyze(c, s, false);
 for (const b of [unhappy, byGate, byJobs]) { a.happiness[b.y*N+b.x] = .5; a.landValue[b.y*N+b.x] = .3; }
 return { c, s, a, unhappy, byGate, byJobs };
}

test('outside newcomers prefer a home near open jobs to one near the entrance', () => {
 const { c, a, byGate, byJobs } = twoHomes();
 const list: Opening[] = [{ b: byGate, e: 1, room: 10 }, { b: byJobs, e: 50, room: 10 }];
 rankOpenings(c, a, roadAccess(c, 3), [list]);
 assert.deepEqual(list.map(o => o.b.id), [byJobs.id, byGate.id]);
 assert.ok(list[0].score! > list[1].score!);
 // With jobs out of the picture the entrance breaks the tie.
 for (const b of c.buildings.values()) if (b.kind === 'factory') c.remove(b.id);
 const tie: Opening[] = [{ b: byJobs, e: 50, room: 10 }, { b: byGate, e: 1, room: 10 }];
 rankOpenings(c, a, roadAccess(c, 3), [tie]);
 assert.deepEqual(tie.map(o => o.b.id), [byGate.id, byJobs.id]);
});

test('unhappy residents take a better vacant home in the city and the population stays the same', () => {
 const { c, a, unhappy, byGate, byJobs } = twoHomes();
 a.happiness[unhappy.y*N+unhappy.x] = .2; a.happiness[byJobs.y*N+byJobs.x] = .8;
 const pop = () => [...c.buildings.values()].reduce((s, b) => s+(b.kind === 'home' ? occOf(b)*uses(b).r : 0), 0);
 const before = pop(), lost = Math.round(uses(unhappy).r/2);
 unhappy.occ = 1-lost/uses(unhappy).r;
 const access = roadAccess(c, 3), leaving = new Map([[unhappy.id, lost]]);
 const openings: Opening[] = [{ b: byGate, e: 1, room: 100 }, { b: byJobs, e: 50, room: 100 }];
 rankOpenings(c, a, access, [openings]);
 const moves = moveWithin(c, a, access, new Int32Array(N*N), leaving, openings);
 assert.deepEqual(moves, [{ from: unhappy.id, to: byJobs.id, n: lost }]);
 assert.equal(leaving.get(unhappy.id), 0, 'nobody is left to leave the city');
 assert.ok(Math.abs(pop()-before) < 1e-9);
 // No better home: they leave the city instead.
 a.happiness[byJobs.y*N+byJobs.x] = a.happiness[byGate.y*N+byGate.x] = .2;
 const again = new Map([[unhappy.id, 3]]);
 assert.deepEqual(moveWithin(c, a, access, new Int32Array(N*N), again, [{ b: byGate, e: 1, room: 100, score: 0 }]), []);
 assert.equal(again.get(unhappy.id), 3);
});

test('internal movers keep ranked order after earlier openings fill', () => {
 const { c, a, unhappy, byGate, byJobs } = twoHomes();
 const second = put(c, 'home', 34, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 const at = (b: typeof unhappy) => b.y*N+b.x;
 a.happiness[at(unhappy)] = a.happiness[at(second)] = .2;
 a.happiness[at(byGate)] = a.happiness[at(byJobs)] = .8;
 const openings: Opening[] = [{ b: byGate, e: 1, room: 1 }, { b: byJobs, e: 50, room: 4 }];
 const access = roadAccess(c, 3), leaving = new Map([[second.id, 2], [unhappy.id, 2]]);
 assert.deepEqual(moveWithin(c, a, access, new Int32Array(N*N), leaving, openings), [
  { from: unhappy.id, to: byGate.id, n: 1 },
  { from: unhappy.id, to: byJobs.id, n: 1 },
  { from: second.id, to: byJobs.id, n: 2 },
 ]);
 assert.deepEqual(openings.map(o => o.room), [0, 1]);
});

test('residents moving within the city keep their ages', () => {
 const { c, a, unhappy, byJobs } = twoHomes();
 a.happiness[unhappy.y*N+unhappy.x] = .2; a.happiness[byJobs.y*N+byJobs.x] = .8;
 unhappy.age = [.3, .4, .3]; byJobs.occ = .2; byJobs.age = [0, 1, 0];
 const counts = () => [unhappy, byJobs].reduce((s, b) => s.map((v, i) => v+readAge(b)[i]*occOf(b)*uses(b).r), [0, 0, 0]);
 const before = counts(), lost = uses(unhappy).r*.4, ages = new Map<number, AgeShare>([[unhappy.id, applyOutMigration(unhappy, lost)!]]);
 const access = roadAccess(c, 3), openings: Opening[] = [{ b: byJobs, e: 50, room: 100 }];
 rankOpenings(c, a, access, [openings]);
 assert.equal(moveWithin(c, a, access, new Int32Array(N*N), new Map([[unhappy.id, lost]]), openings, ages).length, 1);
 counts().forEach((v, i) => assert.ok(Math.abs(v-before[i]) < 1e-6, `age group ${i}: ${v} vs ${before[i]}`));
});

test('the day step keeps workplaces, saves them and replays the same seed identically', () => {
 const play = () => { const c = createDemo(), s = newState(7); for (let d = 0; d < 60; d++) step(c, s); return { c, s }; };
 const one = play(), two = play();
 assert.ok(one.c.workplaces.size > 0);
 assert.deepEqual([...one.c.workplaces], [...two.c.workplaces]);
 assert.deepEqual(one.s.popFlow, two.s.popFlow);
 assert.equal(one.s.pop, two.s.pop);
 // Workers keep most jobs from one day to the next.
 const before = new Map(one.c.workplaces);
 step(one.c, one.s);
 let same = 0, all = 0;
 for (const [id, list] of one.c.workplaces) for (const p of list) { all += p.n; same += Math.min(p.n, before.get(id)?.find(q => q.id === p.id)?.n ?? 0); }
 assert.ok(same/all > .9, `${same} of ${all} kept their workplace`);
 // Save and load round trip.
 const game = { city: one.c.serialize(), sim: one.s, savedAt: 1 };
 const back = decodeSaveFile(encodeSaveFile(game));
 assert.deepEqual([...City.from(back.city).workplaces], [...one.c.workplaces]);
 assert.deepEqual(toStored(readSave(toStored(game))).city, toStored(game).city);
});

test('a version-64 save without workplaces loads and assigns them on its first day', () => {
 const c = createDemo(), s = newState(7);
 for (let d = 0; d < 20; d++) step(c, s);
 const raw = toStored({ city: c.serialize(), sim: s, savedAt: 1 }) as unknown as { version: number; city: Record<string, unknown>; sim: Record<string, Record<string, unknown>> };
 delete raw.city.workplaces; delete raw.sim.popFlow.movedWithin; delete raw.sim.yearFlow.movedWithin;
 raw.version = 64;
 const back = readSave(raw), city = City.from(back.city);
 assert.equal(city.workplaces.size, 0);
 assert.equal(back.sim.popFlow.movedWithin, 0);
 step(city, back.sim);
 assert.ok(city.workplaces.size > 0);
});
