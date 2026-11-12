import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, step, type SimState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { planTransit, TRANSIT, LINE_COLORS, MAX_VEHICLES, type BusLine } from '../src/transit';
import { lineListHtml } from '../src/transitui';
import { readSave, toStored } from '../src/savefile';

// #108 step 1: per-line vehicles, transfers, buses in traffic, bus lanes. Same corridor shape as transit.test.ts.
const N = 128;
export function corridor(len = 70) {
 const c = new City(N);
 for (let x = 0; x <= len; x++) c.roads[20*N+x] = 1;
 for (let x = 10; x < 30; x += 2) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let x = len-10; x < len; x += 2) c.place('factory', x, 21);
 c.place('utility', 32, 18);
 const a = c.place('stop', 20, 21, 2)!, b = c.place('stop', len-5, 19, 2)!;
 return { c, a: a.id, b: b.id };
}
const town = (money = 50000): SimState => ({ ...newState(), money, milestone: 2 });
const line = (stops: number[], extra: Partial<BusLine> = {}): BusLine => ({ id: 1, name: '1 路', color: LINE_COLORS[0], stops, ...extra });

test('vehicles: a line with more vehicles carries more and costs more, at every budget', () => {
 const { c, a, b } = corridor();
 for (const budget of [.5, 1, 1.5]) {
  const two = planTransit(c, [line([a, b])], budget).lines[0], four = planTransit(c, [line([a, b], { vehicles: 4 })], budget).lines[0];
  assert.ok(four.buses > two.buses, `${budget}: ${four.buses} > ${two.buses}`);
  assert.ok(four.capacity > two.capacity); assert.ok(four.headway < two.headway);
 }
 assert.equal(planTransit(c, [line([a, b], { vehicles: 2 })]).lines[0].buses, planTransit(c, [line([a, b])]).lines[0].buses, 'absent = the old two');
 // The month's upkeep follows.
 const month = (v?: number) => { const s = town(); s.lines = [line([a, b], v ? { vehicles: v } : {})]; s.nextLine = 2; const cc = corridor().c; for (let d = 0; d < 31; d++) step(cc, s); return s.ledger.transit; };
 const t2 = month(), t5 = month(5);
 assert.equal(t5-t2, 3*TRANSIT.busUpkeep, `${t5} - ${t2}`);
});
test('vehicles: the edit clamps, keeps the count when the line is redrawn, undoes, and the panel shows − / +', () => {
 const { c, a, b } = corridor(), s = town();
 assert.ok(applyEdit(c, s, { t: 'line', line: line([a, b], { id: 0 }) }).ok);
 const e: Edit = { t: 'vehicles', id: 1, n: 3 }, pre = beginUndo(c, s, e)!;
 assert.ok(applyEdit(c, s, e).ok); const rec = finishUndo(c, s, pre); assert.equal(s.lines[0].vehicles, 3);
 for (const n of [0, MAX_VEHICLES+1, 2.5]) assert.equal(applyEdit(c, s, { t: 'vehicles', id: 1, n }).ok, false, `${n}`);
 assert.equal(applyEdit(c, s, { t: 'vehicles', id: 9, n: 3 }).ok, false, 'no such line');
 assert.ok(applyEdit(c, s, { t: 'line', line: { ...s.lines[0], stops: [b, a] } }).ok); assert.equal(s.lines[0].vehicles, 3, 'redrawn line keeps its vehicles');
 assert.equal(applyEdit(c, s, { t: 'undo', rec }).ok, false, 'the line changed since');
 assert.ok(applyEdit(c, s, { t: 'line', line: { ...s.lines[0], stops: [a, b] } }).ok);
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok); assert.equal(s.lines[0].vehicles, undefined);
 const html = lineListHtml([line([a, b], { vehicles: 1 })], null, null);
 assert.match(html, /data-line-veh="1" data-n="0"[^>]*disabled/); assert.match(html, /1 辆/); assert.match(html, /data-n="2"/);
});
test('vehicles: saved with the line; out of range is refused', () => {
 const { c, a, b } = corridor(), s = town(); s.lines = [line([a, b], { vehicles: 5 })]; s.nextLine = 2;
 assert.equal(readSave(toStored({ city: c.serialize(), sim: s, savedAt: 1 })).sim.lines[0].vehicles, 5);
 assert.throws(() => readSave(toStored({ city: c.serialize(), sim: { ...s, lines: [line([a, b], { vehicles: 99 })] }, savedAt: 1 })));
});
