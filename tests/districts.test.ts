import test from 'node:test';
import assert from 'node:assert/strict';
import { City, type Kind } from '../src/core';
import { project, type Facing } from '../src/camera';
import { analyzeDistricts, districtAtScreen, districtName, DISTRICT_NAMES } from '../src/districts';
import { affectsAnalysis, applyEdit } from '../src/edits';
import { analyze, newState } from '../src/sim';

test('district archetypes emerge in stable blocks without changing the map or consuming random numbers', () => {
 const city = new City(96), sim = newState(77);
 function place(block: number, kind: Kind, x: number, y: number) {
  const b = city.place(kind, x+32*(block%3), y+32*Math.floor(block/3));
  assert.ok(b); return b;
 }
 place(0, 'school', 6, 12); place(0, 'library', 10, 12);
 place(1, 'bathhouse', 5, 10); place(1, 'shrine', 9, 10);
 const senior = place(1, 'home', 5, 16); senior.age = [.15, .50, .35];
 const empty = place(1, 'highrise', 9, 16); empty.occ = 0; empty.age = [0, 1, 0];
 place(2, 'tramstop', 6, 10);
 for (let x = 69; x < 73; x++) city.roads[11*city.size+x] = 4;
 place(3, 'farm', 5, 10); place(3, 'forest', 9, 10); place(3, 'cottage', 13, 10);
 place(4, 'lab', 5, 10); place(4, 'depot', 10, 10);
 place(5, 'school', 5, 10);
 place(6, 'metrostation', 6, 10);
 for (const x of [3, 5, 7, 9]) city.zones[75*city.size+x] = 2;
 place(7, 'metrostation', 6, 10);
 for (const [x, y] of [[35,75], [36,75], [36,76], [37,76]]) city.zones[y*city.size+x] = 2;
 city.open[7] = 0;
 const before = city.serialize(), state = structuredClone(sim);
 const districtKinds = (ds: ReturnType<typeof analyzeDistricts>) => ds.map(({ block, kind }) => [block, kind]);
 const expected = [[0, 'academy'], [1, 'oldTown'], [2, 'market'], [3, 'village'], [4, 'harbor']];
 assert.deepEqual(districtKinds(analyze(city, sim).districts), expected);
 assert.deepEqual(city.serialize(), before);
 assert.deepEqual(sim, state);
 city.open[7] = 1;
 senior.age = [.15, .51, .34];
 assert.deepEqual(districtKinds(analyzeDistricts(city)), [...expected.filter(([b]) => b !== 1), [7, 'market']]);
});

test('rename is cosmetic, anchored to the block and can be cleared back to the current automatic name', () => {
 const city = new City(64), sim = newState(9);
 city.place('school', 5, 5); city.place('park', 10, 5);
 const before = city.serialize(), districts = analyzeDistricts(city);
 const rename = { t: 'districtName', block: 0, name: '   月见   <北口>   ' } as const;
 assert.equal(affectsAnalysis(rename), false);
 assert.equal(applyEdit(city, sim, rename).ok, true);
 assert.equal(districtName(0, districts, sim.districtNames), '月见 <北口>');
 assert.equal(districtName(0, [], sim.districtNames), '月见 <北口>');
 assert.equal(districtName(1, districts, sim.districtNames), '');
 assert.equal(applyEdit(city, sim, { ...rename, block: 4 }).ok, false);
 assert.deepEqual(city.serialize(), before);
 assert.deepEqual({ ...sim, districtNames: [] }, newState(9));
 for (const facing of [0, 1, 2, 3] as Facing[]) {
  const camera = { x: 62, y: -390, zoom: .6, facing }, p = project(facing)(6, 7);
  assert.equal(districtAtScreen(city, camera, camera.x+p.x*camera.zoom, camera.y+p.y*camera.zoom, districts, sim.districtNames), '月见 <北口>');
 }
 assert.equal(applyEdit(city, sim, { ...rename, name: '' }).ok, true);
 assert.deepEqual(sim.districtNames, []);
 assert.equal(districtName(0, districts, sim.districtNames), DISTRICT_NAMES.academy);
});
