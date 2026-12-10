import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, step, pinFree, type SimState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { planTransit, Seats, busFlow, vehiclesFor, TRANSIT, MODES, TRANSFER_MINUTES, LANE_COST, LINE_COLORS, MAX_VEHICLES, type BusLine } from '../src/transit';
import { computeTraffic, roadAccess, roadComponents, congestedCost, carCapacity, BASE_COMMUTE } from '../src/traffic';
import { ROAD_LEVELS } from '../src/roads';
import { lineListHtml } from '../src/transitui';
import { draftLine } from '../src/transitui';
import { readSave, toStored, migrate, SAVE_VERSION } from '../src/savefile';
import { FESTIVAL } from '../src/festivals';

// #108 step 1: per-line vehicles, transfers, buses in traffic, bus lanes. Same corridor shape as transit.test.ts.
const N = 128;
function corridor(len = 70) {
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

test('undoing line deletion after a day restores stops but not stale rider days', () => {
 const { c, a, b } = corridor(), s = town();
 s.lines = [line([a, b], { riderDays: 7 })]; s.nextLine = 2;
 const e: Edit = { t: 'unline', id: 1 }, pre = beginUndo(c, s, e)!;
 assert.ok(applyEdit(c, s, e).ok); const rec = finishUndo(c, s, pre);
 step(c, s);
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok);
 assert.deepEqual(s.lines[0].stops, [a, b]);
 assert.equal(s.lines[0].riderDays, undefined);
});

test('undoing a new line ignores rider observation changes but still refuses route changes', () => {
 const { c, a, b } = corridor(), s = town();
 const e: Edit = { t: 'line', line: line([a, b], { id: 0 }) }, pre = beginUndo(c, s, e)!;
 assert.ok(applyEdit(c, s, e).ok); const rec = finishUndo(c, s, pre);
 step(c, s);
 assert.notEqual(s.lines[0].riderDays, undefined);
 s.lines[0].stops.reverse();
 assert.equal(applyEdit(c, s, { t: 'undo', rec }).ok, false);
 s.lines[0].stops.reverse();
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok);
 assert.deepEqual(s.lines, []);
});

test('saving an unchanged editor draft preserves observations; changing stops restarts them', () => {
 const { c, a, b } = corridor(), s = town();
 s.lines = [line([a, b], { riderDays: 7 })]; s.nextLine = 2;
 const save = (stops: number[]) => applyEdit(c, s, { t: 'line', line: draftLine({ id: 1, stops }, s.lines, s.nextLine) });
 assert.ok(save([a, b]).ok); assert.equal(s.lines[0].riderDays, 7);
 assert.ok(save([b, a]).ok); assert.equal(s.lines[0].riderDays, undefined);
 assert.ok(save([b, a]).ok); assert.equal(s.lines[0].riderDays, undefined);
});

test('re-saving a line keeps a name longer than the typing limit, such as an English default name', () => {
 const { c, a, b } = corridor(), s = town();
 s.lines = [line([a, b], { name: 'Metro Line 12' })]; s.nextLine = 2;
 assert.ok(applyEdit(c, s, { t: 'line', line: draftLine({ id: 1, stops: [b, a] }, s.lines, s.nextLine) }).ok);
 assert.equal(s.lines[0].name, 'Metro Line 12');
 assert.ok(applyEdit(c, s, { t: 'line', line: { ...s.lines[0], name: 'Riverside Shuttle Loop' } }).ok);
 assert.equal(s.lines[0].name, 'Riverside Sh');
});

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

// An L of streets: homes on the west arm, workshops at the south end of the east arm. Line 1 runs the west arm to the corner,
// line 2 the corner down the east arm; nobody can ride one line all the way.
function ell() {
 const c = new City(N);
 for (let x = 0; x <= 60; x++) c.roads[20*N+x] = 1;
 for (let y = 20; y <= 80; y++) c.roads[y*N+60] = 1;
 for (let x = 4; x < 24; x += 2) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let y = 66; y < 80; y += 2) c.place('factory', 61, y);
 c.place('utility', 30, 18);
 const s1 = c.place('stop', 14, 21, 2)!, s2 = c.place('stop', 58, 21, 2)!, s3 = c.place('stop', 61, 21, 2)!, s4 = c.place('stop', 59, 72, 2)!;
 return { c, l1: line([s1.id, s2.id]), l2: line([s3.id, s4.id], { id: 2, name: '2 路', color: LINE_COLORS[1] }), s: [s1.id, s2.id, s3.id, s4.id] };
}
const commute = (c: City, plan?: ReturnType<typeof planTransit>) => computeTraffic(c, roadAccess(c, 3), () => 28, 3, undefined, roadComponents(c), plan);
test('transfers: home and work on two lines that meet, so some riders change once; the change costs a wait', () => {
 const { c, l1, l2 } = ell(), plan = planTransit(c, [l1, l2]);
 assert.ok(plan.lines.every(l => l.ok));
 assert.ok(plan.xfer[0*2+1].length > 0, 'the corner stops are within walking reach of each other');
 for (const one of [[l1], [l2]]) assert.equal(commute(c, planTransit(c, one)).transit.riders, 0, 'one line alone serves nobody');
 const t = commute(c, plan);
 assert.ok(t.transit.riders > 0 && t.transit.transfers === t.transit.riders, `${t.transit.riders} ride, ${t.transit.transfers} change`);
 assert.deepEqual(t.transit.lines, [t.transit.riders, t.transit.riders], 'each rider boards both lines once');
 // The trip: two rides, the walk between the corner stops, half of each headway and the change itself.
 const seats = new Seats(plan), home = plan.lines[0].stopRoad[0], work = plan.lines[1].stopRoad[1], trip = seats.trip(home, work)!;
 assert.equal(trip.line, 0); assert.equal(trip.next, 1);
 const [a, b] = plan.lines, x = plan.xfer[1];
 const want = BASE_COMMUTE+a.headway/2+b.headway/2+TRANSFER_MINUTES+x[2]*a.mode.walkMinutes+seats.ride(0, 0, x[0])+seats.ride(1, x[1], 1);
 assert.ok(Math.abs(trip.minutes-want) < 1e-9, `${trip.minutes} = ${want}`);
 assert.ok(trip.minutes > seats.ride(0, 0, 1)+seats.ride(1, 0, 1)+BASE_COMMUTE+TRANSFER_MINUTES);
});
test('transfers: at most one change; a full second line sends riders back to their cars', () => {
 const { c, l1, l2, s } = ell();
 // A third line in the middle of the east arm: home on line 1, work only on line 3, which meets line 2 but not line 1.
 const mid = c.place('stop', 59, 45, 2)!, mid2 = c.place('stop', 61, 50, 2)!;
 const l2short = { ...l2, stops: [s[2], mid.id] }, l3 = line([mid2.id, s[3]], { id: 3, name: '3 路', color: LINE_COLORS[2] });
 const plan = planTransit(c, [l1, l2short, l3]), seats = new Seats(plan);
 assert.ok(plan.lines.every(l => l.ok));
 assert.equal(seats.trip(plan.lines[0].stopRoad[0], plan.lines[2].stopRoad[1]), null, 'two changes are not offered');
 const two = planTransit(c, [l1, l2]); two.lines[1].capacity = 5;
 const t = commute(c, two), free = commute(c);
 assert.ok(t.transit.riders <= 5 && t.transit.riders > 0, `${t.transit.riders}`);
 assert.equal(t.commuters, free.commuters, 'nobody vanishes: the rest drive');
});
test('congestion: a bus in a jam is slower; on a bus lane it is not, and cars there get half the avenue', () => {
 const { c, a, b } = corridor(), plan = planTransit(c, [line([a, b])]);
 const free = new Float32Array(N*N); for (let i = 0; i < N*N; i++) if (c.roads[i]) free[i] = 1;
 const jam = new Float32Array(N*N); for (let i = 0; i < N*N; i++) if (c.roads[i]) jam[i] = 3;
 const flowing = new Seats(plan, free, c.roads).ride(0, 0, 1), jammed = new Seats(plan, jam, c.roads).ride(0, 0, 1);
 const tiles = plan.lines[0].at[1]-plan.lines[0].at[0];
 assert.ok(Math.abs(flowing-(tiles*TRANSIT.busMinutes+TRANSIT.dwell)) < 1e-9, 'free flow: the #57 ride');
 assert.ok(Math.abs(jammed-(tiles*TRANSIT.busMinutes*(1+MODES.bus.jam*2)+TRANSIT.dwell)) < 1e-9, `${jammed}`);
 // The same corridor as an avenue with a bus lane along it.
 for (let x = 0; x <= 70; x++) c.roads[20*N+x] = 3;
 const lanes = Array.from({ length: 71 }, (_, x) => 20*N+x), laned = planTransit(c, [line([a, b])], 1, lanes);
 assert.deepEqual(laned.lanes, lanes);
 const jam3 = jam.map(v => v*ROAD_LEVELS[3].time);
 assert.equal(new Seats(laned, jam3, c.roads).ride(0, 0, 1), new Seats(laned, free, c.roads).ride(0, 0, 1), 'a lane ignores the jam');
 assert.ok(new Seats(planTransit(c, [line([a, b])]), jam3, c.roads).ride(0, 0, 1) > new Seats(laned, jam3, c.roads).ride(0, 0, 1));
 assert.equal(carCapacity(3, true), ROAD_LEVELS[3].capacity/2); assert.equal(carCapacity(3), ROAD_LEVELS[3].capacity);
 assert.ok(congestedCost(120, 3, true) > congestedCost(120, 3));
 assert.equal(congestedCost(60, 3, true), ROAD_LEVELS[3].time*(1+.15*(60/80)**4));
 // Buses in their own lane add nothing to the car flow; lanes off an avenue do not count.
 const flow = new Float32Array(N*N); busFlow(laned, flow); assert.equal(flow.reduce((s, v) => s+v, 0), 0);
 c.roads[20*N+5] = 1; assert.equal(planTransit(c, [], 1, lanes).lanes.includes(20*N+5), false);
});
test('bus lanes: only on avenues, toggled by a second drag, pruned with the avenue, undone, saved', () => {
 const { c } = corridor(), s = town(1000);
 assert.match(applyEdit(c, s, { t: 'lane', a: { x: 0, y: 20 }, b: { x: 30, y: 20 } }).msg!, /只能开在大道上/);
 for (let x = 0; x <= 30; x++) c.roads[20*N+x] = 3;
 const locked = { ...s, milestone: 1 }; assert.equal(applyEdit(c, locked, { t: 'lane', a: { x: 0, y: 20 }, b: { x: 30, y: 20 } }).ok, false);
 const e: Edit = { t: 'lane', a: { x: 20, y: 20 }, b: { x: 40, y: 20 } }, pre = beginUndo(c, s, e)!;
 const r = applyEdit(c, s, e); assert.ok(r.ok); assert.match(r.msg!, /不是大道的格子跳过了/);
 const rec = finishUndo(c, s, pre);
 assert.deepEqual(s.lanes, Array.from({ length: 11 }, (_, k) => 20*N+20+k)); assert.equal(s.money, 1000-11*LANE_COST);
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok); assert.deepEqual(s.lanes, []); assert.equal(s.money, 1000);
 assert.ok(applyEdit(c, s, e).ok);
 const off = applyEdit(c, s, { t: 'lane', a: { x: 25, y: 20 }, b: { x: 28, y: 20 } }); assert.ok(off.ok); assert.match(off.msg!, /撤掉/);
 assert.equal(s.lanes.length, 7);
 // Downgrading the avenue under a lane takes the lane with it; undoing the road brings both back.
 const re: Edit = { t: 'road', a: { x: 20, y: 20 }, b: { x: 22, y: 20 }, level: 1 }, rpre = beginUndo(c, s, re)!;
 assert.ok(applyEdit(c, s, re).ok); const rrec = finishUndo(c, s, rpre); assert.equal(s.lanes.length, 4);
 assert.ok(applyEdit(c, s, { t: 'undo', rec: rrec }).ok); assert.equal(s.lanes.length, 7);
 const back = readSave(toStored({ city: c.serialize(), sim: s, savedAt: 1 }));
 assert.deepEqual(back.sim.lanes, s.lanes);
 assert.throws(() => readSave(toStored({ city: c.serialize(), sim: { ...s, lanes: [-1] }, savedAt: 1 })));
 // Free build: painting costs nothing that sticks.
 const f = { ...town(), free: 1 }; pinFree(f); const m = f.money;
 assert.ok(applyEdit(c, f, { t: 'lane', a: { x: 0, y: 20 }, b: { x: 10, y: 20 } }).ok); assert.equal(f.money, m);
});
test('save 23: a version-22 save loads with no lanes and its lines run two buses, day by day as before', () => {
 assert.ok(SAVE_VERSION >= 23); // 24: trams (#108 step 2), see tests/transit-tram.test.ts
 const { c, a, b } = corridor(), s = town(); s.lines = [line([a, b])]; s.nextLine = 2;
 const { lanes: _l, ...oldSim } = structuredClone(s), old = { ...toStored({ city: c.serialize(), sim: s, savedAt: 1 }), version: 22, sim: oldSim };
 const up = migrate(structuredClone(old), 23); assert.equal(up.version, 23); assert.deepEqual((up.sim as SimState).lanes, []);
 const g = readSave(structuredClone(old)); assert.deepEqual(g.sim.lanes, []); assert.equal(g.sim.lines[0].vehicles, undefined);
 assert.equal(planTransit(c, g.sim.lines, g.sim.budget).lines[0].buses, vehiclesFor(MODES.bus, g.sim.budget));
});
// Re-pinned for #108 step 1: buses now feel half of a jam, and riders can change lines once. On main (cef4ad8) this same
// corridor town gave { h: 2068976017, pop: 81, money: 56195, rng: -1009497665 } over 60 days (about 31 riders a day; now 26).
// Re-pinned for #111 step 3 (age-differentiated workforce, service loads, commodity demand, and 5-need happiness weights):
// was { h: 4026940046, pop: 81, money: 56179, rng: -1009497665 }.
// Re-pinned for #111 step 4 (household savings drawdown and wealth tier modifiers): was { h: 835597093, pop: 70, money: 56159, rng: 1889988605 }.
test('fingerprint: a corridor town with one bus line, 60 days', () => {
 FESTIVAL.effects = false;
 try {
  const { c, a, b } = corridor(), s = { ...newState(7), money: 50000, milestone: 2, lines: [line([a, b])], nextLine: 2 };
  let h = 0;
  for (let d = 0; d < 60; d++) { step(c, s, true, undefined, () => 0);
   const v = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
   for (const ch of v) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; }
 // #112 step 5: above-¥30,000 balances now earn reserve interest; #233 B.2 adds remainder accumulation & captive bus share (pop & rng unchanged).
  assert.deepEqual({ h, pop: s.pop, money: s.money, rng: s.rng }, { h: 3362767848, pop: 63, money: 56185, rng: -1311570079 });
 } finally { FESTIVAL.effects = true; }
});
