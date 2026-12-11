import assert from 'node:assert/strict';
import test from 'node:test';
import { City } from '../src/core';
import { inspectBuilding } from '../src/inspect';
import { FLEET, cargoTotal, fleetSize, rawTruckPosition, type RawTruck } from '../src/rawfreight';
import { balanceChains } from '../src/chains';
import { roadAccess, roadComponents } from '../src/traffic';
import { decodeSaveFile, encodeSaveFile, loadCity, readSave, toStored } from '../src/savefile';
import { analyze, newState, step } from '../src/sim';
import { SimHost, type Snapshot } from '../src/simhost';
import { MAX_TRUCKS, visibleRawTrucks } from '../src/vehicles';

function corridor(farX = 50) {
 const city = new City(64), state = newState(7), row = 20*city.size;
 for (let x = 2; x <= 62; x++) city.roads[row+x] = 1;
 city.place('highrise', 12, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 city.place('home', 3, 18, 0, 0, { w: 2, d: 2, floors: 3 });
 const farm = city.place('farm', 3, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const near = city.place('factory', 6, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const far = city.place('factory', farX, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 return { city, state, row, farm, near, far };
}
const fleetOf = (state: ReturnType<typeof newState>, factory: number) => state.rawFreight.trucks.filter(t => t.factory === factory && t.leg !== 'buy');

test('a truck from outside advances two street tiles per day; a fleet truck drives much farther', () => {
 const { city, row, far } = corridor();
 const path = Array.from({ length: 40 }, (_, i) => row+3+i);
 const truck: RawTruck = { id: 1, factory: far.id, cargo: { food: 20 }, path, position: 0, leg: 'buy' };
 assert.equal(rawTruckPosition(city, truck, .5), 1);
 assert.equal(rawTruckPosition(city, truck), 2);
 assert.equal(rawTruckPosition(city, { ...truck, leg: 'haul' }), FLEET.tilesPerDay);
 city.roads[row+4] = 2;
 assert.ok(rawTruckPosition(city, truck) < 2, 'a narrow road slows the truck');
});

test('a jam from the last traffic analysis slows the next day\'s trip', () => {
 const { city, row, far } = corridor();
 const path = Array.from({ length: 40 }, (_, i) => row+3+i);
 const truck: RawTruck = { id: 1, factory: far.id, cargo: { food: 20 }, path, position: 0, leg: 'fetch' };
 const jam = new Map(path.map(tile => [tile, 3]));
 assert.ok(rawTruckPosition(city, truck, 1, jam) < rawTruckPosition(city, truck));
});

test('the display includes deliveries on other routes when one route fills the truck budget', () => {
 const trucks: RawTruck[] = Array.from({ length: MAX_TRUCKS }, (_, i) => ({
  id: i+1, factory: 1, cargo: { food: 20 }, path: [0, 1, 2], position: i/MAX_TRUCKS, leg: 'buy',
 }));
 const other: RawTruck = { ...trucks[0], id: MAX_TRUCKS+1, factory: 2, path: [64, 65, 66] };
 assert.deepEqual(visibleRawTrucks([trucks[0], other]), [trucks[0], other]);
 assert.deepEqual(visibleRawTrucks([...trucks, other]), [trucks.at(-1), other]);
});

test('a fleet truck drives empty to the farm and the workshop uses its load only once it is back', () => {
 const { city, state, row, farm, far } = corridor();
 const first = step(city, state).analysis;
 assert.equal(first.food.stats.local, 0);
 const [truck] = fleetOf(state, far.id);
 assert.equal(truck.leg, 'fetch');
 assert.equal(truck.path[0], row+far.x);
 assert.ok(truck.path.at(-1)! < row+farm.x+farm.w, 'it heads for the farm');
 assert.match(inspectBuilding(city, state, first, far).food!.value, /已产 0.*等货车到厂/);
 const beforePreview = structuredClone(state.rawFreight);
 analyze(city, state);
 assert.deepEqual(state.rawFreight, beforePreview);
 for (let day = 1; ; day++) {
  const made = step(city, state).analysis.food.made.get(far.id) ?? 0, now = fleetOf(state, far.id).find(t => t.id === truck.id);
  if (!now) { assert.ok(made > 0); break; }
  assert.equal(made, 0);
  if (now.leg === 'haul') assert.equal(now.path.at(-1), row+far.x);
  assert.ok(day < 10);
 }
});

test('a workshop never has more trucks out than its fleet, and a truck takes no new trip before it is home', () => {
 const { city, state, far } = corridor();
 const seen = new Map<number, string>();
 let fleet = 0;
 for (let day = 0; day < 20; day++) {
  fleet = Math.max(fleet, fleetSize(far));
  step(city, state);
  const out = fleetOf(state, far.id);
  assert.ok(out.length <= fleet);
  for (const t of out) {
   const before = seen.get(t.id);
   if (before) assert.ok(before === t.leg || before === 'fetch' && t.leg === 'haul', 'a truck only turns around at the farm');
   seen.set(t.id, t.leg);
  }
 }
});

test('the farther the farm, the less raw material a workshop gets a day', () => {
 const made = (x: number) => {
  const { city, state, far } = corridor(x);
  let total = 0;
  for (let day = 0; day < 20; day++) total += step(city, state).analysis.food.made.get(far.id) ?? 0;
  return total;
 };
 const [close, mid, distant] = [10, 30, 55].map(made);
 assert.ok(close > mid && mid > distant, `${close} ${mid} ${distant}`);
});

test('local raw material the fleet cannot fetch is bought from outside', () => {
 const { city, far } = corridor();
 const comp = roadComponents(city), access = roadAccess(city, 3);
 const buy = (idle: number) => balanceChains(city, comp, access, () => true, true, undefined, undefined, undefined, undefined, new Map(),
  undefined, undefined, undefined, undefined, undefined, { idle: new Map([[far.id, idle]]), load: FLEET.load, days: new Map() }).food;
 const parked = buy(0), working = buy(fleetSize(far));
 assert.ok(parked.stats.rawIn > working.stats.rawIn);
 assert.ok(parked.stats.rawOut > working.stats.rawOut, 'what the fleet leaves at the farm is sold outside');
 assert.equal(parked.pickup.get(far.id) ?? 0, 0);
 assert.ok((working.pickup.get(far.id) ?? 0) > 0);
});

test('a severed road strands the trucks beyond it, and reopening it lets the fleet go out again', () => {
 const { city, state, row, near, far } = corridor();
 step(city, state);
 city.roads[row+20] = 4;
 const severed = step(city, state).analysis;
 assert.ok((severed.food.made.get(near.id) ?? 0) > 0);
 assert.equal(severed.food.made.get(far.id) ?? 0, 0);
 assert.equal(fleetOf(state, far.id).length, 0);
 city.roads[row+20] = 1;
 step(city, state);
 assert.ok(fleetOf(state, far.id).length > 0);
});

test('unloaded raw material stays in the factory when capacity falls', () => {
 const { city, state, farm, near } = corridor();
 step(city, state);
 step(city, state);
 near.occ = .02;
 const third = step(city, state).analysis;
 assert.ok((third.food.made.get(near.id) ?? 0) > 0);
 const stored = state.rawFreight.stock.find(s => s.factory === near.id)?.materials.food ?? 0;
 assert.ok(stored > 0);
 city.remove(farm.id);
 const fourth = step(city, state).analysis;
 assert.ok((fourth.food.made.get(near.id) ?? 0) > 0);
 assert.equal(fourth.food.stats.raw, 0);
});

test('the same seed gives the same fleets', () => {
 const run = () => { const { city, state } = corridor(); for (let day = 0; day < 8; day++) step(city, state); return state.rawFreight; };
 assert.deepEqual(run(), run());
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
 assert.ok(shipment.cargo.appl! > 0);
 assert.equal(shipment.leg, 'buy');
 assert.equal(shipment.path[0], row);
 assert.equal(shipment.path.at(-1), row+lab.x);
 assert.ok((step(city, state).analysis.appl.made.get(lab.id) ?? 0) > 0);
});

test('the worker snapshot and save restore a fleet on the road without bringing it forward or receiving it twice', () => {
 const { city, state, far } = corridor();
 let snapshot: Snapshot | undefined;
 const host = new SimHost(s => { snapshot = structuredClone(s); });
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim: state });
 host.advance();
 host.advance();
 const truck = host.sim.rawFreight.trucks.find(t => t.factory === far.id && t.position > 0)!;
 assert.deepEqual(snapshot!.sim.rawFreight.trucks.find(t => t.id === truck.id), truck);
 const game = { city: host.city.serialize(), sim: host.sim, savedAt: 1 };
 const saved = decodeSaveFile(encodeSaveFile(game));
 assert.deepEqual(saved.sim.rawFreight, host.sim.rawFreight);
 const centered = loadCity(saved, 128), moved = centered.rawFreight.trucks.find(t => t.id === truck.id)!;
 assert.equal(moved.path[0], (Math.floor(truck.path[0]/64)+32)*128+truck.path[0]%64+32);
 assert.equal(moved.position, truck.position);
 const loaded = new SimHost(() => {});
 loaded.handle({ type: 'load', seq: 1, city: saved.city, sim: saved.sim });
 for (let day = 0; day < 6; day++) assert.deepEqual(loaded.advance().analysis.food.made, host.advance().analysis.food.made);
 assert.deepEqual(loaded.sim.rawFreight, host.sim.rawFreight);

 const corrupt = structuredClone(toStored(game));
 corrupt.sim.rawFreight.trucks[0].path[0] = -1;
 assert.throws(() => readSave(corrupt), /rawFreight/);
 assert.deepEqual(readSave({ ...toStored(game), version: 60 }).sim.rawFreight, { nextId: 1, trucks: [], stock: [], slow: [] });
 const before = structuredClone(toStored(game)), onRoad = before.sim.rawFreight.trucks.filter(t => t.factory === far.id);
 const old = { ...before, version: 66, sim: { ...before.sim, rawFreight: { nextId: before.sim.rawFreight.nextId, stock: [],
  trucks: onRoad.map(({ leg: _, cargo, ...t }) => ({ ...t, commodity: 'food', amount: cargoTotal(cargo) })) } } };
 const parked = readSave(old).sim.rawFreight;
 assert.deepEqual(parked.trucks, [], 'an older save\'s trucks arrive the day it loads');
 assert.equal(parked.stock.find(s => s.factory === far.id)?.materials.food, onRoad.reduce((sum, t) => sum+cargoTotal(t.cargo), 0));
});
