import test from 'node:test';
import assert from 'node:assert/strict';
import { City, type Kind } from '../src/core';
import { analyze, canAddFloor, chainSupply, GROW_MIN_DEMAND, newState, step, targetOcc } from '../src/sim';
import { balanceChains } from '../src/chains';
import { roadAccess, roadComponents } from '../src/traffic';
import { addShoppingFlow, retailRoutes, shoppingCatchment, SHOPPING, type ShoppingTrip } from '../src/shopping';
import { motorRoad } from '../src/roads';
import { decodeSaveFile, encodeSaveFile } from '../src/savefile';
import { stampRoadTraffic } from '../src/roadenvironment';
import { planTransit } from '../src/transit';

function street() {
 const city = new City(64), state = newState(23);
 for (let x = 0; x < 63; x++) city.roads[20*64+x] = 1;
 const place = (kind: Kind, x: number, floors = 1) => city.place(kind, x, 21, 0, 0, { w: 1, d: 1, floors })!;
 const balance = () => balanceChains(city, roadComponents(city), roadAccess(city, 3), () => true, true);
 return { city, state, place, balance };
}

test('sold-out catchment growth does not slow when citywide commercial demand crosses the threshold', () => {
 const openings = [GROW_MIN_DEMAND-.001, GROW_MIN_DEMAND+.001].map(c => {
  const { city, state, place } = street();
  place('utility', 4);
  place('shop', 9);
  const home = place('highrise', 10, 8);
  for (const i of [21*64+12, 21*64+13, 22*64+12, 22*64+13]) city.zones[i] = 2;
  state.demand = { r: 0, c, i: 0 };
  state.rng = 97;
  assert.ok(analyze(city, state).shopping.shortHomes.has(home.id));
  return step(city, state).grown.filter(b => b.kind === 'shop').map(b => [b.x, b.y]);
 });
 assert.ok(openings[0].length > 0);
 assert.deepEqual(openings[1], openings[0]);
});

test('retail reaches nearby homes, not distant homes even on the same road network', () => {
 const { city, state, place, balance } = street();
 place('shop', 4);
 const near = place('home', 6), far = place('home', 25), cottage = place('cottage', 26);
 const { food } = balance();
 assert.equal(food.share.get(near.id), 1);
 assert.equal(food.share.get(far.id), 0);
 assert.equal(food.share.get(cottage.id), 1);
 const a = analyze(city, state);
 assert.equal(a.supply[far.y*city.size+far.x], 0);
 assert.ok(a.supply[near.y*city.size+near.x] > 0);
 assert.ok(a.shopping.missing.has(far.id));
});

test('a household visits its next-nearest shop after the closest sells out', () => {
 const { place, balance } = street();
 const first = place('shop', 5), second = place('shop', 10), home = place('highrise', 6, 8);
 const { food } = balance();
 assert.equal(food.sales.get(first.id), food.role.get(first.id)!.retail);
 assert.ok(food.sales.get(second.id)! > 0);
 assert.equal(food.share.get(home.id), 1);
});

test('waiting customers lift a sold-out shop toward full occupancy and justify expansion', () => {
 const { city, state, place } = street();
 place('utility', 4);
 const shop = place('shop', 9), home = place('highrise', 10, 8);
 shop.occ = .8;
 state.free = 1;
 state.demand.c = 0;
 const a = analyze(city, state);
 assert.equal(a.food.sales.get(shop.id), a.food.role.get(shop.id)!.retail);
 assert.ok(a.shopping.shortHomes.has(home.id));
 assert.equal(targetOcc(shop, a, state), 1);
 a.landValue[shop.y*city.size+shop.x] = .8;
 assert.ok(canAddFloor(shop, a, state));
 assert.equal(canAddFloor(shop, { ...a, shopping: { ...a.shopping, crowded: new Map() } }, state), false);
 step(city, state);
 assert.ok(shop.occ > .8);
});

test('neighbors can shop across a pedestrian link without connecting their freight networks', () => {
 const { city, state, place } = street();
 city.roads[20*city.size+6] = 4;
 const shop = place('shop', 4), home = place('home', 8);
 const a = analyze(city, state);
 assert.notEqual(a.food.group.get(shop.id), a.food.group.get(home.id));
 assert.equal(a.food.share.get(home.id), 1);
 assert.equal(a.food.sales.get(shop.id), a.food.role.get(home.id)!.need);
 assert.equal(a.shopping.missing.has(home.id), false);
 assert.ok(a.shopping.trips.some(t => t.home === home.id && t.shop === shop.id && t.walk));
 assert.equal(a.econ.homes.get(home.id)!.spend, a.econ.firms.get(shop.id)!.turnover);
});

test('a stocked shop across a pedestrian link can serve a home with an unstocked shop on its own freight network', () => {
 const { city, place } = street();
 city.roads[20*city.size+6] = 4;
 const stocked = place('shop', 5), home = place('home', 8), unstocked = place('shop', 9);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const { food } = balanceChains(city, comp, access, road => comp[road] === comp[20*city.size], true,
  undefined, undefined, undefined, { comp: roadComponents(city), access: roadAccess(city, 3) });
 const g = (id: number) => food.groups[food.group.get(id)!];
 assert.equal(g(unstocked.id), g(home.id));
 assert.equal(g(unstocked.id).outside, false);
 assert.equal(g(stocked.id).outside, true);
 assert.equal(food.sales.get(unstocked.id), undefined);
 assert.equal(food.sales.get(stocked.id), food.role.get(home.id)!.need);
 assert.equal(food.share.get(home.id), 1);
});

test('a pedestrian link beyond walking distance provides neither a shopping drive nor coverage', () => {
 const { city, state, place } = street(), row = 20*city.size;
 city.roads[row+6] = 4;
 const shop = place('shop', 4), home = place('home', 12);
 const a = analyze(city, state);
 assert.equal(a.food.share.get(home.id), 0);
 assert.ok(a.shopping.missing.has(home.id));
 assert.ok(!a.shopping.trips.some(t => t.home === home.id));
 const access = roadAccess(city, 3), motorAccess = roadAccess(city, 3, motorRoad);
 const sites = shoppingCatchment(city, access, a.shopping.missing, motorAccess);
 assert.equal(sites.has(shop.y*city.size+shop.x), false);
 assert.equal(sites.get(home.y*city.size+home.x), 1);
});

test('a workshop without local crops or wood makes food for shoppers across a pedestrian link', () => {
 const { city, place } = street();
 city.roads[20*city.size+6] = 4;
 const workshop = place('factory', 4), shop = place('shop', 5, 2), home = place('cottage', 8, 20);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const { food, daily } = balanceChains(city, comp, access, road => comp[road] === comp[20*city.size], true,
  undefined, undefined, undefined, { comp: roadComponents(city), access: roadAccess(city, 3) },
  new Map([[workshop.id, { food: 60 }]]));
 const group = food.group.get(shop.id)!;
 assert.notEqual(group, food.group.get(home.id));
 assert.equal(food.groups[group].need, 0);
 assert.equal(food.groups[group].raw, 0);
 assert.equal(daily.groups[group].raw, 0);
 assert.equal(food.made.get(workshop.id), 60);
 assert.equal(food.sales.get(shop.id), 60);
 assert.equal(food.stats.imported, 0);
});

test('a workshop does not order wood for shoppers fully served by a closer shop across a pedestrian link', () => {
 const { city, place } = street();
 city.roads[20*city.size+6] = 4;
 city.roads[20*city.size+12] = 4;
 const workshop = place('factory', 8), localShop = place('shop', 9, 3);
 const resident = place('home', 13, 4), closerShop = place('shop', 14, 2);
 place('cottage', 5, 20);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const { food, daily } = balanceChains(city, comp, access, () => true, true,
  undefined, undefined, undefined, { comp: roadComponents(city), access: roadAccess(city, 3) },
  new Map([[workshop.id, { food: 100 }]]));
 assert.notEqual(daily.group.get(localShop.id), daily.group.get(closerShop.id));
 assert.equal(daily.sales.get(closerShop.id), daily.role.get(resident.id)!.need);
 assert.equal(daily.sales.has(localShop.id), false);
 assert.equal(daily.orders.has(workshop.id), false);
 assert.equal(food.made.get(workshop.id), 100);
});

test('a fallback workshop orders wood when a closer shop cannot import enough finished goods', () => {
 const { city, place } = street(), row = 20*city.size;
 city.roads[row+6] = 4;
 city.roads[row+12] = 4;
 const workshop = place('factory', 8), fallback = place('shop', 9, 3);
 const resident = place('home', 13, 4), closer = place('shop', 14, 2);
 place('cottage', 5, 20);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const freight = new Map([[comp[row+14], { cap: 1, ship: 0 }]]);
 const { daily } = balanceChains(city, comp, access, () => true, true,
  undefined, freight, undefined, { comp: roadComponents(city), access: roadAccess(city, 3) },
  new Map([[workshop.id, { food: 100 }]]));
 assert.ok(daily.sales.get(closer.id)! < daily.role.get(resident.id)!.need);
 assert.ok(daily.sales.get(fallback.id)! > 0);
 assert.ok(daily.orders.get(workshop.id)! > 0);
});

test('a potential food walk across a promenade does not change freight-limited daily goods in another network', () => {
 const { city, place } = street(), row = 20*city.size;
 city.roads[row+6] = 4;
 city.roads[row+20] = 4;
 const walker = place('cottage', 4);
 place('shop', 3);
 const workshop = place('factory', 26), shop = place('shop', 28, 5), home = place('home', 29, 10);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const local = { comp: roadComponents(city), access: roadAccess(city, 3) };
 const freight = new Map([[comp[row+28], { cap: 5, ship: 0 }]]);
 const balance = () => balanceChains(city, comp, access, () => true, true, undefined, freight, undefined,
  local, new Map([[workshop.id, { food: 45 }]]));
 const isolated = balance();
 const across = place('shop', 8);
 const routes = retailRoutes(city, local.access, access);
 assert.ok(routes.buyers.some((buyer, i) => routes.fronts[buyer].id === walker.id &&
  routes.fronts[routes.sellers[i]].id === across.id && routes.walks[i]));
 const linked = balance();
 assert.ok(linked.food.groups[linked.food.group.get(shop.id)!].heldIn > 0);
 assert.equal(linked.food.sales.has(across.id), false);
 assert.equal(linked.daily.role.get(workshop.id)!.proc, isolated.daily.role.get(workshop.id)!.proc);
 assert.equal(linked.daily.share.get(home.id), isolated.daily.share.get(home.id));
});

test('diverted food shoppers do not change a workshop split when they displace the same amount of food sales', () => {
 const { city, place } = street(), row = 20*city.size;
 city.roads[row+6] = 4;
 const workshop = place('factory', 3), fallback = place('shop', 5);
 const diverted = place('cottage', 8, 2), closer = place('shop', 10, 2);
 place('home', 1, 12);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const local = { comp: roadComponents(city), access: roadAccess(city, 3) };
 const balance = (freight?: Map<number, { cap: number; ship: number }>) =>
  balanceChains(city, comp, access, () => true, true, undefined, freight, undefined,
   local, new Map([[workshop.id, { food: 30 }]]));
 const uncapped = balance(), capped = balance(new Map([[comp[row+10], { cap: 1, ship: 0 }]]));
 assert.equal(uncapped.food.share.get(diverted.id), 1);
 assert.equal(capped.food.share.get(diverted.id), 1);
 assert.ok(capped.food.sales.get(closer.id)! < uncapped.food.sales.get(closer.id)!);
 assert.equal(capped.food.sales.get(fallback.id), uncapped.food.sales.get(fallback.id));
 assert.equal(capped.daily.sales.get(fallback.id), uncapped.daily.sales.get(fallback.id));
 assert.equal(capped.food.role.get(workshop.id)!.proc, uncapped.food.role.get(workshop.id)!.proc);
});

test('a farther workshop picks up purchases beyond an inland workshop’s per-good capacity', () => {
 const { city, place } = street(), row = 20*city.size;
 city.roads[row+8] = 4;
 city.roads[row+12] = 4;
 const farWorkshop = place('factory', 4), inlandWorkshop = place('factory', 10);
 const far = place('shop', 7, 8), inland = place('shop', 9, 8), closer = place('shop', 14, 8);
 const resident = place('home', 13, 25);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const local = { comp: roadComponents(city), access: roadAccess(city, 3) };
 const freight = new Map([[comp[row+14], { cap: 1, ship: 0 }]]);
 const { food, daily } = balanceChains(city, comp, access, road => comp[road] !== comp[row+9], true,
  undefined, freight, undefined, local, new Map([[inlandWorkshop.id, { food: 100, daily: 100 }]]));
 assert.ok(food.sales.get(closer.id)! < food.role.get(resident.id)!.need);
 assert.equal(food.sales.get(inland.id), food.made.get(inlandWorkshop.id));
 assert.ok(food.sales.get(far.id)! > daily.sales.get(far.id)!);
 assert.ok(food.role.get(farWorkshop.id)!.proc > daily.role.get(farWorkshop.id)!.proc);
});

test('distant cottages do not divert inland workshop output from nearby daily-goods shoppers', () => {
 const { city, place } = street(), row = 20*city.size;
 city.roads[row+2] = 4;
 const workshop = place('factory', 5), shop = place('shop', 6, 4), resident = place('home', 7, 4);
 for (let x = 38; x < 48; x++) place('cottage', x, 30);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const local = { comp: roadComponents(city), access: roadAccess(city, 3) };
 const { food, daily } = balanceChains(city, comp, access, () => false, true, undefined, undefined, undefined,
  local, new Map([[workshop.id, { food: 100, daily: 100 }]]));
 assert.equal(food.share.get(resident.id), 1);
 assert.equal(daily.sales.get(shop.id), daily.role.get(resident.id)!.need);
 assert.equal(daily.share.get(resident.id), 1);
});

test('an inland workshop without wood uses its capacity to make food', () => {
 const { city, place } = street(), row = 20*city.size;
 city.roads[row+2] = 4;
 const cropWorkshop = place('factory', 5), woodWorkshop = place('factory', 6);
 const shop = place('shop', 7, 12), resident = place('home', 8, 24);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const local = { comp: roadComponents(city), access: roadAccess(city, 3) };
 const { food, daily } = balanceChains(city, comp, access, () => false, true, undefined, undefined, undefined,
  local, new Map([[cropWorkshop.id, { food: 100 }], [woodWorkshop.id, { daily: 100 }]]));
 assert.equal(food.made.get(cropWorkshop.id), 100);
 assert.equal(daily.made.get(cropWorkshop.id), 0);
 assert.equal(food.sales.get(shop.id), food.role.get(resident.id)!.need);
 assert.equal(daily.sales.get(shop.id), daily.role.get(resident.id)!.need);
});

test('an inland workshop short on delivered material is not fully supplied', () => {
 const { city, place } = street(), row = 20*city.size;
 city.roads[row+2] = 4;
 const workshop = place('factory', 5);
 place('shop', 6, 12);
 place('home', 7, 24);
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, 3, motorRoad);
 const local = { comp: roadComponents(city), access: roadAccess(city, 3) };
 const balance = (food: number) => balanceChains(city, comp, access, () => false, true, undefined, undefined, undefined,
  local, new Map([[workshop.id, { food }]]));
 const partial = balance(25);
 assert.equal(partial.food.made.get(workshop.id), 25);
 assert.equal(chainSupply(workshop, partial), .25);
 assert.equal(chainSupply(workshop, balance(0)), 0);
});

test('later balances reuse purchases only for goods with unchanged local allocation inputs', () => {
 const { city, place } = street();
 const home = place('highrise', 6, 8), shop = place('shop', 5);
 place('shop', 10);
 const access = roadAccess(city, 3), comp = roadComponents(city), routes = retailRoutes(city, access);
 const balance = (afford?: Map<number, number[]>, staffed?: Map<number, number>, reuse?: ReturnType<typeof balanceChains>) =>
  balanceChains(city, comp, access, () => true, true, afford, undefined, undefined, undefined, undefined, staffed, routes, reuse);
 const first = balance();
 const afford = new Map([[home.id, [.5, 1, 1]]]);
 const final = balance(afford, undefined, first);
 assert.equal(final.daily.purchases, first.daily.purchases);
 assert.equal(final.appl.purchases, first.appl.purchases);
 assert.notEqual(final.food.purchases, first.food.purchases);
 assert.deepEqual(final, balance(afford));
 const staffed = new Map([[shop.id, .25]]);
 assert.deepEqual(balance(undefined, staffed, first), balance(undefined, staffed));
});

test('cached retail routes survive occupancy changes but refresh after shop and road edits', () => {
 const { city, place } = street();
 const home = place('home', 4), shop = place('shop', 10);
 const routes = () => retailRoutes(city, roadAccess(city, 3));
 const first = routes();
 assert.ok(first.nearby.has(home.id));
 home.occ = .5;
 assert.equal(routes(), first);
 city.remove(shop.id);
 assert.equal(routes().nearby.has(home.id), false);
 place('shop', 10);
 assert.ok(routes().nearby.has(home.id));
 city.roads[20*city.size+7] = 0;
 assert.equal(routes().nearby.has(home.id), false);
});

test('equal-sized shops with unequal nearby populations have different turnover and stock costs', () => {
 const { city, state, place } = street();
 const busy = place('shop', 5), quiet = place('shop', 35);
 for (const x of [4, 6, 7]) place('home', x);
 place('home', 36);
 const { econ } = analyze(city, state);
 assert.ok(econ.firms.get(busy.id)!.turnover > econ.firms.get(quiet.id)!.turnover);
 assert.ok(econ.firms.get(busy.id)!.stock > econ.firms.get(quiet.id)!.stock);
});

test('a mixed-use household buys downstairs before any shop at the same distance', () => {
 const { city, balance } = street();
 const nextDoor = city.place('shop', 5, 19, 0, 0, { w: 1, d: 1, floors: 1 })!;
 const mixed = city.place('mixed', 5, 21, 0, 0, { w: 1, d: 1, floors: 2 })!;
 const { food } = balance();
 assert.equal(food.sales.get(mixed.id), food.role.get(mixed.id)!.need);
 assert.equal(food.sales.get(nextDoor.id), undefined);
});

test('only motor shopping trips add peak traffic', () => {
 const { city, place } = street(), n = city.size;
 const shop = place('shop', 4), near = place('home', 6), far = place('home', 12);
 const make = (b: typeof near, walk: boolean): ShoppingTrip =>
  ({ home: b.id, shop: shop.id, from: 20*n+b.x, to: 20*n+shop.x, n: 8, walk });
 const flow = new Float32Array(n*n);
 addShoppingFlow(city, [make(near, true)], flow);
 assert.equal(flow.some(Boolean), false);
 addShoppingFlow(city, [make(near, true), make(far, false)], flow);
 assert.equal(flow[20*n+near.x], 8*SHOPPING.peak);
 assert.equal(flow.filter(Boolean).length, far.x-shop.x+1);
});

test('next-day road pollution and noise use paid shopping trips, not forecast purchases', () => {
 const { city, state, place } = street(), n = city.size, tile = 20*n+14;
 place('utility', 4);
 place('shop', 8, 6);
 const home = place('home', 18, 4);
 state.taxes.r = 100;
 const first = step(city, state).analysis, book = first.econ.homes.get(home.id)!;
 assert.equal(book.find[0], book.want[0]);
 assert.ok(book.find[0] > book.bought[0]);
 assert.ok(first.shopping.trips.some(t => !t.walk));
 const pollution = new Float32Array(n*n), noise = first.noise.slice();
 // Freight never reaches this stretch past the shop on its way in from the map edge.
 stampRoadTraffic(city, first.traffic.flow, new Float32Array(n*n), planTransit(city, []), pollution, noise, new Uint8Array(n*n));
 assert.ok(pollution[tile] > 0 && noise[tile] > first.noise[tile]);
 const next = step(city, state).analysis;
 assert.equal(next.pollution[tile], pollution[tile]);
 assert.equal(next.noise[tile], noise[tile]);
});

test('shopping is deterministic and derived again after a save file round trip', () => {
 const { city, state, place } = street();
 place('shop', 5); place('home', 8); place('home', 17); place('home', 45);
 const load = () => {
  const save = decodeSaveFile(encodeSaveFile({ city: city.serialize(), sim: state, savedAt: 1 }));
  return { city: City.from(save.city), sim: save.sim };
 };
 const original = analyze(city, state), a = load(), b = load();
 assert.deepEqual(analyze(a.city, a.sim).shopping, original.shopping);
 assert.deepEqual(analyze(a.city, a.sim).supply, original.supply);
 for (let i = 0; i < 3; i++) {
  const one = step(a.city, a.sim).analysis, two = step(b.city, b.sim).analysis;
  assert.deepEqual(one.shopping, two.shopping);
  assert.deepEqual(one.traffic.flow, two.traffic.flow);
  assert.deepEqual(one.econ, two.econ);
 }
});
