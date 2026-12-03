import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { analyze, newState, step } from '../src/sim';
import { countBuildingDay, settleBuildingMonth } from '../src/buildinghistory';
import { buildingInspectionContext, inspectBuilding, settledBuildingCard } from '../src/inspect';
import { monthLabel } from '../src/seasons';
import { decodeSaveFile, encodeSaveFile, readSave, toStored } from '../src/savefile';
import { SimHost, type DumpReply, type Snapshot, type ToHost } from '../src/simhost';
import { SimLink, type Port } from '../src/simlink';
import { messageIn } from '../src/i18n';

function district() {
 const city = new City(32), sim = newState(5);
 for (let x = 0; x < 25; x++) city.roads[15*32+x] = 1;
 const forest = city.place('forest', 8, 13)!, shop = city.place('shop', 12, 13)!;
 city.place('utility', 20, 12);
 return { city, sim, forest, shop };
}

test('workshop production and shortages on the card describe the current day, not the settled month', () => {
 const city = new City(32), sim = newState();
 city.roads.fill(1, 15*32+2, 15*32+28);
 city.place('utility', 3, 13);
 city.place('highrise', 7, 13, 0, 0, { w: 2, d: 2, floors: 6 });
 const workshop = city.place('factory', 10, 16, 0, 0, { w: 1, d: 1, floors: 1 })!;
 sim.day = 29;
 const scarce = step(city, sim).analysis;
 const month = sim.buildingMonth!;
 assert.ok(month.reports[workshop.id].why.includes('noCrops'));
 assert.match(settledBuildingCard(workshop, month, scarce), /今日开工产线<\/span><b>0/);
 assert.match(settledBuildingCard(workshop, month, scarce), /原料不足/);

 sim.rawFreight.stock = [{ factory: workshop.id, materials: { food: 100, daily: 0, appl: 0 } }];
 assert.match(settledBuildingCard(workshop, month, analyze(city, sim)), /今日开工产线<\/span><b>1/);
 sim.rawFreight.stock[0].materials.daily = 100;
 const restored = analyze(city, sim), card = settledBuildingCard(workshop, month, restored);
 assert.ok(restored.food.made.get(workshop.id)! > 0 && restored.daily.made.get(workshop.id)! > 0);
 assert.match(card, /今日开工产线<\/span><b>2/);
 assert.doesNotMatch(card, /原料不足|今天只开了一条线/);
 assert.ok(month.reports[workshop.id].why.includes('noCrops'), 'the historical report itself is preserved');
});

test('shared inspection context preserves home, business and university reports', () => {
 const city = new City(32), sim = newState();
 for (let x = 0; x < 30; x++) city.roads[15*32+x] = 1;
 const home = city.place('home', 6, 13)!;
 city.place('nursery', 2, 13);
 city.place('shop', 12, 13);
 const campus = city.place('university', 20, 11)!;
 const a = analyze(city, sim), context = buildingInspectionContext(city);
 assert.ok(context.nursery.get(home.y*32+home.x)! > 0);
 assert.equal(context.campus?.id, campus.id);
 for (const b of city.buildings.values()) assert.deepEqual(
  inspectBuilding(city, sim, a, b, undefined, undefined, context), inspectBuilding(city, sim, a, b),
 );
});

test('shared inspection context uses current library coverage when the analysis has no reading', () => {
 const city = new City(32), sim = newState();
 for (let x = 0; x < 30; x++) city.roads[15*32+x] = 1;
 const home = city.place('home', 6, 13)!;
 const a = analyze(city, sim);
 city.place('library', 8, 13);
 const context = buildingInspectionContext(city);
 const first = inspectBuilding(city, sim, a, home, undefined, undefined, context);
 assert.ok(first.library! > 0);
 assert.deepEqual(first, inspectBuilding(city, sim, a, home));
 assert.deepEqual(inspectBuilding(city, sim, null, home, undefined, undefined, context), inspectBuilding(city, sim, null, home));
});

test('shared inspection context looks up separate service catchments by their first tile', () => {
 const city = new City(32), sim = newState();
 for (let x = 0; x < 12; x++) { city.roads[5*32+x] = 1; city.roads[25*32+x] = 1; }
 const facilities = [city.place('police', 3, 3)!, city.place('police', 3, 23)!];
 city.place('home', 6, 3);
 const a = analyze(city, sim), context = buildingInspectionContext(city), load = a.serviceLoad.police!;
 assert.equal(load.groups.length, 2);
 for (const [g, b] of facilities.entries()) {
  const i = b.y*32+b.x, cov = a.coverage.police;
  assert.equal(context.catchment(load, cov, i), load.groups[g]);
  assert.equal(context.catchment(load, cov, load.groups[g].at), load.groups[g]);
  assert.deepEqual(inspectBuilding(city, sim, a, b, undefined, undefined, context), inspectBuilding(city, sim, a, b));
 }
});

test('worker settlement records monthly money totals and daily average output, frozen until the next month', () => {
 const { city, sim, forest, shop } = district();
 assert.match(settledBuildingCard(shop, sim.buildingMonth), /暂无上月记录/);
 assert.doesNotMatch(settledBuildingCard(shop, sim.buildingMonth), /水电|营业额|入住率/);
 let turnover = 0, profit = 0, wood = 0;
 for (let d = 0; d < 30; d++) {
  const { analysis: a } = step(city, sim);
  turnover += a.econ.firms.get(shop.id)?.turnover ?? 0;
  profit += a.econ.firms.get(shop.id)?.profit ?? 0;
  wood += a.daily.role.get(forest.id)?.raw ?? 0;
 }
 const month = sim.buildingMonth!, r = month.reports[shop.id];
 assert.equal(month.day, 30);
 assert.equal(month.label, '建城第 1 年 · 9 月');
 assert.equal(Object.keys(month.reports).length, city.buildings.size);
 const money = (v: number) => `¥${v >= 10 ? Math.round(v).toLocaleString('zh-CN') : v.toFixed(1)}`;
 assert.equal(r.books.find(([k]) => k === '上月营业额')?.[1], money(turnover));
 assert.equal(r.books.find(([k]) => k === '上月利润')?.[1], `${profit < 0 ? '−' : '+'}${money(Math.abs(profit))}`);
 assert.equal(r.why.includes('loss'), profit < 0);
 assert.match(month.reports[forest.id].goods[0].value, new RegExp(`^${Math.round(wood/30)} 件/天`));
 const html = settledBuildingCard(shop, month), copy = structuredClone(month);
 const fresh = city.place('home', 2, 10)!;
 assert.match(settledBuildingCard(fresh, month), /暂无上月记录/);
 city.buildings.get(shop.id)!.occ = .1;
 sim.taxes.c = 20;
 for (let d = 0; d < 29; d++) {
  step(city, sim);
  assert.equal(sim.buildingMonth, month);
  assert.equal(settledBuildingCard(shop, sim.buildingMonth), html);
 }
 assert.deepEqual(month, copy);
 step(city, sim);
 assert.notEqual(sim.buildingMonth, month);
 assert.equal(sim.buildingMonth!.label, '建城第 1 年 · 10 月');
 assert.ok(sim.buildingMonth!.reports[fresh.id]);
 assert.deepEqual(sim.buildingSums, {});
 assert.equal(monthLabel(359), '建城第 1 年 · 8 月');
 assert.equal(monthLabel(360), '建城第 2 年 · 9 月');
});

test('a saved farm report replaces its obsolete foot traffic warning with its recorded staffing', () => {
 const { city, sim } = district();
 const farm = city.place('farm', 4, 13)!;
 sim.day = 30;
 settleBuildingMonth(city, sim, analyze(city, sim));
 const month = sim.buildingMonth!, report = month.reports[farm.id];
 report.why = ['quiet'];
 const { sim: restored } = readSave(toStored({ city: city.serialize(), sim, savedAt: 1 }));
 const html = settledBuildingCard(farm, restored.buildingMonth);
 assert.match(html, /缺少工人<\/span><b>0 \/ 12<\/b>/);
 assert.doesNotMatch(html, /客流不足/);
 report.filled = report.jobs;
 assert.doesNotMatch(settledBuildingCard(farm, month), /缺少工人|客流不足/);
});

test('partial-month averages use counted days and loss uses the whole month rather than the last day', () => {
 const { city, sim, forest, shop } = district(), a = analyze(city, sim);
 const firm = a.econ.firms.get(shop.id)!;
 const role = a.daily.role.get(forest.id)!;
 firm.turnover = 100; firm.profit = -20; role.raw = 10;
 countBuildingDay(city, sim, a);
 firm.turnover = 50; firm.profit = 5; role.raw = 30;
 countBuildingDay(city, sim, a);
 sim.day = 30;
 settleBuildingMonth(city, sim, a);
 const r = sim.buildingMonth!.reports[shop.id];
 assert.ok(r.why.includes('loss'));
 assert.deepEqual(r.books.slice(0, 2), [['上月营业额', '¥150'], ['上月利润', '−¥15']]);
 assert.match(sim.buildingMonth!.reports[forest.id].goods[0].value, /^20 件\/天/);
 sim.buildingSums[shop.id] = { days: 2, turnover: 1, profit: 10, raw: [0, 0, 0] };
 firm.profit = -5;
 sim.day = 60;
 settleBuildingMonth(city, sim, a);
 assert.ok(!sim.buildingMonth!.reports[shop.id].why.includes('loss'));
});

test('settlement freezes building state from the same instant as the last day analysis', () => {
 const { city, sim, shop } = district();
 city.place('home', 2, 13, 0, 0, { w: 2, d: 2, floors: 6 });
 shop.floors = 12;
 shop.occ = .5;
 sim.day = 29;
 const before = { ...shop }, a = analyze(city, sim);
 const expected = inspectBuilding(city, sim, a, before);
 step(city, sim);
 const r = sim.buildingMonth!.reports[shop.id];
 assert.notEqual(shop.occ, before.occ, 'occupancy actually changes during the settlement day');
 assert.equal(r.occ, before.occ);
 assert.equal(r.jobs, expected.jobs);
 assert.equal(r.filled, expected.filled);
 assert.ok(r.filled! <= r.jobs);
});

test('save round-trip retains settled records and in-progress sums; v44/v45 migrate empty and malformed records are refused', () => {
 const { city, sim, shop } = district();
 for (let d = 0; d < 33; d++) step(city, sim);
 const game = { city: city.serialize(), sim, savedAt: 1 };
 const back = decodeSaveFile(encodeSaveFile(game));
 assert.deepEqual(back.sim, sim);
 const otherCity = City.from(back.city);
 for (let d = 0; d < 27; d++) { step(city, sim); step(otherCity, back.sim); }
 assert.deepEqual(back.sim.buildingMonth, sim.buildingMonth);
 for (const version of [44, 45]) {
  const old = { ...toStored(game), version, sim: { ...sim } };
  const migrated = readSave(old).sim;
  assert.equal(migrated.buildingMonth, null);
  assert.deepEqual(migrated.buildingSums, {});
  assert.match(settledBuildingCard(shop, migrated.buildingMonth), /暂无上月记录/);
 }
 for (const broken of [
  { ...sim, buildingSums: { [shop.id]: { days: 0, turnover: 1, profit: 0, raw: [0, 0, 0] } } },
  { ...sim, buildingMonth: { ...sim.buildingMonth!, label: 'wrong month' } },
  { ...sim, buildingMonth: { ...sim.buildingMonth!, reports: { [shop.id]: {} } } },
 ]) assert.throws(() => readSave({ ...toStored(game), sim: broken }), /building history/);
 const record = structuredClone(sim.buildingMonth!);
 record.reports[shop.id].shopName = '<img src=x onerror=alert(1)>';
 const html = settledBuildingCard(shop, record);
 assert.ok(html.includes('&lt;img'));
 assert.ok(!html.includes('<img'));
});

test('unreachable commute survives settlement, structured saves and JSON saves without allowing other nonfinite fields', () => {
 const city = new City(32), sim = newState(), home = city.place('home', 6, 6)!;
 sim.day = 29;
 step(city, sim);
 const game = { city: city.serialize(), sim, savedAt: 1 };
 const report = sim.buildingMonth!.reports[home.id];
 assert.equal(report.commute, Infinity);
 const html = settledBuildingCard(home, sim.buildingMonth);
 assert.match(html, /通勤/);
 const text = encodeSaveFile(game);
 assert.match(text, /"\$infinity":true/);
 for (const restored of [readSave(toStored(game)), decodeSaveFile(text)]) {
  assert.equal(restored.sim.buildingMonth!.reports[home.id].commute, Infinity);
  assert.equal(settledBuildingCard(home, restored.sim.buildingMonth), html);
 }
 for (const value of [NaN, -Infinity, 'Infinity', {}]) {
  const stored = structuredClone(toStored(game));
  (stored.sim.buildingMonth!.reports[home.id] as unknown as Record<string, unknown>).commute = value;
  assert.throws(() => readSave(stored), /building history/);
 }
 const stored = structuredClone(toStored(game));
 stored.sim.buildingMonth!.reports[home.id].coverage.utility = Infinity;
 assert.throws(() => readSave(stored), /building history/);
});

test('transport sends records only on load/settlement, merges stale records, resets on another city, and dumps all sums', () => {
 const { city, sim } = district(), messages: Snapshot[] = [], toHost: ToHost[] = [];
 let dump: DumpReply | undefined;
 const host = new SimHost(s => messages.push(structuredClone(s)), () => 0, m => { if (m.type === 'dump') dump = m; });
 // Snapshot receipts ('seen') only pace the real worker; this test hands each message to the host itself.
 const port: Port = { postMessage: m => { if (m.type !== 'seen') toHost.push(m); }, onmessage: null };
 let current: Snapshot | undefined;
 const link = new SimLink(port, { ack: () => {}, snapshot: s => { current = s; } });
 const deliver = () => { while (messages.length) link.receive(messages.shift()!); };
 link.load(city, sim); host.handle(toHost.shift()!); host.tick(0);
 assert.equal(messages[0].buildingMonth, null); deliver();
 for (let d = 0; d < 29; d++) {
  host.advance();
  assert.ok(!Object.hasOwn(messages.at(-1)!, 'buildingMonth'));
  assert.deepEqual(messages.at(-1)!.sim.buildingSums, {});
  deliver();
 }
 host.advance();
 assert.equal(messages[0].buildingMonth!.day, 30);
 // An edit pending in the main thread makes the settlement snapshot stale.
 link.send({ t: 'rename', name: '新名字' }, { ok: true });
 deliver();
 host.handle(toHost.shift()!); deliver();
 assert.equal(current!.sim.buildingMonth!.day, 30);
 host.advance();
 assert.ok(!Object.hasOwn(messages[0], 'buildingMonth')); deliver();
 assert.equal(current!.sim.buildingMonth!.day, 30);
 host.handle({ type: 'dump', id: 1 });
 assert.deepEqual(dump!.sim.buildingMonth, host.sim.buildingMonth);
 assert.deepEqual(dump!.sim.buildingSums, host.sim.buildingSums);
 assert.ok(Object.keys(dump!.sim.buildingSums).length > 0);
 link.load(new City(32), newState()); host.handle(toHost.shift()!); host.tick(0); deliver();
 assert.equal(current!.sim.buildingMonth, null);
});

test('a city saved in English loads in Chinese without its English month reports', () => {
 const { city, sim } = district();
 for (let d = 0; d < 33; d++) step(city, sim);
 const english = {
  ...sim,
  monthStats: sim.monthStats && { ...sim.monthStats, industry: sim.monthStats.industry.map((r, i) => ({ ...r, name: ['Food', 'Daily goods', 'Appliances'][i] })) },
  buildingMonth: { ...sim.buildingMonth!, label: 'Year 1 · Month 1' },
 };
 const back = readSave({ ...toStored({ city: city.serialize(), sim, savedAt: 1 }), sim: english }).sim;
 assert.equal(back.buildingMonth, null);
 assert.equal(back.monthStats, null);
 assert.deepEqual(back.buildingSums, sim.buildingSums);
 assert.equal(back.day, sim.day);
});

test('a city with Japanese month reports loads in Chinese without discarding simulation state', () => {
 const { city, sim } = district();
 for (let d = 0; d < 33; d++) step(city, sim);
 const month = sim.buildingMonth!, stats = sim.monthStats!;
 const localized = {
  ...sim,
  monthStats: { ...stats, industry: stats.industry.map(r => r.id === 'food' ? { ...r, name: messageIn('ja', '食物') } : r) },
  buildingMonth: { ...month, label: monthLabel(month.day-1, 'ja') },
 };
 const stored = toStored({ city: city.serialize(), sim: localized, savedAt: 1 });
 const back = readSave(stored);
 assert.deepEqual(back.city, stored.city);
 assert.deepEqual(back.sim, { ...sim, monthStats: null, buildingMonth: null });
 const buildingOnly = readSave({ ...stored, sim: { ...localized, monthStats: null } });
 assert.deepEqual(buildingOnly.sim, back.sim);
});
