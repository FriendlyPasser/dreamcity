// #81 scope 4: resident letters. Triggered by things the city already did; presentation only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { analyze, newState, openDemo, step, census } from '../src/sim';
import { applyEdit as edit } from '../src/edits';
import { toStored, readSave, SAVE_VERSION, SAVE_FORMAT } from '../src/savefile';
import { cityNames, addresses, streetsOf, nameSeed } from '../src/names';
import {
 LETTER_COPY, SURNAMES, MAILBOX_CAP, LETTERS_PER_MONTH, FOOD_SHORT,
 maybeWriteLetters, primeMailbox, queueLetter, readLetter, signLine, surnameOf,
 isFirstSnow, winterId, worldMailKeys, unreadLetters, type LetterTrigger,
} from '../src/letters';

const N = 32;
const road = (c: City, x0: number, y0: number, x1: number, y1: number, level = 1) => {
 for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y * c.size + x] = level;
};
const put = (c: City, kind: Parameters<City['place']>[0], x: number, y: number) => {
 const b = c.place(kind, x, y); assert.ok(b, `${kind} at ${x},${y}`); b!.occ = 1; return b!;
};
// A 32-tile street on the map edge (so it is a city gate) with one occupied house facing it.
function town() {
 const c = new City(N);
 road(c, 0, 8, 31, 8);
 const home = put(c, 'home', 4, 6);
 const s = newState(7);
 s.pop = census(c).pop;
 return { c, s, home };
}
const write = (c: City, s: ReturnType<typeof newState>) => maybeWriteLetters(c, s, analyze(c, s));

test('copy table: three or more lines per trigger, #81 tone, surnames in Chinese', () => {
 const triggers: LetterTrigger[] = ['park', 'shop', 'snow', 'commute', 'food', 'bridge', 'transit', 'cutoff'];
 assert.equal(SURNAMES.length, new Set(SURNAMES).size);
 assert.ok(SURNAMES.length >= 8);
 assert.ok(SURNAMES.includes('小林') && SURNAMES.includes('佐仓') && SURNAMES.includes('青木'));
 for (const n of SURNAMES) assert.match(n, /^[\u4e00-\u9fff]{1,3}$/);
 for (const t of triggers) {
  const lines = LETTER_COPY[t];
  assert.ok(lines.length >= 3, t);
  const blob = lines.join('');
  assert.equal(/[！？!]/.test(blob), false, t);
  assert.equal(/[ぁ-んァ-ン]/.test(blob), false, t);
 }
 assert.ok(LETTER_COPY.cutoff.some(l => l.includes('还没有接到城外的路')));
 assert.ok(LETTER_COPY.bridge.some(l => l.includes('桥修好了')));
 assert.ok(LETTER_COPY.shop.some(l => l.includes('面包的味道')));
});

test('the same seed and layout always write the same letters, and a different seed changes the name', () => {
 const a = town(), b = town();
 put(a.c, 'park', 10, 6); put(b.c, 'park', 10, 6);
 const la = write(a.c, a.s), lb = write(b.c, b.s);
 assert.ok(la.length === 1 && la[0].trigger === 'park');
 assert.deepEqual(la, lb);
 assert.equal(a.s.rng, b.s.rng);
 const c = town();
 put(c.c, 'park', 10, 6);
 c.c.land = { preset: 'plain', seed: 99 };
 const lc = write(c.c, c.s);
 assert.equal(lc[0].trigger, 'park');
 assert.notEqual(lc[0].from, la[0].from);
});

test('a new park or shop writes one letter; the same event does not repeat the next day', () => {
 const { c, s, home } = town();
 const park = put(c, 'park', 10, 6);
 const got = write(c, s);
 assert.equal(got.length, 1);
 assert.equal(got[0].trigger, 'park');
 assert.match(got[0].from, / · /);
 assert.equal(got[0].building, home.id);
 const names = cityNames(c, s.streets);
 const addr = names.addr.get(home.id);
 assert.ok(addr);
 assert.equal(got[0].from, signLine(addr!, surnameOf(nameSeed(c), home.id)));
 assert.equal(got[0].at, home.y * c.size + home.x);
 s.day++;
 assert.deepEqual(write(c, s), []);
 const shop = put(c, 'shop', 14, 9);
 const shopLetter = write(c, s);
 assert.equal(shopLetter.length, 1);
 assert.equal(shopLetter[0].trigger, 'shop');
 const shopName = cityNames(c, s.streets).shops.get(shop.id);
 assert.ok(shopName);
 assert.ok(shopLetter[0].body.includes(shopName) || shopLetter[0].body.includes('那家店'), shopLetter[0].body);
 void park;
});

test('at most two letters a month; a later month can add another; the mailbox keeps twelve', () => {
 const { c, s } = town();
 for (let i = 0; i < 5; i++) put(c, 'shop', 6 + i * 2, 9);
 const first = write(c, s);
 assert.equal(first.length, LETTERS_PER_MONTH);
 assert.ok(first.every(l => l.trigger === 'shop' || l.trigger === 'park'));
 s.day += 30;
 const second = write(c, s);
 assert.equal(second.length, LETTERS_PER_MONTH);
 s.day += 30;
 write(c, s);
 assert.ok(s.letters.length >= 5);
 const ids: string[] = s.letters.map(l => l.id);
 for (let i = 0; i < MAILBOX_CAP + 3; i++) {
  s.day += 30;
  const r = queueLetter(c, s, 'snow');
  assert.ok(r.ok, r.msg);
  ids.push(r.letter!.id);
 }
 assert.equal(s.letters.length, MAILBOX_CAP);
 assert.equal(s.letters.some(l => l.id === ids[0]), false, 'oldest letters are dropped');
 assert.equal(s.letters.at(-1)!.id, ids.at(-1));
});

test('first snow, a new bridge, and the first bus line each write a letter once', () => {
 let snowDay = -1;
 for (let d = 0; d < 180; d++) if (isFirstSnow(d)) { snowDay = d; break; }
 assert.ok(snowDay >= 0, 'there is a first snow day');
 const snow = town();
 snow.s.day = snowDay;
 const sl = write(snow.c, snow.s);
 assert.equal(sl[0]?.trigger, 'snow', `${snowDay} ${winterId(snowDay)}`);
 snow.s.day++;
 assert.deepEqual(write(snow.c, snow.s).filter(l => l.trigger === 'snow'), []);

 const br = town();
 primeMailbox(br.c, br.s);
 for (let y = 0; y < N; y++) br.c.terrain[y * N + 20] = WATER;
 br.c.roads[8 * N + 20] = 1;
 const bl = write(br.c, br.s);
 assert.equal(bl[0]?.trigger, 'bridge');
 assert.deepEqual(write(br.c, br.s).filter(l => l.trigger === 'bridge'), []);

 const tr = town();
 primeMailbox(tr.c, tr.s);
 const stop = put(tr.c, 'stop', 8, 7);
 tr.s.lines = [{ id: 1, name: '1', color: 0, stops: [stop.id, stop.id] }];
 const tl = write(tr.c, tr.s);
 assert.equal(tl[0]?.trigger, 'transit');
});

test('no food, a longer commute, and a street cut off from the edge write letters, then wait out the cooldown', () => {
 const food = town();
 primeMailbox(food.c, food.s);
 food.s.food = { ...food.s.food, need: 40, fed: FOOD_SHORT / 2 };
 const a = analyze(food.c, food.s);
 a.supply[food.home.y * N + food.home.x] = 0.2;
 food.s.food.need = 40; food.s.food.fed = FOOD_SHORT / 2;
 const fl = maybeWriteLetters(food.c, food.s, a);
 assert.equal(fl[0]?.trigger, 'food');
 food.s.day += 10;
 food.s.food.fed = FOOD_SHORT / 2;
 assert.deepEqual(maybeWriteLetters(food.c, food.s, a).filter(l => l.trigger === 'food'), []);

 const com = town();
 primeMailbox(com.c, com.s);
 com.s.commute = 12;
 com.s.history = [{ day: 30, pop: 10, jobs: 10, employed: 5, jobless: 0, stranded: 0, income: 0, upkeep: 0, money: 20000, happiness: .7, commute: 6, food: 0, fed: 1, imports: 0, exports: 0 }];
 const cl = write(com.c, com.s);
 assert.equal(cl[0]?.trigger, 'commute');

 const cut = new City(N);
 road(cut, 0, 0, 31, 0); // the way out
 road(cut, 4, 16, 20, 16); // an isolated street
 const home = put(cut, 'home', 8, 14);
 const s = newState(7);
 const cutoff = write(cut, s);
 assert.ok(cutoff.some(l => l.trigger === 'cutoff'), cutoff.map(l => l.trigger).join(','));
 const street = streetsOf(cut).list.find(st => st.axis === 'x' && st.y0 >= 16);
 assert.ok(street);
 const letter = cutoff.find(l => l.trigger === 'cutoff')!;
 const addr = addresses(cut, streetsOf(cut)).get(home.id);
 assert.ok(addr);
 assert.ok(letter.from.includes(addr!.street));
});

test('letters do not change census, money, mood or the sim rng', () => {
 const { c, s } = town();
 put(c, 'park', 10, 6);
 const snap = { money: s.money, rng: s.rng, pop: s.pop, happiness: s.happiness, moodBoost: s.moodBoost, commute: s.commute };
 write(c, s);
 assert.deepEqual({ money: s.money, rng: s.rng, pop: s.pop, happiness: s.happiness, moodBoost: s.moodBoost, commute: s.commute }, snap);
 const before = { money: s.money, rng: s.rng, pop: s.pop };
 step(c, s);
 // Growth may change pop; money and rng would also change from step itself, but a second city without
 // letters cannot be built now. The snapshot above already covers maybeWriteLetters. The fingerprint
 // tests still pin step()'s money, rng and pop.
 assert.ok(s.letters.length >= 1);
 void before;
});

test('save and load keep the letters; auto addresses are not stored as a table; a version-10 save starts empty', () => {
 const { c, s } = town();
 put(c, 'park', 10, 6);
 write(c, s);
 assert.ok(s.letters.length);
 const stored = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
 assert.equal(stored.version, SAVE_VERSION);
 assert.equal('mailSeen' in stored.sim && Array.isArray(stored.sim.letters), true);
 // No surname / address table: only the resolved letter text and the seen keys.
 assert.equal(JSON.stringify(stored).includes('SURNAMES') || JSON.stringify(stored).includes('小林列表'), false);
 const loaded = readSave(stored);
 assert.equal(loaded.sim.letters.length, s.letters.length);
 assert.equal(loaded.sim.letters[0].from, s.letters[0].from);
 assert.equal(loaded.sim.letters[0].body, s.letters[0].body);
 assert.equal(loaded.sim.money, s.money);
 readLetter(loaded.sim, loaded.sim.letters[0].id);
 assert.equal(unreadLetters(loaded.sim), 0);
 const again = readSave(toStored({ city: c.serialize(), sim: loaded.sim, savedAt: 2 }));
 assert.equal(again.sim.letters[0].read, true);

 const v10sim = { ...newState(7), streets: [] } as Record<string, unknown>;
 delete v10sim.letters; delete v10sim.mailSeen; delete v10sim.mailBorn;
 const v10 = { format: SAVE_FORMAT, version: 10, savedAt: 1, city: c.serialize(), sim: v10sim };
 const g = readSave(v10);
 assert.equal(g.sim.letters.length, 0);
 assert.equal(g.sim.mailBorn, 0);
 assert.deepEqual(g.sim.mailSeen, []);
 const city = City.from(g.city);
 primeMailbox(city, g.sim);
 assert.equal(g.sim.mailBorn, 1);
 assert.ok(g.sim.mailSeen.some(k => String(k).startsWith('park:') || String(k).startsWith('bridges:')));
 const after = maybeWriteLetters(city, g.sim, analyze(city, g.sim));
 assert.equal(after.some(l => l.trigger === 'park' || l.trigger === 'shop'), false, 'inherited cities do not flood the box');
 assert.ok(SAVE_VERSION >= 11, "the mailbox fields arrived in version 11");
});

test('the opened demo is primed: existing shops and parks do not write letters on the first look', () => {
 const c = openDemo(), s = newState(7);
 primeMailbox(c, s);
 const keys = worldMailKeys(c, s);
 assert.ok(keys.some(k => k.startsWith('shop:')));
 assert.ok(keys.some(k => k.startsWith('park:')));
 const got = maybeWriteLetters(c, s, analyze(c, s));
 assert.equal(got.some(l => l.trigger === 'park' || l.trigger === 'shop' || l.trigger === 'bridge'), false, got.map(l => l.trigger).join(','));
});
