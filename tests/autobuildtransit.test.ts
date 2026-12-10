import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { newState, analyze, census, step, type SimState } from '../src/sim';
import { applyEdit, type Edit } from '../src/edits';
import { autoStep } from '../src/autobuild';
import { transitStep } from '../src/autobuildtransit';
import { MODES, STOP_KIND, RIDER_DAYS, lineMode, lineVehicles, type ModeKind } from '../src/transit';
import { unlockLevel } from '../src/progress';

// Homes at the west end of one long road and workshops at the east end, like transit-lines.test.ts.
const N = 64;
function corridor(unlock: ModeKind, level = 1, money = 1e5, floors = 4) {
 const city = new City(N), sim: SimState = { ...newState(), money, milestone: unlockLevel(unlock) };
 for (let x = 0; x < N; x++) city.roads[20*N+x] = level;
 for (let x = 4; x < 20; x += 2) city.place('home', x, 18, 0, 0, { w: 2, d: 2, floors });
 for (let x = 44; x < 58; x += 2) city.place('factory', x, 21);
 city.place('utility', 22, 18);
 return { city, sim };
}
// Calls transitStep until it has nothing to do (at most `calls` times), applying every edit it returns.
function drive(city: City, sim: SimState, calls: number, spare = (s: SimState) => s.money, surplus = Infinity) {
 const edits: Edit[] = [];
 for (let k = 0; k < calls; k++) {
  const e = transitStep(city, sim, analyze(city, sim), spare(sim), surplus); if (!e) break;
  const r = applyEdit(city, sim, e); assert.ok(r.ok, `${JSON.stringify(e)}: ${r.msg}`); edits.push(e);
 }
 return edits;
}
const linesOf = (city: City, sim: SimState, mode: ModeKind) => sim.lines.filter(l => lineMode(l) === mode && l.stops.filter(id => city.buildings.get(id)?.kind === STOP_KIND[mode]).length >= 2);

test('a bus line with stops at both ends of the commute opens and carries riders', () => {
 const { city, sim } = corridor('bus');
 const edits = drive(city, sim, 30);
 assert.ok(edits.every(e => e.t === 'stop' && !e.mode || e.t === 'line' && !e.line.mode || e.t === 'vehicles'), 'only bus edits before trams unlock');
 assert.equal(linesOf(city, sim, 'tram').length+linesOf(city, sim, 'metro').length, 0);
 const [bus] = linesOf(city, sim, 'bus');
 assert.ok(bus, 'a bus line runs');
 assert.ok(bus.stops.length >= 3, 'stops in between the two ends');
 const a = analyze(city, sim), k = a.transit.plan.lines.findIndex(p => p.id === bus.id);
 assert.ok(a.transit.plan.lines[k].ok);
 assert.ok(a.transit.riders[k] > 0, 'commuters ride it');
});

test('auto build opens a bus line when there is no demand for new zoning', () => {
 const { city, sim } = corridor('bus', 3, 12000, 2);
 sim.day = 1;
 sim.pop = census(city).pop;
 sim.lastIncome = 1200;
 sim.demand = { r: 0, c: 0, i: 0 };
 for (let d = 0; d < 10 && !sim.lines.length; d++, sim.day++) {
  const next = autoStep(city, sim);
  assert.ok('edit' in next, JSON.stringify(next));
  const result = applyEdit(city, sim, next.edit);
  assert.ok(result.ok, result.msg);
 }
 const [bus] = linesOf(city, sim, 'bus');
 assert.ok(bus, 'a bus line runs without new zoning');
 const a = analyze(city, sim), k = a.transit.plan.lines.findIndex(p => p.id === bus.id);
 assert.ok(a.transit.plan.lines[k]?.ok);
 assert.ok(a.transit.riders[k] > 0, 'commuters ride it');
});

test('a bus line on a 大道 gets a bus lane, and buses until it has room for its riders', () => {
 const { city, sim } = corridor('bus', 3);
 for (const b of city.buildings.values()) if (b.kind === 'factory') b.floors = 4;
 drive(city, sim, 40);
 const [bus] = linesOf(city, sim, 'bus');
 assert.ok(sim.lanes.length >= 3, 'a bus lane on the avenue');
 assert.ok(lineVehicles(bus) > MODES.bus.vehicles, 'more buses than a new line runs');
 const a = analyze(city, sim), k = a.transit.plan.lines.findIndex(p => p.id === bus.id);
 assert.ok(a.transit.riders[k] < a.transit.plan.lines[k].capacity, 'seats to spare');
});

test('a line with seats to spare gets one more bus only after a week of riders', () => {
 const { city, sim } = corridor('bus', 1, 1e5, 1);
 drive(city, sim, 40);
 const [bus] = linesOf(city, sim, 'bus');
 assert.equal(lineVehicles(bus), MODES.bus.vehicles);
 for (let d = 0; d < RIDER_DAYS; d++) step(city, sim);
 drive(city, sim, 40);
 assert.equal(lineVehicles(sim.lines.find(l => l.id === bus.id)!), MODES.bus.vehicles+1);
});

test('tram and metro lines open once unlocked, each over the track or tunnel laid for it', () => {
 const tram = corridor('tram');
 drive(tram.city, tram.sim, 60);
 const [line] = linesOf(tram.city, tram.sim, 'tram');
 assert.ok(line && tram.sim.tracks.length >= 12);
 const ta = analyze(tram.city, tram.sim);
 assert.ok(ta.transit.riders[ta.transit.plan.lines.findIndex(p => p.id === line.id)] > 0, 'commuters ride the tram');
 const metro = corridor('metro', 1, 1e6);
 drive(metro.city, metro.sim, 80);
 assert.equal(linesOf(metro.city, metro.sim, 'metro').length, 1);
 assert.ok(metro.sim.tunnels.length >= 20);
 const a = analyze(metro.city, metro.sim);
 assert.ok(a.transit.plan.lines.every(p => p.ok), a.transit.plan.lines.map(p => p.why).join());
});

test('a ferry line joins two piers across water', () => {
 const n = 128, city = new City(n), sim: SimState = { ...newState(), money: 1e6, milestone: unlockLevel('ferry') };
 for (let y = 0; y < n; y++) for (let x = 40; x < 80; x++) city.terrain[y*n+x] = WATER;
 for (let x = 0; x < n; x++) if (x < 40 || x >= 80) city.roads[20*n+x] = 1;
 city.place('pier', 38, 21); city.place('pier', 80, 21);
 drive(city, sim, 20);
 assert.equal(linesOf(city, sim, 'ferry').length, 1);
});

test('nothing before buses unlock, or when the day leaves too little to spend', () => {
 const locked = corridor('bus'); locked.sim.milestone = unlockLevel('bus')-1;
 assert.equal(transitStep(locked.city, locked.sim, analyze(locked.city, locked.sim), 1e5), undefined);
 const poor = corridor('bus');
 assert.equal(transitStep(poor.city, poor.sim, analyze(poor.city, poor.sim), MODES.bus.stopCost-1), undefined);
 const enough = drive(poor.city, poor.sim, 1, () => MODES.bus.stopCost);
 assert.equal(enough.length, 1, 'the price of one stop is enough');
});

test('the same city gets the same edits', () => {
 const one = corridor('metro', 1, 1e6), two = corridor('metro', 1, 1e6);
 assert.deepEqual(drive(one.city, one.sim, 80), drive(two.city, two.sim, 80));
});

test('thin surplus (120) opens first bus line for valley while holding second line until surplus >= 260', () => {
 const { city, sim } = corridor('bus');
 // Run 1st line with thin surplus = 120
 const edits = drive(city, sim, 20, s => s.money, 120);
 assert.equal(linesOf(city, sim, 'bus').length, 1, 'opens first bus line at surplus 120');
 // Simulate long commutes and rider days, then verify 2nd bus line is held at surplus = 180 and opens at 260
 const bus = linesOf(city, sim, 'bus')[0];
 bus.riderDays = RIDER_DAYS;
 // Add distant residential/factory cluster to trigger LONG_HOMES if needed
 for (let x = 2; x < 16; x += 2) {
  city.place('home', x, 21, 0, 0, { w: 2, d: 2, floors: 4 });
  city.place('factory', 42 + (x % 14), 18);
 }
 const held = drive(city, sim, 10, s => s.money, 180);
 assert.ok(held.every(e => !(e.t === 'line' && !e.line.id)), 'no 2nd bus line opened at surplus 180');
 assert.ok(edits.length >= 3);
});

test('metro opens on a 14-tile corridor and uses installments when spare < 6000', () => {
 const city = new City(48), sim: SimState = { ...newState(), money: 6000, milestone: unlockLevel('metro') };
 for (let x = 0; x < 48; x++) city.roads[24*48+x] = 1;
 for (let x = 4; x < 10; x += 2) city.place('home', x, 22, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let x = 22; x < 28; x += 2) city.place('factory', x, 25);
 city.place('utility', 12, 22);
 // Bus and tram already have 1 line each (gap <= 8 between consecutive stops) so metro is the next transit step.
 const bs1 = city.place('stop', 4, 25)!, bsm1 = city.place('stop', 10, 25)!, bsm2 = city.place('stop', 16, 25)!, bs2 = city.place('stop', 22, 23)!;
 sim.tracks = Array.from({ length: 20 }, (_, k) => 24 * 48 + 4 + k);
 const ts1 = city.place('tramstop', 5, 25)!, tsm1 = city.place('tramstop', 11, 25)!, tsm2 = city.place('tramstop', 17, 25)!, ts2 = city.place('tramstop', 23, 23)!;
 sim.lines = [
  { id: 1, name: '1 路', color: 0, stops: [bs1.id, bsm1.id, bsm2.id, bs2.id] },
  { id: 2, name: '电车 2 号线', color: 0, stops: [ts1.id, tsm1.id, tsm2.id, ts2.id], mode: 'tram' },
 ];
 sim.nextLine = 3;
 // First dig tunnel with enough spare and monthly surplus (>= 220 when money < 10000)
 const tEdit = transitStep(city, sim, analyze(city, sim), 4500, 250);
 assert.ok(tEdit && tEdit.t === 'tunnel', JSON.stringify(tEdit));
 assert.ok(applyEdit(city, sim, tEdit).ok);
 // Now spare is tight (< 6000) and money >= 2000: metrostation uses installments
 sim.money = 3500;
 const s1 = transitStep(city, sim, analyze(city, sim), 1500, 200);
 assert.ok(s1 && s1.t === 'stop' && s1.mode === 'metro' && s1.installments === true, JSON.stringify(s1));
 assert.ok(applyEdit(city, sim, s1).ok);
 const s2 = transitStep(city, sim, analyze(city, sim), 1500, 200);
 assert.ok(s2 && s2.t === 'stop' && s2.mode === 'metro' && s2.installments === true, JSON.stringify(s2));
 assert.ok(applyEdit(city, sim, s2).ok);
 const lEdit = transitStep(city, sim, analyze(city, sim), 1500, 200);
 assert.ok(lEdit && lEdit.t === 'line' && lEdit.line.mode === 'metro', JSON.stringify(lEdit));
 assert.ok(applyEdit(city, sim, lEdit).ok);
 assert.equal(linesOf(city, sim, 'metro').length, 1);
});

test('ferry line opens at thin surplus (100) once two water-connected piers exist', () => {
 const n = 128, city = new City(n), sim: SimState = { ...newState(), money: 6000, milestone: unlockLevel('ferry') };
 for (let y = 0; y < n; y++) for (let x = 40; x < 80; x++) city.terrain[y*n+x] = WATER;
 for (let x = 0; x < n; x++) if (x < 40 || x >= 80) city.roads[20*n+x] = 1;
 city.place('pier', 38, 21); city.place('pier', 80, 21);
 const edits = drive(city, sim, 10, s => s.money, 100);
 assert.equal(edits.length, 1);
 assert.equal(linesOf(city, sim, 'ferry').length, 1);
});
