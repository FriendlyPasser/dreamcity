import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, createDemo, lPath, roadShape, isService, TERRACE1, TERRACE2 } from '../src/core';
import { newState, upgradeState, step, computeDemand, roadDistance, serviceCoverage, analyze, lotBlock, utilitySupply, UTILITY_CAPACITY, START_MONEY } from '../src/sim';
// Empty map with residential and industrial strips flanking the avenue (rows 63–64).
function zonedCity() {
 const c = createEmpty(128);
 for (let x = 40; x < 100; x++) { for (const y of [60, 61, 62]) c.zones[y*128+x] = 1; for (const y of [65, 66, 67]) c.zones[y*128+x] = x < 70 ? 3 : 2; }
 c.place('utility', 34, 61);
 return c;
}
test('L-shaped road path runs along x then y and handles single tiles', () => {
 assert.deepEqual(lPath({x:2,y:2},{x:4,y:0}), [{x:2,y:2},{x:3,y:2},{x:4,y:2},{x:4,y:1},{x:4,y:0}]);
 assert.deepEqual(lPath({x:5,y:5},{x:5,y:5}), [{x:5,y:5}]);
});
test('road shape tells lanes, crossings and straight segments apart', () => {
 const c = new City(128);
 for (let x = 0; x < 10; x++) for (const y of [4, 5]) c.roads[y*128+x] = 1; // two-lane avenue
 for (let y = 0; y < 10; y++) c.roads[y*128+7] = 1; // single-lane cross street
 assert.deepEqual(roadShape(c, 2, 4), { alongX: true, alongY: false, cross: false });
 assert.equal(roadShape(c, 7, 4).cross, true);
 assert.equal(roadShape(c, 7, 5).cross, true);
 assert.deepEqual(roadShape(c, 7, 1), { alongX: false, alongY: true, cross: false });
});
test('road distance is capped grid distance from any road tile', () => {
 const d = roadDistance(createEmpty(128));
 assert.equal(d[63*128+50], 0); assert.equal(d[61*128+50], 2); assert.equal(d[50*128+50], 4);
});
test('zoned land near roads grows into a city deterministically', () => {
 const run = () => { const c = zonedCity(), s = newState(3); for (let i = 0; i < 360; i++) step(c, s); return { c, s }; };
 const a = run(), b = run();
 assert.ok(a.c.buildings.size > 20, `grew ${a.c.buildings.size}`);
 assert.ok(a.s.pop > 0 && a.s.jobs > 0);
 assert.deepEqual([...a.c.buildings.values()], [...b.c.buildings.values()]);
 assert.equal(a.s.money, b.s.money); assert.notEqual(a.s.money, START_MONEY);
 for (const v of a.c.buildings.values()) if (!isService(v.kind)) for (let y = v.y; y < v.y+v.d; y++) for (let x = v.x; x < v.x+v.w; x++) { assert.equal(a.c.roads[y*128+x], 0); assert.ok(a.c.zones[y*128+x] > 0); }
});
test('nothing grows outside zones or beyond road reach', () => {
 const c = createEmpty(128), s = newState(1);
 for (let x = 40; x < 60; x++) c.zones[40*128+x] = 1; // 23 tiles from the avenue
 for (let i = 0; i < 120; i++) step(c, s);
 assert.equal(c.buildings.size, 0);
});
test('demand follows the balance of residents, shops and jobs', () => {
 const homesOnly = computeDemand({ pop: 400, cJobs: 0, iJobs: 0 });
 assert.ok(homesOnly.r < 0 && homesOnly.c > 0 && homesOnly.i > 0);
 const jobsOnly = computeDemand({ pop: 0, cJobs: 100, iJobs: 300 });
 assert.ok(jobsOnly.r > .5 && jobsOnly.c < 0 && jobsOnly.i < 0);
});
test('city data round-trips through serialize / from', () => {
 const a = createDemo(), b = City.from(structuredClone(a.serialize()));
 assert.deepEqual(b.serialize(), a.serialize());
 assert.deepEqual([...b.cells], [...a.cells]);
 assert.ok(b.place('tree', 0, 0)!.id > Math.max(...a.buildings.keys()));
});
test('nothing grows without a utility plant', () => {
 const c = createEmpty(128), s = newState(1);
 for (let x = 40; x < 60; x++) c.zones[62*128+x] = 1;
 for (let i = 0; i < 120; i++) step(c, s);
 assert.equal(c.buildings.size, 0);
});
test('utilities reach every street-front lot; shortage scales supply and stops growth', () => {
 const c = zonedCity(), a = analyze(c);
 assert.equal(a.coverage.utility[61*128+90], 1, 'far from the plant but on the street');
 assert.equal(a.coverage.utility[50*128+90], 0, 'too far from any road');
 assert.deepEqual(a.utility, { demand: 0, capacity: UTILITY_CAPACITY / 2 });
 // Fill the strip with towers until demand exceeds one plant.
 for (let x = 40; x < 100; x += 2) c.place('tower', x, 61, 0, 0, { w: 2, d: 2, floors: 5 });
 const u = utilitySupply(c), b = analyze(c);
 assert.ok(u.demand > u.capacity, `demand ${u.demand} capacity ${u.capacity}`);
 const share = b.coverage.utility[61*128+90];
 assert.ok(share > 0 && share < 1 && Math.abs(share-u.capacity/u.demand) < 1e-6);
 const s = newState(1); s.demand = { r: 1, c: 1, i: 1 };
 assert.equal(step(c, s).grown.length, 0, 'nothing new moves in while short');
});
test('utilities and growth capacity are local to each connected road network', () => {
 const c = new City(32), s = newState(), at = (x: number, y: number) => y*c.size+x;
 for (const y of [5, 20]) c.roads.fill(1, at(0, y), at(18, y));
 c.place('solar', 5, 4);
 const home = c.place('home', 5, 19, 0, 0, { w: 1, d: 1, floors: 1 })!;
 c.zones[at(10, 19)] = c.zones[at(10, 4)] = 1;
 s.demand.r = 1;
 let a = analyze(c, s);
 assert.equal(a.coverage.utility[at(home.x, home.y)], 0);
 assert.equal(lotBlock(c, a, s, at(10, 19)), 'utility');
 assert.equal(lotBlock(c, a, s, at(10, 4)), null);

 c.place('utility', 2, 21);
 for (const x of [11, 15]) for (const y of [17, 21]) c.place('highrise', x, y, 0, 0, { w: 3, d: 3, floors: 12 });
 a = analyze(c, s);
 assert.ok(a.coverage.utility[at(home.x, home.y)] > 0 && a.coverage.utility[at(home.x, home.y)] < 1);
 assert.equal(lotBlock(c, a, s, at(10, 19)), 'plantFull');
 assert.equal(lotBlock(c, a, s, at(10, 4)), null);

 for (let y = 6; y < 20; y++) c.roads[at(0, y)] = 1;
 a = analyze(c, s);
 assert.equal(a.coverage.utility[at(home.x, home.y)], a.coverage.utility[at(10, 4)]);
});
test('service coverage cannot cross an impassable terrace but follows a ramp', () => {
 const c = new City(16), at = (x: number, y: number) => y*c.size+x;
 c.place('police', 3, 4);
 for (let y = 0; y < c.size; y++) c.terrain.fill(TERRACE2, at(6, y), at(0, y+1));
 for (let x = 3; x < 10; x++) c.roads[at(x, 6)] = 1;
 const coverage = () => serviceCoverage(c, 'police', 16);
 assert.equal(coverage()[at(4, 6)], 1);
 assert.equal(coverage()[at(6, 6)], 0);
 assert.equal(coverage()[at(6, 7)], 0);
 c.terrain[at(5, 6)] = TERRACE1;
 assert.ok(coverage()[at(6, 6)] > 0);
 assert.ok(coverage()[at(6, 7)] > 0);
});
test('service coverage follows the road network, not straight-line distance', () => {
 const c = new City(128);
 for (let x = 10; x < 60; x++) { c.roads[20*128+x] = 1; c.roads[26*128+x] = 1; } // two unconnected parallel streets
 c.place('police', 20, 18); // fronts the y=20 street
 const cov = serviceCoverage(c, 'police', 16);
 assert.ok(cov[20*128+30] > 0, 'on the same street within radius');
 assert.equal(cov[20*128+50], 0, 'same street beyond radius');
 assert.equal(cov[26*128+21], 0, 'six tiles away but on a disconnected street');
 assert.ok(cov[21*128+25] > 0 && cov[21*128+25] < cov[20*128+25], 'one step off the road, slightly weaker');
});
test('services raise happiness and population; industry pollutes', () => {
 const run = (withServices: boolean) => {
  const c = zonedCity(), s = newState(3);
  if (withServices) ['police','fire','school','clinic','park'].forEach((k, i) => c.place(k as never, 62+i*2, 61));
  for (let i = 0; i < 360; i++) step(c, s);
  return s;
 };
 const bare = run(false), served = run(true);
 assert.ok(served.happiness > bare.happiness+.05, `${served.happiness} vs ${bare.happiness}`);
 assert.ok(served.pop > bare.pop, `${served.pop} vs ${bare.pop}`);
 const a = analyze((() => { const c = zonedCity(); c.place('factory', 50, 66); return c; })());
 assert.ok(a.pollution[64*128+51] > a.pollution[64*128+90]);
 assert.ok(a.landValue[64*128+51] < a.landValue[64*128+90]);
});
test('raising residential tax lowers residential demand and happiness', () => {
 const base = computeDemand({ pop: 300, cJobs: 80, iJobs: 120 });
 const taxed = computeDemand({ pop: 300, cJobs: 80, iJobs: 120 }, { r: 18, c: 9, i: 9 });
 assert.ok(taxed.r < base.r-.2);
 const c = zonedCity();
 const lo = analyze(c, { budget: 1, taxes: { r: 5, c: 9, i: 9 } }), hi = analyze(c, { budget: 1, taxes: { r: 18, c: 9, i: 9 } });
 assert.ok(hi.happiness[61*128+40] < lo.happiness[61*128+40]);
});
test('environment stamps match a fresh analysis after building and road edits', () => {
 const c = new City(32), s = newState(3), tile = 15*c.size+4;
 c.roads.fill(1, 15*c.size, 16*c.size);
 const compare = () => {
  const cached = analyze(c, s), fresh = analyze(c, s, false);
  assert.deepEqual(cached.noise, fresh.noise);
  assert.deepEqual(cached.pollution, fresh.pollution);
  assert.deepEqual(cached.landValue, fresh.landValue);
  return cached;
 };
 const before = compare();
 const factory = c.place('factory', 2, 12)!;
 const built = compare();
 assert.notDeepEqual(built.pollution, before.pollution);
 assert.notDeepEqual(built.noise, before.noise);
 c.roads[tile] = 3;
 const widened = compare();
 assert.notDeepEqual(widened.noise, built.noise);
 c.remove(factory.id);
 assert.notDeepEqual(compare().pollution, widened.pollution);
});
test('old saves gain M2 defaults', () => {
 const s = upgradeState({ day: 40, money: 123 });
 assert.equal(s.day, 40); assert.equal(s.money, 123); assert.equal(s.taxes.r, 9); assert.equal(s.budget, 1);
});
test('a home abandoned on polluted land turns into trees', () => {
 const c = createEmpty(128), s = newState(5);
 c.place('utility', 34, 61);
 // A lone home ringed by workshops: pollution sinks its mood until it empties out.
 const home = c.place('home', 50, 61, 0, 0, { w: 2, d: 1, floors: 1 })!;
 for (const [x, y] of [[46, 60], [53, 60], [46, 58], [50, 58], [53, 58]]) c.place('factory', x, y, 0, 0, { w: 2, d: 2, floors: 1 });
 for (let x = 50; x < 52; x++) c.zones[61*128+x] = 1;
 home.occ = .1;
 for (let i = 0; i < 1000 && c.buildings.has(home.id); i++) step(c, s);
 assert.ok(!c.buildings.has(home.id), 'home was abandoned');
 for (let x = 50; x < 52; x++) assert.equal(c.at(x, 61)?.kind, 'tree');
});
test('a shop abandoned on polluted land turns into trees', () => {
 const c = createEmpty(128), s = newState(5);
 c.place('utility', 34, 61);
 const shop = c.place('shop', 50, 61, 0, 0, { w: 2, d: 1, floors: 1 })!;
 for (const [x, y] of [[46, 60], [53, 60], [46, 58], [50, 58], [53, 58]]) c.place('factory', x, y, 0, 0, { w: 2, d: 2, floors: 1 });
 for (let x = 50; x < 52; x++) c.zones[61*128+x] = 2;
 shop.occ = .1; s.taxes.c = 20;
 for (let i = 0; i < 1000 && c.buildings.has(shop.id); i++) step(c, s);
 assert.ok(!c.buildings.has(shop.id), 'shop was abandoned');
 for (let x = 50; x < 52; x++) assert.equal(c.at(x, 61)?.kind, 'tree');
});
