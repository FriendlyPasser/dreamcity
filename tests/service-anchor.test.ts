import test from 'node:test';
import assert from 'node:assert/strict';
import { createNew } from '../src/terrain';
import { newState } from '../src/sim';
import { applyEdit, landReason, serviceAnchor, serviceSpot } from '../src/edits';
import { avenueStart } from '../src/core';

test('a plant clicked on the tile beside the avenue lands, north side as well as south, on every map', () => {
 for (const preset of ['plain', 'valley', 'bay', 'terrace'] as const) {
  const city = createNew(undefined, { preset, seed: 342 }), n = city.size, c = n/2;
  let landed = 0;
  for (const [row, corner] of [[c-2, c-3], [c+1, c+1]]) for (let x = avenueStart(n); x < n-1; x++) {
   const sim = newState(1);
   if (!serviceSpot(city, sim, 'utility', { x, y: corner }).ok || landReason(city, { x, y: corner }, 2, 2)) continue;
   const at = serviceAnchor(city, sim, 'utility', { x, y: row });
   assert.ok(at.y <= row && row < at.y+2 && at.x <= x && x < at.x+2, `${preset} (${x}, ${row}): footprint covers the click`);
   const before = city.buildings.size;
   assert.equal(applyEdit(city, sim, { t: 'service', kind: 'utility', p: at }).ok, true, `${preset} (${x}, ${row})`);
   assert.equal(city.buildings.size, before+1);
   city.remove(city.at(at.x, at.y)!.id);
   landed++;
  }
  assert.ok(landed > 100, `${preset}: ${landed} clicks checked`);
 }
});

test('a click that no footprint over it can use stays where it was', () => {
 const city = createNew(undefined, { preset: 'plain', seed: 342 }), c = city.size/2, p = { x: 140, y: c-10 };
 assert.deepEqual(serviceAnchor(city, newState(1), 'utility', p), p);
});
