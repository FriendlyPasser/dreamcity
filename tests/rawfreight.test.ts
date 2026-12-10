import assert from 'node:assert/strict';
import test from 'node:test';
import { City } from '../src/core';
import { inspectBuilding } from '../src/inspect';
import { rawTruckPosition, type RawTruck } from '../src/rawfreight';
import { decodeSaveFile, encodeSaveFile, loadCity, readSave, toStored } from '../src/savefile';
import { analyze, newState, step } from '../src/sim';
import { SimHost, type Snapshot } from '../src/simhost';
import { MAX_TRUCKS, visibleRawTrucks } from '../src/vehicles';

function corridor() {
 const city = new City(64), state = newState(7), row = 20*city.size;
 for (let x = 2; x <= 62; x++) city.roads[row+x] = 1;
 city.place('highrise', 12, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 city.place('home', 3, 18, 0, 0, { w: 2, d: 2, floors: 3 });
 const farm = city.place('farm', 3, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const near = city.place('factory', 5, 21, 0, 0, { w: 1, d: 1, floors: 1 })!;
 const far = city.place('factory', 60, 21, 0, 0, { w: 1, d: 1, floors: 1 })!;
 return { city, state, row, farm, near, far };
}

test('the same truck advances two street tiles per day and one tile per half day', () => {
 const { city, row, far } = corridor();
 const truck: RawTruck = { id: 1, factory: far.id, commodity: 'food', amount: 20, path: [3, 4, 5, 6, 7, 8, 9].map(x => row+x), position: 0 };
 assert.equal(rawTruckPosition(city, truck, .5), 1);
 assert.equal(rawTruckPosition(city, truck), 2);
 city.roads[row+4] = 2;
 assert.ok(rawTruckPosition(city, truck) < 2, 'a narrow road slows the truck');
});

test('the display includes deliveries on other routes when one route fills the truck budget', () => {
 const trucks: RawTruck[] = Array.from({ length: MAX_TRUCKS }, (_, i) => ({
  id: i+1, factory: 1, commodity: 'food', amount: 20, path: [0, 1, 2], position: i/MAX_TRUCKS,
 }));
 const other: RawTruck = { ...trucks[0], id: MAX_TRUCKS+1, factory: 2, path: [64, 65, 66] };
 assert.deepEqual(visibleRawTrucks([trucks[0], other]), [trucks[0], other]);
 assert.deepEqual(visibleRawTrucks([...trucks, other]), [trucks.at(-1), other]);
});

test('a workshop produces only after its own truck arrives, even on a shared road network', () => {
 const { city, state, row, near, far } = corridor();
 const first = step(city, state).analysis;
 const nearTruck = first.fleetDayRoutes?.find(({ trip }) => trip.factory === near.id && trip.cargo === 'raw')?.trip;
 assert.ok(nearTruck, 'the short trip can finish before the in-flight state is saved');
 const farTruck = state.workshopFleet.trips.find(t => t.factory === far.id)!;
 assert.ok(first.food.stats.raw > 0);
 assert.equal(first.food.stats.local, 0);
 assert.equal(farTruck.path.at(-1), row+far.x);
 assert.ok(nearTruck.path.length < farTruck.path.length);
 assert.match(inspectBuilding(city, state, first, far).food!.value, /已产 0.*等货车到厂/);
 const beforePreview = structuredClone(state.rawFreight);
 const fleetBeforePreview = structuredClone(state.workshopFleet);
 const preview = analyze(city, state);
 assert.ok((preview.food.made.get(near.id) ?? 0) > 0, 'the short trip has already delivered its raw material');
 assert.equal(preview.food.made.get(far.id), 0);
 assert.deepEqual(state.rawFreight, beforePreview);
 assert.deepEqual(state.workshopFleet, fleetBeforePreview);

 const second = step(city, state).analysis;
 assert.ok((second.food.made.get(near.id) ?? 0) > 0);
 assert.equal(second.food.made.get(far.id), 0);
 assert.ok(state.workshopFleet.trips.find(t => t.id === farTruck.id)!.position > 0);
 assert.ok(second.freight.flow[row+4] > 0, 'the moving delivery contributes to traffic');
 assert.equal(step(city, state).analysis.food.made.get(far.id), 0);
 let delivered = false;
 for (let day=0;day<12 && !delivered;day++) delivered=(step(city,state).analysis.food.made.get(far.id) ?? 0)>0;
 assert.ok(delivered);
 assert.ok(!state.workshopFleet.trips.some(t => t.id === farTruck.id), 'the truck is free after returning and unloading');
});

test('a severed road cannot deliver its cargo across the gap, and reopening it dispatches fresh trucks', () => {
 const { city, state, row, near, far } = corridor();
 step(city, state);
 const original = state.workshopFleet.trips.find(t => t.factory === far.id)!;
 city.roads[row+7] = 4;
 const severed = step(city, state).analysis;
 assert.ok((severed.food.made.get(near.id) ?? 0) > 0);
 assert.equal(severed.food.made.get(far.id), 0);
 assert.ok(!state.workshopFleet.trips.some(t => t.id === original.id || t.factory === far.id));
 city.roads[row+7] = 1;
 assert.equal(step(city, state).analysis.food.made.get(far.id), 0);
 assert.equal(step(city, state).analysis.food.made.get(far.id), 0);
 assert.equal(step(city, state).analysis.food.made.get(far.id), 0);
 let delivered = false;
 for (let day=0;day<12 && !delivered;day++) delivered=(step(city,state).analysis.food.made.get(far.id) ?? 0)>0;
 assert.ok(delivered);
});

test('a truck can take a detour and must travel it before the factory can use its load', () => {
 const { city, state, row, far } = corridor();
 for (let x = 3; x <= 5; x++) city.roads[row-city.size+x] = 1;
 step(city, state);
 const direct = state.workshopFleet.trips.find(t => t.factory === far.id)!;
 assert.ok(direct.path.includes(row+4));
 city.roads[row+4] = 0;
 assert.equal(step(city, state).analysis.food.made.get(far.id), 0);
 const detour = state.workshopFleet.trips.find(t => t.id === direct.id)!;
 assert.ok(detour.path.includes(row-city.size+4));
 assert.ok(detour.position < detour.drop);
 assert.equal(step(city, state).analysis.food.made.get(far.id), 0);
 let produced = false;
 for (let day=0;day<12 && !produced;day++) produced=(step(city,state).analysis.food.made.get(far.id) ?? 0)>0;
 assert.ok(produced);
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
 const lab = city.place('lab', 2, 21)!;
 city.place('home', 2, 18, 0, 0, { w: 2, d: 2, floors: 2 });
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
 const truck = host.sim.workshopFleet.trips.find(t => t.factory === far.id && t.position > 0)!;
 assert.deepEqual(snapshot!.sim.workshopFleet.trips.find(t => t.id === truck.id), truck);
 assert.equal(snapshot!.analysis!.food.made.get(far.id), 0);
 const game = { city: host.city.serialize(), sim: structuredClone(host.sim), savedAt: 1 };
 const saved = decodeSaveFile(encodeSaveFile(game));
 assert.deepEqual(saved.sim.workshopFleet, host.sim.workshopFleet);
 const centered = loadCity(saved, 128), moved = centered.workshopFleet.trips.find(t => t.id === truck.id)!;
 assert.equal(moved.path[0], (Math.floor(truck.path[0]/64)+32)*128+truck.path[0]%64+32);
 assert.equal(moved.position, truck.position);
 const loaded = new SimHost(() => {});
 loaded.handle({ type: 'load', seq: 1, city: saved.city, sim: saved.sim });
 assert.equal(host.advance().analysis.food.made.get(far.id), 0);
 assert.equal(loaded.advance().analysis.food.made.get(far.id), 0);
 let delivered = false;
 for (let day=0;day<12 && !delivered;day++) {
  const result = host.advance().analysis, replay = loaded.advance().analysis;
  assert.deepEqual(replay.food.made, result.food.made);
  assert.deepEqual(loaded.sim.workshopFleet.trips, host.sim.workshopFleet.trips);
  delivered=(result.food.made.get(far.id) ?? 0)>0;
 }
 assert.ok(delivered);
 assert.ok(!loaded.sim.workshopFleet.trips.some(t => t.id === truck.id));

 const corrupt = structuredClone(toStored(game));
 corrupt.sim.workshopFleet.trips[0].path[0] = -1;
 assert.throws(() => readSave(corrupt), /workshopFleet/);
 const old = { ...toStored(game), version: 60 };
 assert.deepEqual(readSave(old).sim.rawFreight, { nextId: 1, trucks: [], stock: [] });
});
