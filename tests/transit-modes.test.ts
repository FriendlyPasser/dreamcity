import test from 'node:test';
import assert from 'node:assert/strict';
import { MODES, TRANSIT, busesFor, vehiclesFor } from '../src/transit';

// #108 step 1: the mode table. Bus keeps every number #57 shipped, so old cities simulate exactly as before.
test('transit modes: the bus row is the #57 bus, under both names', () => {
 const b = MODES.bus;
 assert.deepEqual([b.stopCost, b.stopUpkeep, b.vehicleUpkeep, b.fare, b.walkReach, b.walkMinutes, b.tileMinutes, b.dwell, b.capacity, b.peak, b.maxShare, b.scale, b.pcu, b.vehicles],
  [300, 5, 40, 1, 4, 1.5, .4, .5, 40, 90, .7, 3, 2, 2]);
 assert.equal(b.usesRoad, true);
 assert.deepEqual([TRANSIT.stopCost, TRANSIT.busUpkeep, TRANSIT.busMinutes, TRANSIT.capacity], [b.stopCost, b.vehicleUpkeep, b.tileMinutes, b.capacity]);
 for (const budget of [0, .2, .5, 1, 1.3, 2]) assert.equal(vehiclesFor(b, budget), Math.max(1, Math.round(2*budget)));
 assert.equal(busesFor(1), 2);
});
