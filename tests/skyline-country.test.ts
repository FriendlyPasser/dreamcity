import { test } from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { skylineFloors } from '../src/skyline';
import { drawBuilding } from '../src/art';

// A grid of apartment blocks and homes whose land value peaks around (cx, cy).
function town(blocks: number, cx = 40, cy = 40) {
 const city = new City(96), lv = new Float32Array(96*96);
 for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) lv[y*96+x] = Math.max(0, 1-Math.hypot(x-cx, y-cy)/40);
 let placed = 0;
 for (let y = 4; y < 92 && placed < blocks; y += 3) for (let x = 4; x < 92 && placed < blocks; x += 3) {
  const kind = (x+y)%2 ? 'highrise' : 'home';
  if (city.place(kind, x, y, 0, 0, kind === 'highrise' ? { w: 2, d: 2, floors: 3 } : { w: 1, d: 1, floors: 2 })) placed++;
 }
 return { city, lv };
}

test('a big town grows a skyline where land value is high, and keeps its edges low (#271)', () => {
 const { city, lv } = town(800), extra = skylineFloors(city, lv);
 const tall = [...city.buildings.values()].filter(b => b.kind === 'highrise');
 const risen = tall.filter(b => (extra.get(b.id) ?? 0) >= 2), low = tall.filter(b => !extra.get(b.id));
 assert.ok(risen.length > 20, `${risen.length} risen`);
 const d = (b: { x: number; y: number }) => Math.hypot(b.x-40, b.y-40), mean = (xs: number[]) => xs.reduce((a, v) => a+v, 0)/xs.length;
 assert.ok(mean(risen.map(d)) < mean(low.map(d))*.5, 'the tall blocks gather at the centre');
 assert.ok(Math.max(...extra.values()) <= 4);
 for (const b of city.buildings.values()) if (b.kind === 'home') assert.ok((extra.get(b.id) ?? 0) <= 1);
});

test('a small town stays low', () => {
 const { city, lv } = town(150);
 assert.equal(skylineFloors(city, lv).size, 0);
});

test('farms carry a landmark and lie fallow in winter rather than white', () => {
 const counts = new Set<number>();
 for (let variant = 0; variant < 5; variant++) counts.add(drawBuilding({ kind: 'farm', w: 2, d: 2, floors: 0, color: 0, variant }, 'summer').g.context.instructions.length);
 assert.ok(counts.size >= 3, 'different plots carry different marks');
 const winter = drawBuilding({ kind: 'farm', w: 2, d: 2, floors: 0, color: 0, variant: 0 }, 'winter').g.context.instructions;
 const fills = winter.filter(i => i.action === 'fill').map(i => (i.data as { style: { color: number } }).style.color);
 assert.ok(fills.includes(0x8a6a4e), 'fallow soil');
});
