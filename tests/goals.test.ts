import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmpty, createDemo } from '../src/core';
import { newState, upgradeState, step } from '../src/sim';
import { GOALS, claimReadyGoals, readyGoals, normalizeCityName, DEFAULT_CITY_NAME } from '../src/goals';
import { resolveSoftEvent, maybeQueueSoftEvent } from '../src/events';
import { applyEdit } from '../src/edits';
import { SAVE_VERSION, readSave, toStored, encodeSaveFile, decodeSaveFile } from '../src/savefile';

test('goals stay locked until their milestone and claim only once', () => {
  const c = createEmpty(64);
  const s = newState(3);
  s.milestone = 2; s.employed = 10; s.commute = 4;
  assert.equal(readyGoals(c, s).length, 0);
  s.milestone = 3;
  assert.ok(readyGoals(c, s).some(g => g.id === 'commute'));
  const first = claimReadyGoals(c, s);
  assert.ok(first.some(g => g.id === 'commute'));
  const money = s.money;
  assert.equal(claimReadyGoals(c, s).length, 0);
  assert.equal(s.money, money);
  assert.deepEqual(s.goalsDone.filter(id => id === 'commute'), ['commute']);
});

test('books goal needs three surplus months; green sets facade', () => {
  const c = createEmpty(64);
  for (let i = 0; i < 3; i++) c.place('park', 4 + i * 3, 4);
  for (let i = 0; i < 40; i++) c.place('tree', 10 + (i % 10), 10 + ((i / 10) | 0));
  const s = newState(5);
  s.milestone = 4; s.pop = 200;
  s.history = [1, 2, 3].map(day => ({
    day, pop: 200, jobs: 50, employed: 40, jobless: 0, stranded: 0,
    income: 1000, upkeep: 800, money: 10000, happiness: 0.6, commute: 6, food: 200, fed: 1, imports: 0, exports: 0,
  }));
  const got = claimReadyGoals(c, s);
  assert.ok(got.some(g => g.id === 'books'));
  assert.ok(got.some(g => g.id === 'green'));
  assert.equal(s.facade, 1);
  assert.equal(claimReadyGoals(c, s).length, 0);
});

test('soft events resolve once and respect cooldown', () => {
  const c = createDemo(), s = newState(9);
  s.day = 120; s.eventDay = 0;
  let queued = null;
  for (let k = 0; k < 30 && !queued; k++) queued = maybeQueueSoftEvent(c, s);
  assert.ok(queued);
  assert.equal(s.pendingEvent, queued!.id);
  assert.equal(maybeQueueSoftEvent(c, s), null);
  const r = resolveSoftEvent(s, queued!.choices[0].id);
  assert.equal(r.ok, true);
  assert.equal(s.pendingEvent, null);
  assert.equal(s.eventDay, 120);
  assert.equal(resolveSoftEvent(s, 'help').ok, false);
});

test('rename and event edits round-trip through applyEdit', () => {
  const c = createEmpty(32), s = newState(2);
  s.pendingEvent = 'neighbor';
  assert.equal(applyEdit(c, s, { t: 'rename', name: '  银杏巷  ' }).ok, true);
  assert.equal(s.cityName, '银杏巷');
  assert.equal(applyEdit(c, s, { t: 'event', choice: 'help' }).ok, true);
  assert.equal(s.pendingEvent, null);
});

test('save v4 migrates city name and goals; rewards survive reload', () => {
  assert.ok(SAVE_VERSION >= 6);
  const c = createEmpty(32), s = newState(1);
  s.cityName = '南岸'; s.goalsDone = ['commute']; s.facade = 1; s.milestone = 3;
  const raw = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
  // Strip mid-game fields and pretend it is v3.
  const v3 = { ...raw, version: 3, sim: { ...raw.sim } } as Record<string, unknown>;
  delete (v3.sim as any).cityName; delete (v3.sim as any).goalsDone; delete (v3.sim as any).facade;
  delete (v3.sim as any).pendingEvent; delete (v3.sim as any).eventDay;
  const g = readSave(v3);
  assert.equal(g.sim.cityName, DEFAULT_CITY_NAME);
  assert.deepEqual(g.sim.goalsDone, []);
  assert.equal(g.sim.facade, 0);
  // Full round-trip keeps claimed goals.
  s.goalsDone = ['commute', 'green']; s.facade = 1; s.cityName = '南岸';
  const again = decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 2 }));
  assert.equal(again.sim.cityName, '南岸');
  assert.deepEqual(again.sim.goalsDone, ['commute', 'green']);
  assert.equal(again.sim.facade, 1);
});

test('normalizeCityName trims and caps length', () => {
  assert.equal(normalizeCityName('   '), DEFAULT_CITY_NAME);
  assert.equal(normalizeCityName('a'.repeat(30)).length, 24);
});

test('step can claim a ready commute goal without double pay', () => {
  const c = createEmpty(64);
  // Minimal road + house + shop so employment/commute can be non-zero after analyze; we force fields after a step seed.
  const s = upgradeState({ milestone: 3, money: 10000, goalsDone: [], facade: 0 });
  s.employed = 20; s.commute = 5; s.pop = 500;
  // claimReadyGoals is what step uses; call it like a deterministic unit.
  const pay = claimReadyGoals(c, s).reduce((n, g) => n + g.reward, 0);
  assert.ok(pay >= GOALS.find(g => g.id === 'commute')!.reward);
  const money = s.money;
  claimReadyGoals(c, s);
  assert.equal(s.money, money);
});

test('an event\'s mood lift outlasts the daily recompute, then fades (PR #43 review)', () => {
  const run = (choice: string | null) => {
    const c = createEmpty(64), s = newState(4);
    for (let d = 0; d < 3; d++) step(c, s);
    if (choice) { s.pendingEvent = 'neighbor'; assert.equal(resolveSoftEvent(s, choice).ok, true); }
    const days: number[] = [];
    for (let d = 0; d < 60; d++) { step(c, s); days.push(s.happiness); }
    return { days, s };
  };
  const base = run(null), lifted = run('help');
  assert.ok(lifted.days[0] > base.days[0] + .03, `day after: ${lifted.days[0]} vs ${base.days[0]}`);
  assert.ok(lifted.days[10] > base.days[10], 'still lifted ten days later');
  assert.ok(lifted.days[59] - base.days[59] < .01, 'faded after two months');
  const back = decodeSaveFile(encodeSaveFile({ city: createEmpty(32).serialize(), sim: { ...newState(1), moodBoost: .05 }, savedAt: 1 }));
  assert.equal(back.sim.moodBoost, .05);
});

test('late goals (#58): 临水人家, 新城拓荒 and 都会通勤 open at 河港 / 新城 / 都会', async () => {
  const { City, WATER } = await import('../src/core');
  const { waterfront, outsideShare, WATERFRONT_HOMES } = await import('../src/goals');
  const one = { w: 1, d: 1, floors: 1 };
  // A river down x = 30 of a 64 map, a bridge tile and homes on the east bank.
  const c = new City(64);
  for (let y = 0; y < 64; y++) c.terrain[y*64+30] = WATER;
  for (let y = 0; y < WATERFRONT_HOMES; y++) assert.ok(c.place('home', 32, y, 0, 0, one));
  const s = newState(9); s.pop = 3000;
  s.milestone = 5;
  assert.ok(!readyGoals(c, s).some(g => g.id === 'waterfront'), 'locked before 河港');
  s.milestone = 6;
  assert.equal(waterfront(c).bridges, 0);
  assert.ok(!readyGoals(c, s).some(g => g.id === 'waterfront'), 'needs a bridge');
  c.roads[40*64+30] = 1;
  assert.deepEqual(waterfront(c), { bridges: 1, homes: WATERFRONT_HOMES });
  assert.ok(readyGoals(c, s).some(g => g.id === 'waterfront'));
  // Homes 6 tiles from the water do not count.
  const far = new City(64);
  for (let y = 0; y < 64; y++) far.terrain[y*64+30] = WATER;
  far.roads[40*64+30] = 1;
  for (let y = 0; y < WATERFRONT_HOMES; y++) far.place('home', 36, y, 0, 0, one);
  assert.equal(waterfront(far).homes, 0);

  // 新城拓荒: needs 8 open blocks and half the homes outside the start 2×2.
  const big = new City(256); big.open.fill(0); for (const k of [27, 28, 35, 36]) big.open[k] = 1;
  for (let i = 0; i < 10; i++) big.place('home', 100+i*2, 100, 0, 0, one); // start area (blocks 3..4 of 8 → tiles 96..159)
  for (let i = 0; i < 10; i++) big.place('home', 20+i*2, 20, 0, 0, one);   // outside it
  const t = newState(9); t.milestone = 7; t.pop = 5000;
  assert.equal(outsideShare(big), .5);
  assert.ok(!readyGoals(big, t).some(g => g.id === 'frontier'), 'only 4 blocks open');
  for (const k of [29, 37, 20, 21]) big.open[k] = 1;
  assert.ok(readyGoals(big, t).some(g => g.id === 'frontier'));

  // 都会通勤: three lines and riders ≥ 10% of the people.
  const m = newState(9); m.milestone = 8; m.pop = 8000; m.riders = 900;
  m.lines = [1, 2].map(id => ({ id, name: `${id} 路`, color: id, stops: [] }));
  assert.ok(!readyGoals(c, m).some(g => g.id === 'metro'));
  m.lines = [1, 2, 3].map(id => ({ id, name: `${id} 路`, color: id, stops: [] }));
  assert.ok(readyGoals(c, m).some(g => g.id === 'metro'));
  m.riders = 700;
  assert.ok(!readyGoals(c, m).some(g => g.id === 'metro'));
});
