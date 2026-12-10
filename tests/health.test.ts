import test from 'node:test';
import assert from 'node:assert/strict';
import { City, cloneBuilding, uses } from '../src/core';
import { analyze, newState, step } from '../src/sim';
import { attendanceOf, computeHealthLayer, HEALTH, healthBonus, healthOf, healthTarget, settleHealth } from '../src/health';
import { computeSatisfaction, type NeedInput } from '../src/people';
import { decodeSaveFile, encodeSaveFile, migrate, readSave, SAVE_VERSION, toStored } from '../src/savefile';
import { inspectBuilding, formatBuildingCard } from '../src/inspect';
import { analysisBuffers, SimHost, type FromHost } from '../src/simhost';
import { ECON } from '../src/wages';

const street = (c: City, y = 20) => c.roads.fill(1, y*c.size, (y+1)*c.size);

test('workshop pollution and noise lower health, while effective medical and park coverage improve it', () => {
 const c = new City(64), s = newState(7); street(c);
 const near = c.place('home', 12, 18)!, far = c.place('home', 48, 18)!;
 c.place('factory', 12, 21);
 c.place('clinic', 44, 18); c.place('park', 52, 18);
 const a = analyze(c, s);
 const ni = near.y*c.size+near.x, fi = far.y*c.size+far.x;
 assert.ok(a.pollution[ni] > a.pollution[fi]);
 assert.ok(a.coverage.clinic[fi] > a.coverage.clinic[ni]);
 for (let day = 0; day < 90; day++) settleHealth(c, a.coverage.clinic, a.coverage.park, a.pollution, a.noise);
 assert.ok(far.health! > near.health!+.15, `${near.health} / ${far.health}`);
 const target = healthTarget(a.coverage.clinic[fi], a.coverage.park[fi], a.pollution[fi], a.noise[fi]);
 assert.ok(Math.abs(far.health!-target) < .1);
 const copy = City.from(c.serialize());
 settleHealth(c, a.coverage.clinic, a.coverage.park, a.pollution, a.noise);
 settleHealth(copy, a.coverage.clinic, a.coverage.park, a.pollution, a.noise);
 assert.deepEqual(c.serialize(), copy.serialize());
 const before = near.health!; near.health = 1;
 settleHealth(c, a.coverage.clinic, a.coverage.park, a.pollution, a.noise);
 assert.ok(near.health! < 1 && near.health! > before);
 const hospital = new City(64); street(hospital);
 const h = hospital.place('home', 18, 18)!; hospital.place('hospital', 12, 17);
 const ha = analyze(hospital, s);
 assert.ok(ha.coverage.clinic[h.y*64+h.x] > 0, 'hospital is included in effective medical coverage');
 step(hospital, s);
 assert.ok(h.health! > 0, 'daily step settles health from zero');
});

test('attendance reduces only wages by at most 15% before taxes, purchasing and savings', () => {
 const c = new City(32), s = newState(1); street(c, 10);
 const h = c.place('home', 6, 8)!; h.occ = 1;
 c.place('factory', 10, 11); c.place('shop', 8, 8); c.place('farm', 14, 11);
 h.health = 1;
 const healthy = analyze(c, s).econ.homes.get(h.id)!;
 h.health = 0;
 const sick = analyze(c, s).econ.homes.get(h.id)!;
 assert.ok(healthy.wages > 0);
 assert.ok(Math.abs(sick.wages/healthy.wages-.85) < 1e-9);
 assert.ok(Math.abs((sick.income-sick.wages)-(healthy.income-healthy.wages)) < 1e-9);
 assert.ok(sick.income >= healthy.income*.85);
 assert.ok(sick.tax < healthy.tax);
 assert.ok(sick.spend <= sick.income-sick.tax+1e-9);
 assert.ok(Math.abs(sick.net-(sick.income-sick.tax-sick.spend)/uses(h).r) < 1e-9);
 assert.equal(sick.attendance, .85);
 assert.equal(attendanceOf({ health: -1 }), .85);
 assert.equal(attendanceOf({ health: 2 }), 1);
 assert.equal(healthOf({}), 0);
 assert.equal(healthTarget(0, 0, 1, 1), 0);
 assert.equal(healthTarget(2, 2, 0, 0), 1);
 assert.equal(HEALTH.absenceCap, .15);
 assert.ok(ECON.base > 0);
});

test('healthy homes get a bounded satisfaction bonus, not a penalty for zero health', () => {
 const c = new City(32), s = newState(); street(c, 10);
 const h = c.place('home', 6, 8)!, a = analyze(c, s), zero = new Float32Array(32*32);
 const input: NeedInput = { taxesR: 9, moodBoost: 0, coverage: a.coverage, pollution: a.pollution, noise: a.noise, landValue: a.landValue, cheer: zero, supply: a.supply, supplyDaily: a.supplyDaily, supplyAppl: a.supplyAppl, foodFed: 1, dailyFed: 1, applFed: 1, traffic: a.traffic };
 const idx = h.y*32+h.x, original = computeSatisfaction(c, input).happiness[idx];
 h.health = .7;
 assert.equal(computeSatisfaction(c, input).happiness[idx], original);
 h.health = 1;
 const gain = computeSatisfaction(c, input).happiness[idx]-original;
 assert.ok(gain > 0 && gain <= .030001);
 assert.equal(healthBonus(h), .03);
});

test('health layer covers residence footprints only, transfers independently and cards explain factors and pay', () => {
 const c = new City(32), s = newState(); street(c, 10);
 const h = c.place('home', 6, 8)!; h.health = .8;
 const f = c.place('factory', 6, 11)!;
 const a = analyze(c, s), idx = h.y*32+h.x;
 assert.ok(Math.abs(a.health[idx]-.8) < 1e-6);
 assert.equal(a.health[idx+33], a.health[idx]);
 assert.equal(a.health[f.y*32+f.x], -1);
 assert.equal(a.health[0], -1);
 assert.deepEqual(a.health, computeHealthLayer(c));
 const posted: FromHost[] = [];
 const post = (m: FromHost, transfer?: ArrayBuffer[]) => {
  if (m.type === 'layer') assert.ok(transfer?.includes(m.data.map.buffer as ArrayBuffer));
  posted.push(structuredClone(m, { transfer }));
 };
 const host = new SimHost(post, undefined, post);
 host.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 host.tick(0);
 assert.equal(analysisBuffers(a).includes(a.health.buffer), false);
 host.handle({ type: 'layer', layer: 'health', revision: 1 });
 const layer = posted.at(-1)!;
 assert.ok(layer.type === 'layer' && layer.data.layer === 'health');
 assert.deepEqual(layer.data.map, a.health);
 assert.equal(new Set(analysisBuffers(a)).size, analysisBuffers(a).length);
 const html = formatBuildingCard(inspectBuilding(c, s, a, h));
 for (const text of ['健康度', '80%', '健康因素', '污染', '噪音', '医疗到场时间', '无法到达', '缺少公园', '健康与收入', '15%']) assert.ok(html.includes(text), text);
 assert.ok(!formatBuildingCard(inspectBuilding(c, s, a, f)).includes('健康因素'));
 assert.doesNotThrow(() => inspectBuilding(c, s, null, h));
 assert.ok(computeHealthLayer(new City(16)).every(v => v === -1));
});

test('v37 migration starts residences at zero; health validates, roundtrips and replays deterministically', () => {
 const c = new City(32), s = newState(2); street(c, 10);
 const h = c.place('home', 6, 8)!, f = c.place('factory', 10, 11)!;
 const game = () => ({ city: c.serialize(), sim: s, savedAt: 1 });
 const old = { ...toStored(game()), version: 37 }, migrated = migrate(old);
 assert.equal(migrated.version, SAVE_VERSION);
 const back = readSave(migrated);
 assert.equal(back.city.buildings.find(b => b.id === h.id)!.health, 0);
 assert.equal(back.city.buildings.find(b => b.id === f.id)!.health, undefined);
 h.health = .63; f.health = .8;
 assert.equal(cloneBuilding(h).health, .63);
 const loaded = decodeSaveFile(encodeSaveFile(game()));
 assert.equal(loaded.city.buildings.find(b => b.id === h.id)!.health, .63);
 assert.equal(loaded.city.buildings.find(b => b.id === f.id)!.health, undefined);
 delete f.health;
 const copy = City.from(loaded.city, 32);
 for (let day = 0; day < 5; day++) { step(c, s); step(copy, loaded.sim); }
 assert.deepEqual(copy.serialize(), c.serialize());
 assert.deepEqual(loaded.sim, s);
 for (const value of [-.1, 1.1, NaN, Infinity, 'healthy', null]) {
  const raw = structuredClone(toStored(game()));
  Object.assign(raw.city.buildings.find(b => b.id === h.id)!, { health: value });
  assert.throws(() => readSave(raw), /健康度无效/);
 }
});
