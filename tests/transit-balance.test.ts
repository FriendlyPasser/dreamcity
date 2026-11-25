import test from 'node:test';
import assert from 'node:assert/strict';
import { commuteDistrict, transitDistrict, transitBalance, transitMonth, TRANSIT_POPULATIONS, TRANSIT_SETUPS } from '../src/balance';
import { census, analyze, step, maxFloors, migrantRoom } from '../src/sim';
import { planTransit } from '../src/transit';
import { ledgerReport } from '../src/ledger';
import { loadScenario, measureSim } from '../src/perf';

test('three well-sited bus lines improve commuting, satisfaction and room for newcomers in the same 3,600-person city', () => {
 const run = (bus: boolean) => {
  const { city, sim } = commuteDistrict(bus);
  assert.equal(census(city).pop, 3600);
  const start = { demand: sim.demand, happiness: sim.happiness };
  const { analysis } = step(city, sim);
  return { start, sim, riders: analysis.traffic.transit.lines };
 };
 const none = run(false), bus = run(true);
 assert.equal(none.sim.riders, 0);
 assert.equal(bus.riders.length, 3);
 assert.ok(bus.riders.every(n => n >= 100));
 assert.ok(none.sim.commute-bus.sim.commute >= 5);
 assert.ok(bus.sim.happiness-none.sim.happiness >= .02);
 assert.ok(bus.sim.migrants > none.sim.migrants);
 assert.ok(migrantRoom(none.start, 1, 0, 1, bus.sim.commute) > migrantRoom(none.start, 1, 0, 1, none.sim.commute));
});

test('transit districts hold exact populations, deterministic land use and usable networks', () => {
 for (const population of [...TRANSIT_POPULATIONS, 8800]) for (const setup of TRANSIT_SETUPS) {
  const { city, sim } = transitDistrict(population, setup), other = transitDistrict(population, setup);
  assert.equal(census(city).pop, population);
  assert.ok([...city.buildings.values()].filter(b => ['home', 'factory', 'shop'].includes(b.kind)).every(b => b.floors <= maxFloors(b) && (b.occ ?? 0) <= 1));
  assert.deepEqual(city.serialize(), other.city.serialize()); assert.deepEqual(sim, other.sim);
  const plan = planTransit(city, sim.lines, sim.budget, sim.lanes, sim.tracks, sim.tunnels);
  assert.ok(plan.lines.every(l => l.ok), plan.lines.map(l => l.why).join('; '));
  assert.equal(plan.lines.filter(l => l.kind === 'bus').length, setup === 'bus' ? 6 : 4);
  assert.equal(plan.lines.filter(l => l.kind === 'tram').length, setup === 'bus' ? 0 : 2);
  assert.equal(plan.lines.filter(l => l.kind === 'metro').length, setup === 'metro' ? 2 : 0);
  assert.ok(plan.lines.every(l => l.buses <= 8));
 }
});

test('balance measurements reconcile to the ledger and count unique passengers separately from transfers', () => {
 for (const population of TRANSIT_POPULATIONS) for (const setup of TRANSIT_SETUPS) {
  const r = transitBalance(population, setup);
  for (const v of [r.commute, r.monthlyNet, r.pcuTiles, r.peakLoad, r.capital]) assert.ok(Number.isFinite(v));
  assert.ok(r.commuters > 0); assert.ok(r.riders >= 0 && r.riders <= r.commuters);
  assert.ok(r.transfers >= 0 && r.transfers <= r.riders);
  assert.equal(r.operatingNet, r.fares-r.upkeep); assert.equal(r.share, r.riders/r.commuters);
  assert.ok(Math.abs(r.lineRiders.reduce((sum, n) => sum+n, 0)-r.riders-r.transfers) < .001);
 }
 const { city, sim } = transitDistrict(5000, 'metro'), a = analyze(city, sim);
 assert.equal(transitBalance(5000, 'metro').monthlyNet, ledgerReport(city, sim, a).mtd.projectedNet);
 sim.lines = []; sim.tracks = []; sim.tunnels = [];
 assert.equal(analyze(city, sim).traffic.transit.riders, 0);
});

test('multimodal perf measures a fixed populated checkpoint with real riders in every mode and transfers', () => {
 const { city, sim, fixed } = loadScenario('multimodal'), a = analyze(city, sim);
 assert.equal(fixed, true); assert.ok(a.traffic.transit.transfers > 0);
 for (const mode of ['bus', 'tram', 'metro']) {
  assert.ok(a.transit.plan.lines.some((l, k) => l.kind === mode && a.traffic.transit.lines[k] > 0), mode);
 }
 const m = measureSim('multimodal', 2, 3);
 const first = step(city, sim);
 assert.equal(m.pop, sim.pop);
 assert.ok(first.analysis.traffic.transit.transfers > 0);
 assert.ok(m.step.p50 > 0 && m.advance.p50 > 0);
 assert.ok(m.snap.analysisBytes > 0);
});

test('natural month reports actual settled surplus and daily-average commutes', () => {
 const { city, sim } = transitDistrict(2000, 'bus');
 let commute = 0;
 for (let day = 0; day < 30; day++) commute += step(city, sim).analysis.traffic.avgCommute;
 const month = transitMonth(2000, 'bus');
 assert.equal(month.endPopulation, sim.pop); assert.equal(month.commute, commute/30);
 assert.equal(month.monthlyNet, sim.lastIncome-sim.lastUpkeep);
 assert.equal(month.upkeep, sim.ledger.transit); assert.equal(month.fares, sim.ledger.fares);
});

test('transit district rejects invalid populations and supports a small non-round population', () => {
 for (const population of [0, -1, 8801, NaN, Infinity, 2000.5]) assert.throws(() => transitDistrict(population, 'bus'), RangeError);
 assert.equal(census(transitDistrict(101, 'bus').city).pop, 101);
});

test('cost rotation: bus at 2000, tram at 5000, metro at 8000 win by at least 300 or 5%', () => {
 for (const [i, population] of TRANSIT_POPULATIONS.entries()) {
  const nets = TRANSIT_SETUPS.map(setup => transitBalance(population, setup).monthlyNet), winner = nets[i];
  for (const [k, net] of nets.entries()) if (k !== i) {
   const required = Math.max(300, .05*Math.max(Math.abs(winner), Math.abs(net)));
   assert.ok(winner-net >= required, `${population}: ${winner} - ${net} >= ${required}`);
  }
 }
});

test('small cities carry real bus riders and tram wins across a wider 3,000-5,000 window', () => {
 for (const pop of [1000, 1500, 2000]) {
  const b = transitBalance(pop, 'bus');
  assert.ok(b.riders > 0, `${pop}: expected >0 bus riders, got ${b.riders}`);
 }
 for (const pop of [3000, 4000, 5000]) {
  const b = transitBalance(pop, 'bus').monthlyNet;
  const t = transitBalance(pop, 'tram').monthlyNet;
  const m = transitBalance(pop, 'metro').monthlyNet;
  assert.ok(t > b && t > m, `${pop}: tram (${t}) should beat bus (${b}) and metro (${m})`);
 }
});
