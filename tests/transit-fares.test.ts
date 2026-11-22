import { reserveInterest } from '../src/installments';
import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { transitDistrict } from '../src/balance';
import { analyze, step } from '../src/sim';
import { FARE, type Funding } from '../src/funding';
import { MODES, TRANSIT, journeyFare, fareRidership, transitFares, planTransit, Seats, type ModeKind } from '../src/transit';
import { ledgerReport } from '../src/ledger';
import { lineListHtml } from '../src/transitui';
import { transitRows } from '../src/inspect';

const policies: Funding['fare'][] = ['free', 'half', 'full', 'raised'];

test('fares: base once per journey, surcharge on every boarding, including transfers', () => {
 const { city, sim } = transitDistrict(5000, 'metro'), plan = analyze(city, sim).transit.plan;
 const bus = plan.lines.find(l => l.kind === 'bus')!, tram = plan.lines.find(l => l.kind === 'tram')!, metro = plan.lines.find(l => l.kind === 'metro')!;
 assert.equal(MODES.bus.fare, 0);
 for (const policy of policies) {
  const base = TRANSIT.fare*FARE[policy].multiplier;
  assert.equal(journeyFare(['bus', 'bus'], policy), base);
  assert.equal(journeyFare(['bus', 'tram'], policy), base+MODES.tram.fare);
  assert.equal(journeyFare(['tram', 'metro'], policy), base+MODES.tram.fare+MODES.metro.fare);
  assert.equal(journeyFare(['tram', 'tram'], policy), base+2*MODES.tram.fare);
  const fares = transitFares({ ...plan, lines: [bus, tram, metro] }, 100, [30, 80, 20], policy);
  assert.deepEqual(fares, { income: Math.round(100*base+80*MODES.tram.fare+20*MODES.metro.fare), subsidy: Math.round(100*Math.max(0, TRANSIT.fare-base)) });
  assert.equal(transitFares({ ...plan, lines: [bus, bus] }, 100, [100, 100], policy).income, Math.round(100*base));
 }
});

test('fares: empty journeys, no lines and invalid lines never collect a surcharge', () => {
 const empty = planTransit(new City(32), []);
 for (const policy of policies) {
  assert.equal(journeyFare([], policy), 0);
  assert.deepEqual(transitFares(empty, 0, [], policy), { income: 0, subsidy: 0 });
 }
 const { city, sim } = transitDistrict(2000, 'metro'), plan = analyze(city, sim).transit.plan;
 const broken = { ...plan, lines: plan.lines.map(l => ({ ...l, ok: false })) };
 assert.deepEqual(transitFares(broken, 0, broken.lines.map(() => 100), 'full'), { income: 0, subsidy: 0 });
});

test('elasticity: bus policy anchors unchanged; total price is continuous and monotonically discourages transit', () => {
 for (const policy of policies) assert.equal(fareRidership(journeyFare(['bus'], policy)), FARE[policy].ridership);
 let previous = Infinity;
 for (let cents = 0; cents <= 10000; cents++) {
  const response = fareRidership(cents/100);
  assert.ok(response > 0 && response <= previous); previous = response;
 }
 for (const mode of ['bus', 'tram', 'metro', 'ferry'] as ModeKind[]) {
  const rows = policies.map(policy => fareRidership(journeyFare([mode], policy)));
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i-1] > rows[i], mode);
 }
 assert.ok(fareRidership(journeyFare(['tram', 'metro'])) < fareRidership(journeyFare(['metro'])));
 for (const price of [-1, NaN, Infinity]) assert.throws(() => fareRidership(price), RangeError);
});

test('elasticity reaches boarding decisions for bus, tram and metro, not only bus-involved journeys', () => {
 const { city, sim } = transitDistrict(5000, 'metro'), plan = analyze(city, sim).transit.plan;
 for (const kind of ['bus', 'tram', 'metro']) {
  const line = plan.lines.find(l => l.kind === kind)!, single = { ...plan, lines: [{ ...line, capacity: 1e9 }], xfer: [[]] };
  const rows = policies.map(policy => {
   const seats = new Seats(single, undefined, undefined, policy);
   return seats.board(line.stopRoad[0], line.stopRoad.at(-1)!, 10000, 1000)?.n ?? 0;
  });
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i-1] > rows[i], `${kind}: ${rows}`);
 }
});

test('fare settlement equals projection and charges the last day, across all fare policies', () => {
 for (const setup of ['bus', 'tram', 'metro'] as const) for (const policy of policies) {
  const { city, sim } = transitDistrict(5000, setup); sim.day = 29; sim.funding.fare = policy;
  const { analysis } = step(city, sim), t = analysis.traffic.transit;
  assert.equal(sim.ledger.fares, transitFares(analysis.transit.plan, t.riders, t.lines, policy).income);
  assert.equal(ledgerReport(city, sim, analysis).mtd.projectedIncome, sim.ledger.tax+sim.ledger.fares+reserveInterest(sim.money, sim.free));
 }
 const { city, sim } = transitDistrict(5000, 'metro'), a = analyze(city, sim);
 assert.equal(ledgerReport(city, sim).mtd.projectedIncome, transitFares(a.transit.plan, a.traffic.transit.riders, a.traffic.transit.lines, sim.funding.fare).income+reserveInterest(sim.money, sim.free));
});

test('line and station cards display the boarding surcharge for each mode', () => {
 const { city, sim } = transitDistrict(5000, 'metro'), a = analyze(city, sim);
 const html = lineListHtml(sim.lines, a.transit.plan, a.traffic.transit.lines);
 for (const kind of ['bus', 'tram', 'metro'] as const) {
  assert.ok(html.includes(`月票 +¥${MODES[kind].fare}/段`));
  const line = a.transit.plan.lines.find(l => l.kind === kind)!;
  assert.ok(transitRows(city, a, city.buildings.get(line.stops[0])!, []).some(([, text]) => text.includes(`月票附加 ¥${MODES[kind].fare}/段`)));
 }
 assert.equal(lineListHtml([], null, null), '');
});
