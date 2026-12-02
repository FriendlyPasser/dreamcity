import assert from 'node:assert/strict';
import test from 'node:test';
import { City } from '../src/core';
import { inspectBuilding } from '../src/inspect';
import { decodeSaveFile, encodeSaveFile, loadCity, readSave, toStored } from '../src/savefile';
import { analyze, newState, step } from '../src/sim';
import { SimHost, type Snapshot } from '../src/simhost';

function corridor() {
 const city = new City(64), state = newState(7), row = 20*city.size;
 for (let x = 2; x <= 62; x++) city.roads[row+x] = 1;
 city.place('highrise', 12, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 const farm = city.place('farm', 3, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const near = city.place('factory', 8, 21, 0, 0, { w: 1, d: 1, floors: 1 })!;
 const far = city.place('factory', 56, 21, 0, 0, { w: 1, d: 1, floors: 1 })!;
 return { city, state, row, farm, near, far };
}

test('a workshop produces only after its own truck arrives, even on a shared road network', () => {
 const { city, state, row, near, far } = corridor();
 const first = step(city, state).analysis;
 const nearTruck = state.rawFreight.trucks.find(t => t.factory === near.id)!;
 const farTruck = state.rawFreight.trucks.find(t => t.factory === far.id)!;
 assert.ok(first.food.stats.raw > 0);
 assert.equal(first.food.stats.local, 0);
 assert.equal(farTruck.path.at(-1), row+far.x);
 assert.ok(nearTruck.path.length < farTruck.path.length);
 assert.match(inspectBuilding(city, state, first, far).food!.value, /已产 0.*等货车到厂/);
 const beforePreview = structuredClone(state.rawFreight);
 assert.equal(analyze(city, state).food.stats.local, 0);
 assert.deepEqual(state.rawFreight, beforePreview);

 const second = step(city, state).analysis;
 assert.ok((second.food.made.get(near.id) ?? 0) > 0);
 assert.equal(second.food.made.get(far.id), 0);
 assert.ok(state.rawFreight.trucks.find(t => t.id === farTruck.id)!.position > 0);
 assert.ok(second.freight.flow[row+18] > 0, 'the moving delivery contributes to traffic');
 const third = step(city, state).analysis;
 assert.ok((third.food.made.get(far.id) ?? 0) > 0);
 assert.ok(!state.rawFreight.trucks.some(t => t.id === farTruck.id), 'a delivered load is removed');
});

test('a severed road cannot deliver its cargo across the gap, and reopening it dispatches fresh trucks', () => {
 const { city, state, row, near, far } = corridor();
 step(city, state);
 const original = state.rawFreight.trucks.find(t => t.factory === far.id)!;
 city.roads[row+37] = 4;
 const severed = step(city, state).analysis;
 assert.ok((severed.food.made.get(near.id) ?? 0) > 0);
 assert.equal(severed.food.made.get(far.id), 0);
 assert.ok(!state.rawFreight.trucks.some(t => t.id === original.id || t.factory === far.id));
 city.roads[row+37] = 1;
 assert.equal(step(city, state).analysis.food.made.get(far.id), 0);
 assert.equal(step(city, state).analysis.food.made.get(far.id), 0);
 assert.ok((step(city, state).analysis.food.made.get(far.id) ?? 0) > 0);
});

test('a truck can take a detour and must travel it before the factory can use its load', () => {
 const { city, state, row, near } = corridor();
 for (let x = 4; x <= 7; x++) city.roads[row-city.size+x] = 1;
 step(city, state);
 const direct = state.rawFreight.trucks.find(t => t.factory === near.id)!;
 assert.ok(direct.path.includes(row+6));
 city.roads[row+6] = 0;
 assert.equal(step(city, state).analysis.food.made.get(near.id), 0);
 const detour = state.rawFreight.trucks.find(t => t.id === direct.id)!;
 assert.ok(detour.path.includes(row-city.size+6));
 assert.equal(detour.position, 0);
 assert.ok((step(city, state).analysis.food.made.get(near.id) ?? 0) > 0);
});

test('unloaded raw material stays in the factory when capacity falls', () => {
 const { city, state, farm, near } = corridor();
 step(city, state);
 near.occ = .5;
 const second = step(city, state).analysis;
 assert.ok((second.food.made.get(near.id) ?? 0) > 0);
 const stored = state.rawFreight.stock.find(s => s.factory === near.id)?.materials.food ?? 0;
 assert.ok(stored > 0);
 city.remove(farm.id);
 const third = step(city, state).analysis;
 assert.ok((third.food.made.get(near.id) ?? 0) > 0);
 assert.equal(third.food.stats.raw, 0);
});

test('imported parts travel to the technology park and cannot produce electronics en route', () => {
 const city = new City(64), state = newState(7), row = 20*city.size;
 for (let x = 0; x <= 50; x++) city.roads[row+x] = 1;
 const lab = city.place('lab', 10, 21)!;
 const first = step(city, state).analysis;
 assert.ok(first.appl.stats.rawIn > 0);
 assert.equal(first.appl.stats.local, 0);
 const shipment = state.rawFreight.trucks.find(t => t.factory === lab.id)!;
 assert.equal(shipment.commodity, 'appl');
 assert.equal(shipment.path[0], row);
 assert.equal(shipment.path.at(-1), row+lab.x);
 assert.ok((step(city, state).analysis.appl.made.get(lab.id) ?? 0) > 0);
});

test('the worker snapshot and save restore an in-flight truck without bringing it forward or receiving it twice', () => {
 const { city, state, far } = corridor();
 let snapshot: Snapshot | undefined;
 const host = new SimHost(s => { snapshot = structuredClone(s); });
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim: state });
 host.advance();
 host.advance();
 const truck = host.sim.rawFreight.trucks.find(t => t.factory === far.id && t.position > 0)!;
 assert.deepEqual(snapshot!.sim.rawFreight.trucks.find(t => t.id === truck.id), truck);
 assert.equal(snapshot!.analysis!.food.made.get(far.id), 0);
 const game = { city: host.city.serialize(), sim: host.sim, savedAt: 1 };
 const saved = decodeSaveFile(encodeSaveFile(game));
 assert.deepEqual(saved.sim.rawFreight, host.sim.rawFreight);
 const centered = loadCity(saved, 128), moved = centered.rawFreight.trucks.find(t => t.id === truck.id)!;
 assert.equal(moved.path[0], (Math.floor(truck.path[0]/64)+32)*128+truck.path[0]%64+32);
 assert.equal(moved.position, truck.position);
 const loaded = new SimHost(() => {});
 loaded.handle({ type: 'load', seq: 1, city: saved.city, sim: saved.sim });
 const result = host.advance().analysis;
 const replay = loaded.advance().analysis;
 assert.ok((result.food.made.get(far.id) ?? 0) > 0);
 assert.deepEqual(replay.food.made, result.food.made);
 assert.deepEqual(loaded.sim.rawFreight, host.sim.rawFreight);
 assert.ok(!loaded.sim.rawFreight.trucks.some(t => t.id === truck.id));

 const corrupt = structuredClone(toStored(game));
 corrupt.sim.rawFreight.trucks[0].path[0] = -1;
 assert.throws(() => readSave(corrupt), /rawFreight/);
 const old = { ...toStored(game), version: 60 };
 assert.deepEqual(readSave(old).sim.rawFreight, { nextId: 1, trucks: [], stock: [] });
});
