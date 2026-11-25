import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmpty } from '../src/core';
import { newState, upgradeState, step, dateLabel } from '../src/sim';
import { seasonOf, monthOf, daylight, weatherOf, DAY_SECONDS } from '../src/seasons';
import { MILESTONES, TUTORIAL, advanceMilestone, counts, floorCap, isUnlocked, levelFor } from '../src/progress';
test('calendar opens in September and seasons follow the months', () => {
 assert.equal(dateLabel(0), '建城第 1 年 · 9 月 1 日'); assert.equal(seasonOf(0), 'autumn');
 assert.equal(monthOf(120), 0); assert.equal(seasonOf(120), 'winter'); assert.equal(dateLabel(360), '建城第 2 年 · 9 月 1 日');
 assert.deepEqual([0, 90, 180, 270].map(seasonOf), ['autumn', 'winter', 'spring', 'summer']);
});
test('day–night light: bright noon, soft lavender night, mostly day', () => {
 assert.equal(daylight(.5).night, 0); assert.equal(daylight(.5).tint, 0xffffff); assert.equal(daylight(0).night, 1);
 const t = daylight(0).tint; assert.ok((t&255) > 150 && (t>>16) > 100, 'night stays readable');
 let day = 0; for (let i = 0; i < 1000; i++) if (daylight(i/1000).night === 0) day++;
 assert.ok(day > 500 && day < 650, `${day}/1000 daylight samples`);
 assert.ok(DAY_SECONDS >= 60);
});
test('weather is deterministic and seasonal: snow only in winter', () => {
 for (let i = 0; i < 400; i++) { assert.equal(weatherOf(i, 'spring'), weatherOf(i, 'spring')); assert.notEqual(weatherOf(i, 'summer'), 'snow'); assert.notEqual(weatherOf(i, 'winter'), 'rain'); }
 const n = (s: 'winter' | 'spring', w: string) => Array.from({ length: 400 }, (_, i) => weatherOf(i, s)).filter(x => x===w).length;
 assert.ok(n('winter', 'snow') > 60 && n('spring', 'rain') > 60 && n('spring', 'clear') > 150);
});
test('milestones advance once, pay rewards and unlock services in order', () => {
 const s = { pop: 0, milestone: 0, money: 0 };
 assert.equal(advanceMilestone(s).length, 0);
 s.pop = 420; assert.deepEqual(advanceMilestone(s).map(m => m.name), ['小村', '小镇', '街区']);
 assert.equal(s.money, 2000+4000+6000); assert.equal(s.milestone, 3);
 s.pop = 10; assert.equal(advanceMilestone(s).length, 0); assert.equal(s.milestone, 3, 'never goes back');
 assert.ok(isUnlocked(0, 'utility') && isUnlocked(0, 'park') && !isUnlocked(0, 'police') && isUnlocked(1, 'fire') && !isUnlocked(1, 'school') && isUnlocked(2, 'clinic'));
 assert.equal(floorCap(2), 3); assert.equal(floorCap(3), Infinity);
 assert.equal(levelFor(960), 3); assert.equal(MILESTONES.length, 11);
});
test('old saves keep the milestone their population earned', () => {
 assert.equal(upgradeState({ day: 40, pop: 160 }).milestone, 2);
 assert.equal(upgradeState({ day: 40, pop: 160, milestone: 1 }).milestone, 1);
 assert.equal(upgradeState({}).tutorial, -1);
});
test('buildings stay at three floors until the 街区 milestone', () => {
 const c = createEmpty(128), s = newState(3);
 for (let x = 40; x < 100; x++) { for (const y of [60, 61, 62]) c.zones[y*128+x] = 1; for (const y of [65, 66, 67]) c.zones[y*128+x] = x < 70 ? 3 : 2; }
 c.place('utility', 34, 61); c.place('park', 50, 61); c.place('park', 80, 61);
 for (let i = 0; i < 720; i++) { const r = step(c, s); if (s.milestone < 3) for (const b of r.upgraded) assert.ok(b.floors <= 3, `${b.floors} floors at milestone ${s.milestone}`); }
 assert.ok(s.milestone >= 1, 'a two-year strip town reaches at least 小村');
});
test('the tutorial walks a fresh map from utility plant to 小村', () => {
 const c = createEmpty(128), s = { pop: 0, milestone: 0 };
 const at = () => { let k = 0; while (k < TUTORIAL.length && TUTORIAL[k].done(counts(c), s)) k++; return k; };
 assert.equal(at(), 0);
 c.place('utility', 60, 61); assert.equal(at(), 1);
 for (let y = 55; y < 63; y++) c.roads[y*128+70] = 1; assert.equal(at(), 2);
 for (let y = 55; y < 61; y++) for (const x of [68, 69]) c.zones[y*128+x] = 1; assert.equal(at(), 3);
 for (let y = 55; y < 58; y++) for (const x of [71, 72]) { c.zones[y*128+x] = 2; c.zones[(y+4)*128+x] = 3; } assert.equal(at(), 4);
 s.pop = 25; assert.equal(at(), 5);
 c.place('park', 66, 56); assert.equal(at(), 6);
 s.milestone = 1; assert.equal(at(), TUTORIAL.length);
});
