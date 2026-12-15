import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, createDemo, WATER } from '../src/core';
import { newState, step, type SimState } from '../src/sim';
import { seasonOf } from '../src/seasons';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { FESTIVALS, FESTIVAL, FESTIVAL_DAYS, FEST_BOOST, FULL, festivalOn, nextFestival, festivalChip, liveliness, stepFestival, festivalSummary, attendance, yearDay, type FestivalId } from '../src/festivals';

// Sim day of a festival's first day in the first year (day 0 is 1 September).
const firstDay = (id: FestivalId) => { const f = FESTIVALS.find(x => x.id === id)!; for (let d = 0; d < 360; d++) if (yearDay(d) === f.start) return d; throw 0; };
const live = (c: City, s: SimState, id: FestivalId) => liveliness(c, s, id).live;

test('calendar: one festival a season on a fixed date, a week long, with a countdown to the next', () => {
 for (const f of FESTIVALS) {
  const d = firstDay(f.id);
  assert.equal(seasonOf(d), f.season, `${f.name} falls in its season`);
  assert.equal(festivalOn(d-1), null);
  assert.deepEqual([festivalOn(d)?.fest.id, festivalOn(d)?.dayOf], [f.id, 1]);
  assert.equal(festivalOn(d+FESTIVAL_DAYS-1)?.dayOf, FESTIVAL_DAYS);
  assert.equal(festivalOn(d+FESTIVAL_DAYS), null);
  assert.equal(festivalOn(d+360)?.fest.id, f.id, 'same date every year');
  assert.deepEqual([nextFestival(d-3).fest.id, nextFestival(d-3).inDays], [f.id, 3]);
 }
 assert.equal(new Set(FESTIVALS.map(f => f.season)).size, 4);
 // A new city opens on 1 September: 银杏祭 on 3 November is 62 days away.
 assert.deepEqual([nextFestival(0).fest.name, nextFestival(0).inDays], ['银杏祭', 62]);
 assert.deepEqual(festivalChip(0), { text: '银杏祭 · 还有 62 天', soon: false, on: false });
 assert.deepEqual(festivalChip(55), { text: '银杏祭 · 还有 7 天', soon: true, on: false });
 assert.deepEqual(festivalChip(61), { text: '明天是银杏祭', soon: true, on: false });
 assert.deepEqual(festivalChip(63), { text: '银杏祭 · 第 2 天', soon: false, on: true });
});

test('liveliness follows each festival\'s own inputs, and only those', () => {
 const c = createEmpty(64), s = newState(1);
 for (const f of FESTIVALS) assert.ok(live(c, s, f.id) < .05, `${f.name} is quiet in an empty city`);
 // 花见: cherry trees (round trees, colour 1) and parks.
 for (let i = 0; i < 15; i++) c.place('tree', 2+i, 2, 1);
 const h1 = live(c, s, 'hanami');
 assert.ok(Math.abs(h1-.25) < 1e-9, `half the cherry trees for full: ${h1}`);
 for (let i = 0; i < 4; i++) c.place('park', 2+i*3, 5);
 assert.ok(Math.abs(live(c, s, 'hanami')-.75) < 1e-9);
 assert.equal(live(c, s, 'ginkgo'), 0, 'cherry trees do not make a ginkgo festival');
 // 银杏祭: ginkgo trees (colour 3).
 for (let i = 0; i < FULL.ginkgo; i++) c.place('tree', 2+(i%25), 10+((i/25)|0), 3);
 assert.equal(live(c, s, 'ginkgo'), 1);
 // 夏日祭: shops, and the share of food residents get.
 assert.equal(live(c, s, 'natsu'), 0);
 for (let i = 0; i < 12; i++) c.place('shop', 2+i*2, 29);
 assert.ok(Math.abs(live(c, s, 'natsu')-.3) < 1e-9);
 s.food = { ...s.food, need: 100, fed: .5 };
 assert.ok(Math.abs(live(c, s, 'natsu')-.5) < 1e-9);
 // 雪灯节: mood, and lived-in homes by the water.
 s.pop = 100; s.happiness = FULL.moodHigh;
 assert.equal(live(c, s, 'yuki'), .5);
 for (let x = 0; x < 64; x++) c.terrain[40*64+x] = WATER;
 for (let i = 0; i < 15; i++) c.place('home', 2+i*3, 41);
 assert.equal(liveliness(c, s, 'yuki').parts[1].have, 15);
 assert.equal(live(c, s, 'yuki'), .75);
 s.happiness = FULL.moodLow;
 assert.equal(live(c, s, 'yuki'), .25);
});

test('a livelier festival lifts mood and shop income more; nothing outside festival days or with effects off', () => {
 const run = (trees: number, day: number, effects = true) => {
  const c = createEmpty(64), s = newState(1);
  for (let i = 0; i < trees; i++) c.place('tree', 2+(i%25), 10+((i/25)|0), 3);
  s.day = day; s.money = 0; s.moodBoost = 0; FESTIVAL.effects = effects;
  try { stepFestival(c, s, 100); } finally { FESTIVAL.effects = true; }
  return { money: s.money, mood: s.moodBoost };
 };
 const d = firstDay('ginkgo'), quiet = run(5, d), busy = run(50, d);
 assert.ok(busy.money > quiet.money && quiet.money > 0, `income ${quiet.money} < ${busy.money}`);
 assert.ok(busy.mood > quiet.mood && quiet.mood > 0, `mood ${quiet.mood} < ${busy.mood}`);
 assert.equal(busy.money, Math.round(100*FEST_BOOST.income));
 assert.equal(busy.mood, FEST_BOOST.mood);
 assert.deepEqual(run(50, d-1), { money: 0, mood: 0 }, 'the day before');
 assert.deepEqual(run(50, d+FESTIVAL_DAYS), { money: 0, mood: 0 }, 'the day after');
 assert.deepEqual(run(50, d, false), { money: 0, mood: 0 }, 'effects off');
});

test('the last day sums up who came and compares with last year', () => {
 const c = createEmpty(64), s = newState(1);
 for (let i = 0; i < 25; i++) c.place('tree', 2+(i%25), 10, 3);
 s.pop = 2000;
 const d = firstDay('ginkgo'), notes = [];
 for (let k = 0; k < FESTIVAL_DAYS; k++) { s.day = d+k; const n = stepFestival(c, s, 40); if (n) notes.push(n); }
 assert.equal(notes.length, 1, 'one summary, on the last day');
 const first = notes[0]!;
 assert.equal(first.people, attendance(2000, .5));
 assert.equal(first.last, 0);
 assert.equal(first.income, Math.round(40*FEST_BOOST.income*.5)*FESTIVAL_DAYS);
 assert.equal(festivalSummary(first), `今年的银杏祭来了 ${first.people.toLocaleString('zh-CN')} 人，这是城里第一次办。商店街多了 ¥${first.income} 进账。`);
 assert.equal(s.festLast[FESTIVALS.findIndex(f => f.id === 'ginkgo')], first.people);
 assert.equal(s.festGain, 0);
 // A year later, with twice the ginkgo.
 for (let i = 0; i < 25; i++) c.place('tree', 2+(i%25), 12, 3);
 let second = null;
 for (let k = 0; k < FESTIVAL_DAYS; k++) { s.day = d+360+k; second = stepFestival(c, s, 40) ?? second; }
 assert.equal(second!.last, first.people);
 assert.ok(second!.people > first.people);
 assert.match(festivalSummary(second!), new RegExp(`^今年的银杏祭来了 ${second!.people.toLocaleString('zh-CN')} 人，比去年多了 ${(second!.people-first.people).toLocaleString('zh-CN')} 人。`));
 assert.match(festivalSummary({ index: 3, people: 1200, last: 1190, income: 0 }), /^今年的银杏祭来了 1,200 人，和去年差不多。$/);
 assert.match(festivalSummary({ index: 0, people: 800, last: 1200, income: 0 }), /比去年少了 400 人。$/);
});

// The 90-day hash of tests/roads.test.ts.
function fingerprint(c: City, s: SimState, days: number, each?: (d: number) => void) {
 let h = 0; const rng: number[] = [], money: number[] = [];
 for (let d = 0; d < days; d++) {
  each?.(d); step(c, s, true, undefined, () => 0);
  const v = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
  for (const ch of v) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  rng.push(s.rng); money.push(Math.round(s.money));
 }
 return { h, pop: s.pop, money: s.money, rng: s.rng, rngs: rng, moneys: money };
}

test('festivals never move the sim rng; effects off keeps the golden fingerprint, effects on is pinned', () => {
 const play = (effects: boolean) => {
  FESTIVAL.effects = effects;
  try { const c = createDemo(), s = newState(7); return fingerprint(c, s, 90); } finally { FESTIVAL.effects = true; }
 };
 // Re-pinned for #103 step 3 (wages): off was { h: 3163113752, pop: 827, money: 31653 }, on { h: 3692322289, pop: 827, money: 31828 }.
 // Re-pinned for #103 step 4 (trucks on the roads): off was { h: 1056618398, pop: 839, money: 31539 }, on { h: 3502968930, pop: 839,
 // money: 31735 }; same rng.
 // Re-pinned for #111 step 3 (age-differentiated service loads, workforce, commodity demand, and 5-need happiness weights): off was { h: 2766355291, pop: 839, money: 31537 }, on { h: 4247425677, pop: 839, money: 31733 }; same rng.
 const off = play(false), on = play(true);
 // Re-pinned: residential floor upgrades keep headcount (new rooms fill via newcomers). Off was { h: 245989885, pop: 831, money: 30433, rng: -1683171937 }, on { h: 881935606, pop: 831, money: 30623, rng: -1683171937 }.
 // Rotating emergency response estimates changes the daily happiness series (#358).
 assert.deepEqual({ h: off.h, pop: off.pop, money: off.money, rng: off.rng }, { h: 536655905, pop: 864, money: 29743, rng: 1790919090 });
 assert.deepEqual(on.rngs, off.rngs, 'the sim rng draws exactly the same numbers every day');
 const first = on.moneys.findIndex((m, i) => m !== off.moneys[i]);
 assert.equal(first, firstDay('ginkgo'), 'the first difference is the first day of 银杏祭');
 assert.deepEqual({ h: on.h, pop: on.pop, money: on.money, rng: on.rng }, { h: 2865781358, pop: 864, money: 29921, rng: 1790919090 });
});

test('save: festivals round-trip; a version-12 save migrates without inventing a past', () => {
 const c = createDemo(), s = newState(7);
 s.festLast = [0, 300, 0, 1200]; s.festGain = 40;
 const back = decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 1 }));
 assert.ok(SAVE_VERSION >= 13);
 for (const k of ['festLast', 'festGain'] as const) assert.deepEqual(back.sim[k], s[k], k);
 const raw = JSON.parse(JSON.stringify(toStored({ city: c.serialize(), sim: s, savedAt: 1 }), (_k, v) => ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v));
 const old = { ...raw, version: 12, sim: { ...raw.sim } };
 for (const k of ['festLast', 'festGain']) delete old.sim[k];
 const m = readSave(old);
 assert.deepEqual([m.sim.festLast, m.sim.festGain], [[0, 0, 0, 0], 0]);
 assert.throws(() => readSave({ ...raw, sim: { ...raw.sim, festLast: [1, 2] } }));
});
