import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo, type CityData } from '../src/core';
import { newState } from '../src/sim';
import { SimHost } from '../src/simhost';
import { beginUndo, finishUndo, UNDO_DEPTH, type Edit, type UndoRecord } from '../src/edits';

// Drives the real worker host the way main.ts does: record on the city, send the edit, later send {t:'undo'} as an edit.
function host() {
 const h = new SimHost(() => {}), c = createDemo(), s = newState(7);
 s.money = 50000;
 h.handle({ type: 'load', seq: 1, city: c.serialize() as CityData, sim: s });
 let seq = 1;
 const act = (e: Edit) => { const pre = beginUndo(h.city, h.sim, e)!; h.handle({ type: 'edit', seq: ++seq, edit: e }); return finishUndo(h.city, h.sim, pre); };
 const undo = (rec: UndoRecord) => { const before = h.sim.money; h.handle({ type: 'edit', seq: ++seq, edit: { t: 'undo', rec } }); return h.sim.money - before; };
 return { h, act, undo };
}
const freeRun = (h: SimHost, len: number) => {
 const c = h.city, n = c.size;
 for (let y = 2; y < n-2; y++) for (let x = 2; x + len < n-2; x++) {
  let ok = true;
  for (let k = 0; k < len && ok; k++) { const i = y*n+x+k; ok = !c.roads[i] && !c.cells[i] && !c.zones[i] && !c.roads[i+n] && !c.roads[i-n]; }
  if (ok) return { x, y };
 }
 throw new Error('no free run');
};
const others = (h: SimHost, skip: Set<number>) => [...h.city.buildings.values()].filter(b => !skip.has(b.id)).map(b => b.id).sort((a, b) => a-b);

test('undoing a road after days pass keeps the calendar, refunds the cost and touches only that road', () => {
 const { h, act, undo } = host(), p = freeRun(h, 8), n = h.city.size;
 const rec = act({ t: 'road', a: p, b: { x: p.x+7, y: p.y } });
 assert.ok(rec.spent > 0);
 for (let d = 0; d < 20; d++) h.advance();
 const day = h.sim.day, milestone = h.sim.milestone, ids = others(h, new Set());
 const refund = undo(rec);
 assert.equal(refund, rec.spent, 'money for the road comes back');
 assert.equal(h.sim.day, day, 'day does not roll back');
 assert.equal(h.sim.milestone, milestone);
 for (let k = 0; k < 8; k++) assert.equal(h.city.roads[p.y*n+p.x+k], 0);
 assert.deepEqual(others(h, new Set()), ids, 'no other lot changes');
});

test('undoing a demolition puts the same building back with its id', () => {
 const { h, act, undo } = host();
 const house = [...h.city.buildings.values()].find(b => b.kind==='home')!;
 const rec = act({ t: 'clear', a: { x: house.x, y: house.y }, b: { x: house.x+house.w-1, y: house.y+house.d-1 } });
 assert.equal(h.city.buildings.has(house.id), false);
 for (let d = 0; d < 5; d++) h.advance();
 const day = h.sim.day;
 undo(rec);
 assert.equal(h.sim.day, day);
 const back = h.city.buildings.get(house.id)!;
 assert.ok(back, 'house restored');
 assert.deepEqual([back.x, back.y, back.kind, back.floors], [house.x, house.y, house.kind, house.floors]);
 assert.equal(h.city.at(house.x, house.y)?.id, house.id);
});

test('undo is refused when a building grew on the cells afterwards', () => {
 const { h, act, undo } = host(), p = freeRun(h, 3), n = h.city.size;
 const rec = act({ t: 'zone', a: p, b: { x: p.x+2, y: p.y }, z: 1 });
 assert.equal(h.city.zones[p.y*n+p.x], 1);
 const grown = h.city.place('home', p.x, p.y)!; // stands in for growth between the edit and the undo
 assert.ok(grown);
 undo(rec);
 assert.equal(h.city.zones[p.y*n+p.x], 1, 'zone kept');
 assert.ok(h.city.buildings.has(grown.id), 'grown house kept');
});

test('undo depth is a single shared constant', () => assert.equal(UNDO_DEPTH, 30));
