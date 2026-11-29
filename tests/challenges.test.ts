import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { maxFloors, newState, ROAD_REACH, step, uses, type SimState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit, type EditResult } from '../src/edits';
import { expandLeft, openCount } from '../src/terrain';
import { CHALLENGES, ISLAND_FORDS, COAST_ROW, createChallenge, startChallenge, stepChallenge, challengeById, limitsOf, balancedRun, type ChallengeId } from '../src/challenges';
import { readSave, toStored, migrate, loadCity, SAVE_VERSION, SaveContentError } from '../src/savefile';
import { SimHost, type FromHost } from '../src/simhost';
import { cityLine } from '../src/saving';
import { advanceMilestone, levelFor, MILESTONES } from '../src/progress';
import { playChallenge, PLAYS } from '../scripts/challengeplay';
import { createDemo } from '../src/core';
import { roadCostTag } from '../src/inspect';
import { SAME_START } from '../src/challengeui';
import { recordLineRiders } from '../src/transit';
import { lineListHtml, transitLayerData } from '../src/transitui';
import { analyze } from '../src/sim';
import { gateRoutes, roadAccess } from '../src/traffic';

// Challenge maps (#84): fixed maps, rules the worker enforces, a month clock and a stamp.
const fnv = (...arrs: ArrayLike<number>[]) => { let h = 0x811c9dc5; for (const a of arrs) for (let i = 0; i < a.length; i++) h = Math.imul(h^a[i], 0x01000193)>>>0; return h.toString(16); };
const mapHash = (c: City) => fnv(c.terrain, c.open, c.roads, c.zones);
function start(id: ChallengeId) { const city = createChallenge(id), s = newState(7); startChallenge(s, id); return { city, s }; }
function worker(city: City, s: SimState) {
 const out: FromHost[] = [], host = new SimHost(() => {}, () => 0, a => out.push(a));
 let seq = 0; host.handle({ type: 'load', seq: ++seq, city: city.serialize(), sim: structuredClone(s) });
 const send = (edit: Edit): EditResult => { host.handle({ type: 'edit', seq: ++seq, edit }); const a = out.pop()!; assert.equal(a.type, 'ack'); return (a as { result: EditResult }).result; };
 return { host, send };
}

// Pinned: a change to a map's generator changes everyone's map, so it has to be on purpose (and bump these).
const PINNED: Record<ChallengeId, string> = { island: '247f79e4', nosmoke: 'be7bc384', shoestring: '208ca135', coast: '8c3e168e', buses: '50db9613' };
test('challenge maps: the same id always makes exactly the same map, for each of the five', () => {
 assert.deepEqual(CHALLENGES.map(c => c.id), ['island', 'nosmoke', 'shoestring', 'coast', 'buses']);
 for (const ch of CHALLENGES) {
  const a = createChallenge(ch.id), b = createChallenge(ch.id);
  assert.deepEqual([...a.terrain], [...b.terrain], ch.id); assert.deepEqual([...a.open], [...b.open], ch.id); assert.deepEqual([...a.roads], [...b.roads], ch.id);
  assert.deepEqual(a.land, ch.land, ch.id); assert.equal(a.buildings.size, 0, ch.id);
  assert.equal(mapHash(a), PINNED[ch.id], `${ch.id}: map hash`);
 }
 // They are five different maps.
 assert.equal(new Set(CHALLENGES.map(c => mapHash(createChallenge(c.id)))).size, 5);
});

test('challenge maps: each start opens its own blocks and money; the island has only a through road to the locked eastern bank', () => {
 const island = createChallenge('island');
 assert.equal(openCount(island), 16);
 assert.ok(island.road(157, 127) && island.water(157, 127));
 assert.equal(island.isOpen(160, 127), false);
 for (const f of ISLAND_FORDS) {
  for (let y = f.y0; y <= f.y1; y++) for (let x = f.x0; x <= f.x1; x++) assert.ok(island.water(x, y));
 }
 const coast = createChallenge('coast');
 assert.equal(openCount(coast), coast.blocks); for (let bx = 0; bx < coast.blocks; bx++) assert.equal(coast.open[COAST_ROW*coast.blocks+bx], 1);
 assert.equal(coast.terrain[(coast.size-1)*coast.size+10], WATER, 'the sea is south');
 for (const ch of CHALLENGES) { const { s } = start(ch.id); assert.equal(s.money, ch.money); assert.equal(s.challenge, ch.id); assert.equal(s.chMonths, 0); assert.equal(s.chDone, 0); }
 assert.equal(start('shoestring').s.money, 8000);
});

test('island: even optimistically using every reachable lot, 2,000 residents require a new bridge', () => {
 const city = createChallenge('island'), n = city.size;
 assert.ok(expandLeft(city, levelFor(1999)) <= 0, 'cannot open the eastern bank first');
 // Lay every potential road on open dry land. Keep only roads that can reach the outside without a new bridge.
 for (let i = 0; i < city.roads.length; i++) if (!city.terrain[i] && city.isOpen(i%n, (i/n)|0)) city.roads[i] = 1;
 const routes = gateRoutes(city);
 for (let i = 0; i < city.roads.length; i++) if (routes.dist[i] < 0) city.roads[i] = 0;
 const access = roadAccess(city, ROAD_REACH);
 const lots = access.reduce((count, road, i) => count + Number(road >= 0 && !city.terrain[i] && city.isOpen(i%n, (i/n)|0)), 0);
 const tower = { kind: 'highrise', w: 2, d: 2 } as const;
 const perTile = uses({ ...tower, floors: maxFloors(tower) }).r/4;
 assert.ok(lots > 0 && lots*perTile < 2000, `${lots} reachable tiles at most ${perTile} residents per tile`);
});

for (const recovery of ['rebuild', 'undo'] as const) test(`island: ${recovery} restores the starting crossing after demolition`, () => {
 const { city, s } = start('island');
 const p = { x: 157, y: 127 }, islandRoad = 127*city.size+153;
 const clear: Edit = { t: 'clear', a: p, b: p };
 assert.ok(city.water(p.x, p.y) && city.road(p.x, p.y));
 assert.ok(gateRoutes(city).dist[islandRoad] >= 0);
 const before = beginUndo(city, s, clear)!;
 assert.ok(applyEdit(city, s, clear).ok);
 assert.equal(gateRoutes(city).dist[islandRoad], -1);
 const edit: Edit = recovery === 'undo'
  ? { t: 'undo', rec: finishUndo(city, s, before) }
  : { t: 'road', a: p, b: p };
 const result = applyEdit(city, s, edit);
 assert.ok(result.ok, result.msg);
 assert.ok(gateRoutes(city).dist[islandRoad] >= 0);
 const beside = { x: p.x, y: p.y-1 };
 assert.match(applyEdit(city, s, { t: 'road', a: beside, b: beside }).msg!, /只能在渡口架桥/);
});

test('island: a saved original map still accepts roads across its original north ford', () => {
 const c = new City(), s = newState(7);
 startChallenge(s, 'island');
 for (const y of [84, 85]) c.terrain[y*c.size+120] = WATER;
 const city = City.from(c.serialize());
 assert.ok(applyEdit(city, s, { t: 'road', a: { x: 120, y: 80 }, b: { x: 120, y: 94 } }).ok);
 assert.ok(city.road(120, 85));
});

test('challenge rules: the worker refuses each locked edit with its reason, even when a patched front end sends it', () => {
 { const { city, s } = start('nosmoke'), w = worker(city, s);
  const r = w.send({ t: 'zone', a: { x: 100, y: 120 }, b: { x: 104, y: 124 }, z: 3 }); assert.equal(r.ok, false); assert.match(r.msg!, /没有烟囱.*不能划这种区/);
  assert.ok(w.send({ t: 'zone', a: { x: 100, y: 120 }, b: { x: 104, y: 124 }, z: 7 }).ok, 'a tech park is fine'); }
 { const { city, s } = start('buses'), w = worker(city, s);
  const r = w.send({ t: 'road', a: { x: 110, y: 110 }, b: { x: 120, y: 110 }, level: 3 }); assert.equal(r.ok, false); assert.match(r.msg!, /公交之城.*不能修这种路/);
  // Nor by upgrading the avenue it starts with.
  assert.equal(w.send({ t: 'road', a: { x: 100, y: 127 }, b: { x: 110, y: 127 }, level: 3 }).ok, false);
  assert.ok(w.send({ t: 'road', a: { x: 110, y: 110 }, b: { x: 120, y: 110 }, level: 2 }).ok); }
 { const { city, s } = start('coast'), w = worker(city, s); w.host.sim.milestone = 5; w.host.sim.money = 1e6;
  const r = w.send({ t: 'expand', block: (COAST_ROW-1)*city.blocks+3 }); assert.equal(r.ok, false); assert.match(r.msg!, /窄长海岸.*不能扩张/); }
 { const { city, s } = start('island'), w = worker(city, s);
  // A bridge across the south of the ring, away from the fords.
  const r = w.send({ t: 'road', a: { x: 150, y: 128 }, b: { x: 150, y: 140 } }); assert.equal(r.ok, false); assert.match(r.msg!, /河心岛.*只能在渡口架桥/);
  const f = ISLAND_FORDS[0]; assert.ok(w.send({ t: 'road', a: { x: f.x0+2, y: f.y0-4 }, b: { x: f.x0+2, y: f.y1+4 } }).ok, 'a bridge at the north ford'); }
 { const { city, s } = start('shoestring'), w = worker(city, s);
  assert.equal(w.send({ t: 'freeBuild' }).ok, false, 'a challenge never turns into free build'); assert.equal(w.host.sim.free, 0); }
 // A usual city has no rules.
 assert.deepEqual(limitsOf(newState(7)), {});
});

test('challenge rules: an undo record may not put back what the rules forbid', () => {
 const { city, s } = start('nosmoke'), n = city.size, i = 120*n+100;
 const r = applyEdit(city, s, { t: 'undo', rec: { label: '划区', cells: [i], spent: 0, keep: [], before: { roads: [0], zones: [3], buildings: [] }, after: { roads: [0], zones: [0], ids: [], buildings: [] } } });
 assert.equal(r.ok, false); assert.match(r.msg!, /不能划这种区/); assert.equal(city.zones[i], 0);
});

test('challenge clock: one month per month end until the goal is met, then the stamp stays and the clock stops', () => {
 const { city, s } = start('shoestring');
 for (let m = 1; m <= 3; m++) { assert.equal(stepChallenge(city, s), null); assert.equal(s.chMonths, m); }
 s.milestone = 2; s.history = [1, 2, 3].map(() => ({ income: 10, upkeep: 5 }) as SimState['history'][number]);
 assert.equal(balancedRun(s), 3);
 assert.equal(stepChallenge(city, s)?.id, 'shoestring'); assert.equal(s.chMonths, 4); assert.equal(s.chDone, 1);
 s.milestone = 0; assert.equal(stepChallenge(city, s), null); assert.equal(s.chMonths, 4); assert.equal(s.chDone, 1);
 // A usual city has no clock.
 const u = newState(7); assert.equal(stepChallenge(city, u), null); assert.equal(u.chMonths, 0);
 // In the sim: the month end moves the clock, the day it is met reports the stamp.
 const g = start('nosmoke'); for (let d = 0; d < 30; d++) step(g.city, g.s); assert.equal(g.s.chMonths, 1);
});

test('challenge milestones: shoestring passes milestones but pays no reward; other maps pay as usual', () => {
 const { s } = start('shoestring'); s.pop = 200; s.milestone = 0;
 const passed = advanceMilestone(s, !limitsOf(s).noRewards);
 assert.equal(passed.length, 2); assert.equal(s.money, 8000);
 const o = start('nosmoke').s; o.pop = 200; o.milestone = 0; advanceMilestone(o, !limitsOf(o).noRewards);
 assert.equal(o.money, 20000+MILESTONES[1].reward+MILESTONES[2].reward);
});

test('bus city: both qualifying lines must each carry riders for seven consecutive days at month end', () => {
 const { city, s } = start('buses'), ch = challengeById('buses')!;
 s.pop = 1000; s.milestone = 4;
 const ids = [118, 145].map(x => [110, 119, 129].map(y => city.place('stop', x, y)!.id));
 s.lines = ids.map((stops, k) => ({ id: k+1, name: `${k+1} 路`, stops, color: k }));
 const days = (loads: number[], n = 7) => { for (let d = 0; d < n; d++) s.lines = recordLineRiders(s.lines, [1, 2], loads); };
 days([0, 0]); assert.equal(stepChallenge(city, s), null);
 assert.match(ch.progress(city, s), /有客流的线路 0\/2/);
 days([100, 0]); assert.equal(stepChallenge(city, s), null);
 assert.match(ch.progress(city, s), /有客流的线路 1\/2/);
 assert.ok(applyEdit(city, s, { t: 'line', line: { ...s.lines[1], stops: [...ids[1]].reverse() } }).ok);
 days([2, 1], 6); assert.equal(ch.ready(city, s), false);
 days([2, 0], 1); assert.equal(s.lines[1].riderDays, 0, 'empty day resets the observation');
 days([2, 1]); assert.equal(s.chDone, 0, 'not stamped before month end');
 assert.equal(stepChallenge(city, s)?.id, 'buses'); assert.equal(s.chDone, 1);
 s.pop = 999; assert.equal(ch.ready(city, s), false); s.pop = 1000;
 city.remove(ids[1][0]); assert.equal(ch.ready(city, s), false);
 assert.deepEqual(recordLineRiders([], [], []), []);
 assert.equal(recordLineRiders(s.lines, [], [100])[0].riderDays, 0, 'missing line has no riders');
});

test('bus ridership saves: current streak round-trips, legacy starts unobserved, invalid streak rejected', () => {
 const { city, s } = start('buses');
 s.lines = [{ id: 1, name: '1 路', color: 0, stops: [], riderDays: 6 }];
 const raw = toStored({ city: city.serialize(), sim: s, savedAt: 1 });
 assert.equal(readSave(structuredClone(raw)).sim.lines[0].riderDays, 6);
 for (const version of [44, 45, 46]) assert.equal(readSave({ ...structuredClone(raw), version }).sim.lines[0].riderDays, undefined);
 for (const riderDays of [-1, 8, .5, '7']) {
  const bad = structuredClone(raw) as any; bad.sim.lines[0].riderDays = riderDays;
  assert.throws(() => readSave(bad), SaveContentError);
 }
});

test('empty operating line is named in line list and grey on transit overlay', () => {
 const { city, s } = start('buses');
 s.lines = [{ id: 1, name: '1 路', color: 0, stops: [city.place('stop', 118, 126)!.id, city.place('stop', 145, 126)!.id] }];
 const a = analyze(city, s), plan = a.transit.plan;
 assert.match(lineListHtml(s.lines, plan, [0]), /空驶（调整站点）/);
 assert.doesNotMatch(lineListHtml(s.lines, plan, [1]), /空驶/);
 assert.equal(lineListHtml([], null, null), '');
 const layer = transitLayerData(city, plan, a.traffic.transit.segments, 4);
 assert.ok([...layer.edges.values()].flat().some(e => e.color === 0x9b9b9b));
});

test('save 22: a challenge round-trips; every older save loads as a usual city; a bad challenge is refused', () => {
 assert.ok(SAVE_VERSION >= 22);
 const { city, s } = start('island'); s.chMonths = 7; s.chDone = 1;
 const g = { city: city.serialize(), sim: structuredClone(s), savedAt: 1 };
 const back = readSave(structuredClone(toStored(g)));
 assert.equal(back.sim.challenge, 'island'); assert.equal(back.sim.chMonths, 7); assert.equal(back.sim.chDone, 1);
 // The map itself comes back as it was (terrain is saved, not regenerated from the seed, so the ring and fords stay).
 { const c2 = loadCity(back, city.size).city; assert.deepEqual([...c2.terrain], [...city.terrain]); assert.deepEqual([...c2.open], [...city.open]); }
 const u = newState(7), ug = { city: city.serialize(), sim: structuredClone(u), savedAt: 1 };
 const { challenge: _a, chMonths: _b, chDone: _c, ...oldSim } = structuredClone(u), old = { ...toStored(ug), version: 21, sim: oldSim };
 const up = migrate(structuredClone(old)); assert.equal(up.version, SAVE_VERSION);
 assert.deepEqual(up.sim, { ...oldSim, challenge: '', chMonths: 0, chDone: 0 }, 'only the three fields are added');
 const loaded = readSave(structuredClone(old)); assert.equal(loaded.sim.challenge, ''); assert.equal(loaded.sim.money, u.money);
 for (const bad of [{ challenge: 'moon' }, { challenge: '', chMonths: 3 }, { challenge: '', chDone: 1 }, { chDone: 2 }, { chMonths: -1 }, { free: 1 }]) {
  const r = structuredClone(toStored(g)) as any; Object.assign(r.sim, bad);
  assert.throws(() => readSave(r), (e: unknown) => e instanceof SaveContentError, JSON.stringify(bad));
 }
});

test('save 22: an old (version 21) save loads as a usual city and runs day by day exactly as before', () => {
 const city = createDemo(), s = newState(7); for (let d = 0; d < 20; d++) step(city, s);
 const now = toStored({ city: city.serialize(), sim: structuredClone(s), savedAt: 1 });
 const { challenge: _a, chMonths: _b, chDone: _c, ...oldSim } = now.sim, old = { ...now, version: 21, sim: oldSim };
 const g = readSave(structuredClone(old)), c2 = loadCity(g, city.size).city, s2 = g.sim;
 const a: string[] = [], b: string[] = [];
 for (let d = 0; d < 60; d++) { step(city, s); step(c2, s2); a.push(`${s.pop}|${s.money}|${s.rng}|${s.milestone}|${city.buildings.size}`); b.push(`${s2.pop}|${s2.money}|${s2.rng}|${s2.milestone}|${c2.buildings.size}`); }
 assert.equal(s2.challenge, ''); assert.equal(s2.chMonths, 0); assert.deepEqual(b, a);
});

test('challenge previews: a road drag that breaks a map rule says why before it is let go; a usual city is not told', () => {
 const { city, s } = start('island');
 const south = roadCostTag(city, s.money, { x: 150, y: 128 }, { x: 150, y: 140 }, 1, false, s);
 assert.deepEqual(south, { text: '「河心岛」只能在渡口架桥。', bad: true });
 const f = ISLAND_FORDS[0], ford = roadCostTag(city, s.money, { x: f.x0+2, y: f.y0-4 }, { x: f.x0+2, y: f.y1+4 }, 1, false, s);
 assert.equal(ford.bad, false); assert.match(ford.text, /桥/);
 assert.equal(roadCostTag(city, s.money, { x: 150, y: 128 }, { x: 150, y: 140 }, 1, false, newState(7)).bad, false);
 const b = start('buses'), avenue = roadCostTag(b.city, b.s.money, { x: 110, y: 110 }, { x: 120, y: 110 }, 3, false, b.s);
 assert.deepEqual(avenue, { text: '「公交之城」不能修这种路。', bad: true });
 assert.match(SAME_START, /同一个开局.*月份/);
});

test('city list: a challenge city names its map; a stamped one shows the stamp and its months', () => {
 const date = (d: number) => `第 ${d} 天`;
 assert.equal(cityLine({ id: 'a', name: '岛', day: 90, pop: 300, savedAt: 0, challenge: 'island', chMonths: 3 }, date).startsWith('挑战「河心岛」 · 第 3 个月 · '), true);
 assert.equal(cityLine({ id: 'a', name: '岛', day: 400, pop: 2100, savedAt: 0, challenge: 'island', chMonths: 13, chDone: true }, date).startsWith('挑战「河心岛」 · 已完成 · 用了 13 个月 · '), true);
 assert.equal(challengeById('island')!.name, '河心岛');
});

// The balance run (scripts/challengeplay.ts, `npm run balance:challenges`): a scripted player builds each map from its start
// under its rules, through applyEdit, and each one stamps. The months are the reference in docs/challenges.md; a sim change
// that moves them has to update that table too.
// #109 garbage: the scripted player now pays for collection and landfill capacity as the town grows.
// Re-pinned after residential floor upgrades keep headcount: island was 37, coast was 13; nosmoke, shoestring and buses stay.
const REFERENCE: Record<ChallengeId, number> = { island: 39, nosmoke: 17, shoestring: 7, coast: 12, buses: 17 };
test('challenge balance: the scripted player completes every map, in its reference months, without breaking a rule', () => {
 for (const ch of CHALLENGES) {
  const log: string[] = [], r = playChallenge(ch.id, PLAYS[ch.id], REFERENCE[ch.id]+2, log);
  assert.equal(r.stamped, REFERENCE[ch.id], `${ch.id}: stamped in month ${r.stamped}`);
  assert.equal(r.sim.chDone, 1); assert.ok(ch.ready(r.city, r.sim), ch.id);
  // Nothing the plan tried was refused by a rule (the rules' messages all name the map).
  assert.deepEqual(log.filter(l => l.includes(`「${ch.name}」`)), [], ch.id);
  if (ch.id === 'island' || ch.id === 'coast') assert.ok(r.rows.at(-1)!.bridges > 0, ch.id);
  if (ch.id === 'buses') {
   const setup = playChallenge('buses', PLAYS.buses, REFERENCE.buses-1);
   for (const riding of [0, 1, 2]) {
    const city = City.from(setup.city.serialize()), s = structuredClone(setup.sim), original = structuredClone(s.lines);
    const emptyStops = [82, 85, 88].map(x => city.place('stop', x, 126)!.id);
    const editLine = (k: number, stops: number[]) => assert.ok(applyEdit(city, s, { t: 'line', line: { ...original[k], stops } }).ok);
    editLine(0, emptyStops); editLine(1, emptyStops);
    if (riding >= 1) editLine(1, original[1].stops);
    if (riding === 2) editLine(0, original[0].stops);
    for (let d = 0; d < 29; d++) step(city, s);
    assert.equal(s.chDone, 0, 'adjusted stops never stamp mid-month');
    const result = step(city, s);
    assert.equal(result.monthEnd, true);
    assert.equal(s.chDone, riding === 2 ? 1 : 0, `${riding} ridden lines on the same month-${REFERENCE.buses-1} challenge setup`);
    if (!riding) assert.equal(s.riders, 0);
    else assert.ok(s.riders > 0);
   }
  }
 }
});

test('every challenge has its given city name, stored in Chinese', async () => {
 const { CHALLENGES } = await import('../src/challenges');
 const { CHALLENGE_CITY_NAMES } = await import('../src/goals');
 assert.deepEqual(Object.fromEntries(CHALLENGES.map(c => [c.id, c.name])), CHALLENGE_CITY_NAMES);
});
