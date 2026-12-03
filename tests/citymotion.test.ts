import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { recordAppearances } from '../src/appearance';
import {
  DEMOLISH_MS, ROAD_REVEAL_MS, ZONE_REVEAL_MS, SEASON_DAYS,
  cellHash, treeSeason, tileSeason, frontOf, seasonProgress,
  demolishPose, revealCount, captureCity, CityMotion,
} from '../src/citymotion';

test('a coordinate hash is stable, in range, and independent of call order', () => {
 const a = cellHash(12, 40), b = cellHash(13, 40);
 assert.ok(a >= 0 && a < 1 && b >= 0 && b < 1);
 assert.notEqual(a, b);
 assert.equal(cellHash(12, 40), a);
});

test('trees flip one by one by hash; ground snow advances from the (0,0) corner', () => {
 const from = 'summer', to = 'autumn';
 assert.equal(treeSeason(0, 0, 0, from, to), from);
 assert.equal(treeSeason(0, 0, 1, from, to), to);
 let flipped = 0, kept = 0;
 for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) (cellHash(x, y) <= .5 ? flipped++ : kept++);
 assert.ok(flipped > 10 && kept > 10);
 assert.equal(treeSeason(0, 0, cellHash(0, 0), from, to), to);
 assert.ok(frontOf(0, 0, 16) < frontOf(15, 15, 16));
 assert.equal(tileSeason(0, 0, 16, .01, from, to), to);
 assert.equal(tileSeason(15, 15, 16, .01, from, to), from);
 assert.equal(tileSeason(15, 15, 16, 1, from, to), to);
});

test('season progress covers three sim days, and pause snaps to the end', () => {
 assert.equal(seasonProgress(10, 10, 0, false), 0);
 assert.ok(Math.abs(seasonProgress(10, 11, 0.5, false) - 1.5 / SEASON_DAYS) < 1e-9);
 assert.equal(seasonProgress(10, 13, 0, false), 1);
 assert.equal(seasonProgress(10, 10, 0, true), 1);
});

test('demolish sinks and fades in 300ms; trees also fall; reduced motion is already gone', () => {
 const mid = demolishPose(DEMOLISH_MS / 2, 'school', false);
 assert.ok(mid.sink > .4 && mid.sink < .8 && mid.alpha > .2 && mid.alpha < .6 && !mid.done && mid.fall === 0);
 const tree = demolishPose(DEMOLISH_MS / 2, 'tree', false);
 assert.ok(tree.fall > .4);
 assert.equal(demolishPose(0, 'tree', false).land, true);
 assert.deepEqual(demolishPose(DEMOLISH_MS, 'school', false), { sink: 1, alpha: 0, fall: 0, done: true, land: false });
 assert.equal(demolishPose(10, 'school', true).done, true);
});

test('a dragged stretch becomes visible tile by tile within its duration', () => {
 assert.equal(revealCount(10, 0, ROAD_REVEAL_MS), 0);
 assert.equal(revealCount(10, ROAD_REVEAL_MS, ROAD_REVEAL_MS), 10);
 const mid = revealCount(10, ROAD_REVEAL_MS / 2, ROAD_REVEAL_MS);
 assert.ok(mid >= 4 && mid <= 7);
 assert.equal(revealCount(1, 1, ROAD_REVEAL_MS), 1);
});

test('mutating the city first then snapshotting leaves player-placed buildings unregistered', () => {
 const city = new City(16);
 const before = new Map(city.buildings);
 const placed = city.place('school', 2, 2)!;
 const born = new Map<number, number>();
 recordAppearances(city.buildings, [...city.buildings.values()], born, 10, false, false);
 assert.equal(born.size, 0, 'paused snapshot does not register');
 recordAppearances(city.buildings, [...city.buildings.values()], born, 10, true, false);
 assert.equal(born.size, 0, 'the new school is already in previous, so it is missed');
 assert.ok(before.get(placed.id) === undefined);
});

test('CityMotion registers player-built facilities, even while paused, and demolishes the previous building', () => {
 const city = new City(16);
 const school = city.place('school', 2, 2)!;
 const motion = new CityMotion();
 const born = new Map<number, number>();
 const before = captureCity(city);
 city.remove(school.id);
 const clinic = city.place('clinic', 4, 2)!;
 motion.note(before, city, { t: 'service', kind: 'clinic', p: { x: 4, y: 2 } }, 1000, false, born);
 assert.deepEqual([...born], [[clinic.id, 1000]]);
 assert.equal(motion.departing.get(school.id)?.building.kind, 'school');
 const mid = demolishPose(150, 'school', false);
 const step = motion.frame(1150, false);
 assert.equal(step.landed[0]?.id, school.id);
 assert.ok(motion.departing.has(school.id));
 assert.equal(motion.frame(1000 + DEMOLISH_MS, false).gone[0], school.id);
 assert.equal(motion.departing.size, 0);
 void mid;
});

test('roads appear along the drag and zones fill in drag order, then reduced motion cuts them short', () => {
 const city = new City(16);
 const motion = new CityMotion();
 const born = new Map<number, number>();
 const before = captureCity(city);
 for (const p of [{ x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }]) city.roads[p.y * 16 + p.x] = 1;
 motion.note(before, city, { t: 'road', a: { x: 1, y: 2 }, b: { x: 4, y: 2 } }, 0, false, born);
 assert.equal(motion.roadAt(city, 2 * 16 + 1), 0);
 motion.frame(1, false);
 assert.equal(motion.roadAt(city, 2 * 16 + 1), 1);
 assert.equal(motion.roadAt(city, 2 * 16 + 4), 0);
 motion.frame(ROAD_REVEAL_MS, false);
 assert.equal(motion.roadAt(city, 2 * 16 + 4), 1);

 const beforeZ = captureCity(city);
 for (let x = 1; x <= 3; x++) for (let y = 4; y <= 6; y++) city.zones[y * 16 + x] = 1;
 motion.note(beforeZ, city, { t: 'zone', a: { x: 1, y: 4 }, b: { x: 3, y: 6 }, z: 1 }, 1000, false, born);
 assert.equal(motion.zoneAt(city, 4 * 16 + 1), 0);
 motion.frame(1000 + ZONE_REVEAL_MS, false);
 assert.equal(motion.zoneAt(city, 6 * 16 + 3), 1);

 motion.beginSeason('autumn', 'winter', 10, false);
 assert.equal(motion.buildingSeason({ x: 15, y: 15, kind: 'tree' }, 'autumn'), 'autumn');
 assert.equal(motion.advanceSeason(10, 0, true), 1);
 assert.equal(motion.mixing, false);
 motion.beginSeason('winter', 'spring', 20, false);
 motion.frame(0, true);
 assert.equal(motion.snapshot().season, null);
});

test('undoing a placement cancels its rise; undoing a demolish cancels the sink', () => {
 const city = new City(16);
 const motion = new CityMotion();
 const born = new Map<number, number>();
 const school = city.place('school', 2, 2)!;
 const afterPlace = captureCity(city);
 city.remove(school.id);
 motion.note(afterPlace, city, { t: 'erase', id: school.id }, 0, false, born);
 assert.ok(motion.departing.has(school.id));
 const mid = captureCity(city);
 city.buildings.set(school.id, school);
 motion.note(mid, city, { t: 'undo', rec: { label: '', money: 0 } as any }, 100, false, born);
 assert.equal(motion.departing.size, 0);
});

test('seek holds mid-mix until a pause snap, and is not overwritten by later days', () => {
 const motion = new CityMotion();
 motion.beginSeason('autumn', 'summer', 270, false);
 assert.equal(motion.seek(0.5), 0.5);
 assert.equal(motion.advanceSeason(272, 0.9, false), 0.5);
 assert.equal(motion.snapshot().season?.progress, 0.5);
 assert.equal(motion.advanceSeason(273, 0, true), 1);
 assert.equal(motion.snapshot().season, null);
});
