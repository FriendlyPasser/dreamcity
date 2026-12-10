import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER, cloneBuilding } from '../src/core';
import { EDUCATION, educationOf, settleEducation, techWorkers } from '../src/education';
import { analyze, newState, step } from '../src/sim';
import { buildingAccess, computeTraffic, roadAccess, roadComponents } from '../src/traffic';
import { Seats, planTransit, type BusLine } from '../src/transit';
import { decodeSaveFile, encodeSaveFile, migrate, readSave, SAVE_VERSION, toStored } from '../src/savefile';

const street = (c: City, y = 20) => c.roads.fill(1, y*c.size, (y+1)*c.size);
const traffic = (c: City) => computeTraffic(c, roadAccess(c, 3));

test('primary and secondary coverage educate homes in two stages, with a slower decline and a library rate hook', () => {
 const c = new City(16), h = c.place('home', 2, 2)!;
 const p = new Float32Array(256).fill(1), s = p.slice(), zero = new Float32Array(256);
 for (let d = 0; d < 90; d++) settleEducation(c, p, zero);
 assert.ok(h.edu! > .47 && h.edu! < .5, 'primary approaches medium in three months');
 const medium = h.edu!;
 for (let d = 0; d < 90; d++) settleEducation(c, p, s);
 assert.ok(h.edu! > .97 && h.edu! < 1);
 const high = h.edu!;
 settleEducation(c, zero, s);
 assert.equal(h.edu, high*(1-EDUCATION.fall));
 h.edu = 0;
 for (let d = 0; d < 90; d++) settleEducation(c, zero, s);
 assert.equal(h.edu, 0, 'secondary alone provides no basic education');
 settleEducation(c, p, zero, () => 2);
 assert.equal(h.edu, EDUCATION.rise);
 assert.ok(medium > h.edu!);
 assert.equal(educationOf({}), 0);
 assert.doesNotThrow(() => settleEducation(new City(16), zero, zero));
 assert.equal(cloneBuilding(h).edu, h.edu);
});

test('school-covered and otherwise identical distant homes get different education, tech jobs and incomes', () => {
 const c = new City(64), s = newState(); street(c);
 const educated = c.place('home', 10, 18)!, remote = c.place('home', 54, 18)!;
 c.place('school', 6, 18); c.place('highschool', 2, 17);
 for (const x of [10, 54]) c.place('lab', x, 21);
 for (const x of [16, 48]) c.place('factory', x, 21);
 const initial = analyze(c, s);
 assert.ok(initial.coverage.school[educated.y*64+educated.x] > 0);
 assert.equal(initial.coverage.school[remote.y*64+remote.x], 0);
 for (let d = 0; d < 90; d++) settleEducation(c, initial.coverage.school, initial.coverage.highschool);
 const a = analyze(c, s), jobs = a.traffic.employment.homes;
 assert.ok(educated.edu! > .7 && remote.edu === 0);
 assert.ok(jobs.get(educated.id)!.by[7] > jobs.get(remote.id)!.by[7]);
 assert.ok(a.econ.homes.get(educated.id)!.income > a.econ.homes.get(remote.id)!.income);
 assert.deepEqual(analyze(c, s, false), a, 'cached and uncached coverage and economics agree');
 const before = educated.edu!;
 step(c, s);
 assert.ok(educated.edu! > before, 'the daily simulation settles education');
 assert.equal(c.at(6, 18)!.edu, undefined, 'non-residences are not educated');
});

test('secondary capacity is separate and only-secondary streets retain education amenity value', () => {
 const c = new City(64), s = newState(); street(c);
 const home = c.place('home', 10, 18)!;
 c.place('home', 25, 21, 0, 0, { w: 2, d: 2, floors: 4 })!.edu = 1;
 const bare = analyze(c, s);
 c.place('highschool', 6, 17);
 const secondary = analyze(c, s), i = home.y*64+home.x;
 assert.equal(secondary.coverage.school[i], 0);
 assert.equal(secondary.serviceLoad.school!.capacity, 0);
 assert.equal(secondary.serviceLoad.highschool!.capacity, 2400);
 assert.ok(secondary.coverage.highschool[i] > 0);
 assert.ok(secondary.landValue[i] > bare.landValue[i]);
 assert.ok(secondary.needs.joy[i] > bare.needs.joy[i]);
 step(c, s); assert.equal(home.edu, 0);
 c.place('school', 16, 18);
 const both = analyze(c, s);
 assert.equal(both.serviceLoad.school!.capacity, 800);
 assert.equal(both.serviceLoad.highschool!.capacity, 2400);
});

test('tech claims prefer education buckets, respect caps across labs and leave other jobs reachable', () => {
 const c = new City(64); street(c);
 const low = c.place('home', 10, 18)!, high = c.place('home', 14, 18)!;
 low.edu = .01; high.edu = .99;
 c.place('lab', 12, 21);
 c.place('lab', 18, 21);
 c.place('factory', 24, 21);
 const t = traffic(c), l = t.employment.homes.get(low.id)!, h = t.employment.homes.get(high.id)!;
 assert.equal(l.by[7], techWorkers(l.workers, low.edu));
 assert.equal(h.by[7], techWorkers(h.workers, high.edu));
 assert.equal(l.jobless, 0); assert.ok(l.by[3] > 0);
 const limited = computeTraffic(c, roadAccess(c, 3), undefined, 3, b => b.kind === 'lab' && b.x === 12 ? 10 : 0);
 assert.equal(limited.employment.homes.get(high.id)!.by[7], 10, 'higher education wins competing claims');
 high.edu = .09;
 const tied = computeTraffic(c, roadAccess(c, 3), undefined, 3, b => b.kind === 'lab' && b.x === 12 ? 4 : 0);
 assert.equal(tied.employment.homes.get(high.id)!.by[7], 4, 'same bucket prefers the shorter commute');
});

test('mixed-use downstairs work is unchanged and tech caps also apply when workplaces share access', () => {
 const c = new City(32); c.roads[10*32+10] = 1;
 const mixed = c.place('mixed', 10, 8, 0, 0, { floors: 8, w: 2, d: 2 })!;
 mixed.edu = 0;
 c.place('lab', 10, 11); c.place('factory', 8, 11, 0, 0, { w: 2, d: 2, floors: 4 });
 const h = traffic(c).employment.homes.get(mixed.id)!;
 assert.equal(h.internal, 12);
 assert.ok(h.by[7] <= techWorkers(h.workers, 0));
 assert.equal(h.jobless, 0);
});

test('ferry-only tech allocation prefers educated homes and caps total tech employment', () => {
 const c = new City(128), n = c.size;
 for (let y = 0; y < n; y++) for (let x = 40; x < 80; x++) c.terrain[y*n+x] = WATER;
 for (let x = 0; x < n; x++) if (x < 40 || x >= 80) c.roads[20*n+x] = 1;
 const p = c.place('pier', 38, 21)!, q = c.place('pier', 80, 21)!;
 const low = c.place('home', 34, 18)!, high = c.place('home', 34, 21)!; high.edu = 1;
 c.place('lab', 80, 18); c.place('factory', 84, 18);
 const line: BusLine = { id: 1, name: '渡轮', color: 1, mode: 'ferry', stops: [p.id, q.id], vehicles: 2 };
 const plan = planTransit(c, [line]); assert.ok(plan.lines[0].ok);
 const run = (limited = false) => computeTraffic(c, roadAccess(c, 3), undefined, 3, limited ? b => b.kind === 'lab' ? 10 : 0 : undefined, roadComponents(c), plan);
 const scarce = run(true).employment.homes;
 assert.ok(scarce.get(high.id)!.by[7] > scarce.get(low.id)!.by[7], 'higher education boards first for scarce tech jobs');
 const h = run().employment.homes.get(low.id)!;
 assert.ok(h.by[7] <= techWorkers(h.workers, 0));
 assert.ok(h.by[3] > 0, 'remaining workers ride to ordinary jobs');
});

test('ferry tech claimants choose their own nearest lab, not the first homes target order', () => {
 const c = new City(128), n = c.size;
 for (let y = 0; y < n; y++) for (let x = 40; x < 80; x++) c.terrain[y*n+x] = WATER;
 for (const y of [20, 64]) for (let x = 0; x < n; x++) if (x < 40 || x >= 80) c.roads[y*n+x] = 1;
 for (let y = 20; y <= 64; y++) for (const x of [34, 84]) c.roads[y*n+x] = 1;
 const p = c.place('pier', 38, 21)!, q = c.place('pier', 80, 21)!;
 const r = c.place('pier', 38, 65)!, s = c.place('pier', 80, 65)!;
 const first = c.place('home', 34, 18)!, later = c.place('home', 34, 65)!;
 first.edu = later.edu = 1;
 const top = c.place('lab', 84, 18)!, bottom = c.place('lab', 84, 65)!;
 const lines: BusLine[] = [{ id: 1, name: '渡轮', color: 1, mode: 'ferry', stops: [p.id, q.id, s.id, r.id], vehicles: 4 }];
 const plan = planTransit(c, lines), access = roadAccess(c, 3), seats = new Seats(plan);
 assert.ok(plan.lines.every(l => l.ok));
 const home = buildingAccess(c, later, access);
 const near = seats.trip(home, buildingAccess(c, bottom, access))!.minutes;
 const far = seats.trip(home, buildingAccess(c, top, access))!.minutes;
 assert.ok(near < far);
 const traffic = computeTraffic(c, access, () => 10, 3, () => 100, roadComponents(c), plan);
 assert.ok(traffic.employment.homes.get(later.id)!.by[7] > 0);
 assert.ok(Math.abs(traffic.employment.homes.get(later.id)!.minutes-near) < 1e-6, JSON.stringify({ near, far, home: traffic.employment.homes.get(later.id) }));
});

test('v36 migrates homes to zero; education roundtrips, replays and rejects invalid values', () => {
 const c = new City(32), s = newState(); street(c, 10);
 const home = c.place('home', 8, 8)!; c.place('school', 12, 8);
 const old = { ...toStored({ city: c.serialize(), sim: s, savedAt: 1 }), version: 36 };
 const migrated = migrate(old); assert.equal(migrated.version, SAVE_VERSION);
 const back = readSave(migrated);
 assert.equal(back.city.buildings.find(b => b.id === home.id)!.edu, 0);
 home.edu = .63;
 const game = { city: c.serialize(), sim: s, savedAt: 1 };
 const imported = decodeSaveFile(encodeSaveFile(game));
 assert.equal(imported.city.buildings.find(b => b.id === home.id)!.edu, .63);
 const replay = City.from(imported.city, 32), rs = imported.sim;
 for (let d = 0; d < 5; d++) { step(c, s); step(replay, rs); }
 assert.deepEqual(replay.serialize(), c.serialize()); assert.deepEqual(rs, s);
 for (const bad of [-.1, 1.1, NaN, Infinity, 'high', null]) {
  const raw = structuredClone(toStored(game));
  Object.assign(raw.city.buildings[0], { edu: bad });
  assert.throws(() => readSave(raw), /受教育程度无效/);
 }
});

test('secondary education coverage and load are cached between days and match an uncached analysis', () => {
 const c = new City(64), s = newState(); street(c);
 for (let x = 4; x < 60; x += 2) { const h = c.place('home', x, 18)!; h.occ = 40; }
 c.place('highschool', 2, 21);
 const same = () => {
  const on = analyze(c, s), off = analyze(c, s, false);
  assert.deepEqual(on.coverage.highschool, off.coverage.highschool);
  assert.deepEqual(on.serviceLoad.highschool, off.serviceLoad.highschool);
  return on;
 };
 const first = same(), again = same();
 assert.notEqual(again.coverage.highschool, first.coverage.highschool, 'each analysis owns its coverage buffer (it is transferred)');
 assert.ok(first.serviceLoad.highschool!.residents > 0);
 s.budgets = { ...s.budgets, school: .5 } as typeof s.budgets; same();
 const second = c.place('highschool', 40, 21)!; same();
 c.remove(second.id); same();
});
