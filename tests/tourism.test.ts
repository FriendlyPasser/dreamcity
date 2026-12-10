import test from 'node:test';
import assert from 'node:assert/strict';
import { City, occOf, uses, WATER } from '../src/core';
import { analyze, census, migrantRoom, newState, step, pinFree } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, serviceSpot, passengerReason } from '../src/edits';
import { touristWant, touristCap, touristTrips, touristSpending, TOURIST } from '../src/tourism';
import { festivalOn, festivalSummary, stepFestival } from '../src/festivals';
import { ledgerReport } from '../src/ledger';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { SimHost, type Snapshot, type FromHost } from '../src/simhost';
import { BASE_COMMUTE, MINUTES_PER_TILE, buildingAccess, roadAccess, roadComponents, computeTraffic, streetTripsOf, visitorPaths } from '../src/traffic';
import { planTransit, TRANSIT } from '../src/transit';
import { canUse, MILESTONES, unlockLevel } from '../src/progress';
import { industryPay } from '../src/funding';

function town(station = false) {
 const c = new City(64), s = newState(9); s.milestone = 8; s.money = 1e6;
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 c.place('shop', 40, 21); c.place('park', 30, 21); c.place('gallery', 50, 21);
 if (station) assert.ok(applyEdit(c, s, { t: 'service', kind: 'station', p: { x: 0, y: 17 } }).ok);
 return { c, s };
}
test('station and pier placement: edge, side road, side water, clear Chinese refusals', () => {
 const { c, s } = town();
 let spot = serviceSpot(c, s, 'station', { x: 8, y: 17 });
 assert.match(passengerReason(spot, 'station'), /地图边缘/);
 assert.equal(applyEdit(c, s, { t: 'service', kind: 'station', p: { x: 8, y: 17 } }).ok, false);
 spot = serviceSpot(c, s, 'station', { x: 0, y: 4 }); assert.match(passengerReason(spot, 'station'), /一侧临街/);
 assert.ok(serviceSpot(c, s, 'station', { x: 0, y: 17 }).ok);
 let p = serviceSpot(c, s, 'pier', { x: 10, y: 18 }); assert.match(passengerReason(p, 'pier'), /没有河/);
 c.terrain[17*64+9] = WATER;
 p = serviceSpot(c, s, 'pier', { x: 10, y: 18 }); assert.match(passengerReason(p, 'pier'), /一侧挨着水边/);
 c.terrain.fill(WATER, 17*64, 17*64+11);
 assert.ok(applyEdit(c, s, { t: 'service', kind: 'pier', p: { x: 10, y: 18 } }).ok);
 assert.equal(census(c).serviceUpkeep, 220+40);
});
test('inland ponds cannot support outside freight or passenger capacity, even in an existing city', () => {
 const c = new City(32), s = newState(), n = c.size;
 s.milestone = 8; s.money = 1e6;
 c.terrain[9*n+10] = WATER;
 c.roads.fill(1, 8*n+4, 8*n+14);
 c.roads.fill(1, 13*n+4, 13*n+14);
 for (let y = 8; y <= 13; y++) c.roads[y*n+4] = 1;
 // The same one-cell pond borders both footprints.
 for (const [kind, x, y] of [['pier', 8, 9], ['dock', 10, 10]] as const) {
  assert.match(applyEdit(c, s, { t: 'service', kind, p: { x, y } }).msg!, /通往地图边缘/);
  assert.ok(c.place(kind, x, y), 'simulate a dock from an older save');
 }
 const loaded = City.from(c.serialize());
 assert.equal(touristCap(loaded), 0);
 assert.equal(analyze(loaded, s).freight.stats.cap, 0);
 loaded.terrain.fill(WATER, 9*n+10, 10*n);
 assert.equal(touristCap(loaded), 300);
 assert.equal(analyze(loaded, s).freight.stats.cap, 3000);
});
test('passenger unlocks and free build use the existing paths', () => {
 const { c, s } = town(); s.milestone = 0;
 assert.equal(canUse(s, 'station'), false); assert.equal(canUse(s, 'pier'), false);
 assert.equal(MILESTONES[unlockLevel('station')].pop, 1000);
 assert.equal(MILESTONES[unlockLevel('pier')].pop, 3000);
 assert.equal(MILESTONES[unlockLevel('ferry')].pop, 3000);
 s.free = 1; pinFree(s); const money = s.money;
 assert.ok(applyEdit(c, s, { t: 'service', kind: 'station', p: { x: 0, y: 17 } }).ok);
 assert.equal(s.money, money);
});
test('no passenger transport means zero tourists; connected station/pier add capacity and festivals attract more', () => {
 const { c, s } = town(); assert.equal(analyze(c, s).tourists, 0); assert.equal(touristCap(c), .2);
 const base = touristWant(c, s).want;
 s.day = Array.from({ length: 360 }, (_, i) => i).find(i => festivalOn(i))!;
 assert.ok(touristWant(c, s).want > base);
 const ordinary = town(true); assert.equal(touristCap(ordinary.c), 600.2);
 assert.ok(analyze(ordinary.c, ordinary.s).tourists > 0);
 ordinary.s.day = s.day; assert.ok(analyze(ordinary.c, ordinary.s).tourists > analyze(town(true).c, town(true).s).tourists);
 for (let x = 0; x < 64; x++) ordinary.c.roads[20*64+x] = 0;
 assert.equal(analyze(ordinary.c, ordinary.s).tourists, 0);
});
test('tourist spending reaches shop turnover, business tax, the month book and a reconciled ledger row', () => {
 const { c, s } = town(), before = analyze(c, s);
 assert.ok(applyEdit(c, s, { t: 'service', kind: 'station', p: { x: 0, y: 17 } }).ok);
 const after = analyze(c, s), shop = [...c.buildings.values()].find(b => b.kind === 'shop')!;
 assert.ok(after.econ.firms.get(shop.id)!.turnover > before.econ.firms.get(shop.id)!.turnover);
 assert.ok(after.touristTax > 0); assert.ok(after.econ.stats.taxB > before.econ.stats.taxB);
 s.day = 29; step(c, s);
 assert.ok(s.tourists > 0); assert.equal(s.touristTax, 0);
 const report = ledgerReport(c, s), row = report.incomeRows.find(r => r.label === '游客消费')!;
 assert.ok(row.amount > 0);
 assert.equal(report.incomeRows.reduce((n, r) => n+r.amount, 0), report.totalIncome);
});
test('newly staffed passenger capacity generates the same tourist demand in traffic and tourism', () => {
 const { c, s } = town(true);
 c.place('gallery', 22, 21);
 c.place('home', 8, 21, 0, 0, { w: 2, d: 2, floors: 6 });
 const a = analyze(c, s);
 assert.ok(a.tourists > 300);
 const trips = streetTripsOf(a.traffic)!.visitorCars;
 assert.ok(Math.abs(trips.reduce((n, t) => n+t.n, 0)-a.tourists*TOURIST.peak) < 1e-6);
 assert.ok(a.traffic.flow[20*64+4] > 300*TOURIST.peak, 'new station tourists enter congestion');
});

test('the saved workplace commute includes congestion from newly staffed passenger capacity', () => {
 const { c, s } = town(true);
 c.place('gallery', 22, 21);
 const home = c.place('home', 8, 21, 0, 0, { w: 2, d: 2, floors: 6 })!;
 const shop = [...c.buildings.values()].find(b => b.kind === 'shop')!;
 const access = roadAccess(c, 3), from = buildingAccess(c, home, access), to = buildingAccess(c, shop, access);
 const a = step(c, s).analysis;
 assert.ok(a.tourists > 300);
 const path = visitorPaths(c, a.traffic.cost, [{ from, to, n: 1 }])[0];
 const expected = Math.round((BASE_COMMUTE+path.tiles.slice(1).reduce((sum, i) => sum+a.traffic.cost[i], 0)*MINUTES_PER_TILE)*100)/100;
 const saved = City.from(c.serialize()).workplaces.get(home.id)?.find(w => w.id === shop.id);
 assert.equal(saved?.minutes, expected);
});

test('tourists add road flow; migrants, station-area land value and commercial demand rise', () => {
 const a = town(), b = town(true), ordinary = analyze(a.c, a.s), rail = analyze(b.c, b.s);
 assert.ok(rail.traffic.flow.some((v, i) => v > ordinary.traffic.flow[i]));
 assert.ok(rail.landValue[18*64+4] > ordinary.landValue[18*64+4]);
 a.s.demand.r = b.s.demand.r = 10;
 assert.ok(migrantRoom(b.s, 2, 1) > migrantRoom(a.s, 2));
 assert.equal(TOURIST.migrants, 240);
 step(a.c, a.s); step(b.c, b.s); assert.ok(b.s.demand.c > a.s.demand.c);
});
test('many road gates allow only a tiny whole-person trickle without a passenger facility', () => {
 const { c, s } = town();
 for (let x = 1; x < 20; x++) for (let y = 0; y < 20; y++) c.roads[y*64+x] = 1;
 assert.ok(touristCap(c) >= 1 && touristCap(c) < 3);
 const a = analyze(c, s);
 assert.ok(a.tourists >= 1 && a.tourists < 3);
 assert.ok(a.touristTax > 0);
});
test('each arrival site picks nearest landmarks first, then nearest shops, not lowest building ids', () => {
 const c = new City(128), s = newState();
 for (let x = 0; x < 128; x++) c.roads[20*128+x] = 1;
 for (let x = 90; x >= 10; x--) c.place('shop', x, 21, 0, 0, { w: 1, d: 1, floors: 1 });
 c.place('gallery', 100, 19, 0, 0, { w: 1, d: 1, floors: 1 });
 c.place('gallery', 4, 19, 0, 0, { w: 1, d: 1, floors: 1 });
 c.place('station', 0, 17);
 const trips = touristTrips(c, s, roadAccess(c, 3), roadComponents(c)).trips.filter(t => t.from === 20*128);
 assert.deepEqual(trips.slice(0, 2).map(t => t.to), [20*128+4, 20*128+100]);
 assert.equal(trips[2].to, 20*128+10);
 assert.ok(!trips.some(t => t.to === 20*128+90));
});
test('many arrival gates reserve shop trips and spend only at the shops reached', () => {
 const c = new City(64), s = newState();
 for (let x = 1; x <= 31; x++) c.roads[x] = 1;
 for (let y = 0; y <= 20; y++) c.roads[y*64+1] = 1;
 for (let x = 1; x <= 50; x++) c.roads[20*64+x] = 1;
 c.place('gallery', 5, 21, 0, 0, { w: 1, d: 1, floors: 1 });
 const shops = [40, 45].map(x => c.place('shop', x, 21, 0, 0, { w: 1, d: 1, floors: 1 })!);
 for (let x = 30; x <= 45; x++) c.roads[50*64+x] = 1;
 const isolated = c.place('shop', 40, 51, 0, 0, { w: 1, d: 1, floors: 1 })!;
 const access = roadAccess(c, 3), comp = roadComponents(c), visitors = touristTrips(c, s, access, comp), a = analyze(c, s);
 assert.equal(visitors.tourists, 3); assert.equal(visitors.trips.length, 31);
 assert.ok(visitors.trips.every(t => t.to === 20*64+40));
 assert.ok(a.touristTax > 0);
 const before = shops.map(b => a.econ.firms.get(b.id)!.turnover), untouched = a.econ.firms.get(isolated.id)!.turnover;
 assert.ok(touristSpending(c, a.econ, visitors.shoppers, 1) > 0);
 assert.ok(Math.abs(a.econ.firms.get(shops[0].id)!.turnover-before[0]-visitors.tourists*TOURIST.spend) < 1e-9);
 assert.equal(a.econ.firms.get(shops[1].id)!.turnover, before[1]);
 assert.equal(a.econ.firms.get(isolated.id)!.turnover, untouched);
});
test('tourist spending is zero without arrivals or reachable shops and respects a zero business tax rate', () => {
 const c = new City(64), s = newState(), econ = analyze(c, s).econ;
 assert.equal(touristSpending(c, econ, new Map(), 1), 0);
 assert.equal(touristTrips(c, s, roadAccess(c, 3), roadComponents(c)).shoppers.size, 0);
 const townWithStation = town(true), a = analyze(townWithStation.c, townWithStation.s), before = a.econ.stats.turnover;
 const access = roadAccess(townWithStation.c, 3);
 const shoppers = touristTrips(townWithStation.c, townWithStation.s, access, roadComponents(townWithStation.c)).shoppers;
 assert.equal(touristSpending(townWithStation.c, a.econ, shoppers, 0), 0);
 assert.ok(Math.abs(a.econ.stats.turnover-before-a.tourists*TOURIST.spend/2) < 1e-9);
});
test('a landmark without nearby shops does not give its visitors’ spending to another stop', () => {
 const { c, s } = town(true), shop = c.at(40, 21)!;
 const visits = touristTrips(c, s, roadAccess(c, 3), roadComponents(c));
 assert.ok(visits.trips.some(t => t.to === 20*64+50));
 assert.ok(visits.trips.some(t => t.to === 20*64+40));
 assert.ok(Math.abs(visits.shoppers.get(shop.id)!-visits.tourists/2) < 1e-9);
});
test('disconnected shops receive only their own gate share, not a shopless station network budget', () => {
 const c = new City(64), s = newState();
 for (let x = 0; x <= 30; x++) c.roads[20*64+x] = 1;
 for (let x = 45; x < 64; x++) c.roads[45*64+x] = 1;
 c.place('station', 0, 17);
 c.place('gallery', 20, 21, 0, 0, { w: 1, d: 1, floors: 1 });
 const shop = c.place('shop', 55, 46, 0, 0, { w: 1, d: 1, floors: 1 })!, a = analyze(c, s);
 const expected = a.tourists*(TOURIST.gate/touristCap(c))*TOURIST.spend;
 assert.ok(a.tourists > 100, 'station tourists arrive'); assert.ok(a.touristTax > 0 && a.touristTax < 1, 'only the tiny gate share is taxed');
 const before = a.econ.stats.turnover, shopBefore = a.econ.firms.get(shop.id)!.turnover;
 touristSpending(c, a.econ, touristTrips(c, s, roadAccess(c, 3), roadComponents(c)).shoppers, 1);
 assert.ok(Math.abs(a.econ.stats.turnover-before-expected) < 1e-9, 'spending follows the gate capacity share');
 assert.ok(Math.abs(a.econ.firms.get(shop.id)!.turnover-shopBefore-expected) < 1e-9, 'only the local shop receives that share');
 c.roads[45*64+63] = 0;
 const isolated = analyze(c, s, false), unchanged = isolated.econ.stats.turnover;
 assert.ok(isolated.tourists > 100, 'the other network still receives tourists'); assert.equal(isolated.touristTax, 0);
 assert.equal(touristSpending(c, isolated.econ, touristTrips(c, s, roadAccess(c, 3), roadComponents(c)).shoppers, 1), 0);
 assert.equal(isolated.econ.stats.turnover, unchanged);
});
test('festival counts tourists without rng and includes them in its summary', () => {
 const { c, s } = town(true); s.tourists = 31;
 s.day = Array.from({ length: 360 }, (_, i) => i).find(i => festivalOn(i)?.dayOf === 1)!;
 let note = null;
 for (let i = 0; i < 7; i++, s.day++) note = stepFestival(c, s, 10);
 assert.equal(note?.tourists, 217); assert.match(festivalSummary(note!), /其中游客 217 人/); assert.equal(s.festTourists, 0);
});
test('tourists share transit seats; every passenger unable to board remains on the road', () => {
 const c = new City(96), s = newState();
 for (let x = 0; x < 80; x++) c.roads[20*96+x] = 1;
 const a = c.place('stop', 5, 19)!, b = c.place('stop', 70, 19)!;
 const access = roadAccess(c, 3), comp = roadComponents(c), from = 20*96+5, to = 20*96+70, n = 100000;
 const plan = planTransit(c, [{ id: 1, name: '旅客线', color: 0, stops: [a.id, b.id] }], 1);
 assert.ok(plan.lines[0].ok);
 const run = (trips: { from: number; to: number; n: number }[], transit = true) => computeTraffic(c, access, undefined, undefined, undefined, comp, transit ? plan : undefined, undefined, trips);
 const empty = run([]), drive = run([{ from, to, n }], false), mixed = run([{ from, to, n }]);
 const mid = 20*96+40;
 assert.equal(empty.transit.riders, 0); assert.equal(empty.transit.lines[0], 0);
 assert.equal(drive.flow[mid], n); assert.ok(mixed.transit.lines[0] > 0);
 assert.equal(mixed.transit.residentRiders, 0); assert.equal(mixed.transit.transfers, 0);
 assert.equal(mixed.transit.riders, mixed.transit.lines[0]);
 assert.ok(mixed.transit.lines[0] <= plan.lines[0].capacity);
 assert.ok(Math.abs(mixed.flow[mid]-empty.flow[mid]+mixed.transit.lines[0]-n) < 1);
 assert.equal(run([{ from, to: 80*96, n }]).transit.lines[0], 0);
 assert.equal(s.rng, newState().rng);
});
test('tourist boardings pay fares and enter forecasts without inflating the resident commute share', () => {
 const c = new City(96), s = newState();
 for (let x = 0; x < 80; x++) c.roads[20*96+x] = 1;
 c.place('station', 0, 17);
 c.place('home', 3, 21, 0, 0, { w: 1, d: 1, floors: 4 });
 c.place('factory', 72, 21, 0, 0, { w: 1, d: 1, floors: 3 });
 c.place('gallery', 70, 21, 0, 0, { w: 1, d: 1, floors: 1 });
 const a = c.place('stop', 3, 19)!, b = c.place('stop', 70, 19)!;
 s.lines = [{ id: 1, name: '游客与居民', color: 0, stops: [a.id, b.id], vehicles: 8 }]; s.nextLine = 2;
 s.budget = 2;
 s.day = 29;
 const { analysis, monthEnd } = step(c, s), traffic = analysis.traffic, resident = traffic.transit.residentRiders;
 assert.ok(s.tourists > 0, 'tourists arrive'); assert.ok(traffic.commuters > 0, 'residents commute'); assert.ok(resident > 0, 'residents board transit');
 assert.ok(traffic.transit.lines[0] > traffic.commuters, 'combined line boardings exceed the resident commuter count');
 assert.equal(s.riders, traffic.transit.riders);
 assert.ok(100*resident/traffic.commuters <= 100, 'the resident commute share stays within 100%');
 assert.ok(traffic.transit.transfers <= resident, 'transfers count residents only');
 assert.equal(monthEnd, true); assert.equal(s.ledger.fares, Math.round(s.riders*TRANSIT.fare/30));
 assert.ok(s.riders > resident, 'tourist journeys are included in the fare calculation before rounding');
 const report = ledgerReport(c, s, analysis), residentOnly = ledgerReport(c, s, { ...analysis, traffic: { ...traffic, transit: { ...traffic.transit, riders: resident } } });
 assert.equal(report.mtd.projectedIncome-residentOnly.mtd.projectedIncome, (s.riders-resident)*TRANSIT.fare);
});
test('commercial grants use the final tax cap including tourist sales', () => {
 const { c, s } = town(true), shop = c.at(40, 21)!;
 const baseline = analyze(c, s), firm = baseline.econ.firms.get(shop.id)!;
 const jobs = uses(shop).c*occOf(shop), taxBeforeTourists = firm.tax-baseline.touristTax;
 const beforeCap = industryPay(jobs, taxBeforeTourists, taxBeforeTourists, 'high');
 const afterCap = industryPay(jobs, firm.tax, firm.tax, 'high');
 assert.ok(beforeCap < afterCap, 'the tourist sales must lift the binding cap');
 s.funding.shops = 'high';
 const funded = analyze(c, s), fundedFirm = funded.econ.firms.get(shop.id)!;
 assert.equal(fundedFirm.tax, firm.tax);
 assert.equal(funded.econ.grants!.shops, afterCap);
 assert.equal(fundedFirm.profit, firm.profit+afterCap);
 assert.equal(funded.econ.stats.profit, baseline.econ.stats.profit+afterCap);
});
test('tourism is deterministic and survives v32 migration, import/export and undo', () => {
 const a = town(true), b = town(true);
 for (let i = 0; i < 4; i++) { step(a.c, a.s); step(b.c, b.s); }
 assert.deepEqual(a.s, b.s); assert.deepEqual(a.c.serialize(), b.c.serialize());
 const g = { city: a.c.serialize(), sim: a.s, savedAt: 1 };
 assert.equal(toStored(g).version, SAVE_VERSION); assert.deepEqual(decodeSaveFile(encodeSaveFile(g)).sim, a.s);
 const raw = toStored(g); raw.version = 32;
 const old = readSave(raw); assert.equal(old.sim.tourists, 0); assert.equal(old.sim.touristTax, 0); assert.equal(old.sim.festTourists, 0);
 const { c, s } = town(), edit = { t: 'service', kind: 'station', p: { x: 0, y: 17 } } as const;
 const pre = beginUndo(c, s, edit)!; assert.ok(applyEdit(c, s, edit).ok); const undo = finishUndo(c, s, pre);
 assert.ok(applyEdit(c, s, { t: 'undo', rec: undo }).ok); assert.equal(touristCap(c), .2);
 const broken = toStored(g); broken.sim = { ...a.s, tourists: -1 }; assert.throws(() => readSave(broken), /tourists/);
});
test('Worker edits acknowledge passenger sites and snapshots carry tourist state', () => {
 const states: Snapshot[] = [], replies: FromHost[] = [], host = new SimHost(m => states.push(structuredClone(m)), () => 0, m => replies.push(structuredClone(m)));
 const { c, s } = town(); host.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 host.handle({ type: 'edit', seq: 2, edit: { t: 'service', kind: 'station', p: { x: 0, y: 17 } } });
 host.advance(); host.handle({ type: 'dump', id: 1 });
 assert.ok(replies.some(m => m.type === 'ack' && m.seq === 2));
 assert.ok(states.at(-1)?.buildings.set.some(b => b.kind === 'station'));
 assert.ok(states.at(-1)?.analysis!.tourists! > 0);
});
