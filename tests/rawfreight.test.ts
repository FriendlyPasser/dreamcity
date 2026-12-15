import assert from 'node:assert/strict';
import test from 'node:test';
import { City } from '../src/core';
import { inspectBuilding } from '../src/inspect';
import { FLEET, cargoTotal, fleetSize, rawTruckPosition, type RawTruck } from '../src/rawfreight';
import { CHAINS, balanceChains } from '../src/chains';
import { roadAccess, roadComponents } from '../src/traffic';
import { decodeSaveFile, encodeSaveFile, loadCity, readSave, toStored } from '../src/savefile';
import { analyze, newState, step, type Analysis } from '../src/sim';
import type { ChainBalance } from '../src/goods';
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
// A street that leaves town at x = 0: a farm and a workshop at the near end, a tower of homes and a shop at shopX.
function street(shopX = 30, size: { w: number; d: number; floors: number } = { w: 2, d: 2, floors: 1 }) {
 const city = new City(64), state = newState(7), row = 20*city.size;
 for (let x = 0; x <= 62; x++) city.roads[row+x] = 1;
 city.place('farm', 3, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 const factory = city.place('factory', 6, 21, 0, 0, size)!;
 city.place('highrise', shopX-3, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 const shop = city.place('shop', shopX, 18, 0, 0, { w: 2, d: 2, floors: 1 })!;
 return { city, state, row, factory, shop };
}
// A street that leaves town at x = 0, with a farm, a workshop and its workers' tower at the far end and no shops: the goods go
// out of town.
function outpost() {
 const city = new City(64), state = newState(7), row = 20*city.size;
 for (let x = 0; x <= 62; x++) city.roads[row+x] = 1;
 city.place('highrise', 50, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 city.place('farm', 53, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 const factory = city.place('factory', 56, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 return { city, state, row, factory };
}
// A street that leaves town at x = 0, with two farms at the near end and workshops far from them by their workers and a shop.
// depot: a freight depot on an avenue stretch at x, on this street or (apart) on a road of its own.
function farFromFarms(factories = [44], depot?: { x: number; apart?: boolean }) {
 const city = new City(64), state = newState(7), row = 20*city.size;
 for (let x = 0; x <= 62; x++) city.roads[row+x] = 1;
 city.place('farm', 3, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 city.place('farm', 6, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 const workshops = factories.map(x => city.place('factory', x, 21, 0, 0, { w: 2, d: 2, floors: 1 })!);
 for (const x of [30, 36, 42, 50, 56]) city.place('highrise', x, 17, 0, 0, { w: 2, d: 2, floors: 4 });
 city.place('shop', 47, 17, 0, 0, { w: 2, d: 2, floors: 1 });
 if (!depot) return { city, state, workshops };
 const y = depot.apart ? 40 : 20;
 if (depot.apart) for (let x = 0; x <= 62; x++) city.roads[y*city.size+x] = 1;
 for (let x = depot.x; x < depot.x+3; x++) city.roads[y*city.size+x] = 3;
 return { city, state, workshops, depot: city.place('depot', depot.x, y+1)! };
}
const lentOut = (state: ReturnType<typeof newState>) => state.rawFreight.trucks.filter(t => t.depot !== undefined);
const JOBS = new Set(['fetch', 'deliver', 'export']);
const fleetOf = (state: ReturnType<typeof newState>, factory: number) => state.rawFreight.trucks.filter(t => t.factory === factory && t.leg !== 'buy');
const toShops = (state: ReturnType<typeof newState>, factory: number) => fleetOf(state, factory).filter(t => t.leg === 'deliver');
const goodsAt = (state: ReturnType<typeof newState>, factory: number) => state.rawFreight.goods.find(g => g.factory === factory)?.materials.food ?? 0;
const shelfOf = (state: ReturnType<typeof newState>, factory: number) => state.rawFreight.shelved.find(s => s.factory === factory)?.materials.food ?? 0;
const localSales = (f: ChainBalance, factory: number) => { const g = f.groups[f.group.get(factory)!]; return g.sold-g.imported; };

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

test('a workshop never has more trucks out than its fleet across pickups and deliveries, and a truck takes no new trip before it is home', () => {
 const { city, state, factory } = street();
 const seen = new Map<number, string>(), legs = new Set<string>();
 for (let day = 0; day < 30; day++) {
  const fleet = fleetSize(factory);
  step(city, state);
  const out = fleetOf(state, factory.id);
  assert.ok(out.length <= fleet, `${out.length} out of ${fleet}`);
  for (const t of out) {
   const before = seen.get(t.id);
   if (before) assert.ok(before === t.leg || before === 'fetch' && t.leg === 'haul' || before === 'deliver' && t.leg === 'back', `${before} then ${t.leg}`);
   seen.set(t.id, t.leg);
   legs.add(t.leg);
  }
 }
 assert.ok(legs.has('fetch') && legs.has('deliver'), [...legs].join());
});

test('a one-truck workshop waits for its truck to come home before the next delivery', () => {
 const { city, state, factory } = street(50, { w: 1, d: 1, floors: 1 });
 assert.equal(fleetSize(factory), 1);
 const trips: number[] = [];
 let away = 0;
 for (let day = 0; day < 40; day++) {
  step(city, state);
  const out = fleetOf(state, factory.id);
  assert.ok(out.length <= 1);
  if (out[0] && out[0].id !== trips.at(-1)) trips.push(out[0].id);
  if (out[0]?.leg === 'deliver' || out[0]?.leg === 'back') away++;
 }
 assert.ok(trips.length > 2 && away > trips.length, `${trips.length} trips, ${away} days away`);
});

test('shops sell from their shelves between deliveries and keep what they do not sell', () => {
 const { city, state, factory } = street(50);
 let between = 0;
 for (let day = 0; day < 40; day++) {
  const before = shelfOf(state, factory.id), driving = toShops(state, factory.id), f = step(city, state).analysis.food;
  const arrived = driving.filter(t => !toShops(state, factory.id).some(now => now.id === t.id)).reduce((sum, t) => sum+(t.cargo.food ?? 0), 0);
  const sold = localSales(f, factory.id);
  assert.ok(Math.abs(shelfOf(state, factory.id)-(before+arrived-sold)) < 1e-6, 'the shelves gain what the trucks bring and keep what the shops did not sell');
  if (!arrived && sold > 0) between++;
 }
 assert.ok(between > 0, 'on a day no truck arrives the shops still sell local goods');
});

test('goods go onto the shelves the day the delivery truck reaches the shop, not the day it leaves', () => {
 const { city, state, factory } = street(50);
 let truck: RawTruck | undefined;
 for (let day = 0; day < 30 && !truck; day++) {
  step(city, state);
  truck = toShops(state, factory.id)[0];
 }
 assert.ok(truck, 'a delivery leaves');
 assert.equal(shelfOf(state, factory.id), 0, 'the load is not on the shelves the day it leaves');
 for (let day = 1; ; day++) {
  const food = step(city, state).analysis.food;
  if (toShops(state, factory.id).some(t => t.id === truck.id)) {
   assert.equal(localSales(food, factory.id), 0, 'the shops sell none of it while it is on the road');
   assert.equal(shelfOf(state, factory.id), 0);
  } else {
   assert.ok(localSales(food, factory.id) > 0, 'the shops sell it the day it arrives');
   break;
  }
  assert.ok(day < 10);
 }
});

test('a farther shop gets its goods later than a near one', () => {
 const wait = (shopX: number) => {
  const { city, state, factory } = street(shopX);
  let left: number | undefined;
  for (let day = 0; day < 30; day++) {
   const food = step(city, state).analysis.food;
   if (left !== undefined && localSales(food, factory.id) > 0) return day-left;
   if (left === undefined && localSales(food, factory.id) > 0) return 0;
   if (left === undefined && toShops(state, factory.id).length) left = day;
  }
  return Infinity;
 };
 const near = wait(15), far = wait(55);
 assert.ok(near > 0 && far > near, `near ${near} far ${far}`);
});

test('exports count the day the truck reaches the city gate', () => {
 const { city, state, row, factory } = outpost();
 const exported = (a: Analysis) => a.food.stats.exported+a.daily.stats.exported+a.appl.stats.exported;
 const toGate = () => fleetOf(state, factory.id).filter(t => t.leg !== 'back' && t.path.at(-1) === row);
 let truck: RawTruck | undefined;
 for (let day = 0; day < 60 && !truck; day++) {
  assert.equal(exported(step(city, state, true, undefined, () => 0).analysis), 0, 'nothing is sold out of town before a truck gets there');
  truck = toGate()[0];
 }
 assert.ok(truck, 'a full load leaves for the gate');
 for (let day = 1; ; day++) {
  const a = step(city, state, true, undefined, () => 0).analysis;
  if (toGate().some(t => t.id === truck.id)) assert.equal(exported(a), 0, 'the load is not sold while it is on the road');
  else {
   assert.ok(Math.abs(exported(a)-cargoTotal(truck.cargo)) < 1e-6, 'the load is sold the day it reaches the gate');
   assert.ok(day <= Math.ceil((truck.path.length-1)/FLEET.tilesPerDay), `${day} days: the fleet's truck keeps the fleet's pace`);
   break;
  }
 }
});

test('a preview shows what the next day brings to the shelves and the gate, and changes nothing', () => {
 const { city, state } = street(50);
 for (let day = 0; day < 30; day++) {
  const before = structuredClone(state.rawFreight), preview = analyze(city, state).food.stats;
  assert.deepEqual(state.rawFreight, before);
  const next = step(city, state).analysis.food.stats;
  assert.deepEqual([preview.local, preview.sold, preview.exported], [next.local, next.sold, next.exported], `day ${day}`);
 }
});

test('a delivery truck cut off from its shop brings its goods back to the workshop', () => {
 const { city, state, row, factory } = street(50);
 let truck: RawTruck | undefined;
 for (let day = 0; day < 30 && !truck; day++) {
  step(city, state);
  truck = toShops(state, factory.id).find(t => t.position > 0);
 }
 assert.ok(truck, 'a delivery is on the road');
 const at = truck.path[Math.floor(truck.position)]%city.size, stored = goodsAt(state, factory.id), shelved = shelfOf(state, factory.id);
 const onRoad = toShops(state, factory.id);
 city.roads[row+at+2] = 0;
 const food = step(city, state).analysis.food, loaded = food.shipped.get(factory.id);
 assert.ok(!state.rawFreight.trucks.some(t => onRoad.some(o => o.id === t.id)), 'every trip to the shop is dropped');
 const expected = stored+onRoad.reduce((sum, t) => sum+(t.cargo.food ?? 0), 0)+(food.made.get(factory.id) ?? 0)-(loaded?.shops ?? 0)-(loaded?.gate ?? 0);
 assert.ok(Math.abs(goodsAt(state, factory.id)-expected) < 1e-6, `${goodsAt(state, factory.id)} in store, expected ${expected}`);
 assert.equal(shelfOf(state, factory.id), shelved, 'none of it reaches the shelves');
});

test('goods with nowhere to go wait in the workshop, and a full store stops it for the day', () => {
 const { city, state, near } = corridor();
 let before = 0, stopped = false;
 for (let day = 0; day < 30 && !stopped; day++) {
  const cap = fleetSize(near)*FLEET.storeLoads*FLEET.load;
  const made = step(city, state).analysis.food.made.get(near.id) ?? 0, stored = goodsAt(state, near.id);
  assert.ok(Math.abs(stored-before-made) < 1e-6, 'nothing leaves');
  if (stored >= cap-1e-6 && made === 0) stopped = (state.rawFreight.stock.find(s => s.factory === near.id)?.materials.food ?? 0) > 0;
  before = stored;
 }
 assert.ok(stopped, 'the store fills and the workshop stops with raw material on hand');
});

test('a jam makes a delivery round trip longer', () => {
 const trip = (jam: number) => {
  const { city, state, row, factory } = street(50);
  for (let day = 0; day < 30; day++) {
   if (jam > 1) state.rawFreight.slow = Array.from({ length: 63 }, (_, x) => [row+x, jam] as [number, number]);
   step(city, state);
   const truck = fleetOf(state, factory.id).find(t => t.leg === 'deliver');
   if (!truck) continue;
   for (let days = 1; ; days++) {
    if (jam > 1) state.rawFreight.slow = Array.from({ length: 63 }, (_, x) => [row+x, jam] as [number, number]);
    step(city, state);
    if (!state.rawFreight.trucks.some(t => t.id === truck.id)) return days;
   }
  }
  return Infinity;
 };
 const clear = trip(1), jammed = trip(3);
 assert.ok(clear < Infinity && jammed > clear, `${clear} ${jammed}`);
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
  undefined, undefined, undefined, undefined, undefined, { idle: new Map([[far.id, idle]]), load: FLEET.load, days: new Map(), toShops: new Map(), goods: new Map(), store: new Map(), shelved: new Map(), coming: new Map(), exported: new Map(), shelfDays: FLEET.shelfDays }).food;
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
 const run = () => {
  const { city, state } = street(), made = [];
  for (let day = 0; day < 12; day++) made.push(step(city, state).analysis.food.made);
  return { made, freight: state.rawFreight };
 };
 const first = run();
 assert.ok(first.freight.trucks.some(t => t.leg === 'deliver' || t.leg === 'back'));
 assert.deepEqual(run(), first);
});

test('a freight depot lends trucks to a workshop short of them, which then fetches and ships more', () => {
 const run = (depot?: { x: number }) => {
  const { city, state, workshops: [workshop] } = farFromFarms([44], depot);
  let moved = 0, jobs = 0;
  for (let day = 0; day < 40; day++) {
   const a = step(city, state).analysis;
   for (const { id } of CHAINS) {
    const shipped = a[id].shipped.get(workshop.id);
    moved += (a[id].pickup.get(workshop.id) ?? 0)+(shipped ? shipped.shops+shipped.gate : 0);
   }
   jobs += lentOut(state).filter(t => t.factory === workshop.id && JOBS.has(t.leg)).length;
  }
  return { moved, jobs };
 };
 const alone = run(), helped = run({ x: 50 });
 assert.equal(alone.jobs, 0);
 assert.ok(helped.jobs > 0, 'the lent trucks take the workshop\'s jobs');
 assert.ok(helped.moved > alone.moved, `raw material fetched and goods shipped: ${alone.moved} alone, ${helped.moved} with the depot`);
});

test('a depot never has more trucks out than its fleet, and a lent truck does one job and goes back before it is lent again', () => {
 const { city, state, depot } = farFromFarms([38, 41, 44, 56, 59], { x: 50 });
 const NEXT: Record<string, string[]> = {
  lend: ['lend', 'fetch', 'deliver', 'export', 'back'], fetch: ['fetch', 'haul', 'back'], haul: ['haul', 'back'],
  deliver: ['deliver', 'back'], export: ['export', 'back'], back: ['back'],
 };
 const seen = new Map<number, RawTruck>(), gone = new Set<number>();
 let most = 0, home: number | undefined;
 for (let day = 0; day < 60; day++) {
  step(city, state);
  const out = lentOut(state);
  assert.ok(out.every(t => t.depot === depot!.id));
  assert.ok(out.length <= FLEET.depotTrucks, `${out.length} of the depot's ${FLEET.depotTrucks} trucks out`);
  most = Math.max(most, out.length);
  for (const t of out) {
   assert.ok(!gone.has(t.id), 'a truck that came home does not come back as the same trip');
   const before = seen.get(t.id);
   if (before) assert.ok(NEXT[before.leg].includes(t.leg), `${before.leg} then ${t.leg}`);
   else assert.equal(t.leg, 'lend', 'a depot truck first drives to the workshop it is lent to');
   if (t.leg === 'lend') assert.equal(t.path[0], home ??= t.path[0], 'every loan leaves from the depot');
   if (t.leg === 'back') assert.equal(t.path.at(-1), home, 'every lent truck goes back to the depot');
   seen.set(t.id, t);
  }
  for (const id of seen.keys()) if (!out.some(t => t.id === id)) gone.add(id);
 }
 assert.equal(most, FLEET.depotTrucks, 'the depot lends its whole fleet');
});

test('a depot on another road network lends nothing', () => {
 const lent = (depot: { x: number; apart?: boolean }) => {
  const { city, state } = farFromFarms([44], depot);
  let n = 0;
  for (let day = 0; day < 30; day++) { step(city, state); n += lentOut(state).length; }
  return n;
 };
 assert.ok(lent({ x: 50 }) > 0, 'a depot on the workshop\'s street lends it trucks');
 assert.equal(lent({ x: 50, apart: true }), 0);
});

test('the same seed gives the same depot loans', () => {
 const run = () => {
  const { city, state } = farFromFarms([41, 44], { x: 50 }), made = [];
  for (let day = 0; day < 20; day++) made.push(step(city, state).analysis.food.made);
  return { made, freight: state.rawFreight };
 };
 const first = run();
 assert.ok(first.freight.trucks.some(t => t.depot !== undefined));
 assert.deepEqual(run(), first);
});

test('the worker snapshot and save restore a lent truck on the road; an older save starts with every depot truck at the depot', () => {
 const { city, state } = farFromFarms([44], { x: 50 });
 let snapshot: Snapshot | undefined;
 const host = new SimHost(s => { snapshot = structuredClone(s); });
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim: state });
 const working = () => host.sim.rawFreight.trucks.find(t => t.depot !== undefined && JOBS.has(t.leg) && t.position > 0);
 for (let day = 0; day < 30 && !working(); day++) host.advance();
 const truck = working()!;
 assert.ok(truck, 'a lent truck is on a job');
 assert.deepEqual(snapshot!.sim.rawFreight.trucks.find(t => t.id === truck.id), truck);
 const game = { city: host.city.serialize(), sim: host.sim, savedAt: 1 }, stored = structuredClone(toStored(game));
 const saved = decodeSaveFile(encodeSaveFile(game));
 assert.deepEqual(saved.sim.rawFreight, host.sim.rawFreight);
 assert.deepEqual(readSave(structuredClone(stored)).sim.rawFreight, host.sim.rawFreight);
 const loaded = new SimHost(() => {});
 loaded.handle({ type: 'load', seq: 1, city: saved.city, sim: saved.sim });
 for (let day = 0; day < 6; day++) {
  const [a, b] = [loaded.advance().analysis.food, host.advance().analysis.food];
  assert.deepEqual([a.made, a.stats], [b.made, b.stats]);
 }
 assert.deepEqual(loaded.sim.rawFreight, host.sim.rawFreight);

 const unlent = structuredClone(stored), loan = unlent.sim.rawFreight.trucks.find(t => t.depot !== undefined)!;
 delete loan.depot;
 assert.throws(() => readSave({ ...unlent, sim: { ...unlent.sim, rawFreight: { ...unlent.sim.rawFreight, trucks: [{ ...loan, leg: 'lend', cargo: {} }] } } }), /rawFreight/);
 const outside = structuredClone(stored), buy = outside.sim.rawFreight.trucks.find(t => t.depot !== undefined)!;
 Object.assign(buy, { leg: 'buy', cargo: { food: 10 } });
 assert.throws(() => readSave(outside), /rawFreight/, 'a truck from outside is never lent');
 const own = stored.sim.rawFreight.trucks.filter(t => t.depot === undefined);
 const v68 = readSave({ ...stored, version: 68, sim: { ...stored.sim, rawFreight: { ...stored.sim.rawFreight, trucks: own } } }).sim.rawFreight;
 assert.deepEqual(v68.trucks, own, 'a version 68 save keeps its fleets on the road and has no depot truck out');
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
 const { city, state, factory } = street(50);
 let snapshot: Snapshot | undefined;
 const host = new SimHost(s => { snapshot = structuredClone(s); });
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim: state });
 const delivering = () => host.sim.rawFreight.trucks.find(t => t.factory === factory.id && t.leg === 'deliver' && t.position > 0);
 for (let day = 0; day < 20 && !(delivering() && goodsAt(host.sim, factory.id) > 0); day++) host.advance();
 const truck = delivering()!;
 assert.ok(truck && goodsAt(host.sim, factory.id) > 0, 'a delivery is on the road and goods wait at the workshop');
 assert.deepEqual(snapshot!.sim.rawFreight.trucks.find(t => t.id === truck.id), truck);
 const game = { city: host.city.serialize(), sim: host.sim, savedAt: 1 }, stored = structuredClone(toStored(game));
 const saved = decodeSaveFile(encodeSaveFile(game));
 assert.deepEqual(saved.sim.rawFreight, host.sim.rawFreight);
 const centered = loadCity(saved, 128), moved = centered.rawFreight.trucks.find(t => t.id === truck.id)!;
 assert.equal(moved.path[0], (Math.floor(truck.path[0]/64)+32)*128+truck.path[0]%64+32);
 assert.equal(moved.position, truck.position);
 const loaded = new SimHost(() => {});
 loaded.handle({ type: 'load', seq: 1, city: saved.city, sim: saved.sim });
 for (let day = 0; day < 6; day++) {
  const [a, b] = [loaded.advance().analysis.food, host.advance().analysis.food];
  assert.deepEqual([a.made, a.stats], [b.made, b.stats]);
 }
 assert.deepEqual(loaded.sim.rawFreight, host.sim.rawFreight);

 const corrupt = structuredClone(stored);
 corrupt.sim.rawFreight.trucks[0].path[0] = -1;
 assert.throws(() => readSave(corrupt), /rawFreight/);
 const emptyDelivery = structuredClone(stored), delivery = emptyDelivery.sim.rawFreight.trucks.find(t => t.leg === 'deliver')!;
 delivery.cargo = {};
 assert.throws(() => readSave(emptyDelivery), /rawFreight/);
 assert.deepEqual(readSave({ ...stored, version: 60 }).sim.rawFreight, { nextId: 1, trucks: [], stock: [], goods: [], shelved: [], slow: [] });
 const before = structuredClone(stored), raw = before.sim.rawFreight.trucks.filter(t => t.leg === 'fetch' || t.leg === 'haul' || t.leg === 'buy');
 const onRoad = (id: number) => raw.filter(t => t.factory === id).reduce((sum, t) => sum+cargoTotal(t.cargo), 0);
 const stocked = (freight: typeof before.sim.rawFreight, id: number) => cargoTotal(freight.stock.find(s => s.factory === id)?.materials ?? {});
 assert.ok(onRoad(factory.id) > 0);
 const { goods: _, shelved: __, ...v67 } = before.sim.rawFreight;
 const parked = readSave({ ...before, version: 67, sim: { ...before.sim, rawFreight: { ...v67, trucks: raw } } }).sim.rawFreight;
 assert.deepEqual(parked.trucks, [], 'a version 67 save\'s trucks arrive the day it loads and its fleets start at home');
 assert.deepEqual([parked.goods, parked.shelved], [[], []]);
 assert.ok(Math.abs(stocked(parked, factory.id)-stocked(before.sim.rawFreight, factory.id)-onRoad(factory.id)) < 1e-9);
 const old = { ...before, version: 66, sim: { ...before.sim, rawFreight: { nextId: before.sim.rawFreight.nextId, stock: [],
  trucks: raw.map(({ leg: _, cargo, ...t }) => ({ ...t, commodity: 'food', amount: cargoTotal(cargo) })) } } };
 assert.deepEqual(readSave(old).sim.rawFreight.trucks, [], 'an older save\'s trucks arrive the day it loads');
});
