import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { applyEdit, beginUndo, finishUndo } from '../src/edits';
import { planGarbage } from '../src/garbage';
import { ROAD_NOISE_BASE } from '../src/roadenvironment';
import { motorRoad, pedestrianFrontage, ROAD_LEVELS } from '../src/roads';
import { analyze, newState, step } from '../src/sim';
import { readSave, toStored } from '../src/savefile';
import { computeTraffic, findPath, roadAccess, roadComponents } from '../src/traffic';
import { planTransit, stopSpot } from '../src/transit';
import { touristWant } from '../src/tourism';

const n = 32, at = (x: number, y = 16) => y*n+x;
function corridor() {
 const city = new City(n);
 for (let x = 0; x <= 22; x++) city.roads[at(x)] = 1;
 return city;
}

test('promenade edits charge the difference and undo; the fourth upkeep entry round-trips', () => {
 const city = corridor(), sim = newState();
 const a = { x: 2, y: 16 }, b = { x: 9, y: 16 };
 const edit = { t: 'road', a, b, level: 4 } as const, money = sim.money;
 const undo = beginUndo(city, sim, edit);
 assert.ok(undo);
 assert.ok(applyEdit(city, sim, edit).ok);
 assert.equal(sim.money, money-8*15);
 const rec = finishUndo(city, sim, undo)!;
 assert.ok(applyEdit(city, sim, { t: 'undo', rec }).ok);
 assert.equal(sim.money, money);
 assert.equal(city.roads[at(2)], 1);
 assert.ok(applyEdit(city, sim, edit).ok);
 for (let i = 0; i < 31; i++) step(city, sim);
 const stored = toStored({ city: city.serialize(), sim, savedAt: 1 });
 assert.equal(readSave(stored).sim.history.at(-1)?.detail?.roadByLevel[3], 5);
 const legacy = toStored({ city: corridor().serialize(), sim: newState(), savedAt: 1 });
 assert.equal(readSave({ ...legacy, version: 52 }).city.roads[at(2)], 1);
});

test('commutes may walk through a promenade; motor paths and buses may not, while trams may', () => {
 const city = corridor(), crossing = at(11);
 city.roads[crossing] = 4;
 assert.ok(city.place('home', 5, 14)); assert.ok(city.place('shop', 19, 15));
 const access = roadAccess(city, 3), traffic = computeTraffic(city, access, () => 24);
 assert.ok(traffic.commuters > 0);
 assert.equal(traffic.trips.length, 0);
 assert.equal(traffic.walks.reduce((total, trip) => total+trip.n, 0), traffic.commuters);
 assert.ok(traffic.flow.every(v => v === 0));
 assert.ok(findPath(city, traffic.cost, at(5), at(19))?.includes(crossing));
 assert.equal(findPath(city, traffic.cost, at(5), at(19), motorRoad), null);
 assert.equal(stopSpot(city, { x: 11, y: 15 }).ok, false);
 const bus = [city.place('stop', 4, 17)!.id, city.place('stop', 18, 17)!.id];
 const tram = [city.place('tramstop', 5, 17)!.id, city.place('tramstop', 19, 17)!.id];
 const tracks = Array.from({ length: 16 }, (_, i) => at(i+5));
 const plan = planTransit(city, [
  { id: 1, name: 'Bus', color: 1, stops: bus },
  { id: 2, name: 'Tram', color: 1, stops: tram, mode: 'tram' },
 ], 1, [], tracks);
 assert.equal(plan.lines[0].ok, false);
 assert.equal(plan.lines[1].ok, true);
 assert.ok(plan.lines[1].path.includes(crossing));
});

test('promenade retail benefits shops and mixed-use fronts; freight cannot cross it', () => {
 const city = corridor(), sim = newState();
 for (let x = 14; x <= 20; x++) city.roads[at(x,17)] = 1;
 assert.ok(city.place('home', 12, 14));
 const shop = city.place('shop', 15, 15)!, mixed = city.place('mixed', 19, 14)!;
 const former = analyze(city, sim);
 const before = touristWant(city, sim).want;
 city.roads[at(15)] = city.roads[at(19)] = 4;
 assert.ok(pedestrianFrontage(city, shop));
 assert.ok(pedestrianFrontage(city, mixed));
 assert.equal(touristWant(city, sim).want-before, 8);
 const now = analyze(city, sim);
 for (const b of [shop, mixed]) assert.ok(Math.abs(now.econ.firms.get(b.id)!.turnover/former.econ.firms.get(b.id)!.turnover-1.12) < 1e-6);
 assert.ok(Math.abs(former.noise[at(15)]-now.noise[at(15)]-(ROAD_LEVELS[1].noise*ROAD_NOISE_BASE-ROAD_LEVELS[4].noise)) < 1e-6);
 assert.ok(former.freight.trips.some(t => t.to === at(15)));
 assert.equal(now.freight.flow[at(15)], 0);
 assert.equal(now.freight.flow[at(19)], 0);
});

test('a promenade barrier cuts off freight trade but leaves the district accessible by foot', () => {
 const city = corridor(), sim = newState();
 const home = city.place('home', 16, 14)!, shop = city.place('shop', 19, 15)!;
 const connected = analyze(city, sim);
 assert.ok(connected.food.groups[connected.food.group.get(shop.id)!].imported > 0);
 city.roads[at(11)] = 4;
 const cut = analyze(city, sim);
 const group = cut.food.groups[cut.food.group.get(shop.id)!];
 assert.equal(group.outside, false);
 assert.equal(group.imported, 0);
 assert.ok(cut.entry[home.y*n+home.x] >= 0);
});

test('only motor roads deliver raw material, and disconnected promenade districts cannot share local goods', () => {
 const city = new City(n), sim = newState();
 city.roads.fill(4, at(2), at(24));
 const home = city.place('home', 18, 17)!, shop = city.place('shop', 21, 17)!;
 const factory = city.place('factory', 3, 17)!, farm = city.place('farm', 6, 17)!;
 city.place('home', 3, 14); city.place('home', 6, 14); city.place('home', 9, 14);
 const connected = analyze(city, sim).food;
 assert.equal(connected.share.get(home.id), 0, 'a walkable connection alone cannot deliver to the factory');
 assert.equal(connected.stats.imported, 0);
 city.roads[at(12)] = 0;
 const cut = analyze(city, sim).food;
 assert.equal(cut.group.get(home.id), cut.group.get(shop.id));
 assert.equal(cut.group.get(factory.id), cut.group.get(farm.id));
 assert.notEqual(cut.group.get(home.id), cut.group.get(factory.id));
 assert.equal(cut.share.get(home.id), 0);
 city.roads.fill(1, at(2), at(24));
 assert.equal(step(city, sim).analysis.food.share.get(home.id), 0);
 let recovered = false;
 for (let day = 0; day < 11 && !recovered; day++) {
  const a = step(city, sim).analysis;
  recovered = (a.food.share.get(home.id) ?? 0) > 0;
  if (recovered) assert.ok(a.fleetDayRoutes?.some(({ trip }) =>
   trip.cargo === 'goods' && trip.target === shop.id && trip.dropAt! >= sim.day-1 && trip.dropAt! < sim.day),
   'the reopened road only supplies the shop when its delivery arrives');
 }
 assert.ok(recovered, 'after reopening, the fleet delivers finished goods to the shop');
 assert.equal(cut.stats.imported, 0);
});

test('waste collection may enter a promenade for local pickup but cannot use it as a through road', () => {
 const city = corridor();
 city.place('garbage', 4, 14);
 for (let x = 7; x <= 12; x++) city.roads[at(x)] = 4;
 const nearby = city.place('shop', 8, 17)!, distant = city.place('shop', 14, 17)!;
 nearby.trash = distant.trash = 20;
 const cov = new Float32Array(n*n).fill(1);
 const result = planGarbage(city, 1, false, roadAccess(city, 3), roadAccess(city, 3, motorRoad), roadComponents(city, motorRoad), cov, 0, () => cov);
 assert.equal(result.removed.get(nearby.id), 20);
 assert.equal(result.removed.get(distant.id), undefined);
 assert.ok(result.trips[0].path.includes(at(8)));
});
