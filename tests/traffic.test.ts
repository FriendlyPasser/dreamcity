import test from 'node:test';
import assert from 'node:assert/strict';
import { City, TERRACE1, TERRACE2 } from '../src/core';
import { applyEdit } from '../src/edits';
import { findPath, computeTraffic, roadAccess, congestedCost, LANE_CAPACITY, BASE_COMMUTE, MINUTES_PER_TILE, towardJobs, restoreCommutePricing, type Traffic, type TrafficReprice } from '../src/traffic';
import { motorRoad } from '../src/roads';
import { analyze, newState, step } from '../src/sim';
import { busFlow, planTransit, Seats } from '../src/transit';
const road = (c: City, x0: number, y0: number, x1: number, y1: number) => { for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) c.roads[y*128+x] = 1; };
const uniform = () => new Float32Array(128*128).fill(1);
test('compact commute routes preserve grid tile ties and flow, including after a road edit', () => {
 const city = new City(128), y = 70;
 road(city, 50, y, 65, y);
 city.place('home', 57, y-2);
 city.place('factory', 54, y+1);
 city.place('factory', 60, y+1);
 const inactive = city.place('shop', 99, 99)!;
 const jobs = (b: { id: number }) => b.id === inactive.id ? 0 : 8;
 for (let edit = 0; edit < 2; edit++) {
  if (edit) city.roads[y*128+58] = 0;
  const compact = roadAccess(city, 3), grid = compact.slice();
  grid[99*128+99] = 99*128+99;
  const a = computeTraffic(city, compact, () => 3, 3, jobs);
  assert.deepEqual(a, computeTraffic(city, grid, () => 3, 3, jobs));
  assert.deepEqual(a.trips.map(t => [t.from, t.to]), [[y*128+57, y*128+(edit ? 54 : 60)]]);
 }
});

// Homes on the west end of a single street, workshops on the east end.
function corridor(floors = 4) {
 const c = new City(128);
 road(c, 10, 20, 70, 20);
 for (let x = 10; x < 30; x += 2) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors });
 for (let x = 60; x < 70; x += 2) c.place('factory', x, 21);
 c.place('utility', 32, 18);
 return c;
}
test('A* finds the shortest road path, detours around gaps, and fails across disconnected networks', () => {
 const c = new City(128);
 road(c, 0, 0, 10, 0); road(c, 0, 0, 0, 4); road(c, 0, 4, 10, 4); road(c, 10, 0, 10, 4);
 c.roads[5] = 0; // break the top street
 const p = findPath(c, uniform(), 2, 8)!;
 assert.ok(p, 'path exists via the loop');
 assert.equal(p[0], 2); assert.equal(p[p.length-1], 8);
 assert.equal(p.length, 2+4+10+4+2+1);
 for (const t of p) assert.equal(c.roads[t], 1);
 road(c, 30, 30, 35, 30);
 assert.equal(findPath(c, uniform(), 2, 30*128+33), null);
});
test('road routing preserves ties and promenade filtering across in-place road and terrain edits', () => {
 const city = new City(5), cost = new Float32Array(25).fill(1);
 for (const i of [0, 1, 2, 5, 6, 7, 23]) city.roads[i] = 1;
 city.roads[1] = 4;
 assert.deepEqual(findPath(city, cost, 0, 2), [0, 1, 2]);
 assert.deepEqual(findPath(city, cost, 0, 2, motorRoad), [0, 5, 6, 7, 2]);
 const tied = towardJobs(city, cost, [0]);
 assert.equal(tied.dist[6], 2);
 assert.equal(tied.next[6], 1);
 assert.equal(tied.walk[6], 1);
 assert.equal(towardJobs(city, cost, [2, 0], new Set([1])).src[1], 2);

 city.terrain[2] = TERRACE2; city.terrain[7] = TERRACE1;
 assert.deepEqual(findPath(city, cost, 0, 2), [0, 1, 6, 7, 2]);
 city.roads[7] = 0;
 assert.equal(findPath(city, cost, 0, 2), null);
 assert.equal(towardJobs(city, cost, [0]).dist[2], Infinity);

 city.roads[24] = 3;
 assert.deepEqual(findPath(city, cost, 23, 24), [23, 24]);
 assert.equal(towardJobs(city, cost, [23]).dist[24], 1);
 const offRoad = towardJobs(city, cost, [22], new Set([24]));
 assert.equal(offRoad.dist[24], 2);
 assert.equal(offRoad.src[24], 22);
 assert.equal(offRoad.next[23], 22);
});
test('many equal-cost sources keep the same ties when the routing heap grows', () => {
 const city = new City(20), cost = new Float32Array(400).fill(1);
 city.roads.fill(1);
 city.roads[21] = 0;
 const sources = Array.from(city.roads.keys()).filter(i => i !== 22 && i !== 23);
 const { dist, next, src, walk } = towardJobs(city, cost, sources, new Set([22, 23]));
 assert.deepEqual([22, 23].map(i => [dist[i], next[i], src[i], walk[i]]), [[1, 42, 42, 0], [1, 43, 43, 0]]);
});
test('congestion cost rises steeply past capacity', () => {
 assert.ok(congestedCost(0) === 1 && congestedCost(LANE_CAPACITY*.5) < 1.02);
 assert.ok(congestedCost(LANE_CAPACITY*2) > 3 && congestedCost(LANE_CAPACITY*10) === 5);
});
test('commuters load the road between homes and jobs, and only that road', () => {
 const c = corridor(), t = computeTraffic(c, roadAccess(c, 3), b => b.floors*16);
 assert.ok(t.commuters > 0); assert.equal(t.stranded, 0);
 assert.ok(t.flow[20*128+45] > 0, 'between homes and jobs');
 assert.equal(t.flow[20*128+5] ?? 0, 0);
 assert.ok(t.trips.reduce((s, x) => s+x.n, 0)===t.commuters);
 assert.ok(t.avgCommute > 6);
});
test('a crowded workplace fills its single job by distance, then by building id', () => {
 const city = new City(128);
 road(city, 10, 20, 100, 20);
 const first = city.place('home', 66, 18)!, second = city.place('home', 62, 18)!;
 for (let x = 10; x < 60; x += 2) city.place('home', x, 18);
 const work = city.place('factory', 64, 21)!;
 const t = computeTraffic(city, roadAccess(city, 3), () => 12, 1, () => 1);
 assert.equal(t.employment.filled.get(work.id), 1);
 assert.equal(t.employment.homes.get(first.id)?.commuting, 1);
 assert.equal(t.employment.homes.get(second.id)?.commuting, 0);
 assert.deepEqual(t.trips.map(({ from, to, n }) => ({ from, to, n })), [{ from: 20*128+66, to: 20*128+64, n: 1 }]);
});
test('a parallel road relieves a congested corridor', () => {
 const residents = () => 28, jammed = corridor();
 const before = computeTraffic(jammed, roadAccess(jammed, 3), residents);
 const relieved = corridor();
 road(relieved, 10, 24, 70, 24); road(relieved, 10, 20, 10, 24); road(relieved, 70, 20, 70, 24); road(relieved, 30, 20, 30, 24); road(relieved, 50, 20, 50, 24);
 const after = computeTraffic(relieved, roadAccess(relieved, 3), residents);
 const mid = 20*128+45; // the stretch the new street bypasses
 assert.ok(before.flow[mid]/LANE_CAPACITY > 1.5, 'corridor is jammed');
 assert.ok(after.flow[mid] < before.flow[mid]*.7, `${after.flow[mid]} vs ${before.flow[mid]}`);
 assert.ok(after.flow[24*128+45] > 0, 'traffic uses the new street');
 assert.ok(after.avgCommute < before.avgCommute);
});
function denseCorridor() {
 const city = new City(128), sim = newState(7);
 for (let y = 2; y < 86; y += 2) {
  road(city, 10, y+1, 109, y+1);
  for (let x = 10; x < 110; x++) city.place('cottage', x, y, 0, 0, { w: 1, d: 1, floors: 1 });
 }
 road(city, 10, 100, 70, 100);
 const home = city.place('home', 10, 98)!;
 return { city, sim, home };
}
test('dense commute allocation responds on the first day after a road is cut', () => {
 const { city, sim, home } = denseCorridor();
 const work = city.place('factory', 65, 101)!;
 const before = step(city, sim).analysis.traffic;
 assert.ok(before.employment.workers > 4200);
 assert.ok(before.employment.homes.get(home.id)!.commuting > 0);
 assert.ok(before.employment.filled.get(work.id)! > 0);
 const cut = 100*city.size+40;
 assert.ok(before.flow[cut] > 0);

 city.roads[cut] = 0;
 const after = step(city, sim).analysis.traffic;
 assert.equal(after.employment.homes.get(home.id)!.gap, 'noRoute');
 assert.equal(after.employment.filled.get(work.id), 0);
 assert.equal(after.flow[cut], 0);
});
test('dense commute reuse survives transfer and refreshes on the third day', () => {
 const { city, sim } = denseCorridor();
 const work = city.place('factory', 65, 101)!;
 const first = step(city, sim).analysis.traffic;
 const flow = structuredClone(first.flow, { transfer: [first.flow.buffer] });
 work.occ = .5;
 for (let i = 0; i < 2; i++) {
  const cached = step(city, sim).analysis.traffic;
  assert.deepEqual(cached.flow, flow);
  assert.equal(cached.employment.jobs, first.employment.jobs);
 }
 assert.ok(step(city, sim).analysis.traffic.employment.jobs < first.employment.jobs);
});
test('dense commute stops paying wages the day after a staffed workplace is abandoned', () => {
 const { city, sim, home } = denseCorridor();
 const work = city.place('factory', 65, 101)!;
 work.occ = .1;
 sim.rng = 1972;
 const before = step(city, sim);
 assert.ok(before.analysis.traffic.employment.filled.get(work.id)! > 0);
 assert.ok(before.analysis.econ.homes.get(home.id)!.wages > 0);
 assert.ok(before.removed.includes(work));
 const after = step(city, sim).analysis;
 assert.equal(after.econ.homes.get(home.id)!.wages, 0);
 assert.ok(!after.traffic.employment.filled.has(work.id));
});
test('dense commute stops paying wages when the only workplace loses all its jobs', () => {
 const { city, sim, home } = denseCorridor();
 const work = city.place('factory', 65, 101)!;
 assert.ok(step(city, sim).analysis.econ.homes.get(home.id)!.wages > 0);
 work.occ = 0;
 assert.equal(step(city, sim).analysis.econ.homes.get(home.id)!.wages, 0);
});
test('dense commute reflects freight as soon as a loan restores imports', () => {
 const { city, sim, home } = denseCorridor();
 road(city, 0, 100, 10, 100);
 city.place('shop', 65, 101, 0, 0, { w: 2, d: 2, floors: 1 })!;
 city.place('cottage', 64, 98)!;
 sim.money = -1;
 const tile = 100*city.size+40;
 const before = step(city, sim).analysis;
 assert.equal(before.freight.flow[tile], 0);
 assert.ok(applyEdit(city, sim, { t: 'borrow', tier: 'small' }).ok);
 const fresh = analyze(city, sim, false);
 const after = step(city, sim).analysis;
 assert.ok(after.freight.flow[tile] > 0);
 assert.ok(after.traffic.commute.get(home.id)! > before.traffic.commute.get(home.id)!);
 assert.notEqual(after.econ.homes.get(home.id)!.wages, before.econ.homes.get(home.id)!.wages);
 assert.deepEqual(after.traffic, fresh.traffic);
 assert.deepEqual(after.econ, fresh.econ);
});
test('dense commute keeps the assignment but reprices flow and wages after a freight surge', () => {
 const { city, sim, home } = denseCorridor();
 road(city, 0, 100, 10, 100);
 const factory = city.place('factory', 65, 101, 0, 0, { w: 3, d: 3, floors: 4 })!;
 factory.occ = .05;
 const tile = 100*city.size+16;
 const before = step(city, sim).analysis;
 const minutes = before.traffic.commute.get(home.id)!, trip = before.traffic.trips[0].minutes;
 factory.occ = 1;
 step(city, sim);
 const delivery = sim.rawFreight.trucks.at(-1)!;
 assert.equal(delivery.factory, factory.id);
 delivery.position = 16; // Begin the comparison with the larger load entering the shared commute corridor.
 const after = step(city, sim).analysis;
 assert.equal(after.traffic.employment.filled, before.traffic.employment.filled);
 assert.ok(after.freight.flow[tile] > before.freight.flow[tile]);
 assert.ok(after.traffic.flow[tile] > before.traffic.flow[tile]);
 assert.ok(after.traffic.cost[tile] > before.traffic.cost[tile]);
 assert.ok(after.traffic.commute.get(home.id)! > minutes);
 const oldPay = before.econ.homes.get(home.id)!, newPay = after.econ.homes.get(home.id)!;
 assert.ok(newPay.wages/newPay.attendance! < oldPay.wages/oldPay.attendance!, 'slower commutes lower pay at equal attendance');
 assert.equal(before.traffic.commute.get(home.id), minutes);
 assert.equal(before.traffic.trips[0].minutes, trip);
 assert.ok(after.traffic.trips[0].minutes! > trip!);
});
test('dense commute allocation includes a newly built workplace on the next step', () => {
 const { city, sim, home } = denseCorridor();
 assert.equal(step(city, sim).analysis.traffic.employment.homes.get(home.id)?.commuting, 0);
 const work = city.place('factory', 65, 101)!;
 const after = step(city, sim).analysis.traffic;
 assert.ok(after.employment.homes.get(home.id)!.commuting > 0);
 assert.ok(after.employment.filled.get(work.id)! > 0);
});
test('dense commute allocation drops a demolished workplace on the next step', () => {
 const { city, sim, home } = denseCorridor();
 const work = city.place('factory', 65, 101)!;
 const cut = 100*city.size+40;
 assert.ok(step(city, sim).analysis.traffic.flow[cut] > 0);
 city.remove(work.id);
 const after = step(city, sim).analysis.traffic;
 assert.equal(after.employment.homes.get(home.id)?.commuting, 0);
 assert.ok(!after.employment.filled.has(work.id));
 assert.equal(after.flow[cut], 0);
});
test('dense commute loads and travel times include jobs assigned after the congestion round budget', () => {
 const city = new City(128), y = 100;
 for (let row = 2; row < 86; row += 2) {
  road(city, 10, row+1, 109, row+1);
  for (let x = 10; x < 110; x++) city.place('cottage', x, row, 0, 0, { w: 1, d: 1, floors: 1 });
 }
 road(city, 10, y, 60, y);
 const home = city.place('home', 10, y-2)!;
 for (const x of [20, 24, 28, 32, 36, 60]) assert.ok(city.place('factory', x, y+1));
 const traffic = computeTraffic(city, roadAccess(city, 3), b => b.id === home.id ? 2_000 : 3, 3, b => b.x === 60 ? 600 : 10);
 const trip = traffic.trips.find(t => t.to === y*128+60)!;
 assert.equal(trip.n, 600);
 assert.equal(traffic.flow[y*128+50], trip.n);
 assert.equal(traffic.cost[y*128+50], Math.fround(congestedCost(trip.n)));
 assert.ok(trip.minutes! > 30, 'the last trip is slower than free flow');
 const minutes = traffic.trips.reduce((sum, t) => sum+t.n*t.minutes!, 0)/traffic.employment.homes.get(home.id)!.commuting;
 assert.ok(Math.abs(traffic.commute.get(home.id)!-minutes) < 1e-9);
});
function finalOnlyCorridor() {
 const { city, home } = denseCorridor(), y = 100, tile = (x: number) => y*city.size+x;
 road(city, 10, y, 100, y);
 for (let x = 11; x <= 34; x++) assert.ok(city.place('shop', x, y+1, 0, 0, { w: 1, d: 1, floors: 1 }));
 const work = city.place('factory', 100, y+1)!;
 return { city, home, work, y, tile };
}
test('both commute modes load and price a road reached only by the final allocation', () => {
 const { city, home, work, tile } = finalOnlyCorridor();
 const access = roadAccess(city, 3), base = new Float32Array(city.roads.length);
 const run = (dense: boolean, reuse?: { reprice?: TrafficReprice }) =>
  computeTraffic(city, access, b => b === home ? 400 : 4, 3, b => b === work ? 90 : 1, undefined, undefined, base, [], undefined, reuse, dense);
 const reuse: { reprice?: TrafficReprice } = {}, dense = run(true, reuse), exact = run(false);
 assert.deepEqual(dense, exact);
 const far = dense.trips.find(t => t.to === tile(100))!;
 assert.equal(dense.employment.filled.get(work.id), 90);
 assert.equal(far.n, 90);
 assert.equal(dense.flow[tile(95)], far.n);
 assert.equal(dense.cost[tile(95)], Math.fround(congestedCost(far.n)));
 assert.ok(far.minutes! > 5+(far.to-far.from)*.5, 'the final-only road is not priced at free flow');
 assert.equal(dense.flow[tile(25)], 10, 'already-modeled links retain their MSA loads');
 const freight = base.slice();
 freight[tile(95)] = 60;
 const repriced = reuse.reprice!(freight, dense);
 assert.equal(repriced.flow[tile(95)], far.n+60);
 assert.ok(repriced.trips.find(t => t.to === far.to)!.minutes! > far.minutes!);
});
test('final-only car loads add to bus and visitor flow rather than replacing it', () => {
 const { city, home, work, y, tile } = finalOnlyCorridor();
 const a = city.place('stop', 80, y-1)!, b = city.place('stop', 100, y-1)!;
 const plan = planTransit(city, [{ id: 1, name: '1', color: 0, stops: [a.id, b.id] }]);
 assert.ok(plan.lines[0].ok);
 const buses = new Float32Array(city.roads.length);
 busFlow(plan, buses);
 const approach = tile(95), visitors = [{ from: tile(80), to: tile(100), n: 17 }];
 assert.ok(buses[approach] > 0);
 for (const [transit, trips, background] of [[plan, [], buses[approach]], [undefined, visitors, 17]] as const) {
  const traffic = computeTraffic(city, roadAccess(city, 3), h => h === home ? 400 : 4, 3, b => b === work ? 90 : 1, undefined, transit, undefined, [...trips]);
  assert.equal(traffic.transit.residentRiders, 0);
  assert.equal(traffic.trips.find(t => t.to === tile(100))?.n, 90);
  assert.equal(traffic.flow[approach], background+90);
  assert.equal(traffic.cost[approach], Math.fround(congestedCost(background+90)));
 }
});
test('walking commutes use the corrected costs on links shared with final-only drivers', () => {
 const { city, home, work, y, tile } = finalOnlyCorridor();
 road(city, 101, y, 110, y);
 city.roads.fill(4, tile(105), tile(111));
 const walkWork = city.place('factory', 110, y+1)!;
 const traffic = computeTraffic(city, roadAccess(city, 3), h => h === home ? 400 : 4, 3, b => b === work || b === walkWork ? 90 : 1);
 const drive = traffic.trips.find(t => t.to === tile(100))!, walk = traffic.walks.find(t => t.to === tile(110))!;
 assert.equal(drive.n, 90);
 assert.equal(walk.n, 90);
 assert.equal(traffic.flow[tile(95)], drive.n, 'walkers do not add car load');
 assert.equal(traffic.flow[tile(102)], 0, 'the walking-only tail carries no cars');
 const walkMinutes = BASE_COMMUTE+MINUTES_PER_TILE*traffic.cost.subarray(walk.from+1, walk.to+1).reduce((sum, cost) => sum+cost, 0);
 const driverMinutes = traffic.trips.reduce((sum, t) => sum+t.n*t.minutes!, 0);
 const expected = (driverMinutes+walk.n*walkMinutes)/traffic.commuters;
 assert.ok(Math.abs(traffic.commute.get(home.id)!-expected) < 1e-9);
 assert.ok(Math.abs(traffic.avgCommute-expected) < 1e-9);
});
test('final-only congestion updates ride times, visitor choices and cached ride pricing', () => {
 for (const mode of ['bus', 'tram'] as const) {
  const { city, home, work, y, tile } = finalOnlyCorridor();
  const stop = mode === 'bus' ? 'stop' : 'tramstop';
  const a = city.place(stop, 10, y+1)!, b = city.place(stop, 100, y-1)!;
  const from = tile(10), to = tile(100), tracks = Array.from({ length: to-from+1 }, (_, i) => from+i);
  const plan = planTransit(city, [{ id: 1, name: '1', color: 0, stops: [a.id, b.id], vehicles: 4, mode: mode === 'tram' ? mode : undefined }], 1, [], tracks);
  assert.ok(plan.lines[0].ok);
  const visitors = mode === 'bus' ? [{ from, to, n: 30 }] : [], base = new Float32Array(city.roads.length), access = roadAccess(city, 3);
  const run = (reuse?: { reprice?: TrafficReprice }) =>
   computeTraffic(city, access, h => h === home ? 600 : 4, 3, b => b === work ? 250 : 1, undefined, plan, base, visitors, undefined, reuse);
  const reuse: { reprice?: TrafficReprice } = {}, traffic = run(reuse);
  assert.deepEqual(traffic, run());
  const verify = (result: Traffic) => {
   const h = result.employment.homes.get(home.id)!, seats = new Seats(plan, result.cost, city.roads);
   assert.ok(h.bus > 0);
   assert.ok(result.trips.find(t => t.to === to)!.n > 0);
   const inCars = result.trips.reduce((sum, t) => sum+t.n*t.minutes!, 0);
   const expected = (inCars+h.bus*seats.trip(from, to)!.minutes)/h.commuting;
   assert.ok(Math.abs(h.minutes-expected) < 1e-9, `${mode}: ${h.minutes} vs ${expected}`);
   assert.ok(Math.abs(result.avgCommute-expected) < 1e-9);
   return seats;
  };
  const seats = verify(traffic);
  if (visitors.length) {
   const residentRiders = traffic.transit.residentRiders, visitorRiders = traffic.transit.riders-residentRiders;
   seats.left[0] -= residentRiders;
   const distance = traffic.cost.subarray(from+1, to+1).reduce((sum, cost) => sum+cost, 0);
   const expected = seats.board(from, to, visitors[0].n, distance)!.n;
   assert.ok(visitorRiders > 15 && Math.abs(visitorRiders-expected) <= 1, `${visitorRiders} vs ${expected}`);
  }
  const snapshot = structuredClone(reuse.reprice!.snapshot());
  assert.deepEqual(snapshot.rideCost, traffic.cost);
  const restored = restoreCommutePricing(city, plan, traffic, snapshot)!;
  const freight = base.slice();
  freight[tile(25)] = 80;
  const repriced = reuse.reprice!(freight, traffic);
  assert.ok(repriced.avgCommute > traffic.avgCommute);
  verify(repriced);
  assert.deepEqual(restored(freight, traffic), repriced);
 }
});
test('a bypass relieves the final dense commute bottleneck', () => {
 const city = new City(128), y = 100;
 for (let row = 2; row < 86; row += 2) {
  road(city, 10, row+1, 109, row+1);
  for (let x = 10; x < 110; x++) city.place('cottage', x, row, 0, 0, { w: 1, d: 1, floors: 1 });
 }
 road(city, 10, y, 60, y);
 const home = city.place('home', 10, y-2)!;
 assert.ok(city.place('factory', 60, y+1));
 const commute = () => computeTraffic(city, roadAccess(city, 3), b => b.id === home.id ? 800 : 3, 3, () => 180);
 const before = commute();
 road(city, 12, y+4, 58, y+4); road(city, 12, y, 12, y+4); road(city, 58, y, 58, y+4);
 const after = commute();
 assert.equal(after.employment.employed, before.employment.employed);
 assert.ok(after.flow[(y+4)*128+40] > 0, 'the bypass retains commuter flow');
 assert.ok(after.flow[y*128+40] < before.flow[y*128+40], 'the original bottleneck carries fewer cars');
 assert.ok(after.avgCommute < before.avgCommute, `${after.avgCommute} vs ${before.avgCommute} minutes`);
});
test('dense flow counts a trip once when congestion moves its workplace past the round budget', () => {
 const city = new City(128), y = 100;
 for (let row = 2; row < 86; row += 2) {
  road(city, 10, row+1, 109, row+1);
  for (let x = 10; x < 110; x++) city.place('cottage', x, row, 0, 0, { w: 1, d: 1, floors: 1 });
 }
 road(city, 54, y, 79, y);
 const home = city.place('home', 64, y-2)!;
 for (const x of [54, 75, 76, 77, 78, 79]) assert.ok(city.place('factory', x, y+1, 0, 0, { w: 1, d: 1, floors: 1 }));
 const traffic = computeTraffic(city, roadAccess(city, 3), b => b.id === home.id ? 800 : 3, 3, b => b.x === 54 ? 240 : 10);
 assert.equal(traffic.employment.employed, 290);
 const west = traffic.trips.find(t => t.to === y*128+54)!;
 assert.equal(west.n, 240);
 assert.equal(traffic.flow[y*128+60], west.n);
 const assigned = traffic.trips.reduce((sum, t) => sum+t.n*(Math.abs(t.to-t.from)+1), 0);
 assert.equal(traffic.flow.reduce((sum, n) => sum+n, 0), assigned, 'every assigned car contributes once per tile on its path');
});
test('dense visitor traffic retains both parallel routes without adding extra cars', () => {
 const city = new City(128), y = 100;
 for (let row = 2; row < 86; row += 2) {
  road(city, 10, row+1, 109, row+1);
  for (let x = 10; x < 110; x++) city.place('cottage', x, row, 0, 0, { w: 1, d: 1, floors: 1 });
 }
 road(city, 10, y-2, 60, y-2); road(city, 10, y+2, 60, y+2);
 road(city, 10, y-2, 10, y+2); road(city, 60, y-2, 60, y+2);
 const trip = { from: y*128+10, to: y*128+60, n: 240 };
 const { flow, employment } = computeTraffic(city, roadAccess(city, 3), () => 3, 3, () => 0, undefined, undefined, undefined, [trip]);
 assert.equal(employment.employed, 0);
 const north = flow[(y-2)*128+40], south = flow[(y+2)*128+40];
 assert.ok(north > 0 && south > 0, `parallel flows: ${north}, ${south}`);
 assert.equal(north+south, trip.n);
 assert.equal(flow[trip.from], trip.n);
 assert.equal(flow[trip.to], trip.n);
});
test('long commutes lower residential happiness', () => {
 const near = corridor(1), far = corridor(1);
 road(far, 70, 20, 125, 20); for (const b of [...far.buildings.values()]) if (b.kind==='factory') far.remove(b.id);
 for (let x = 110; x < 124; x += 2) far.place('factory', x, 21);
 // Both need food to compare moods (#53): a street out of town to import it, and a shop among the workplaces to sell it.
 for (const [c, x] of [[near, 70], [far, 124]] as const) { road(c, 0, 20, 9, 20); assert.ok(c.place('shop', x, 21, 0, 0, { w: 2, d: 2, floors: 3 })); }
 // #103 step 4: the workshops' trucks (crops in, goods out) share the corridor. On a single 街道 they jam it for both cities
 // and both moods bottom out, so the corridor is an avenue here: the comparison stays about distance.
 for (const c of [near, far]) for (let i = 0; i < c.roads.length; i++) if (c.roads[i]) c.roads[i] = 3;
 const s = newState(), hn = analyze(near, s), hf = analyze(far, s);
 assert.ok(hf.traffic.avgCommute > hn.traffic.avgCommute+20, `${hf.traffic.avgCommute} vs ${hn.traffic.avgCommute}`);
 assert.ok(hf.happiness[18*128+12] < hn.happiness[18*128+12]);
});
