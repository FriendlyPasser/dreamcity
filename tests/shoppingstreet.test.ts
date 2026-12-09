import assert from 'node:assert/strict';
import test from 'node:test';
import { City } from '../src/core';
import { shopNames, streetsOf } from '../src/names';
import { decodeSaveFile, encodeSaveFile, readSave, toStored } from '../src/savefile';
import { MAX_THRIVING_DAYS, THRIVING_DAYS, recordShopDay, shoppingClusters } from '../src/shoppingstreet';
import { newState } from '../src/sim';

test('shops and mixed-use frontages accrue and lose thriving days based on occupation, supply and sales', () => {
 const city = new City(32);
 const shop = city.place('shop', 4, 4)!, mixed = city.place('mixed', 6, 4)!, home = city.place('home', 10, 4)!;
 const food = {
  role: new Map([shop, mixed, home].map(b => [b.id, { retail: 50, need: 0, raw: 0, proc: 0 }])),
  sales: new Map([shop, mixed, home].map(b => [b.id, 42])),
  customers: new Map([shop, mixed, home].map(b => [b.id, 45])),
 };
 for (let i = 0; i < MAX_THRIVING_DAYS+2; i++) for (const b of [shop, mixed, home]) recordShopDay(b, food);
 assert.equal(shop.thrivingDays, MAX_THRIVING_DAYS);
 assert.equal(mixed.thrivingDays, MAX_THRIVING_DAYS);
 assert.equal(home.thrivingDays, undefined);
 shop.occ = .5; recordShopDay(shop, food);
 assert.equal(shop.thrivingDays, MAX_THRIVING_DAYS-2);
 food.sales.set(mixed.id, 20); recordShopDay(mixed, food);
 assert.equal(mixed.thrivingDays, MAX_THRIVING_DAYS-2, 'customers without enough stock');
 food.customers.set(mixed.id, 1); food.sales.set(mixed.id, 1); recordShopDay(mixed, food);
 assert.equal(mixed.thrivingDays, MAX_THRIVING_DAYS-4, 'available stock with too few customers');
 food.role.delete(mixed.id);
 for (let i = 0; i < MAX_THRIVING_DAYS; i++) recordShopDay(mixed, food);
 assert.equal(mixed.thrivingDays, undefined);
});

test('only neighboring mature frontages on the same street are dressed, retaining existing street and shop names', () => {
 const city = new City(32), n = city.size;
 for (let x = 2; x < 29; x++) { city.roads[10*n+x] = 1; city.roads[19*n+x] = 1; }
 for (let y = 10; y <= 19; y++) city.roads[y*n+28] = 1;
 const near = [city.place('shop', 4, 9)!, city.place('mixed', 6, 8)!, city.place('shop', 8, 9)!];
 const rest = [city.place('shop', 16, 9)!, city.place('shop', 25, 9)!, city.place('shop', 6, 6)!, city.place('shop', 4, 18)!, city.place('mixed', 6, 17)!];
 const names = shopNames(city), map = streetsOf(city), street = map.list.find(s => s.axis === 'x' && s.y0 === 10)!;
 const stamps = [{ at: street.anchor, axis: street.axis, name: '磨坊街' }];
 for (const b of [...near, ...rest]) b.thrivingDays = THRIVING_DAYS;
 near[2].thrivingDays = THRIVING_DAYS-1;
 assert.deepEqual(shoppingClusters(city, map.list), []);
 near[2].thrivingDays = THRIVING_DAYS;
 const [cluster, other] = shoppingClusters(city, map.list);
 assert.equal(other, undefined);
 assert.deepEqual(new Set(cluster.shops), new Set(near.map(b => b.id)));
 assert.equal(cluster.street.name, street.name);
 assert.equal(shoppingClusters(city, streetsOf(city, stamps).list)[0].street.name, '磨坊街');
 assert.deepEqual(shopNames(city), names);
 city.roads[10*n+8] = city.roads[10*n+9] = 0;
 assert.deepEqual(shoppingClusters(city, streetsOf(city).list), []);
});

test('a mature corner shop counts toward both streets it fronts equally', () => {
 const city = new City(32), n = city.size;
 for (let x = 4; x <= 27; x++) city.roads[10*n+x] = 1;
 for (let y = 4; y < 10; y++) city.roads[y*n+10] = 1;
 const size = { w: 1, d: 1, floors: 1 };
 const corner = city.place('shop', 9, 9, 0, 0, size)!;
 const vertical = [city.place('shop', 9, 7, 0, 0, size)!, city.place('shop', 9, 5, 0, 0, size)!, corner];
 const horizontal = [city.place('shop', 5, 9, 0, 0, size)!, city.place('shop', 7, 9, 0, 0, size)!, corner];
 for (const b of [...vertical, ...horizontal]) b.thrivingDays = THRIVING_DAYS;
 const clusters = shoppingClusters(city, streetsOf(city).list);
 assert.deepEqual(clusters.map(c => [c.street.axis, new Set(c.shops)]), [
  ['x', new Set(horizontal.map(b => b.id))], ['y', new Set(vertical.map(b => b.id))],
 ]);
});

test('a street segment does not absorb a frontage needed by another viable segment', () => {
 const city = new City(32);
 for (let x = 2; x <= 12; x++) city.roads[10*city.size+x] = 1;
 const shops = [2, 3, 4, 8, 9, 10].map(x => city.place('shop', x, 9, 0, 0, { w: 1, d: 1, floors: 1 })!);
 for (const b of shops) b.thrivingDays = THRIVING_DAYS;
 const clusters = shoppingClusters(city, streetsOf(city).list);
 assert.deepEqual(clusters.map(c => new Set(c.shops)), [shops.slice(0, 3), shops.slice(3)].map(group => new Set(group.map(b => b.id))));
});

test('thriving days survive a save round trip, with old shops starting unobserved', () => {
 const city = new City(32), shop = city.place('shop', 4, 8)!;
 const old = { ...toStored({ city: city.serialize(), sim: newState(), savedAt: 1 }), version: 49 };
 assert.equal(readSave(old).city.buildings[0].thrivingDays, undefined);
 shop.thrivingDays = THRIVING_DAYS;
 const game = { city: city.serialize(), sim: newState(), savedAt: 1 };
 assert.equal(decodeSaveFile(encodeSaveFile(game)).city.buildings[0].thrivingDays, THRIVING_DAYS);
 game.city.buildings[0].thrivingDays = MAX_THRIVING_DAYS+1;
 assert.throws(() => readSave(toStored(game)), /thrivingDays/);
});
