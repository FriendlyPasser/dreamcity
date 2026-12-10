import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo } from '../src/core';
import { newState, step, analyze, type SimState } from '../src/sim';
import { computeTraffic, restoreCommutePricing, roadAccess, roadComponents, parkingPenalty, PARKING_PENALTY, type TrafficReprice } from '../src/traffic';
import { packCommute, unpackCommute } from '../src/commutesave';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { planTransit, planLine, vehiclesFor, MODES, TRANSIT, LINE_COLORS, MAX_LINES, Seats, busShare, captiveTransitShare, CAPTIVE_TRANSIT, tramShopRoads, TRAM_SHOP_BONUS, TRAM_SHOP_MIN_RIDERS, TRAM_SHOP_FULL_RIDERS } from '../src/transit';
import { toggleStop, draftLine, draftText, lineListHtml, routeColors } from '../src/transitui';
import { readSave, loadCity, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { MILESTONES } from '../src/progress';
import { SimHost, BuildingMirror, type Snapshot } from '../src/simhost';
import { DAY_MS } from '../src/sim';
import { busFares } from '../src/funding';

// Buses (#57). Homes on the west end of a long street, workshops on the east end, a stop at each end.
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
const residents = () => 28;
const ride = (c: City, stops: number[], budget = 1) => planTransit(c, [{ id: 1, name: '1 路', color: LINE_COLORS[0], stops }], budget);
const traffic = (c: City, plan?: ReturnType<typeof ride>) => computeTraffic(c, roadAccess(c, 3), residents, 3, undefined, roadComponents(c), plan);

test('transit: a line along the corridor takes commuters off the road and shortens the average commute', () => {
 const { c, a, b } = corridor(), plan = ride(c, [a, b]);
 const l = plan.lines[0];
 assert.ok(l.ok, l.why); assert.equal(l.stops.length, 2); assert.equal(l.path[0], l.stopRoad[0]); assert.equal(l.path.at(-1), l.stopRoad[1]);
 assert.equal(l.buses, vehiclesFor(MODES.bus, 1)); assert.equal(l.capacity, l.runs*TRANSIT.capacity);
 const car = traffic(c), bus = traffic(c, plan), mid = 20*N+45;
 assert.ok(bus.transit.riders > 0, 'some commuters ride');
 assert.equal(bus.transit.riders, bus.transit.lines[0]);
 assert.ok(bus.flow[mid] < car.flow[mid], `road flow ${bus.flow[mid]} < ${car.flow[mid]}`);
 assert.ok(bus.avgCommute < car.avgCommute, `${bus.avgCommute} < ${car.avgCommute}`);
 assert.equal(bus.commuters, car.commuters, 'the same people still get to work');
 const ridersHome = [...bus.employment.homes.values()].reduce((s, h) => s+h.bus, 0);
 assert.equal(ridersHome, bus.transit.riders, 'every rider is counted at home');
});
test('transit: riders never exceed a line\'s seats; the rest drive', () => {
 const { c, a, b } = corridor(), plan = ride(c, [a, b]);
 plan.lines[0].capacity = 12; // squeeze the line
 const t = traffic(c, plan);
 assert.ok(t.transit.lines[0] <= 12 && t.transit.lines[0] > 0, `${t.transit.lines[0]}`);
 assert.ok(t.transit.riders < t.commuters);
});
test('dense commuter bus rides use final congestion on their boarded line', () => {
 const city = new City(N), y = 100;
 for (let row = 2; row < 86; row += 2) {
  for (let x = 10; x < 110; x++) {
   city.roads[(row+1)*N+x] = 1;
   city.place('cottage', x, row, 0, 0, { w: 1, d: 1, floors: 1 });
  }
 }
 for (let x = 10; x <= 60; x++) city.roads[y*N+x] = 1;
 const home = city.place('home', 10, y-2)!;
 for (const x of [20, 24, 28, 32, 36, 60]) assert.ok(city.place('factory', x, y+1));
 const a = city.place('stop', 10, y+1, 2)!, b = city.place('stop', 60, y-1, 2)!;
 const plan = planTransit(city, [{ id: 1, name: '1 路', color: LINE_COLORS[0], stops: [a.id, b.id], vehicles: 4 }]);
 const traffic = computeTraffic(city, roadAccess(city, 3), b => b.id === home.id ? 2_000 : 3, 3, b => b.x === 60 ? 600 : 10, undefined, plan);
 const { bus, commuting, minutes } = traffic.employment.homes.get(home.id)!;
 assert.ok(bus > 0, 'the late workplace has bus riders');
 const ride = new Seats(plan, traffic.cost, city.roads).trip(y*N+10, y*N+60)!;
 const driveMinutes = traffic.trips.reduce((sum, t) => sum+t.n*t.minutes!, 0);
 const expected = (driveMinutes+bus*ride.minutes)/commuting;
 assert.ok(Math.abs(minutes-expected) < 1e-9, `${minutes} vs final-cost commute ${expected}`);
 const reuse: { reprice?: TrafficReprice } = {};
 const cached = computeTraffic(city, roadAccess(city, 3), b => b.id === home.id ? 2_000 : 3, 3, b => b.x === 60 ? 140 : 10, undefined, plan, undefined, [], undefined, reuse);
 const cachedHome = cached.employment.homes.get(home.id)!;
 assert.ok(cachedHome.bus > 0);
 const freight = new Float32Array(N*N);
 freight[y*N+40] = 500;
 const priced = reuse.reprice!(freight, cached);
 const newRide = new Seats(plan, priced.cost, city.roads).trip(y*N+10, y*N+60)!;
 const newDriveMinutes = priced.trips.reduce((sum, t) => sum+t.n*t.minutes!, 0);
 assert.equal(priced.employment.filled, cached.employment.filled);
 assert.ok(newRide.minutes > new Seats(plan, cached.cost, city.roads).trip(y*N+10, y*N+60)!.minutes);
 assert.ok(Math.abs(priced.employment.homes.get(home.id)!.minutes-(newDriveMinutes+cachedHome.bus*newRide.minutes)/cachedHome.commuting) < 1e-9);
 assert.equal(traffic.employment.homes.get(home.id)!.minutes, minutes);
 const bytes = packCommute({ day: 0, transitKey: '', fare: 'full', canImport: true, sites: [],
  visitors: [{ from: y*N+10, to: y*N+60, n: 1/3 }], base: new Float32Array(N*N), traffic: cached, pricing: reuse.reprice!.snapshot(),
 }, N);
 const loaded = unpackCommute(bytes, N);
 // Workplaces load with the city (#355), not with the commute cache.
 for (const [id, h] of cached.employment.homes) if (h.places) loaded.traffic.employment.homes.get(id)!.places = h.places;
 assert.equal(loaded.visitors[0].n, 1/3);
 const restored = restoreCommutePricing(city, plan, loaded.traffic, loaded.pricing!);
 assert.ok(restored);
 freight[y*N+40] = 300;
 assert.deepEqual(restored(freight, loaded.traffic), reuse.reprice!(freight, cached));
});
test('bus fare tiers change boardings and receipts; the subsidy is a separate expense', () => {
 const { c, a, b } = corridor(), access = roadAccess(c, 3);
 const plan = planTransit(c, [{ id: 1, name: '1 路', color: LINE_COLORS[0], stops: [a, b], vehicles: 8 }]);
 const rows = (['free', 'half', 'full', 'raised'] as const).map(fare => {
  const { busRiders, riders } = computeTraffic(c, access, residents, 0, undefined, undefined, plan, undefined, [], fare).transit;
  assert.equal(busRiders, riders);
  return { busRiders, ...busFares(riders, busRiders, fare, TRANSIT.fare) };
 });
 for (let i = 1; i < rows.length; i++) {
  assert.ok(rows[i-1].busRiders > rows[i].busRiders);
  assert.ok(rows[i-1].income < rows[i].income);
 }
 assert.equal(rows[0].income, 0);
 assert.equal(rows[0].subsidy, rows[0].busRiders);
 assert.equal(rows[1].subsidy, rows[1].income);
 assert.equal(rows[2].subsidy + rows[3].subsidy, 0);
});
test('transit: no lines, or lines that cannot run, leave traffic exactly as without transit', () => {
 const { c, a } = corridor(), base = traffic(c);
 for (const plan of [planTransit(c, []), ride(c, [a]), ride(c, [a, 999])]) {
  const t = traffic(c, plan);
  assert.deepEqual(Array.from(t.flow), Array.from(base.flow)); assert.equal(t.avgCommute, base.avgCommute); assert.equal(t.transit.riders, 0);
 }
 assert.equal(ride(c, [a]).lines[0].why, '至少要两个临街的站');
 // A stop on a separate street cannot be reached.
 for (let x = 0; x < 10; x++) c.roads[60*N+x] = 1;
 const far = c.place('stop', 4, 61, 2)!;
 assert.equal(ride(c, [a, far.id]).lines[0].why, '有两站之间没有道路相连');
 // The day's analysis of a city without lines keeps transit out of it.
 const s = newState(); assert.equal(analyze(createDemo(), s).transit.plan.lines.length, 0);
});
test('transit: stops need the 小镇 milestone, a roadside tile and money; lines need two stops; undo puts things back', () => {
 const { c, a, b } = corridor(), s = town(1000);
 const locked = { ...s, milestone: 1 };
 assert.equal(applyEdit(c, locked, { t: 'stop', p: { x: 40, y: 21 } }).ok, false, 'locked before 小镇');
 assert.match(applyEdit(c, locked, { t: 'stop', p: { x: 40, y: 21 } }).msg!, new RegExp(String(MILESTONES[2].pop)));
 assert.equal(applyEdit(c, s, { t: 'stop', p: { x: 40, y: 25 } }).ok, false, 'not beside a road');
 assert.equal(applyEdit(c, s, { t: 'stop', p: { x: 40, y: 20 } }).ok, false, 'not on the road');
 const e: Edit = { t: 'stop', p: { x: 40, y: 21 } }, pre = beginUndo(c, s, e)!;
 assert.ok(applyEdit(c, s, e).ok); const rec = finishUndo(c, s, pre);
 assert.equal(s.money, 1000-TRANSIT.stopCost); assert.equal(c.at(40, 21)?.kind, 'stop');
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok); assert.equal(c.at(40, 21), undefined); assert.equal(s.money, 1000);
 // Lines.
 assert.equal(applyEdit(c, s, { t: 'line', line: { id: 0, name: '', color: LINE_COLORS[0], stops: [a] } }).ok, false);
 const le: Edit = { t: 'line', line: { id: 0, name: '', color: LINE_COLORS[0], stops: [a, b, a] } }, lpre = beginUndo(c, s, le)!;
 assert.ok(applyEdit(c, s, le).ok); const lrec = finishUndo(c, s, lpre);
 assert.deepEqual(s.lines, [{ id: 1, name: '1 路', color: LINE_COLORS[0], stops: [a, b] }]); assert.equal(s.nextLine, 2);
 // Editing keeps the id; deleting removes it.
 assert.ok(applyEdit(c, s, { t: 'line', line: { ...s.lines[0], stops: [b, a] } }).ok); assert.deepEqual(s.lines[0].stops, [b, a]); assert.equal(s.lines.length, 1);
 assert.equal(applyEdit(c, s, { t: 'line', line: { ...s.lines[0], id: 42 } }).ok, false, 'a line that is gone');
 const ue: Edit = { t: 'unline', id: 1 }, upre = beginUndo(c, s, ue)!;
 assert.ok(applyEdit(c, s, ue).ok); const urec = finishUndo(c, s, upre); assert.equal(s.lines.length, 0);
 assert.ok(applyEdit(c, s, { t: 'undo', rec: urec }).ok); assert.deepEqual(s.lines[0].stops, [b, a]);
 // Undoing the creation after the line changed again is refused rather than clobbering the newer line.
 assert.equal(applyEdit(c, s, { t: 'undo', rec: lrec }).ok, false);
 // A cap on lines.
 for (let k = s.lines.length; k < MAX_LINES; k++) assert.ok(applyEdit(c, s, { t: 'line', line: { id: 0, name: '', color: 0, stops: [a, b] } }).ok);
 assert.equal(applyEdit(c, s, { t: 'line', line: { id: 0, name: '', color: 0, stops: [a, b] } }).ok, false);
});
test('transit: the month pays fares in and bus upkeep out, and the ledger adds up', () => {
 const { c, a, b } = corridor(), s = town();
 s.lines = [{ id: 1, name: '1 路', color: LINE_COLORS[0], stops: [a, b] }]; s.nextLine = 2;
 let riders = 0;
 for (let d = 0; d < 31; d++) { step(c, s); riders = Math.max(riders, s.riders); }
 assert.ok(riders > 0, 'people rode');
 assert.ok(s.ledger.transit >= 2*TRANSIT.stopUpkeep+vehiclesFor(MODES.bus, s.budget)*TRANSIT.busUpkeep-1, `${s.ledger.transit}`);
 assert.ok(s.ledger.fares >= 0);
 // Trade is the shops' and workshops' since #103 step 3: the city's month is tax and fares in, upkeep out.
 assert.equal(s.lastIncome, s.ledger.tax+s.ledger.fares+(s.ledger.reserveInterest ?? 0));
 assert.equal(s.lastUpkeep, s.ledger.roads+s.ledger.services+s.ledger.trees+s.ledger.transit);
});
test('transit: lines survive save files; version 7 saves load with no lines; broken lines are refused', () => {
 assert.ok(SAVE_VERSION >= 8);
 const { c, a, b } = corridor(), s = town(); s.lines = [{ id: 3, name: '环线', color: LINE_COLORS[2], stops: [a, b] }]; s.nextLine = 4; s.riders = 17;
 const g = decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 5 }));
 assert.deepEqual(g.sim.lines, s.lines); assert.equal(g.sim.nextLine, 4); assert.equal(g.sim.riders, 17);
 assert.equal(loadCity(g, 0).city.at(20, 21)?.kind, 'stop');
 const old = toStored({ city: c.serialize(), sim: newState(), savedAt: 1 }) as any;
 delete old.sim.lines; delete old.sim.nextLine; delete old.sim.riders; old.version = 7;
 const o = readSave(old); assert.deepEqual(o.sim.lines, []); assert.equal(o.sim.nextLine, 1); assert.equal(o.sim.riders, 0);
 const bad = toStored({ city: c.serialize(), sim: { ...s, lines: [{ id: 1, name: 'x', color: 1, stops: 'nope' }] } as any, savedAt: 1 });
 assert.throws(() => readSave(bad));
 const dup = toStored({ city: c.serialize(), sim: { ...s, lines: [s.lines[0], s.lines[0]] }, savedAt: 1 });
 assert.throws(() => readSave(dup));
});
test('transit: drawing a line in the panel', () => {
 const { c, a, b } = corridor();
 let d = toggleStop(null, a); assert.deepEqual(d, { id: 0, stops: [a] });
 assert.match(draftText(d, null), /已选 1 站/);
 d = toggleStop(d, b); d = toggleStop(d, a); assert.deepEqual(d.stops, [b]); d = toggleStop(d, a);
 const lines = [{ id: 2, name: '2 路', color: LINE_COLORS[4], stops: [a, b] }];
 assert.deepEqual(draftLine(d, lines, 3), { id: 0, name: '', color: LINE_COLORS[2], stops: [b, a] });
 assert.deepEqual(draftLine({ id: 2, stops: [a] }, lines, 3), { id: 2, name: '2 路', color: LINE_COLORS[4], stops: [a] });
 const p = planLine(c, draftLine(d, lines, 3), 1); assert.match(draftText(d, p), /2 站 · \d+ 格 · 2 辆车/);
 const plan = planTransit(c, lines), html = lineListHtml(lines, plan, [7]);
 assert.match(html, /2 路/); assert.match(html, new RegExp(`7 / ${plan.lines[0].capacity} 人`)); assert.match(html, /data-line-del="2"/);
 assert.match(lineListHtml([{ ...lines[0], name: '<b>' }], null, null), /&lt;b&gt;/);
 const rc = routeColors(plan, N*N); assert.equal(rc[plan.lines[0].path[3]], LINE_COLORS[4]); assert.equal(rc[0], -1);
});
test('transit: stop and line edits predicted on the main thread match the worker once acknowledged, and buses run there', () => {
 const { c: mirror, a, b } = corridor(), sim = town(), snaps: Snapshot[] = []; let clock = 0;
 const host = new SimHost(s => snaps.push(s), () => clock++);
 host.handle({ type: 'load', seq: 1, city: mirror.serialize(), sim: structuredClone(sim) }); host.tick(0);
 const edits: Edit[] = [
  { t: 'stop', p: { x: 40, y: 21 } }, { t: 'stop', p: { x: 40, y: 25 } }, // the second is not beside a road: refused on both sides
  { t: 'line', line: { id: 0, name: '', color: LINE_COLORS[1], stops: [a, b] } },
  { t: 'line', line: { id: 0, name: '快线', color: LINE_COLORS[3], stops: [b, a] } }, { t: 'unline', id: 1 },
 ];
 let seq = 1;
 for (const e of edits) { applyEdit(mirror, sim, e); host.handle({ type: 'edit', seq: ++seq, edit: e }); }
 host.tick(0);
 const ack = snaps.at(-1)!;
 assert.equal(ack.seq, seq);
 const bm = new BuildingMirror(); for (const x of snaps) bm.apply(x.buildings);
 assert.deepEqual(bm.list(ack.buildings), [...mirror.buildings.values()]); assert.equal(ack.sim.money, sim.money);
 assert.deepEqual(ack.sim.lines, sim.lines); assert.equal(ack.sim.nextLine, sim.nextLine);
 assert.deepEqual(sim.lines.map(l => l.name), ['快线']);
 for (let d = 0; d < 3; d++) host.tick(DAY_MS[1]);
 const day = snaps.at(-1)!;
 assert.ok(day.sim.riders > 0, 'the worker counts riders');
 assert.ok(day.analysis!.transit.plan.lines[0].ok);
});

test('transit: deterministic error-diffusion remainder carries fractional OD demand without consuming RNG', () => {
 const { c, a, b } = corridor(40), plan = ride(c, [a, b]);
 const from = plan.lines[0].stopRoad[0], to = plan.lines[0].stopRoad[1];
 const run = () => {
  const seats = new Seats(plan);
  let total = 0;
  for (let k = 0; k < 20; k++) total += seats.board(from, to, 1, 20, 'mid', .15)?.n ?? 0;
  return total;
 };
 const first = run(), second = run();
 assert.equal(first, second, 'deterministic across runs');
 assert.ok(first > 0, `expected accumulated fractional riders > 0, got ${first}`);
 // Fractional demand (e.g., tourist trips < 1) must still keep all boarding totals integral for save validation.
 const fracSeats = new Seats(plan);
 for (let k = 0; k < 5; k++) {
  const b = fracSeats.board(from, to, .6, 20, 'mid', .15);
  assert.ok(!b || (Number.isInteger(b.n) && b.n <= .6));
 }
 assert.ok(Number.isInteger(fracSeats.total));
 assert.ok(fracSeats.riders.every(r => Number.isInteger(r)));
});

test('transit: captive transit share prioritizes children, seniors and poor households over rich working-age homes', () => {
 const poorFam = captiveTransitShare([.3, .5, .2], 'poor');
 const midFam = captiveTransitShare([.3, .5, .2], 'mid');
 const richAdults = captiveTransitShare([0, 1, 0], 'rich');
 const richSeniors = captiveTransitShare([0, .4, .6], 'rich');
 assert.ok(poorFam > midFam && midFam > richSeniors && richSeniors > richAdults);
 assert.equal(richAdults, 0);
 assert.ok(poorFam <= CAPTIVE_TRANSIT.maxCaptive);
 assert.ok(busShare(45, 20, MODES.bus, 0, 0, poorFam) > busShare(45, 20, MODES.bus, 0, 0, 0));
});

test('transit: dense occupied destinations incur parking-search delay that lifts transit ridership', () => {
 assert.equal(parkingPenalty({ kind: 'cottage', floors: 1, occ: 1 }), 0);
 assert.equal(parkingPenalty({ kind: 'shop', floors: 3, occ: .3 }), 0);
 assert.equal(parkingPenalty({ kind: 'shop', floors: 3, occ: 1 }), PARKING_PENALTY);
 assert.equal(parkingPenalty({ kind: 'highrise', floors: 5, occ: 1 }), PARKING_PENALTY);
 const { c, a, b } = corridor(40), plan = ride(c, [a, b]);
 const from = plan.lines[0].stopRoad[0], to = plan.lines[0].stopRoad[1];
 const s0 = new Seats(plan), s1 = new Seats(plan);
 const r0 = s0.board(from, to, 200, 35, 'mid', 0, 0)?.n ?? 0;
 const r1 = s1.board(from, to, 200, 35, 'mid', 0, PARKING_PENALTY)?.n ?? 0;
 assert.ok(r1 > r0, `expected parking penalty to increase riders (${r1} > ${r0})`);
});

test('transit: busy tram corridor boosts nearby commercial turnover up to 8%, while bus and empty tram do not', () => {
 const mk = (mode: 'bus' | 'tram', riders: number) => {
  const c = new City(N), s = { ...newState(7), money: 50000, milestone: 3 };
  for (let x = 0; x <= 80; x++) c.roads[20*N+x] = 1;
  for (let x = 22; x < 34; x += 2) {
   const home = c.place('highrise', x, 18, 0, 0, { w: 2, d: 2, floors: 6 })!;
   home.occ = 1;
   c.setSavings(home.id, 100);
  }
  c.place('home', 68, 21)!.occ = 1;
  const shop = c.place('shop', 68, 18, 0, 0, { w: 2, d: 2, floors: 3 })!; shop.occ = 1;
  for (let x = 70; x < 78; x += 2) c.place('shop', x, 18, 0, 0, { w: 2, d: 2, floors: 3 })!.occ = 1;
  for (const x of [16, 36, 64, 76]) c.place('utility', x, 21);
  if (mode === 'tram') {
   for (let x = 20; x <= 76; x++) s.tracks.push(20*N+x);
   const a = c.place('tramstop', 30, 21)!, b = c.place('tramstop', 70, 21)!;
   s.lines.push({ id: 1, name: 'T1', color: LINE_COLORS[0], stops: [a.id, b.id], mode: 'tram', vehicles: 6 });
  } else {
   const a = c.place('stop', 30, 21)!, b = c.place('stop', 70, 21)!;
   s.lines.push({ id: 1, name: 'B1', color: LINE_COLORS[0], stops: [a.id, b.id], vehicles: 6 });
  }
  const plan = planTransit(c, s.lines, 1, [], s.tracks);
  return { c, s, shop, plan, roads: tramShopRoads(plan, [riders]) };
 };
 const bus = mk('bus', TRAM_SHOP_FULL_RIDERS);
 assert.equal(bus.roads.size, 0);
 const idleTram = mk('tram', TRAM_SHOP_MIN_RIDERS);
 assert.equal(idleTram.roads.size, 0);
 const busyTram = mk('tram', TRAM_SHOP_FULL_RIDERS);
 assert.ok(busyTram.roads.size > 0);
 assert.equal(busyTram.roads.get(20*N+70), 1);
 const { c: cBus, s: sBus, shop: shopBus } = mk('bus', 0);
 const { c: cTram, s: sTram, shop: shopTram } = mk('tram', 0);
 const aBus = analyze(cBus, sBus), aTram = analyze(cTram, sTram);
 assert.ok(aTram.traffic.transit.lines[0] > TRAM_SHOP_MIN_RIDERS, `tram riders ${aTram.traffic.transit.lines[0]}`);
 const tBus = aBus.econ.firms.get(shopBus.id)!.turnover;
 const tTram = aTram.econ.firms.get(shopTram.id)!.turnover;
 assert.ok(tTram > tBus*(1+TRAM_SHOP_BONUS*.5), `tram shop turnover ${tTram} > bus ${tBus}`);
});
