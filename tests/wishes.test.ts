import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, createDemo, WATER, specs } from '../src/core';
import { newState, step, analyze, WISH_SALT, type Analysis, type SimState } from '../src/sim';
import { createNew } from '../src/terrain';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { stopSpot } from '../src/transit';
import { readSave, loadCity, toStored, SAVE_VERSION } from '../src/savefile';
import { cityNames } from '../src/names';
import { WISH, WISH_THANKS, WISH_GAP, DECLINE_GAP, MAX_WISHES, REWARD, ONBOARDING, SHOP_MORE, TREES_MORE, TOURIST_FEW, TOURIST_OK, wishCandidates, wishStatus, stepWishes, nextWish, describeWish, type Wish, type WishKind } from '../src/wishes';
import { playWishes } from '../scripts/wishplay';
import { FESTIVAL } from '../src/festivals';
import { unlockLevel } from '../src/progress';

// A 64-tile lot: the avenue on rows 31–32, every onboarding wish already offered so each test sees only its own kind.
function lot() {
 const c = createEmpty(64), s = newState(5);
 s.wishOnce = [...ONBOARDING];
 return { c, s };
}
const at = (c: City, x: number, y: number) => y*c.size+x;
const kinds = (c: City, s: SimState, a = analyze(c, s)) => wishCandidates(c, s, a).map(w => w.kind);
const offer = (c: City, s: SimState, kind: WishKind, a = analyze(c, s)): Wish => {
 const d = wishCandidates(c, s, a).find(w => w.kind === kind);
 assert.ok(d, `${kind} is a candidate`);
 return { ...d!, id: s.wishSeq++, day: s.day, accepted: false };
};
const status = (c: City, s: SimState, w: Wish, a = analyze(c, s)) => wishStatus(c, s, a, w);
// An analysis with one field swapped, for conditions read from traffic or pollution.
const withField = (a: Analysis, patch: Partial<Analysis>): Analysis => ({ ...a, ...patch });

test('tourist: an unlocked town with a street shop and few tourists asks for passenger access', () => {
 const { c, s } = lot();
 assert.ok(!kinds(c, s).includes('tourist'));
 s.milestone = unlockLevel('station');
 assert.ok(!kinds(c, s).includes('tourist'), 'empty city has no shopkeeper');
 const shop = c.place('shop', 20, 30)!;
 const low = withField(analyze(c, s), { tourists: TOURIST_FEW-1 });
 const w = offer(c, s, 'tourist', low);
 assert.equal(w.ref, shop.id); assert.equal(w.at, at(c, shop.x, shop.y));
 assert.equal(status(c, s, w, low), 'open');
 assert.ok(!kinds(c, s, withField(low, { tourists: TOURIST_FEW })).includes('tourist'));
 shop.occ = 0; assert.ok(!kinds(c, s, low).includes('tourist')); shop.occ = 1;
 s.milestone = unlockLevel('station')-1; assert.ok(!kinds(c, s, low).includes('tourist'));
 s.milestone++;
 const offStreet = c.place('shop', 4, 4)!; c.remove(shop.id);
 assert.ok(!kinds(c, s, low).includes('tourist'), 'a shop without an address does not ask');
 c.remove(offStreet.id);
});

test('tourist: a station, pier, airport or enough visitors fulfils it; a missing shop withdraws it', () => {
 for (const facility of ['station', 'pier', 'airport'] as const) {
  const { c, s } = lot(); s.milestone = unlockLevel('station');
  const shop = c.place('shop', 20, 30)!;
  const low = withField(analyze(c, s), { tourists: 0 }), w = offer(c, s, 'tourist', low);
  assert.equal(status(c, s, w, withField(low, { tourists: TOURIST_OK-1 })), 'open');
  assert.equal(status(c, s, w, withField(low, { tourists: TOURIST_OK })), 'done');
  const b = c.place(facility, 0, 31-specs[facility].d)!; assert.ok(b);
  assert.equal(status(c, s, w, low), 'done');
  assert.ok(!kinds(c, s, low).includes('tourist'), 'existing passenger facility suppresses a fresh request');
  c.remove(b.id); c.remove(shop.id); assert.equal(status(c, s, w, low), 'gone');
 }
});

test('tourist: accepted wishes round-trip and give the normal thanks and mood reward once', () => {
 const { c, s } = lot(); s.milestone = unlockLevel('station');
 c.place('shop', 20, 30);
 const a = withField(analyze(c, s), { tourists: 0 }), w = offer(c, s, 'tourist', a);
 s.wishes = [w]; assert.ok(applyEdit(c, s, { t: 'acceptWish', id: w.id }).ok);
 const stored = toStored({ city: c.serialize(), sim: s, savedAt: 1 }), g = readSave(stored);
 assert.equal(stored.version, SAVE_VERSION); assert.deepEqual(g.sim.wishes, s.wishes);
 const text = describeWish(c, s, w);
 assert.equal(text.place, cityNames(c, []).shops.get(w.ref));
 assert.match(text.hint, /火车站/); assert.match(text.hint, new RegExp(String(TOURIST_OK)));
 const before = g.sim.moodBoost; g.sim.wishNext = 1e9;
 const done = stepWishes(c, g.sim, withField(a, { tourists: TOURIST_OK }));
 assert.equal(done.length, 1); assert.equal(done[0].thanks, WISH_THANKS.tourist);
 assert.equal(g.sim.moodBoost, before+REWARD.tourist.mood!);
 assert.deepEqual(stepWishes(c, g.sim, a), []); assert.equal(g.sim.moodBoost, before+REWARD.tourist.mood!);
});

test('park: an addressed home with no park nearby asks; a park in reach fulfils it; a demolished home withdraws it', () => {
 const { c, s } = lot();
 const h = c.place('home', 10, 29)!;
 assert.ok(cityNames(c, []).addr.has(h.id), 'the home has an address');
 const w = offer(c, s, 'park');
 assert.equal(w.ref, h.id);
 assert.equal(status(c, s, w), 'open');
 c.place('park', 12, 29);
 assert.equal(status(c, s, w), 'done');
 c.remove(h.id);
 assert.equal(status(c, s, w), 'gone');
});

test('shop: a shop with few neighbours asks; more homes around fulfil it; a demolished shop withdraws it', () => {
 const { c, s } = lot();
 const shop = c.place('shop', 20, 30)!;
 const w = offer(c, s, 'shop');
 assert.equal(w.ref, shop.id); assert.equal(w.n, 0);
 assert.equal(status(c, s, w), 'open');
 for (let x = 12; x < 30 && status(c, s, w) === 'open'; x += 2) for (const y of [27, 33, 35]) c.place('tower', x, y);
 assert.equal(status(c, s, w), 'done', `${SHOP_MORE} more residents nearby`);
 c.remove(shop.id);
 assert.equal(status(c, s, w), 'gone');
});

test('bridge (onboarding): open water by the roads and no bridge asks; a road over the water fulfils it; no water withdraws it', () => {
 const c = createEmpty(64), s = newState(5);
 s.wishOnce = ['farm'];
 for (let y = 0; y < 64; y++) for (let x = 40; x < 43; x++) { c.terrain[at(c, x, y)] = WATER; c.roads[at(c, x, y)] = 0; }
 for (let x = 43; x < 64; x++) for (const y of [31, 32]) c.roads[at(c, x, y)] = 0;
 const a = analyze(c, s);
 assert.equal(nextWish(c, s, a)?.kind, 'bridge', 'onboarding comes first');
 const w = offer(c, s, 'bridge', a);
 assert.equal(c.terrain[w.at], WATER);
 c.open.fill(0); c.open[0] = 1;
 assert.ok(!kinds(c, s).includes('bridge'), 'water in a block not bought yet does not count');
 c.open.fill(1);
 assert.equal(status(c, s, w), 'open');
 for (let x = 40; x < 45; x++) c.roads[at(c, x, 31)] = 1;
 assert.equal(status(c, s, w), 'done');
 for (let x = 40; x < 45; x++) c.roads[at(c, x, 31)] = 0;
 c.terrain.fill(0);
 assert.equal(status(c, s, w), 'gone', 'no water left to cross');
});

test('bus (onboarding): unlocked buses and no line asks; a line fulfils it; the asking home gone withdraws it', () => {
 const { c, s } = lot(); s.wishOnce = ['farm', 'bridge', 'expand'];
 const h = c.place('home', 10, 29)!;
 assert.ok(!kinds(c, s).includes('bus'), 'locked before 小镇');
 s.milestone = 2;
 const w = offer(c, s, 'bus');
 assert.equal(w.ref, h.id);
 assert.equal(status(c, s, w), 'open');
 s.lines = [{ id: 1, name: '1 路', color: 0, stops: [1, 2] }];
 assert.equal(status(c, s, w), 'done');
 s.lines = []; c.remove(h.id);
 assert.equal(status(c, s, w), 'gone');
});

test('expand (onboarding): an unspent claim asks, pointing at a buyable block; buying any block fulfils it', () => {
 const c = createNew(256, { preset: 'plain', seed: 1 }), s = newState(5); s.wishOnce = ['farm', 'bridge', 'bus'];
 assert.ok(!kinds(c, s).includes('expand'), 'no claim yet');
 s.milestone = 1;
 const w = offer(c, s, 'expand');
 assert.equal(c.open[w.n], 0);
 assert.equal(status(c, s, w), 'open');
 c.open[w.n] = 1;
 assert.equal(status(c, s, w), 'done');
 // A wish whose need was met before the player took it on is withdrawn quietly: nothing paid.
 const money = s.money; s.wishes = [w];
 assert.deepEqual(stepWishes(c, s, analyze(c, s)), []);
 assert.equal(s.money, money);
 assert.ok(!s.wishes.some(x => x.id === w.id));
});

test('farm (onboarding): roads and no farmland asks, at an edge road; farmland fulfils it, and an offered one is withdrawn quietly', () => {
 const c = createEmpty(64), s = newState(5);
 const a = analyze(c, s);
 assert.equal(nextWish(c, s, a)?.kind, 'farm');
 const w = offer(c, s, 'farm', a);
 assert.equal(w.at%64, 63, 'the road at the map edge');
 c.zones[at(c, 10, 29)] = 8;
 assert.equal(status(c, s, w), 'done');
 s.wishes = [w]; const money = s.money;
 stepWishes(c, s, analyze(c, s));
 assert.equal(s.money, money, 'offered, not accepted: no reward');
 assert.equal(s.wishes.some(x => x.kind === 'farm'), false);
});

test('jam: the most loaded road over capacity asks; flow back under capacity fulfils it; the road removed withdraws it', () => {
 const { c, s } = lot();
 const base = analyze(c, s), flow = new Float32Array(base.traffic.flow.length), i = at(c, 20, 31);
 flow[i] = 200; flow[at(c, 22, 31)] = 110;
 const a = withField(base, { traffic: { ...base.traffic, flow } });
 const w = offer(c, s, 'jam', a);
 assert.equal(w.at, i);
 assert.equal(status(c, s, w, a), 'open');
 flow[i] = 60;
 assert.equal(status(c, s, w, a), 'done');
 c.roads[i] = 0;
 assert.equal(status(c, s, w, a), 'gone');
});

test('smoke: a home in workshop smoke asks; trees planted around it (or clean air) fulfil it; the home gone withdraws it', () => {
 const { c, s } = lot();
 const h = c.place('home', 10, 29)!; c.place('factory', 14, 29);
 const base = analyze(c, s), pollution = new Float32Array(base.pollution.length);
 pollution[at(c, 10, 29)] = .5;
 const a = withField(base, { pollution });
 const w = offer(c, s, 'smoke', a);
 assert.equal(w.ref, h.id); assert.equal(w.n, 0);
 assert.equal(status(c, s, w, a), 'open');
 for (const [x, y] of [[9, 28], [10, 28], [11, 28]].slice(0, TREES_MORE)) c.place('tree', x, y);
 assert.equal(status(c, s, w, a), 'done');
 for (const b of [...c.buildings.values()]) if (b.kind === 'tree') c.remove(b.id);
 pollution[at(c, 10, 29)] = .1;
 assert.equal(status(c, s, w, a), 'done', 'the air cleared');
 c.remove(h.id);
 assert.equal(status(c, s, w, a), 'gone');
});

test('a fulfilled accepted wish pays its reward once, returns the resident’s thanks, and is gone from the list', () => {
 const { c, s } = lot();
 c.place('home', 10, 29);
 const w = { ...offer(c, s, 'park'), accepted: true };
 s.wishes = [w]; c.place('park', 12, 29);
 const mood = s.moodBoost;
 const done = stepWishes(c, s, analyze(c, s));
 assert.deepEqual(done.map(x => x.id), [w.id]);
 assert.ok(Math.abs(s.moodBoost-mood-REWARD.park.mood!) < 1e-9);
 assert.equal(done[0].thanks, WISH_THANKS.park);
 assert.ok(!s.wishes.some(x => x.id === w.id));
 // Money kinds pay money; with the effects switch off nothing is paid.
 const { c: c2, s: s2 } = lot(); s2.wishOnce = []; s2.milestone = 1;
 const w2: Wish = { id: 1, kind: 'farm', at: 0, ref: 0, n: 0, day: 0, accepted: true };
 s2.wishes = [w2]; c2.zones[at(c2, 5, 29)] = 8; c2.place('home', 10, 29);
 const m2 = s2.money;
 WISH.effects = false;
 try { stepWishes(c2, s2, analyze(c2, s2)); } finally { WISH.effects = true; }
 assert.equal(s2.money, m2);
});

test('pacing: at most three wishes, a gap between new ones, and a decline holds the next one back', () => {
 const { c, s } = lot(); s.wishOnce = []; s.milestone = 2;
 for (let x = 4; x < 60; x += 6) c.place('home', x, 29);
 c.place('shop', 30, 33);
 const days: number[] = [];
 for (let d = 0; d < 60; d++) { s.day = d; stepWishes(c, s, analyze(c, s)); if (s.wishes.length > days.length) days.push(d); assert.ok(s.wishes.length <= MAX_WISHES); }
 assert.equal(s.wishes.length, MAX_WISHES);
 assert.deepEqual(days, [0, WISH_GAP, 2*WISH_GAP]);
 assert.deepEqual(s.wishes.map(w => w.kind), ['farm', 'bus', s.wishes[2].kind], 'onboarding first');
 assert.deepEqual(s.wishOnce, ['farm', 'bus']);
 const gone = s.wishes[2];
 assert.ok(applyEdit(c, s, { t: 'declineWish', id: gone.id }).ok);
 assert.equal(s.wishNext, s.day+DECLINE_GAP);
 const back = s.day;
 for (let d = 1; d < DECLINE_GAP; d++) { s.day = back+d; stepWishes(c, s, analyze(c, s)); assert.equal(s.wishes.length, 2, `held on day +${d}`); }
 s.day = back+DECLINE_GAP; stepWishes(c, s, analyze(c, s));
 assert.equal(s.wishes.length, 3);
 assert.notEqual(`${s.wishes[2].kind}:${s.wishes[2].ref || s.wishes[2].at}`, `${gone.kind}:${gone.ref || gone.at}`, 'a declined wish is not asked again soon');
 // Onboarding kinds are offered once: declining bus does not bring it back.
 const bus = s.wishes.find(w => w.kind === 'bus')!;
 applyEdit(c, s, { t: 'declineWish', id: bus.id });
 for (let d = 1; d <= 200; d++) { s.day = back+DECLINE_GAP+d; stepWishes(c, s, analyze(c, s)); }
 assert.ok(!s.wishes.some(w => w.kind === 'bus'));
});

test('accept and decline are undoable edits; undo is refused once the wish has moved on', () => {
 const { c, s } = lot(); s.wishOnce = [];
 c.place('home', 10, 29); stepWishes(c, s, analyze(c, s));
 const id = s.wishes[0].id;
 const run = (e: Edit) => { const pre = beginUndo(c, s, e)!, r = applyEdit(c, s, e); assert.ok(r.ok, r.msg); return finishUndo(c, s, pre); };
 const acc = run({ t: 'acceptWish', id });
 assert.equal(s.wishes[0].accepted, true);
 assert.ok(!applyEdit(c, s, { t: 'acceptWish', id }).ok, 'already taken on');
 assert.ok(applyEdit(c, s, { t: 'undo', rec: acc }).ok);
 assert.equal(s.wishes[0].accepted, false);
 assert.equal(acc.label, '接下心愿');
 const before = JSON.stringify([s.wishes, s.wishDeclined, s.wishNext]);
 const dec = run({ t: 'declineWish', id });
 assert.equal(s.wishes.length, 0);
 assert.ok(applyEdit(c, s, { t: 'undo', rec: dec }).ok);
 assert.equal(JSON.stringify([s.wishes, s.wishDeclined, s.wishNext]), before);
 const acc2 = run({ t: 'acceptWish', id });
 s.wishes = [];
 const r = applyEdit(c, s, { t: 'undo', rec: acc2 });
 assert.ok(!r.ok && /已经不在/.test(r.msg!));
 assert.ok(!applyEdit(c, s, { t: 'declineWish', id: 999 }).ok);
});

test('describeWish names the place from the city names and the reward', () => {
 const { c, s } = lot();
 const h = c.place('home', 10, 29)!, w = offer(c, s, 'park');
 const t = describeWish(c, s, w), addr = cityNames(c, []).addr.get(h.id)!;
 assert.ok(t.title.includes(addr.street), t.title);
 assert.ok(!/[！？]/.test(t.title+t.body+t.hint));
 assert.equal(t.reward, '居民心情小升一阵');
});

test('save: wishes round-trip; a version-11 save migrates to an empty list with its own wish stream', () => {
 const c = createDemo(), s = newState(7);
 for (let d = 0; d < 25; d++) step(c, s);
 assert.ok(s.wishes.length >= 2);
 applyEdit(c, s, { t: 'acceptWish', id: s.wishes[0].id });
 applyEdit(c, s, { t: 'declineWish', id: s.wishes[1].id });
 const raw = JSON.parse(JSON.stringify(toStored({ city: c.serialize(), sim: s, savedAt: 1 }), (_k, v) => ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v));
 const g = readSave(toStored({ city: c.serialize(), sim: s, savedAt: 1 }));
 assert.ok(SAVE_VERSION >= 12);
 assert.deepEqual(g.sim.wishes, s.wishes);
 assert.deepEqual([g.sim.wishSeq, g.sim.wishRng, g.sim.wishNext, g.sim.wishDeclined, g.sim.wishOnce], [s.wishSeq, s.wishRng, s.wishNext, s.wishDeclined, s.wishOnce]);
 const old = { ...raw, version: 11, sim: { ...raw.sim } };
 for (const k of ['wishes', 'wishSeq', 'wishRng', 'wishNext', 'wishDeclined', 'wishOnce']) delete old.sim[k];
 const m = readSave(old);
 assert.deepEqual(m.sim.wishes, []);
 assert.equal(m.sim.wishRng, (s.rng^WISH_SALT)|0);
 assert.deepEqual([m.sim.wishSeq, m.sim.wishNext, m.sim.wishDeclined, m.sim.wishOnce], [1, 0, [], []]);
 assert.throws(() => readSave({ ...raw, sim: { ...raw.sim, wishes: [{ ...s.wishes[0], kind: 'moon' }] } }));
 assert.throws(() => readSave({ ...raw, sim: { ...raw.sim, wishes: [1, 2, 3, 4].map(id => ({ ...s.wishes[0], id })) } }));
});

// Same hash as tests/roads.test.ts, plus the per-day series (pop|money|rng|happiness) to find the first difference.
function fingerprint(c: City, s: SimState, days: number, each?: (d: number) => void, after?: (d: number, result: ReturnType<typeof step>) => void) {
 let h = 0; const series: string[] = [];
 for (let d = 0; d < days; d++) {
  each?.(d); const result = step(c, s); after?.(d, result);
  const v = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
  for (const ch of v) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  series.push(`${s.pop}|${Math.round(s.money)}|${s.rng}|${s.happiness.toFixed(6)}`);
 }
 return { h, pop: s.pop, money: s.money, rng: s.rng, series };
}
const acceptAll = (c: City, s: SimState) => { for (const w of s.wishes) if (!w.accepted) applyEdit(c, s, { t: 'acceptWish', id: w.id }); };

test('wishes never touch the sim rng: with effects off the old golden fingerprint is unchanged, every wish accepted', () => {
 WISH.effects = false; FESTIVAL.effects = false;
 try {
  const c = createDemo(), s = newState(7);
  const f = fingerprint(c, s, 90, () => acceptAll(c, s));
  // Re-pinned for #103 step 3 (wages): was { h: 3163113752, pop: 827, money: 31653 }, the same as roads.test.ts.
  // Re-pinned for #103 step 4 (trucks): was { h: 1056618398, pop: 839, money: 31539 }.
  // Re-pinned for #111 step 3 (age-differentiated service loads, workforce, commodity demand, and 5-need happiness weights): was { h: 2766355291, pop: 839, money: 31537 }.
 // #112 step 5: reserve interest adds ¥10 to this above-¥30,000 demo; population and RNG are unchanged.
  assert.deepEqual({ h: f.h, pop: f.pop, money: f.money, rng: f.rng }, { h: 3791121038, pop: 843, money: 31463, rng: -572905870 });
 } finally { WISH.effects = true; FESTIVAL.effects = true; }
});

test('with effects on, the only difference is the reward: identical until the bus wish comes true, then pinned', () => {
 // The same play in both runs: accept every wish, and on day 30 open a bus line (the demo's onboarding wish).
 const play = (effects: boolean) => {
  // Festivals stay off here, so the only switch that differs between the two runs is the wishes' (festivals: festivals.test.ts).
  WISH.effects = effects; FESTIVAL.effects = false;
  try {
   const c = createDemo(), s = newState(7);
   let paid = -1;
   const f = fingerprint(c, s, 90, d => {
    acceptAll(c, s);
    if (d === 30) {
     const ids: number[] = [];
     for (let y = 0; y < c.size && ids.length < 2; y++) for (let x = 0; x < c.size && ids.length < 2; x += 7) if (stopSpot(c, { x, y }).ok && applyEdit(c, s, { t: 'stop', p: { x, y } }).ok) ids.push(c.at(x, y)!.id);
     assert.ok(applyEdit(c, s, { t: 'line', line: { id: 0, name: '', color: 0, stops: ids } }).ok);
    }
   }, (d, result) => {
    if (paid < 0 && result.wishes.length) paid = d;
   });
   return { f, paid };
  } finally { WISH.effects = true; FESTIVAL.effects = true; }
 };
 const off = play(false), on = play(true);
 assert.ok(on.paid >= 30 && off.paid === on.paid, `the bus wish came true on day ${on.paid} in both runs`);
 const first = on.f.series.findIndex((v, i) => v !== off.f.series[i]);
 assert.ok(first >= 30, `identical before the reward (first difference on day ${first})`);
 const [, mOn] = on.f.series[first].split('|').map(Number), [, mOff] = off.f.series[first].split('|').map(Number);
 assert.equal(mOn-mOff, REWARD.bus.money, 'the first difference is the bus reward, nothing else');
 assert.equal(on.f.series[first].split('|')[2], off.f.series[first].split('|')[2], 'same sim rng on the reward day');
 // Re-pinned for #103 step 3 (wages): was { h: 901259475, pop: 831, money: 31676 }.
 // Re-pinned for #103 step 4 (trucks on the roads): was { h: 2917688851, pop: 839, money: 31558 }.
 // Re-pinned for #111 step 3 (age-differentiated service loads, workforce, commodity demand, and 5-need happiness weights): was { h: 1544448550, pop: 832, money: 31554 }.
 // #112 step 5: above-¥30,000 balances now earn reserve interest; population and RNG stay unchanged.
 assert.deepEqual({ h: on.f.h, pop: on.f.pop, money: on.f.money, rng: on.f.rng }, { h: 2947600590, pop: 835, money: 31479, rng: -572905870 });
});

test('deterministic: the same save replays to the same wishes in the same order', () => {
 const c = createDemo(), s = newState(7);
 for (let d = 0; d < 15; d++) step(c, s);
 const stored = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
 const replay = () => {
  const g = readSave(structuredClone(stored)), { city } = loadCity(g, 256), log: string[] = [];
  for (let d = 0; d < 150; d++) { step(city, g.sim); for (const w of g.sim.wishes) if (!w.accepted) { log.push(`${g.sim.day}:${w.id}:${w.kind}:${w.at}`); applyEdit(city, g.sim, { t: w.id%2 ? 'acceptWish' : 'declineWish', id: w.id }); } }
  return log;
 };
 const a = replay();
 assert.ok(a.length >= 3, a.join(' '));
 assert.deepEqual(replay(), a);
});

test('balance: a scripted town from an empty lot always has a doable wish', () => {
 const { rows, zeroDays } = playWishes(12);
 assert.equal(zeroDays, 0);
 assert.ok(rows.at(-1)!.pop >= 150, 'reaches 小镇');
 assert.ok(rows.reduce((t, r) => t+r.done, 0) >= 8);
});
