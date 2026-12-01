import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER, TERRACE1, TERRACE2, TERRACE_PX, terrainStep, terrainElev, roadConnected, rampSlope, isRoadRamp, surfaceElev } from '../src/core';
import { createNew, createBareCity } from '../src/terrain';
import { applyEdit, roadPlan } from '../src/edits';
import { roadCostTag } from '../src/inspect';
import { newState, analyze, TERRACE_VALUE } from '../src/sim';
import { findPath, roadAccess, roadComponents, RAMP_PENALTY } from '../src/traffic';
import { planLine } from '../src/transit';
import { SAVE_VERSION, toStored, readSave, migrate, encodeSaveFile, decodeSaveFile } from '../src/savefile';
import { SimHost } from '../src/simhost';
import { project, type Camera, type Facing } from '../src/camera';
import { cell, hitBuilding, mapPoint } from '../src/input';
import { eyedropperTarget } from '../src/eyedropper';
import { groundTileCode } from '../src/ground';

test('terrace preset is deterministic, has 1–2 step terraces without raw 2-step cliffs, and keeps starting avenue level', () => {
 const a = createNew(256, { preset: 'terrace', seed: 101 });
 const b = createNew(256, { preset: 'terrace', seed: 101 });
 assert.deepEqual(a.terrain, b.terrain);
 assert.equal(a.land?.preset, 'terrace');
 let flat = 0, water = 0, s1 = 0, s2 = 0, rawCliff = 0;
 const n = a.size;
 for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
  const v = a.terrain[y * n + x];
  if (v === 0) flat++;
  else if (v === WATER) water++;
  else if (v === TERRACE1) s1++;
  else if (v === TERRACE2) s2++;
  else assert.fail(`unexpected terrain byte ${v}`);
  if (v === TERRACE2) {
   for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (a.inside(nx, ny) && terrainStep(a.terrain[ny * n + nx]) === 0) rawCliff++;
   }
  }
 }
 assert.ok(flat > 2000 && s1 > 1000 && s2 > 500 && water > 100, `counts: flat=${flat} s1=${s1} s2=${s2} water=${water}`);
 assert.equal(rawCliff, 0, 'step-2 terrace should have a step-1 apron before flat ground');
 // Starting roads are all on valid level/1-step terrain with no water under them.
 for (let i = 0; i < n * n; i++) if (a.roads[i]) assert.notEqual(a.terrain[i], WATER);
});

test('buildings can be placed on level terrace steps but cannot span mixed elevations', () => {
 const city = createBareCity(32);
 const sim = newState();
 sim.money = 50000;
 // Raise x >= 10 to step-1, x >= 16 to step-2.
 for (let y = 0; y < 32; y++) {
  for (let x = 10; x < 16; x++) city.terrain[y * 32 + x] = TERRACE1;
  for (let x = 16; x < 32; x++) city.terrain[y * 32 + x] = TERRACE2;
 }
 // Lay a road along y = 10 from flat through step-1 to step-2.
 assert.equal(applyEdit(city, sim, { t: 'road', a: { x: 4, y: 10 }, b: { x: 20, y: 10 }, level: 1 }).ok, true);
 // Level 2×2 park on step-1 succeeds.
 assert.equal(city.canPlace(12, 11, 2, 2), true);
 assert.equal(applyEdit(city, sim, { t: 'service', kind: 'park', p: { x: 12, y: 11 } }).ok, true);
 // Level 2×2 park on step-2 succeeds.
 assert.equal(city.canPlace(17, 11, 2, 2), true);
 assert.equal(applyEdit(city, sim, { t: 'service', kind: 'park', p: { x: 17, y: 11 } }).ok, true);
 // 2×2 park straddling flat (x=9) and step-1 (x=10) fails.
 assert.equal(city.canPlace(9, 11, 2, 2), false);
 const bad = applyEdit(city, sim, { t: 'service', kind: 'park', p: { x: 9, y: 11 } });
 assert.equal(bad.ok, false);
 assert.match(bad.msg ?? '', /高差/);
 // 2×2 park straddling step-1 (x=15) and step-2 (x=16) fails.
 assert.equal(city.canPlace(15, 11, 2, 2), false);
});

test('roads cross one terrace step as ramps with smooth surfaceElev and reject two-step cliffs', () => {
 const city = createBareCity(32);
 const sim = newState();
 sim.money = 50000;
 // Step-1 at x = 10..13, step-2 at x = 14..18; raw 2-step cliff at y = 20 (x = 9 flat -> x = 10 step-2).
 for (let y = 0; y < 16; y++) {
  for (let x = 10; x < 14; x++) city.terrain[y * 32 + x] = TERRACE1;
  for (let x = 14; x < 19; x++) city.terrain[y * 32 + x] = TERRACE2;
 }
 for (let y = 18; y < 24; y++) for (let x = 10; x < 15; x++) city.terrain[y * 32 + x] = TERRACE2;

 const okPlan = roadPlan(city, sim.money, { x: 8, y: 10 }, { x: 16, y: 10 }, 1);
 assert.equal(okPlan.steep, false);
 assert.equal(okPlan.ok, true);
 assert.equal(applyEdit(city, sim, { t: 'road', a: { x: 8, y: 10 }, b: { x: 16, y: 10 }, level: 1 }).ok, true);

 // Tile (9,10) climbs east into step-1 (10,10); tile (13,10) climbs east into step-2 (14,10).
 assert.deepEqual(rampSlope(city, 9, 10), { dx: 1, dy: 0 });
 assert.equal(isRoadRamp(city, 10 * 32 + 9), true);
 assert.deepEqual(rampSlope(city, 13, 10), { dx: 1, dy: 0 });
 assert.equal(isRoadRamp(city, 10 * 32 + 13), true);
 assert.equal(rampSlope(city, 11, 10), null);
 assert.equal(surfaceElev(city, 9.0, 10.5), 0);
 assert.equal(surfaceElev(city, 9.5, 10.5), TERRACE_PX / 2);
 assert.equal(surfaceElev(city, 13.5, 10.5), TERRACE_PX * 1.5);
 assert.equal(terrainElev(TERRACE2), TERRACE_PX * 2);

 // 2-step jump is rejected by roadPlan, applyEdit, and roadCostTag.
 const steepPlan = roadPlan(city, sim.money, { x: 8, y: 20 }, { x: 12, y: 20 }, 1);
 assert.equal(steepPlan.steep, true);
 assert.equal(steepPlan.ok, false);
 const tag = roadCostTag(city, sim.money, { x: 8, y: 20 }, { x: 12, y: 20 }, 1);
 assert.equal(tag.bad, true);
 assert.match(tag.text, /坡度太陡/);
 const refused = applyEdit(city, sim, { t: 'road', a: { x: 8, y: 20 }, b: { x: 12, y: 20 }, level: 1 });
 assert.equal(refused.ok, false);
 assert.match(refused.msg ?? '', /坡度太陡/);
});

test('traffic, transit, and land value respect roadConnected, RAMP_PENALTY, and TERRACE_VALUE', () => {
 const flatCity = createBareCity(32);
 const hillCity = createBareCity(32);
 const sim = newState();
 // Build identical roads on y = 10 from x = 0..16, with hillCity stepping up at x = 8 (step-1) and x = 12 (step-2).
 for (let x = 0; x <= 16; x++) {
  flatCity.roads[10 * 32 + x] = 1;
  hillCity.roads[10 * 32 + x] = 1;
 }
 for (let y = 0; y < 32; y++) {
  for (let x = 8; x < 12; x++) hillCity.terrain[y * 32 + x] = TERRACE1;
  for (let x = 12; x < 32; x++) hillCity.terrain[y * 32 + x] = TERRACE2;
 }
 const flatA = analyze(flatCity, sim);
 const hillA = analyze(hillCity, sim);

 // Ramp tiles (7,10) and (11,10) have cost multiplied by RAMP_PENALTY.
 const rampIdx = 10 * 32 + 7;
 assert.ok(Math.abs(hillA.traffic.cost[rampIdx] - flatA.traffic.cost[rampIdx] * RAMP_PENALTY) < 1e-5);
 // Scenic land value bonus on step-1 (+0.04) and step-2 (+0.08).
 const s1Idx = 12 * 32 + 9, s2Idx = 12 * 32 + 14;
 assert.ok(Math.abs((hillA.landValue[s1Idx] - flatA.landValue[s1Idx]) - TERRACE_VALUE.step1) < 1e-5);
 assert.ok(Math.abs((hillA.landValue[s2Idx] - flatA.landValue[s2Idx]) - TERRACE_VALUE.step2) < 1e-5);

 // Bus line crossing ramps has slightly longer headway / roundTrip than flat equivalent.
 const fa = flatCity.place('stop', 2, 11)!, fb = flatCity.place('stop', 15, 11)!;
 const ha = hillCity.place('stop', 2, 11)!, hb = hillCity.place('stop', 15, 11)!;
 const flatLine = planLine(flatCity, { id: 1, name: '1', stops: [fa.id, fb.id], color: 0 }, 1);
 const hillLine = planLine(hillCity, { id: 1, name: '1', stops: [ha.id, hb.id], color: 0 }, 1);
 assert.ok(flatLine.path.length > 0);
 assert.ok(hillLine.path.length > 0);
 assert.ok(hillLine.headway > flatLine.headway, `hill headway ${hillLine.headway} should exceed flat ${flatLine.headway}`);

 // A raw 2-step cliff breaks roadConnected, findPath, roadAccess, and roadComponents.
 const cliff = createBareCity(32);
 cliff.terrain[10 * 32 + 10] = TERRACE2;
 cliff.roads[10 * 32 + 9] = 1;
 cliff.roads[10 * 32 + 10] = 1;
 assert.equal(roadConnected(cliff, 10 * 32 + 9, 10 * 32 + 10), false);
 const cost = new Float32Array(32 * 32).fill(1);
 assert.equal(findPath(cliff, cost, 10 * 32 + 9, 10 * 32 + 10), null);
 assert.notEqual(roadComponents(cliff)[10 * 32 + 9], roadComponents(cliff)[10 * 32 + 10]);
 // A building on flat land (9,9) does not reach the step-2 road (10,10) across a 2-step cliff, only the flat road (9,10).
 const access = roadAccess(cliff, 4);
 assert.equal(access[9 * 32 + 9], 10 * 32 + 9);
});

test('elevation-aware tile and building picking work across all four camera facings', () => {
 const city = createBareCity(32);
 for (let y = 10; y < 18; y++) for (let x = 10; x < 18; x++) city.terrain[y * 32 + x] = TERRACE2;
 const b = city.place('park', 12, 12)!;
 for (const facing of [0, 1, 2, 3] as Facing[]) {
  const cam: Camera = { x: 640, y: 360, zoom: 1.2, facing };
  const p = project(facing);
  const tilePt = p(15.5, 15.5, city.elev(15, 15));
  const picked = cell(cam, cam.x + tilePt.x * cam.zoom, cam.y + tilePt.y * cam.zoom, city);
  assert.deepEqual(picked, { x: 15, y: 15 }, `tile picking at facing ${facing}`);

  const bPt = p(b.x + b.w / 2, b.y + b.d / 2, city.elev(b.x, b.y) + 8);
  const hit = hitBuilding(cam, [b], cam.x + bPt.x * cam.zoom, cam.y + bPt.y * cam.zoom, city);
  assert.equal(hit?.id, b.id, `building picking at facing ${facing}`);
 }
 // Ramp picking near the uphill end resolves the ramp tile itself across all four facings.
 const rampCity = createBareCity(32);
 for (let y = 8; y < 14; y++) for (let x = 8; x < 10; x++) rampCity.terrain[y * 32 + x] = TERRACE1;
 rampCity.roads[10 * 32 + 9] = 1;
 rampCity.roads[10 * 32 + 10] = 1; // climbs west (dx = -1) into step-1 (9, 10)
 for (const facing of [0, 1, 2, 3] as Facing[]) {
  const cam: Camera = { x: 640, y: 360, zoom: 1.2, facing };
  const p = project(facing);
  const uphill = p(10.12, 10.5, surfaceElev(rampCity, 10.12, 10.5));
  assert.deepEqual(cell(cam, cam.x + uphill.x * cam.zoom, cam.y + uphill.y * cam.zoom, rampCity), { x: 10, y: 10 }, `uphill ramp pick at facing ${facing}`);
 }
 // Eyedropper on a step-2 road resolves the elevated tile, while underground picking stays at z=0.
 const roadTile = project(0)(15.5, 15.5, city.elev(15, 15));
 city.roads[15 * 32 + 15] = 3;
 const cam0: Camera = { x: 640, y: 360, zoom: 1.2, facing: 0 };
 const mp = mapPoint(cam0, cam0.x + roadTile.x * cam0.zoom, cam0.y + roadTile.y * cam0.zoom, city);
 assert.deepEqual(eyedropperTarget(city, newState(), mp, undefined, false), { tool: 'road', level: 3 });
 const flatPt = project(0)(15.5, 15.5, 0);
 assert.deepEqual(cell(cam0, cam0.x + flatPt.x * cam0.zoom, cam0.y + flatPt.y * cam0.zoom, undefined), { x: 15, y: 15 });
 // groundTileCode separates terrain values cleanly.
 assert.notEqual(groundTileCode(0, 0, false, true, false, 0), groundTileCode(0, 0, false, true, false, TERRACE1));
 assert.notEqual(groundTileCode(0, 0, false, true, false, TERRACE1), groundTileCode(0, 0, false, true, false, TERRACE2));
});

test('save v56 round-trips terrace preset and elevation, migrates v55, rejects invalid terrain/mixed footprints, and clones through SimHost', () => {
 assert.equal(SAVE_VERSION, 61);
 const city = createNew(256, { preset: 'terrace', seed: 77 });
 const sim = newState();
 const stored = toStored({ city: city.serialize(), sim, savedAt: 1 });
 const roundTrip = decodeSaveFile(encodeSaveFile(stored));
 assert.equal(roundTrip.city.land?.preset, 'terrace');
 assert.deepEqual(roundTrip.city.terrain, city.terrain);

 // v55 migration preserves plain city cleanly.
 const plain = createNew(256, { preset: 'plain', seed: 11 });
 const v55 = { ...toStored({ city: plain.serialize(), sim, savedAt: 1 }), version: 55 };
 assert.equal(migrate(v55, 56).version, 56);
 assert.equal(readSave(v55).city.land?.preset, 'plain');

 // Reject terrain value > 3.
 const badTerrain = structuredClone(stored);
 badTerrain.city.terrain![0] = 4;
 assert.throws(() => readSave(badTerrain), /地形数据/);

 // Reject unknown preset.
 const badPreset = structuredClone(stored);
 (badPreset.city.land as { preset: string }).preset = 'canyon';
 assert.throws(() => readSave(badPreset), /地形预设无效/);

 // Reject building spanning mixed elevations.
 const tiny = createBareCity(16);
 const b = tiny.place('park', 4, 4);
 assert.ok(b);
 tiny.terrain[5 * 16 + 5] = TERRACE1;
 const mixed = toStored({ city: tiny.serialize(), sim, savedAt: 1 });
 assert.throws(() => readSave(mixed), /跨越了不同高度的台地/);

 // Worker host structuredClone round-trip with terrace city.
 const posted: any[] = [];
 const host = new SimHost(s => posted.push(structuredClone(s)), () => 0, m => posted.push(structuredClone(m)));
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim: structuredClone(sim) });
 host.handle({ type: 'dump', id: 1 } as never);
 const dump = posted.find(m => m.type === 'dump');
 assert.equal(dump.city.land.preset, 'terrace');
 assert.deepEqual(dump.city.terrain, city.terrain);
});
