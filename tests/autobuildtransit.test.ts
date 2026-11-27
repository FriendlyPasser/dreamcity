import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { newState, analyze, step, type SimState } from '../src/sim';
import { applyEdit, type Edit } from '../src/edits';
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
function drive(city: City, sim: SimState, calls: number, spare = (s: SimState) => s.money) {
 const edits: Edit[] = [];
 for (let k = 0; k < calls; k++) {
  const e = transitStep(city, sim, analyze(city, sim), spare(sim)); if (!e) break;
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

test('a bus line on a 大道 gets a bus lane, and buses until it has room for its riders', () => {
 const { city, sim } = corridor('bus', 3);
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
