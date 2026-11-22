import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, createDemo, WATER } from '../src/core';
import { newState, step, type SimState } from '../src/sim';
import { seasonOf } from '../src/seasons';
import { applyEdit, beginUndo, finishUndo } from '../src/edits';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { FESTIVALS, FESTIVAL, FESTIVAL_DAYS, FEST_BOOST, FULL, festivalOn, nextFestival, festivalChip, liveliness, stepFestival, festivalSummary, attendance, yearDay, type FestivalId } from '../src/festivals';
import { SOFT_EVENTS, TRACE_KINDS, TRACE_DAYS, EVENT_COOLDOWN, AGE_EVENT, eventCandidates, maybeQueueSoftEvent, resolveSoftEvent, forceEvent, type SoftEventId } from '../src/events';
import { WISH } from '../src/wishes';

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
  each?.(d); step(c, s);
  const v = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
  for (const ch of v) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  rng.push(s.rng); money.push(Math.round(s.money));
 }
 return { h, pop: s.pop, money: s.money, rng: s.rng, rngs: rng, moneys: money, wishRng: s.wishRng };
}
const answerAll = (c: City, s: SimState) => { if (s.pendingEvent) applyEdit(c, s, { t: 'event', choice: SOFT_EVENTS.find(e => e.id === s.pendingEvent)!.choices[0].id }); };

test('festivals and events never move the sim rng or the wish stream; effects off keeps the golden fingerprint, effects on is pinned', () => {
 const play = (effects: boolean) => {
  FESTIVAL.effects = effects; WISH.effects = false;
  try { const c = createDemo(), s = newState(7); return fingerprint(c, s, 90); } finally { FESTIVAL.effects = true; WISH.effects = true; }
 };
 // Re-pinned for #103 step 3 (wages): off was { h: 3163113752, pop: 827, money: 31653 }, on { h: 3692322289, pop: 827, money: 31828 }.
 // Re-pinned for #103 step 4 (trucks on the roads): off was { h: 1056618398, pop: 839, money: 31539 }, on { h: 3502968930, pop: 839,
 // money: 31735 }; same rng.
 // Re-pinned for #111 step 3 (age-differentiated service loads, workforce, commodity demand, and 5-need happiness weights): off was { h: 2766355291, pop: 839, money: 31537 }, on { h: 4247425677, pop: 839, money: 31733 }; same rng.
 const off = play(false), on = play(true);
 // #112 step 5: reserve interest adds ¥10 to this above-¥30,000 demo; population and RNG are unchanged.
 assert.deepEqual({ h: off.h, pop: off.pop, money: off.money, rng: off.rng }, { h: 3791121038, pop: 843, money: 31463, rng: -572905870 });
 assert.deepEqual(on.rngs, off.rngs, 'the sim rng draws exactly the same numbers every day');
 assert.equal(on.wishRng, off.wishRng, 'and the wishes see the same stream');
 const first = on.moneys.findIndex((m, i) => m !== off.moneys[i]);
 assert.equal(first, firstDay('ginkgo'), 'the first difference is the first day of 银杏祭');
 // Reserve interest adds the same ¥10 with festivals enabled (¥4, ¥3, ¥3).
 assert.deepEqual({ h: on.h, pop: on.pop, money: on.money, rng: on.rng }, { h: 2690292021, pop: 843, money: 31659, rng: -572905870 });
});

test('answering every city event changes money and mood only, never the sim rng', () => {
 const run = (answer: boolean) => { const c = createDemo(), s = newState(7); const f = fingerprint(c, s, 200, () => { if (answer) answerAll(c, s); }); return { f, s }; };
 const quiet = run(false), busy = run(true);
 assert.deepEqual(busy.f.rngs, quiet.f.rngs);
 assert.ok(busy.s.eventDay > 0, 'at least one event came and was answered');
});

test('more than ten events, each picked by season and city state; every choice leaves its own mark', () => {
 assert.ok(SOFT_EVENTS.length >= 10);
 for (const e of SOFT_EVENTS) {
  assert.equal(e.choices.length, 2);
  assert.notEqual(e.choices[0].trace, e.choices[1].trace, `${e.title}: the two choices look different on the map`);
  for (const ch of e.choices) { assert.ok(TRACE_KINDS.includes(ch.trace)); assert.ok(!/[！？!]/.test(ch.note)); }
 }
 // A town with everything: homes, shops, cherry and ginkgo trees, a farm, a bridge and a bus line.
 const c = createDemo(), n = c.size, s = newState(3);
 for (const b of c.buildings.values()) if (b.kind === 'home') b.age = b.x < 128 ? [.2, .8, 0] : [.1, .2, .7];
 s.popYear.grewUp = AGE_EVENT.grewUp;
 const road = c.roads.findIndex(v => v > 0); c.terrain[road] = WATER;
 const farm = c.place('farm', 2, 2)!; c.roads[2*n+4] = 1;
 const ids = [...c.buildings.values()].filter(b => b.kind === 'home').slice(0, 2).map(b => b.id);
 s.lines = [{ id: 1, name: '', color: 0, stops: ids }]; s.movedIn = 5;
 void farm;
 const at = (day: number) => { s.day = day; return new Set(eventCandidates(c, s).map(x => x.e.id)); };
 const winter = at(120), spring = at(210), summer = at(300), autumn = at(0);
 assert.ok(winter.has('snow_day') && !winter.has('neighbor') && !winter.has('picnic'));
 assert.ok(spring.has('picnic') && spring.has('rain_day') && !spring.has('snow_day'));
 assert.ok(summer.has('cool_night') && !summer.has('leaves'));
 assert.ok(autumn.has('harvest') && autumn.has('leaves') && !autumn.has('cool_night'));
 for (const set of [winter, spring, summer, autumn]) for (const id of ['market', 'bridge_open', 'first_bus', 'newcomers'] as SoftEventId[]) assert.ok(set.has(id), id);
 const all = new Set([...winter, ...spring, ...summer, ...autumn]);
 assert.deepEqual([...all].sort(), SOFT_EVENTS.map(e => e.id).sort(), 'every event can come');
 // City state matters: no farm, no harvest; no bridge, no bridge opening; once is once.
 const bare = createEmpty(64), b = newState(3);
 b.day = 0; assert.ok(!eventCandidates(bare, b).some(x => ['harvest', 'bridge_open', 'first_bus', 'market'].includes(x.e.id)));
 s.eventOnce = ['bridge_open']; assert.ok(!at(0).has('bridge_open'));
 s.eventLast = 'market'; assert.ok(!at(0).has('market'), 'not the same event twice in a row');
});

test('events roll on their own stream, answer with a trace on the spot, and the trace leaves after a while', () => {
 const c = createDemo(), s = newState(9);
 s.day = 120; s.eventDay = 0;
 const rng = s.rng, wishRng = s.wishRng;
 let ev = null; for (let k = 0; k < 40 && !ev; k++) ev = maybeQueueSoftEvent(c, s);
 assert.ok(ev && s.eventAt >= 0);
 assert.deepEqual([s.rng, s.wishRng], [rng, wishRng]);
 const at = s.eventAt, money = s.money, choice = ev!.choices.find(ch => ch.money) ?? ev!.choices[0];
 const r = resolveSoftEvent(s, choice.id, c);
 assert.ok(r.ok);
 assert.deepEqual(s.traces, [{ kind: choice.trace, at, until: 120+TRACE_DAYS }]);
 assert.equal(s.money, money+(choice.money ?? 0));
 assert.equal(maybeQueueSoftEvent(c, s), null, 'cooldown');
 s.day = 120+EVENT_COOLDOWN-1; assert.equal(maybeQueueSoftEvent(c, s), null);
 for (let d = 0; d < TRACE_DAYS+1; d++) { s.day = 121+d-1; step(c, s); }
 assert.deepEqual(s.traces, []);
});

test('undo: an answered event comes back with its money, mood and trace; refused once a new event came', () => {
 const c = createDemo(), s = newState(4);
 assert.ok(forceEvent(c, s, 'market'));
 const before = { money: s.money, mood: s.moodBoost, at: s.eventAt, day: s.eventDay };
 const e = { t: 'event' as const, choice: 'host' }, pre = beginUndo(c, s, e)!;
 assert.ok(applyEdit(c, s, e).ok);
 const rec = finishUndo(c, s, pre);
 assert.deepEqual(rec.event?.trace, s.traces[0]);
 assert.equal(rec.event?.money, 500);
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok);
 assert.deepEqual({ money: s.money, mood: s.moodBoost, at: s.eventAt, day: s.eventDay, pending: s.pendingEvent, traces: s.traces.length }, { ...before, pending: 'market', traces: 0 });
 // Answer again, then another event comes: the first answer can no longer be undone.
 const pre2 = beginUndo(c, s, e)!; applyEdit(c, s, e); const rec2 = finishUndo(c, s, pre2);
 forceEvent(c, s, 'neighbor');
 assert.equal(applyEdit(c, s, { t: 'undo', rec: rec2 }).ok, false);
 assert.equal(s.pendingEvent, 'neighbor');
});

test('save: festivals and traces round-trip; a version-12 save migrates without inventing a past', () => {
 const c = createDemo(), s = newState(7);
 s.festLast = [0, 300, 0, 1200]; s.festGain = 40; s.eventOnce = ['first_bus']; s.eventLast = 'market';
 forceEvent(c, s, 'market'); applyEdit(c, s, { t: 'event', choice: 'host' });
 forceEvent(c, s, 'neighbor');
 const back = decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 1 }));
 assert.ok(SAVE_VERSION >= 13);
 for (const k of ['festLast', 'festGain', 'eventRng', 'eventAt', 'eventOnce', 'eventLast', 'traces', 'pendingEvent'] as const) assert.deepEqual(back.sim[k], s[k], k);
 const raw = JSON.parse(JSON.stringify(toStored({ city: c.serialize(), sim: s, savedAt: 1 }), (_k, v) => ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v));
 const old = { ...raw, version: 12, sim: { ...raw.sim } };
 for (const k of ['festLast', 'festGain', 'eventRng', 'eventAt', 'eventOnce', 'eventLast', 'traces']) delete old.sim[k];
 const m = readSave(old);
 assert.deepEqual([m.sim.festLast, m.sim.festGain, m.sim.eventAt, m.sim.eventOnce, m.sim.eventLast, m.sim.traces], [[0, 0, 0, 0], 0, -1, [], '', []]);
 assert.equal(m.sim.pendingEvent, 'neighbor');
 // The old pending event, answered: its trace goes on a road.
 const r = resolveSoftEvent(m.sim, 'help', c);
 assert.ok(r.ok && r.trace && c.roads[r.trace.at] > 0);
 assert.throws(() => readSave({ ...raw, sim: { ...raw.sim, traces: [{ kind: 'moon', at: 1, until: 2 }] } }));
 assert.throws(() => readSave({ ...raw, sim: { ...raw.sim, festLast: [1, 2] } }));
 assert.throws(() => readSave({ ...raw, sim: { ...raw.sim, eventOnce: ['moon'] } }));
});
