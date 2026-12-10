import assert from 'node:assert/strict';
import type { Building, City } from '../src/core';
import type { ChainId } from '../src/goods';
import { motorRoad } from '../src/roads';
import type { SimState } from '../src/sim';
import { buildingAccess, findPath, roadAccess } from '../src/traffic';

export function inboundFinishedGoods(city: City, sim: SimState, factory: Building, shop: Building, commodity: ChainId, amount: number) {
 const access = roadAccess(city, 3, motorRoad);
 const from = buildingAccess(city, factory, access), to = buildingAccess(city, shop, access);
 const path = findPath(city, new Float32Array(city.roads.length).fill(1), from, to, motorRoad);
 assert.ok(path);
 const drop = path.length-1;
 sim.workshopFleet.trips.push({ id: sim.workshopFleet.nextId++, owner: factory.id, factory: factory.id, target: shop.id, cargo: 'goods', commodity,
  amount, path: path.concat(path.slice(0, -1).reverse()), loads: [{ at: 0, amount }], position: Math.max(0, drop-.25), drop, unloaded: false });
}
