import { reserveInterest } from '../src/installments';
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, occOf, uses } from '../src/core';
import { transitDistrict } from '../src/balance';
import { analyze, step } from '../src/sim';
import { FARE, type Funding } from '../src/funding';
import { MODES, TRANSIT, countTransitDay, noTransitBook, settledTransitFares, journeyFare, fareRidership, transitFares, planTransit, Seats, type ModeKind } from '../src/transit';
import { ledgerReport } from '../src/ledger';
import { lang, messageIn } from '../src/i18n';
import { lineListHtml } from '../src/transitui';
import { transitRows } from '../src/inspect';
import { decodeSaveFile, encodeSaveFile, migrate, readSave, SAVE_VERSION, toStored } from '../src/savefile';
import { settleDailySavings, setWealthTier } from '../src/wealth';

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

test('fare settlement and projection support a single sampled day across all fare policies', () => {
 for (const setup of ['bus', 'tram', 'metro'] as const) for (const policy of policies) {
  const { city, sim } = transitDistrict(5000, setup); sim.day = 29; sim.funding.fare = policy;
  const { analysis } = step(city, sim), t = analysis.traffic.transit;
  assert.equal(sim.ledger.fares, transitFares(analysis.transit.plan, t.riders/30, t.lines.map(n => n/30), policy).income);
  assert.equal(ledgerReport(city, sim, analysis).mtd.projectedIncome, sim.ledger.tax+transitFares(analysis.transit.plan, t.riders, t.lines, policy).income+reserveInterest(sim.money, sim.free));
 }
 const { city, sim } = transitDistrict(5000, 'metro'), a = analyze(city, sim);
 assert.equal(ledgerReport(city, sim).mtd.projectedIncome, transitFares(a.transit.plan, a.traffic.transit.riders, a.traffic.transit.lines, sim.funding.fare).income+reserveInterest(sim.money, sim.free));
});

test('monthly fares and subsidy use sampled days including days without service, retaining removed line boardings', () => {
 const { city, sim } = transitDistrict(5000, 'metro');
 sim.day = 28; sim.funding.fare = 'half';
 const a = step(city, sim).analysis, t = a.traffic.transit;
 assert.ok(t.riders > 0);
 assert.ok(a.transit.plan.lines.some((l, i) => l.mode.fare > 0 && t.lines[i] > 0));
 assert.equal(sim.book.transitDays, 1);
 assert.equal(sim.book.ridersSum, t.riders);
 assert.deepEqual(sim.book.boardingsSum, Object.fromEntries(a.transit.plan.lines.flatMap((l, i) =>
  t.lines[i] > 0 ? [[`${l.kind}:${l.id}`, t.lines[i]]] : [])));
 sim.lines = []; sim.funding.fare = 'free';
 const before = ledgerReport(city, sim, analyze(city, sim));
 const forOneDay = transitFares(a.transit.plan, t.riders/30, t.lines.map(n => n/30), 'half');
 assert.equal(before.mtd.projectedIncome, Math.round((sim.book.r+sim.book.b)*30)+forOneDay.income+reserveInterest(sim.money, sim.free));
 const expected = forOneDay;
 const final = step(city, sim);
 assert.equal(final.analysis.traffic.transit.riders, 0);
 assert.equal(sim.ledger.fares, expected.income);
 assert.equal(sim.ledger.funding?.fare, expected.subsidy);
 assert.equal(sim.history.at(-1)?.detail?.fares, expected.income);
 const report = ledgerReport(city, sim, final.analysis);
 assert.equal(report.incomeRows.find(r => r.id === 'fares')?.items[0].meta, messageIn(lang, '每天按当天的客流和票价计入'));
 assert.equal(report.expenseRows.find(r => r.id === 'funding-fare')?.items[0].meta, messageIn(lang, '每天按当天的票价计算补贴'));
 assert.deepEqual(sim.book, { r: 0, b: 0, w: 0, days: 0, ...noTransitBook() });
});

test('the last day switching to free does not reprice the preceding 29 days', () => {
 const plan = planTransit(new City(32), []);
 let book = noTransitBook();
 for (let day = 0; day < 30; day++) book = countTransitDay(book, plan, 100, [], day === 29 ? 'free' : 'full');
 assert.equal(book.fareIncomeSum/30, 2900/30);
 assert.equal(book.fareSubsidySum/30, 100/30);
 assert.deepEqual(settledTransitFares(book), { income: 97, subsidy: 3 });
});

test('v50 and v51 migrations start a separate transit sample and current saves retain it mid-month', () => {
 const { city, sim } = transitDistrict(5000, 'tram');
 sim.day = 10;
 step(city, sim);
 const stored = toStored({ city: city.serialize(), sim, savedAt: 0 });
 const { transitDays, ridersSum, boardingsSum, fareIncomeSum: _income, fareSubsidySum: _subsidy, ...oldBook } = stored.sim.book;
 assert.ok(transitDays > 0 && ridersSum > 0 && Object.keys(boardingsSum).length > 0);
 assert.equal(SAVE_VERSION, 66);
 assert.deepEqual(decodeSaveFile(encodeSaveFile(stored)).sim.book, sim.book);
 assert.deepEqual(readSave({ ...stored, version: 61, sim: { ...stored.sim, book: { ...oldBook, transitDays, ridersSum, boardingsSum } } }).sim.book, sim.book);
 for (const version of [50, 51]) {
  const legacy = { ...stored, version, sim: { ...stored.sim, book: oldBook } };
  const migrated = migrate(legacy) as typeof stored;
  assert.deepEqual(migrated.sim.book, { ...oldBook, ...noTransitBook() });
  assert.deepEqual(readSave(legacy).sim.book, migrated.sim.book);
 }
 for (const [field, value] of [['transitDays', -1], ['ridersSum', -1], ['boardingsSum', { 'tram:2': -1 }], ['fareIncomeSum', -1], ['fareSubsidySum', Infinity]] as const) {
  assert.throws(() => readSave({ ...stored, sim: { ...sim, book: { ...sim.book, [field]: value } } }), new RegExp(`book\\.${field}`));
 }
});

test('bus discounts raise poor riders’ savings by reducing their daily share of the monthly pass', () => {
 const samples = (['full', 'half', 'free'] as const).map(fare => {
  const { city, sim } = transitDistrict(5000, 'bus');
  sim.funding.fare = fare;
  for (const b of city.buildings.values()) if (b.kind === 'home') { setWealthTier(b, 'poor'); city.setSavings(b.id, 5); }
  const a = analyze(city, sim);
  for (const [id, home] of a.econ.homes) {
   const n = a.traffic.employment.homes.get(id)?.bus ?? 0;
   assert.equal(home.transitSpend, n*journeyFare(['bus'], fare)/30);
   const b = city.buildings.get(id)!;
   assert.equal(home.net, (home.income-home.tax-home.spend-home.transitSpend)/(uses(b).r*occOf(b)));
  }
  settleDailySavings(city, a.econ.homes);
  return { city, a };
 });
 const [full, half, free] = samples;
 const rider = [...full.a.econ.homes].find(([id, home]) => {
  const discounted = half.a.econ.homes.get(id)!;
  return discounted.transitSpend > 0 && discounted.transitSpend < home.transitSpend &&
   samples.every(({ a }) => {
    const priced = a.econ.homes.get(id)!;
    return priced.income === home.income && priced.tax === home.tax && priced.spend === home.spend;
   });
 });
 assert.ok(rider, 'fixture has a poor rider with other household finances unchanged');
 const [id] = rider;
 assert.ok(free.city.savingsOf(id) > half.city.savingsOf(id));
 assert.ok(half.city.savingsOf(id) > full.city.savingsOf(id));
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
