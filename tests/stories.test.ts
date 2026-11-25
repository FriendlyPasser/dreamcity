import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, createEmpty } from '../src/core';
import { applyEdit, beginUndo, finishUndo } from '../src/edits';
import { decodeSaveFile, encodeSaveFile, readSave, toStored } from '../src/savefile';
import { newState, step } from '../src/sim';
import { FINAL_ACT, KEEPSAKE_TITLES, MAX_STORIES, MAX_STORY_DAYS, MAX_STORY_ENDINGS, MIN_STORY_DAYS, stepStories, storySeed } from '../src/stories';

function fixture(seed = 8) {
 const city = createEmpty(32), s = newState(seed);
 city.roads.fill(1, 10*32, 11*32);
 const shop = city.place('shop', 5, 9)!, mixed = city.place('mixed', 9, 8)!;
 const dist = new Uint8Array(32*32).fill(1), entry = new Int32Array(32*32);
 const advance = (n: number) => { for (let i = 0; i<n; i++) { s.day++; stepStories(city, s, {dist, entry}); } };
 return { city, s, shop, mixed, dist, entry, advance };
}

test('connected, occupied shops carry at most two arcs and earn plaques after four acts spanning years', () => {
 const { city, s, shop, mixed, entry, advance } = fixture();
 city.place('home', 12, 8);
 const empty = city.place('shop', 16, 9)!; empty.occ = .1;
 const isolated = city.place('shop', 20, 9)!; entry.fill(-1, 9*32+20, 9*32+22);
 advance(60);
 assert.equal(s.stories.length, MAX_STORIES);
 assert.deepEqual(new Set(s.stories.map(a => a.building)), new Set([shop.id, mixed.id]));
 const a = s.stories.find(a => a.building === shop.id)!;
 const started = a.started, rng = s.rng, eventRng = s.eventRng;
 for (let act = 0; act < FINAL_ACT; act++) {
  const command = { t: 'storyChoice', building: shop.id, started, act, choice: 0 } as const;
  assert.ok(applyEdit(city, s, command).ok);
  assert.equal(applyEdit(city, s, command).ok, false);
  assert.ok(a.wait >= MIN_STORY_DAYS && a.wait <= MAX_STORY_DAYS);
  if (!act) {
   advance(a.wait-1); assert.equal(a.pending, false);
   entry.fill(-1, 9*32+5, 9*32+7); advance(1); assert.equal(a.days, 0);
   entry.fill(0, 9*32+5, 9*32+7);
  }
  advance(a.wait-1); assert.equal(a.pending, false);
  advance(1); assert.equal(a.act, act+1); assert.equal(a.pending, true);
  assert.equal(city.buildings.get(shop.id)!.keepsake, undefined);
 }
 assert.ok(s.day-started >= 360);
 assert.ok(applyEdit(city, s, { t: 'storyChoice', building: shop.id, started, act: FINAL_ACT, choice: 1 }).ok);
 const keepsake = { title: KEEPSAKE_TITLES[1], year: Math.floor(s.day/360)+1 };
 assert.deepEqual(city.buildings.get(shop.id)?.keepsake, keepsake);
 assert.deepEqual(s.storyEndings, [{ building: shop.id, day: s.day, outcome: 'kept', title: keepsake.title }]);
 advance(60); assert.deepEqual(s.stories.map(a => a.building), [mixed.id]);
 assert.equal(s.rng, rng); assert.equal(s.eventRng, eventRng);
});

test('story draws repeat for the same seed and normal step does not use them for core or event randomness', () => {
 const run = (seed: number) => {
  const { city, s, advance } = fixture(seed); advance(60);
  for (const a of s.stories) applyEdit(city, s, { t: 'storyChoice', ...a, choice: 1 });
  return { arcs: s.stories, storyRng: s.storyRng };
 };
 assert.deepEqual(run(8), run(8));
 assert.notDeepEqual(run(8), run(9));
 const c1 = createDemo(), c2 = City.from(c1.serialize()), s1 = newState(33), s2 = newState(33);
 s1.day = s2.day = 29; s2.storyRng = storySeed(77);
 step(c1, s1); step(c2, s2);
 assert.ok(s1.stories.length && s2.stories.length, 'daily simulation actually started arcs');
 assert.notEqual(s1.storyRng, storySeed(33));
 const core = ({ stories, storyRng, storyEndings, ...s }: ReturnType<typeof newState>) => s;
 assert.deepEqual(core(s1), core(s2));
 assert.deepEqual(c1.serialize(), c2.serialize());
});

test('demolishing an active shop closes its arc; a plaque requires specific consent for click or box demolition', () => {
 const { city, s, shop, mixed, advance } = fixture(); advance(60);
 assert.ok(applyEdit(city, s, { t: 'erase', id: shop.id }).ok);
 assert.deepEqual(s.stories.map(a => a.building), [mixed.id]);
 assert.deepEqual(s.storyEndings, [{ building: shop.id, day: s.day, outcome: 'lost', title: null }]);
 const oldShop = city.place('shop', shop.x, shop.y)!;
 oldShop.keepsake = { title: KEEPSAKE_TITLES[0], year: 2 };
 const clear = { t: 'clear', a: {x: 6,y: 9}, b: {x: 6,y: 9} } as const;
 assert.equal(applyEdit(city, s, { t: 'erase', id: oldShop.id }).ok, false);
 assert.equal(applyEdit(city, s, { ...clear, confirmedKeepsakes: [shop.id] }).ok, false);
 assert.ok(city.buildings.has(oldShop.id));
 assert.ok(applyEdit(city, s, { ...clear, confirmedKeepsakes: [oldShop.id] }).ok);
 assert.ok(!city.buildings.has(oldShop.id));
});

test('undo restores the demolished shop’s exact story without rolling back other arcs or RNG', () => {
 const { city, s, shop, mixed, advance } = fixture(); advance(60);
 for (const a of s.stories) assert.ok(applyEdit(city, s, { t: 'storyChoice', ...a, choice: 1 }).ok);
 advance(4);
 const arcs = structuredClone(s.stories), rng = s.storyRng;
 const prior = Array.from({ length: MAX_STORY_ENDINGS }, (_, i) => ({ building: 100+i, day: i, outcome: 'lost' as const, title: null }));
 s.storyEndings = prior;
 const erase = { t: 'erase', id: shop.id } as const;
 const pre = beginUndo(city, s, erase)!;
 assert.ok(applyEdit(city, s, erase).ok);
 const rec = structuredClone(finishUndo(city, s, pre));
 assert.deepEqual(s.storyEndings, [...prior.slice(1), { building: shop.id, day: 64, outcome: 'lost', title: null }]);
 advance(2);
 assert.ok(applyEdit(city, s, { t: 'undo', rec }).ok);
 assert.ok(city.buildings.has(shop.id));
 assert.deepEqual(s.stories, arcs.map(a => a.building === mixed.id ? { ...a, days: a.days+2 } : a));
 assert.deepEqual(s.storyEndings, prior);
 assert.equal(s.storyRng, rng);

 const redo = { t: 'redo', rec } as const, redoPre = beginUndo(city, s, redo)!;
 assert.ok(applyEdit(city, s, redo).ok);
 assert.deepEqual(s.storyEndings.at(-1), { building: shop.id, day: 66, outcome: 'lost', title: null });
 assert.ok(applyEdit(city, s, { t: 'undo', rec: finishUndo(city, s, redoPre) }).ok);
 assert.deepEqual(s.storyEndings, prior);
});

test('undo refuses to displace another active arc when the story slots have filled', () => {
 const { city, s, shop, advance } = fixture(); advance(60);
 city.place('shop', 16, 9);
 const clear = { t: 'clear', a: { x: shop.x, y: shop.y }, b: { x: shop.x, y: shop.y } } as const;
 const pre = beginUndo(city, s, clear)!;
 assert.ok(applyEdit(city, s, clear).ok);
 const rec = finishUndo(city, s, pre);
 advance(30);
 assert.equal(s.stories.length, MAX_STORIES);
 const before = structuredClone(s);
 assert.equal(applyEdit(city, s, { t: 'undo', rec }).ok, false);
 assert.ok(!city.buildings.has(shop.id));
 assert.deepEqual(s, before);
});

test('demolition undo keeps newer storybook endings without reviving a superseded entry', () => {
 const { city, s, shop, mixed, advance } = fixture(); advance(60);
 const finalist = s.stories.find(a => a.building === mixed.id)!;
 for (let i = 0; i < FINAL_ACT; i++) {
  assert.ok(applyEdit(city, s, { t: 'storyChoice', ...finalist, choice: 0 }).ok);
  advance(finalist.wait);
 }
 const prior = Array.from({ length: MAX_STORY_ENDINGS }, (_, i) => ({ building: 100+i, day: i, outcome: 'lost' as const, title: null }));
 s.storyEndings = prior;
 const erase = { t: 'erase', id: shop.id } as const;
 const pre = beginUndo(city, s, erase)!;
 assert.ok(applyEdit(city, s, erase).ok);
 const rec = structuredClone(finishUndo(city, s, pre));
 assert.ok(applyEdit(city, s, { t: 'storyChoice', ...finalist, choice: 0 }).ok);
 const kept = { building: mixed.id, day: s.day, outcome: 'kept', title: KEEPSAKE_TITLES[0] };
 assert.deepEqual(s.storyEndings.at(-1), kept);
 assert.ok(applyEdit(city, s, { t: 'undo', rec }).ok);
 assert.deepEqual(s.storyEndings, [...prior.slice(2), kept]);
});

test('v54 migration preserves district names and adds a stream without inventing stories; current saves preserve and validate arcs and plaques', () => {
 const { city, s, shop, mixed, advance } = fixture();
 s.districtNames = [{ block: 0, name: '银杏町' }];
 const { storyRng, stories, storyEndings, ...legacy } = s;
 const old = readSave({ ...toStored({ city: city.serialize(), sim: s, savedAt: 1 }), version: 54, sim: { ...legacy, rng: -42 } });
 assert.equal(old.sim.storyRng, storySeed(-42)); assert.equal(old.sim.rng, -42);
 assert.deepEqual(old.sim.districtNames, s.districtNames);
 assert.deepEqual(old.sim.stories, []); assert.deepEqual(old.sim.storyEndings, []);
 assert.ok(old.city.buildings.every(b => !b.keepsake));

 advance(30);
 const a = s.stories[0]; applyEdit(city, s, { t: 'storyChoice', ...a, choice: 1 });
 const plaque = a.building === mixed.id ? shop : mixed;
 plaque.keepsake = { title: KEEPSAKE_TITLES[0], year: 2 };
 s.day = 400;
 const game = { city: city.serialize(), sim: s, savedAt: 1 };
 assert.deepEqual(decodeSaveFile(encodeSaveFile(game)), game);
 const raw = structuredClone(toStored(game)); raw.sim.stories[0].building = plaque.id;
 assert.throws(() => readSave(raw), /stories/);
 const bad = structuredClone(toStored(game)); bad.city.buildings.find(b => b.id === plaque.id)!.keepsake!.year = -1;
 assert.throws(() => readSave(bad), /keepsake/);
});
