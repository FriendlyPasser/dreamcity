import test from 'node:test';
import assert from 'node:assert/strict';
import { City, uses } from '../src/core';
import { APPL_CHAIN, DAILY_CHAIN } from '../src/chains';
import { FOOD_CHAIN } from '../src/food';
import { newState, step } from '../src/sim';

function build(homes: boolean) {
 const city = new City(64), state = newState(7), row = 20*city.size;
 for (let x = 0; x <= 60; x++) city.roads[row+x] = 1;
 city.place('utility', 1, 17);
 const farm = city.place('farm', 4, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const forest = city.place('forest', 8, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const factory = city.place('factory', 12, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const shop = city.place('shop', 16, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 if (homes) {
  city.place('home', 12, 18, 0, 0, { w: 2, d: 2, floors: 1 });
  city.place('home', 16, 18, 0, 0, { w: 2, d: 2, floors: 1 });
 }
 state.rawFreight.stock = [{ factory: factory.id, materials: { food: 1000, daily: 1000 } }];
 return { city, state, farm, forest, factory, shop };
}

test('unstaffed forest, workshop and shop produce nothing but keep their chain roles', () => {
 const { city, state, farm, forest, factory, shop } = build(false);
 const a = step(city, state).analysis;
 for (const b of [farm, forest, factory, shop]) assert.equal(a.traffic.employment.filled.get(b.id), 0);
 assert.equal(a.food.stats.raw, 0);
 assert.equal(a.daily.stats.raw, 0);
 assert.equal(a.food.made.get(factory.id) ?? 0, 0);
 assert.equal(a.daily.made.get(factory.id) ?? 0, 0);
 assert.equal(a.food.stats.retail, 0);
 assert.equal(a.daily.stats.retail, 0);
 assert.equal(a.appl.stats.retail, 0);
 assert.equal(a.daily.role.get(forest.id)?.raw, 0);
 assert.equal(a.food.role.get(factory.id)?.proc, 0);
 assert.equal(a.daily.role.get(factory.id)?.proc, 0);
 assert.equal(a.food.role.get(shop.id)?.retail, 0);
 assert.equal(a.daily.role.get(shop.id)?.retail, 0);
 assert.equal(a.appl.role.get(shop.id)?.retail, 0);
});

test('workshop and shop output scale with the workers who reach them', () => {
 const { city, state, factory, shop } = build(true);
 const a = step(city, state).analysis;
 const factoryFilled = a.traffic.employment.filled.get(factory.id) ?? 0, shopFilled = a.traffic.employment.filled.get(shop.id) ?? 0;
 const factoryJobs = uses(factory).i, shopJobs = uses(shop).c;
 assert.ok(factoryFilled > 0 && factoryFilled < factoryJobs, `factory staffed ${factoryFilled}/${factoryJobs}`);
 assert.ok(shopFilled > 0 && shopFilled < shopJobs, `shop staffed ${shopFilled}/${shopJobs}`);
 const made = (a.food.made.get(factory.id) ?? 0)+(a.daily.made.get(factory.id) ?? 0);
 const expectedMade = uses(factory).i*(factoryFilled/factoryJobs)*FOOD_CHAIN.proc.perJob;
 assert.ok(Math.abs(made-expectedMade) < 1e-9, `made ${made}, staffed capacity ${expectedMade}`);
 const retail = (a.food.role.get(shop.id)?.retail ?? 0)+(a.daily.role.get(shop.id)?.retail ?? 0)+(a.appl.role.get(shop.id)?.retail ?? 0);
 const perJob = FOOD_CHAIN.retailPerJob+DAILY_CHAIN.retailPerJob+APPL_CHAIN.retailPerJob;
 const expectedRetail = uses(shop).c*(shopFilled/shopJobs)*perJob;
 assert.ok(Math.abs(retail-expectedRetail) < 1e-9, `retail ${retail}, staffed capacity ${expectedRetail}`);
});
