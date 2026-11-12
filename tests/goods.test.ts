// #103 step 1: the commodity framework. Food is one instance of it, and turning it into one changed no result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { City, createDemo } from '../src/core';
import { newState, step } from '../src/sim';
import { chainBalance, chainGaps, chainRole, chainTrade, economy, FLOW_KEYS, noChain, type Commodity } from '../src/goods';
import { FOOD, FOOD_CHAIN, foodRole } from '../src/food';
import { roadAccess, roadComponents, gateRoutes } from '../src/traffic';

const road = (c: City, x0: number, x1: number, y: number) => { for (let x = x0; x <= x1; x++) c.roads[y*c.size+x] = 1; };
function street() {
 const c = new City(64); road(c, 0, 60, 20);
 for (let k = 0; k < 4; k++) c.place('home', 4+k*2, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 c.place('shop', 4, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 c.place('factory', 20, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 c.place('lab', 26, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 c.place('farm', 34, 21, 0, 0, { w: 2, d: 2, floors: 1 });
 return c;
}
const run = (k: Commodity, c: City) => { const g = gateRoutes(c); return chainBalance(k, c, roadComponents(c), roadAccess(c, 3), r => g.dist[r] >= 0, true); };

test('food as a commodity carries exactly the old FOOD numbers', () => {
 assert.equal(FOOD_CHAIN.perPerson, FOOD.perPerson);
 assert.deepEqual(FOOD_CHAIN.raw, { zone: 8, perTile: FOOD.farmPerTile });
 assert.deepEqual(FOOD_CHAIN.proc, { zone: 3, perJob: FOOD.millPerJob });
 assert.equal(FOOD_CHAIN.retailPerJob, FOOD.shopPerJob);
 assert.deepEqual(FOOD_CHAIN.price, { goodIn: FOOD.importPrice, rawIn: FOOD.importCrop, goodOut: FOOD.exportFood, rawOut: FOOD.exportCrop, shelf: FOOD.shelf, gate: FOOD.gate, farm: FOOD.farmPrice });
 assert.deepEqual([FOOD_CHAIN.short, FOOD_CHAIN.gap, FOOD_CHAIN.floor], [FOOD.hunger, FOOD.gap, FOOD.floor]);
 assert.deepEqual(Object.keys(noChain()), [...FLOW_KEYS, 'fed'], 'the stats keep the shape saves already store');
});

test('the food helpers are the framework run on the food instance', () => {
 const c = street(), g = gateRoutes(c), comp = roadComponents(c), acc = roadAccess(c, 3);
 assert.deepEqual(economy([FOOD_CHAIN], c, comp, acc, r => g.dist[r] >= 0, true)[0], chainBalance(FOOD_CHAIN, c, comp, acc, r => g.dist[r] >= 0, true));
 for (const b of c.buildings.values()) assert.deepEqual(foodRole(b), chainRole(FOOD_CHAIN, b));
});

test('a second commodity runs through the same balancing with its own zones and prices', () => {
 // Made up for the test: raw material grown in workshops, processed on farms. Only the
 // parameters differ from food, so the stages move to other buildings and the prices follow.
 const toy: Commodity = { ...FOOD_CHAIN, id: 'toy', perPerson: 2, raw: { zone: 3, perTile: 5 }, proc: { zone: 8, perJob: 1 }, retailPerJob: 40,
  price: { goodIn: 1, rawIn: .5, goodOut: .25, rawOut: .125, shelf: 1, gate: .8, farm: .3 } };
 const c = street(), f = run(toy, c), s = f.stats;
 assert.equal(s.need, 128*2, 'four homes of 32 want two each');
 assert.equal(s.raw, 4*5, 'the 2×2 workshop grows the raw material');
 assert.equal(s.retail, 12*40);
 const farm = [...c.buildings.values()].find(b => b.kind === 'farm')!;
 assert.equal(chainRole(toy, farm).raw, 0); assert.ok(chainRole(toy, farm).proc > 0, 'the farm processes');
 assert.equal(s.sold, s.need, 'the gate covers the rest'); assert.ok(s.imported > 0);
 const t = chainTrade(toy, s);
 assert.equal(t.imports, s.imported*1+s.rawIn*.5); assert.equal(t.exports, s.exported*.25+s.rawOut*.125);
 assert.ok(chainGaps(toy, s).retail === 0 && chainGaps(toy, s).raw > 0);
 assert.deepEqual(run(FOOD_CHAIN, c).stats.need, 128, 'food on the same street is untouched by the other chain');
});

test('the demo district day by day: the food chain itself is pinned', () => {
 // 90 days of sim.food (under its old names), farm and mill pulls. Was 600d2b828776c6b1 on main 1ddef7d (food alone) through
 // step 2; re-pinned for step 3 (wages): what homes buy now follows their income, and shops' occupancy their books.
 // Re-pinned for step 4 (freight): was 60763e0b30021f13; trucks add to the commute, which moves jobs and so the shelves.
 const c = createDemo(), s = newState(1), h = createHash('sha256');
 const old = (f: typeof s.food) => ({ need: f.need, crops: f.raw, mill: f.proc, retail: f.retail, local: f.local, cropsIn: f.rawIn, imported: f.imported, exported: f.exported, cropsOut: f.rawOut, sold: f.sold });
 for (let d = 0; d < 90; d++) { step(c, s); h.update(JSON.stringify([old(s.food), s.demand.farm, s.demand.mill])); }
 assert.equal(h.digest('hex').slice(0, 16), 'f21c3ce8af49913d');
});

test('the demo district day by day: food, trade, demand pulls and mood are pinned', () => {
 // Re-pinned for step 2 of #103 (was 6070dcbb557426dd on main): the demo now also buys daily goods, which moves trade and
 // the shop pull; the food chain above is unchanged. Re-pinned again for step 3 (wages): was 3675623b7dc9f626.
 // Re-pinned for step 4 (freight): was 6dd72ebe39e5ad04; the flows also carry heldIn / heldOut, and trucks move the commute.
 const c = createDemo(), s = newState(1), h = createHash('sha256');
 for (let d = 0; d < 90; d++) { step(c, s); h.update(JSON.stringify([s.food, s.trade, s.demand.farm, s.demand.mill, s.demand.c, s.happiness])); }
 assert.equal(h.digest('hex').slice(0, 16), '35f8c268308b14cb');
});
