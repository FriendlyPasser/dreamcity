import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, City, WATER, housesPeople } from '../src/core';
import { newState, analyze, census, utilitySupply, POLLUTED_LOT, footprintPollution, ROAD_REACH } from '../src/sim';
import { applyEdit, roadPlan, type Edit } from '../src/edits';
import { autoStep } from '../src/autobuild';
import { fillSevereFireGap, hasCoverageGap, shouldHealCoverage } from '../src/autobuildneeds';
import { proactiveBridge } from '../src/autobuildroads';
import { projectedUpkeep } from '../src/autobuildremodel';
import { createBareCity } from '../src/terrain';
import { levelFor } from '../src/progress';
import { createChallenge, startChallenge, bridgeRule } from '../src/challenges';
import { roadAccess, roadComponents } from '../src/traffic';

const edit = (r: ReturnType<typeof autoStep>) => { assert.ok('edit' in r, JSON.stringify(r)); return r.edit; };

test('only retires a utility station when its own road network has replacement capacity', () => {
 const city = new City(32), sim = newState();
 sim.money = 10000; sim.demand = { r: 0, c: 0, i: 0 };
 for (const y of [8, 24]) city.roads.fill(1, y * 32, (y + 1) * 32);
 city.place('powerplant', 3, 25, 1);
 const station = city.place('utility', 3, 6, 1)!;
 city.place('home', 8, 6, 1);
 city.zones[6 * 32 + 8] = 1;
 assert.ok(!('edit' in autoStep(city, sim)), 'the far plant cannot replace the only local supply');

 city.place('powerplant', 12, 9, 1);
 assert.deepEqual(autoStep(city, sim), { edit: { t: 'erase', id: station.id } });
});

test('buys the next block once the open land is used up and a claim is free', () => {
 const city = createBareCity(), sim = newState(1); sim.money = 20000; sim.demand = { r: 1, c: 1, i: 0 }; sim.milestone = 1;
 city.place('utility', 132, 125, 1);
 for (let i = 0; i < city.zones.length; i++) if (city.isOpen(i%256, (i/256)|0) && !city.roads[i] && !city.cells[i]) city.zones[i] = 2;
 const e = edit(autoStep(city, sim));
 assert.equal(e.t, 'expand');
 assert.ok(e.t === 'expand' && applyEdit(city, sim, e).ok);
 const x0 = (e.block%city.blocks)*BLOCK, y0 = ((e.block/city.blocks)|0)*BLOCK;
 const inBlock = (p: { x: number; y: number }) => p.x >= x0 && p.x < x0+BLOCK && p.y >= y0 && p.y < y0+BLOCK;
 const next = edit(autoStep(city, sim));
 assert.ok((next.t === 'road' || next.t === 'zone') && (inBlock(next.a) || inBlock(next.b)), `develops the new block: ${JSON.stringify(next)}`);
});

test('bridges the river to dry land on the far bank when the near bank is full', () => {
 const city = new City(32), sim = newState(1); sim.money = 20000; sim.demand = { r: 1, c: .2, i: 0 };
 for (let y = 0; y < 32; y++) for (let x = 12; x < 18; x++) city.terrain[y*32+x] = 1;
 for (let x = 0; x < 12; x++) city.roads[16*32+x] = 1;
 city.place('utility', 0, 14, 1);
 for (let y = 0; y < 32; y++) for (let x = 0; x < 12; x++) if (!city.roads[y*32+x] && !city.cells[y*32+x]) city.zones[y*32+x] = 2;
 const e = edit(autoStep(city, sim));
 assert.equal(e.t, 'road');
 const r = applyEdit(city, sim, e);
 assert.ok(r.ok); assert.match(r.msg ?? '', /桥/);
 assert.ok(city.road(18, 16), 'the road lands on the far bank');
});

test('builds a police station by homes outside police reach once it is unlocked and last month surplus keeps it', () => {
 const city = new City(32), sim = newState(1); sim.money = 20000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.day = 61; sim.lastIncome = 1000; sim.lastUpkeep = 950;
 for (let x = 0; x < 32; x++) city.roads[16*32+x] = 1;
 city.place('utility', 0, 17, 1);
 for (let x = 4; x < 20; x += 2) { city.zones[15*32+x] = 1; city.zones[15*32+x+1] = 1; city.place('home', x, 14, 1)!.occ = 1; }
 sim.milestone = 0;
 const police = (r: ReturnType<typeof autoStep>) => 'edit' in r && r.edit.t === 'service' && r.edit.kind === 'police';
 assert.ok(!police(autoStep(city, sim)), 'police is locked before 小村');
 sim.milestone = levelFor(50);
 assert.ok(!police(autoStep(city, sim)), 'a ¥50 surplus cannot keep a ¥100 station');
 sim.lastUpkeep = 600;
 const e = edit(autoStep(city, sim));
 assert.ok(e.t === 'service' && e.kind === 'police', JSON.stringify(e));
 assert.ok(applyEdit(city, sim, e).ok);
 const a = analyze(city, sim);
 assert.ok(a.coverage.police[14*32+10] > 0, 'homes are now covered');
 assert.notDeepEqual(edit(autoStep(city, sim)), e, 'it does not build a second one next door');
});

test('borrows for the water plant only when last month surplus carries the repayment', () => {
 const city = new City(16), sim = newState(1); sim.money = 1000; sim.demand = { r: 1, c: 0, i: 0 };
 for (let x = 0; x < 8; x++) city.roads[8*16+x] = 1;
 city.zones[7*16+2] = 1;
 sim.day = 1; sim.lastIncome = 800; sim.lastUpkeep = 500;
 const broke = autoStep(city, sim);
 assert.ok('pause' in broke && broke.pause === '资金不足', 'a ¥300 surplus cannot repay ¥442 a month');
 sim.lastUpkeep = 300;
 const e = edit(autoStep(city, sim));
 assert.deepEqual(e, { t: 'borrow', tier: 'small' });
 assert.ok(applyEdit(city, sim, e).ok);
 const plant = edit(autoStep(city, sim));
 assert.ok(plant.t === 'service' && plant.kind === 'utility');
});

test('fills a major fire coverage gap without spending the maintenance reserve', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 361; sim.money = 12000; sim.happiness = .65;
 sim.lastIncome = 2200; sim.lastUpkeep = 1000;
 for (let x = 0; x < 48; x++) city.roads[24*48+x] = 1;
 city.place('utility', 2, 25, 1);
 city.place('police', 5, 25, 1);
 assert.ok(city.place('fire', 46, 25, 1));
 const homes = Array.from({ length: 8 }, (_, k) =>
  city.place('highrise', 8 + k*2, 22, 1, 0, { w: 2, d: 2, floors: 8 })!);
 sim.pop = census(city).pop;
 sim.milestone = levelFor(sim.pop);
 const before = analyze(city, sim);
 assert.ok(homes.every(b => before.response.fire[b.y*48+b.x] >= 14));
 const roads = Array.from({ length: 48 }, (_, x) => 24*48+x), connected = new Uint8Array(48*48);
 for (const i of roads) connected[i] = 1;
 const context = { city, sim, a: before, n: 48, roads, connected, access: roadAccess(city, ROAD_REACH),
  reserve: 1000, needsUtility: false, utility: utilitySupply(city), reserved: new Uint8Array(48*48), distance: (x: number, y: number) => (x-16)**2+(y-24)**2 };
 assert.equal(fillSevereFireGap({ ...context, sim: { ...sim, money: 4000 } }), undefined);
 const e = fillSevereFireGap(context);
 assert.ok(e?.t === 'service' && e.kind === 'fire' && !e.installments, JSON.stringify(e));
 assert.ok(applyEdit(city, sim, e).ok);
 const after = analyze(city, sim);
 assert.ok(homes.every(b => after.response.fire[b.y*48+b.x] < before.response.fire[b.y*48+b.x]), 'the new station shortens response to the homes');
});

test('rezones empty lots nobody wants for a zone that is wanted when no free land is left', () => {
 const city = new City(16), sim = newState(1); sim.money = 10000; sim.demand = { r: -.2, c: 0, i: .6 };
 for (let x = 0; x < 16; x++) city.roads[8*16+x] = 1;
 city.place('utility', 0, 6, 1);
 for (let i = 0; i < 256; i++) if (!city.roads[i] && !city.cells[i]) city.zones[i] = 1;
 const e = edit(autoStep(city, sim));
 if (e.t !== 'zone') return assert.fail(JSON.stringify(e));
 assert.ok(e.z !== 1 && e.z !== 4 && e.z !== 5, `zone ${e.z} is not another kind of home`);
 const { a: from, b: to } = e;
 for (let ty: number = from.y; ty <= to.y; ty++) for (let tx: number = from.x; tx <= to.x; tx++) assert.equal(city.zones[ty*16+tx], 1, 'it takes lots that were zoned for homes');
 assert.ok(applyEdit(city, sim, e).ok);
 sim.demand = { r: .6, c: 0, i: -.2 };
 const r = autoStep(city, sim);
 assert.ok(!('edit' in r && r.edit.t === 'zone' && r.edit.z === 1 && city.zones[r.edit.a.y*16+r.edit.a.x] === 1), 'homes in demand keep their own lots');
});

test('upgrades 2 clinics to hospital on thin surplus and retires superseded clinics without oscillation', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 61; sim.money = 30000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 1200; sim.milestone = levelFor(1200);
 // Coverage-heal runs first while mood is below the cutoff; this test is the upgrade path after that.
 sim.happiness = 0.6;
 for (let x = 0; x < 48; x++) city.roads[24*48+x] = 1;
 city.place('utility', 2, 25, 1);
 city.place('police', 6, 25, 1); city.place('fire', 9, 25, 1);
 city.place('school', 12, 25, 1); city.place('garbage', 15, 25, 1); city.place('park', 18, 25, 1);
 city.place('clinic', 21, 25, 1); city.place('clinic', 25, 25, 1);
 for (let x = 4; x < 36; x += 2) { city.zones[22*48+x] = 1; city.zones[22*48+x+1] = 1; city.place('home', x, 22, 1)!.occ = 1; }
 // Surplus ~200 is below hospital's raw 280+50 upkeep, yet net upkeep after retiring 2 clinics is only 20.
 const a = analyze(city, sim);
 const baseUpkeep = Math.round(48 * 0.5) + 200 + 100 + 100 + 120 + 60 + 40 + 260;
 sim.lastUpkeep = baseUpkeep;
 sim.lastIncome = baseUpkeep + 200;

 const up = edit(autoStep(city, sim, 'standard', a));
 assert.ok(up.t === 'service' && up.kind === 'hospital', JSON.stringify(up));
 assert.ok(applyEdit(city, sim, up).ok);

 // Next steps retire superseded clinics until count fits cap + 1, then stop without rebuilding clinics.
 const actions: string[] = [];
 for (let k = 0; k < 5; k++) {
  const next = autoStep(city, sim);
  if ('edit' in next) {
   actions.push(next.edit.t);
   if (next.edit.t === 'erase') assert.equal(city.buildings.get(next.edit.id)?.kind, 'clinic');
   assert.ok(applyEdit(city, sim, next.edit).ok);
   assert.ok(!(next.edit.t === 'service' && next.edit.kind === 'clinic'), 'does not oscillate by rebuilding clinic');
  }
 }
 assert.ok(actions.includes('erase'), 'retires overlapping clinic');
 assert.equal([...city.buildings.values()].filter(b => b.kind === 'clinic').length, 0);
 assert.equal([...city.buildings.values()].filter(b => b.kind === 'hospital').length, 1);
});

test('upgrades police, fire, and park to large facilities and respects stationCap hysteresis', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 61; sim.money = 60000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 3000; sim.milestone = levelFor(3000);
 for (let x = 0; x < 48; x++) city.roads[24*48+x] = 1;
 city.place('powerplant', 2, 25, 1);
 city.place('school', 6, 25, 1); city.place('garbage', 9, 25, 1); city.place('hospital', 12, 25, 1);
 city.place('police', 16, 25, 1); city.place('police', 19, 25, 1);
 city.place('fire', 22, 25, 1); city.place('fire', 25, 25, 1);
 city.place('park', 28, 25, 1); city.place('park', 31, 25, 1);
 sim.lastUpkeep = 1600; sim.lastIncome = 2400;

 const built: string[] = [];
 for (let k = 0; k < 8; k++) {
  const r = autoStep(city, sim);
  if ('pause' in r) break;
  if (r.edit.t === 'service') built.push(r.edit.kind);
  assert.ok(applyEdit(city, sim, r.edit).ok);
 }
 assert.ok(built.includes('policehq'), JSON.stringify(built));
 assert.ok(built.includes('firehq'), JSON.stringify(built));
 assert.ok(built.includes('citypark'), JSON.stringify(built));
});

test('pier #2 picks a site on the same water component as pier #1 and ignores a disconnected pond', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 61; sim.money = 60000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 3000; sim.milestone = levelFor(3000);
 // Main river along y = 18..20 reaches the western edge.
 for (let y = 18; y <= 20; y++) for (let x = 0; x < 44; x++) city.terrain[y*48+x] = WATER;
 // Small disconnected pond at x = 8..11, y = 30..33
 for (let y = 30; y <= 33; y++) for (let x = 8; x <= 11; x++) city.terrain[y*48+x] = WATER;
 for (let x = 0; x < 48; x++) city.roads[23*48+x] = 1;
 for (let y = 18; y < 35; y++) city.roads[y*48+4] = 1;
 city.place('powerplant', 5, 25, 1);
 city.place('police', 9, 25, 1); city.place('fire', 12, 25, 1); city.place('clinic', 15, 25, 1);
 city.place('school', 18, 25, 1); city.place('garbage', 21, 25, 1); city.place('park', 25, 25, 1);
 let cx = 2;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill'] as const) {
  city.place(k, cx, 29, 0);
  for (let rx = cx; rx < cx + 3; rx++) city.roads[28*48+rx] = 1;
  cx += 4;
 }
 for (let x = 2; x < 46; x++) city.roads[37*48+x] = 1;
 for (let y = 24; y <= 37; y++) city.roads[y*48+4] = 1;
 let ux = 5;
 for (const k of ['station', 'highschool', 'hospital', 'depot', 'policehq', 'firehq', 'lighthouse'] as const) {
  assert.ok(city.place(k, ux, 38, 0), `placed ${k} at ${ux}`);
  ux += 5;
 }
 // Pier #1 placed along the main river at (10, 21) touching y=20 water and y=23 road
 city.place('pier', 10, 21, 0);
 sim.sorting = true;
 sim.lastUpkeep = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastIncome = sim.lastUpkeep + 800;

 let pier2: { x: number; y: number } | undefined;
 for (let k = 0; k < 5; k++) {
  const r = autoStep(city, sim);
  if ('edit' in r && r.edit.t === 'service' && r.edit.kind === 'pier') {
   pier2 = r.edit.p;
   assert.ok(applyEdit(city, sim, r.edit).ok);
   break;
  }
  if ('edit' in r) assert.ok(applyEdit(city, sim, r.edit).ok);
 }
 assert.ok(pier2, 'second pier was placed');
 assert.ok(pier2.y <= 22 && pier2.y >= 16, `expected pier2 on main river, got ${JSON.stringify(pier2)}`);
 assert.ok((pier2.x - 10) ** 2 + (pier2.y - 21) ** 2 >= 36, 'pier2 spaced apart from pier1');
});

test('station expands east along the avenue corridor when no map edge is open and places on the edge', () => {
 const city = createBareCity(), sim = newState(1);
 sim.day = 100; sim.money = 80000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 2000; sim.milestone = levelFor(2000); sim.sorting = true;
 city.place('powerplant', 130, 124, 1);
 city.place('police', 134, 125, 1); city.place('fire', 137, 125, 1); city.place('clinic', 140, 125, 1);
 city.place('school', 143, 125, 1); city.place('garbage', 146, 125, 1); city.place('park', 149, 125, 1);
 for (let x = 96; x < 156; x++) city.roads[123*256+x] = 1;
 city.roads[124*256+128] = 1; city.roads[125*256+128] = 1; city.roads[126*256+128] = 1;
 let sx = 97;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill', 'highschool', 'hospital', 'depot', 'policehq', 'firehq'] as const) {
  assert.ok(city.place(k, sx, 120, 0), `placed ${k} at ${sx}`);
  sx += 4;
 }
 sim.lastUpkeep = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastIncome = sim.lastUpkeep + 600;

 let builtStation = false;
 for (let k = 0; k < 6; k++) {
  const r = autoStep(city, sim);
  assert.ok('edit' in r, JSON.stringify(r));
  assert.ok(applyEdit(city, sim, r.edit).ok, JSON.stringify(r.edit));
  if (r.edit.t === 'service' && r.edit.kind === 'station') { builtStation = true; break; }
 }
 assert.ok(builtStation, 'expanded to east edge and built station');
});

test('an affordable arterial upgrade is not deferred by power headroom or a coverage gap', () => {
 const n = 32, city = new City(n), sim = newState(1);
 sim.day = 1440; sim.money = 3000; sim.lastUpkeep = 2000; sim.lastIncome = 2200;
 sim.pop = 800; sim.milestone = levelFor(sim.pop); sim.happiness = .48;
 sim.demand = { r: 0, c: 0, i: 0 };
 city.roads.fill(1, 16*n, 17*n);
 city.place('utility', 2, 17);
 for (let x = 8; x < 20; x += 2) city.place('highrise', x, 14, 0, 0, {w:2,d:2,floors:13});
 const a = analyze(city, sim);
 assert.deepEqual(utilitySupply(city), {demand:1560, capacity:2000});
 assert.ok(shouldHealCoverage({ sim }));
 assert.ok(hasCoverageGap({city, sim, a, n, distance: () => 0}));
 a.traffic.cost[16*n+16] = 2.7;
 const arterial: Edit = { t: 'road', a: {x:10,y:16}, b: {x:22,y:16}, level: 3 };
 assert.notDeepEqual(autoStep(city, {...sim, money: 2300}, 'standard', a), {edit: arterial});
 assert.deepEqual(autoStep(city, sim, 'standard', a), {edit: arterial});
 assert.ok(applyEdit(city, sim, arterial).ok);
 assert.equal(city.roads.filter(level => level === 3).length, 13);
});

test('depot upgrades a street to avenue when none exists and builds depot', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 61; sim.money = 60000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 1200; sim.milestone = levelFor(1200); sim.sorting = true;
 for (let x = 0; x < 48; x++) city.roads[24*48+x] = 1;
 city.place('powerplant', 2, 25, 1);
 city.place('police', 6, 25, 1); city.place('fire', 9, 25, 1); city.place('clinic', 12, 25, 1);
 city.place('school', 15, 25, 1); city.place('garbage', 18, 25, 1); city.place('park', 21, 25, 1);
 let dx = 2;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill', 'highschool', 'hospital'] as const) {
  for (let rx = dx; rx < dx + 3; rx++) city.roads[23*48+rx] = 1;
  assert.ok(city.place(k, dx, 20, 0), `placed ${k}`);
  dx += 4;
 }
 sim.lastUpkeep = 1200; sim.lastIncome = 3000;

 let sawAvenue = false, sawDepot = false;
 for (let k = 0; k < 6; k++) {
  const r = autoStep(city, sim);
  if ('pause' in r) break;
  if (r.edit.t === 'road' && r.edit.level === 3) sawAvenue = true;
  if (r.edit.t === 'service' && r.edit.kind === 'depot') { sawDepot = true; assert.ok(applyEdit(city, sim, r.edit).ok); break; }
  assert.ok(applyEdit(city, sim, r.edit).ok, JSON.stringify(r.edit));
 }
 assert.ok(sawAvenue, 'upgraded a street to avenue for depot');
 assert.ok(sawDepot, 'built depot along the new avenue');
});

test('liveSurplus prevents building a second heavy facility in the same month after surplus is consumed', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 61; sim.money = 40000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 1200; sim.milestone = levelFor(1200); sim.sorting = true;
 for (let x = 0; x < 48; x++) city.roads[24*48+x] = 1;
 city.place('utility', 2, 25, 1);
 city.place('police', 6, 25, 1); city.place('fire', 9, 25, 1); city.place('clinic', 12, 25, 1);
 city.place('school', 15, 25, 1); city.place('garbage', 18, 25, 1); city.place('park', 21, 25, 1);
 let lx = 2;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill', 'station'] as const) {
  for (let rx = lx; rx < lx + 3; rx++) city.roads[23*48+rx] = 1;
  assert.ok(city.place(k, lx, 20, 0), `placed ${k}`);
  lx += 4;
 }
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 320;
 const first = edit(autoStep(city, sim));
 assert.ok(first.t === 'service' && first.kind === 'highschool', JSON.stringify(first));
 assert.ok(applyEdit(city, sim, first).ok);

 sim.money = 4000; // below cashRunway threshold too, so only surplus check applies
 const second = autoStep(city, sim);
 assert.ok('pause' in second || (second.edit.t !== 'service' || second.edit.kind !== 'hospital'), JSON.stringify(second));
});

test('proactiveBridge builds a bridge to a 24+ tile unreached bank even while near-bank space remains', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 61; sim.money = 30000; sim.pop = 300; sim.milestone = levelFor(300);
 sim.demand = { r: 1, c: 0.2, i: 0 };
 // River at x = 22..25; road reaches x = 21 along y = 24 while plenty of open land stays on x < 22.
 for (let y = 0; y < 48; y++) for (let x = 22; x <= 25; x++) city.terrain[y*48+x] = WATER;
 for (let x = 0; x <= 21; x++) city.roads[24*48+x] = 1;
 city.place('utility', 2, 25, 1);
 city.place('police', 6, 25, 1); city.place('fire', 9, 25, 1); city.place('clinic', 12, 25, 1);
 city.place('school', 15, 25, 1); city.place('garbage', 18, 25, 1); city.place('park', 2, 21, 1);
 sim.lastUpkeep = 800; sim.lastIncome = 850;
 const e = edit(autoStep(city, sim));
 assert.equal(e.t, 'road', JSON.stringify(e));
 const res = applyEdit(city, sim, e);
 assert.ok(res.ok && (res.msg ?? '').includes('桥'), res.msg);
 assert.ok(city.road(26, 24), 'bridge lands on far bank');
});

test('proactiveBridge ignores small ponds and tiny <24-tile islands', () => {
 const city = new City(32), sim = newState(1);
 sim.day = 61; sim.money = 30000; sim.pop = 300; sim.milestone = levelFor(300);
 sim.demand = { r: 1, c: 0.2, i: 0 };
 // Tiny pond x = 10..12, y = 12..15, surrounded by open land already connected to the main road at y = 16
 for (let y = 12; y <= 15; y++) for (let x = 10; x <= 12; x++) city.terrain[y*32+x] = WATER;
 for (let x = 0; x < 32; x++) city.roads[16*32+x] = 1;
 for (let y = 10; y <= 16; y++) city.roads[y*32+9] = 1;
 city.place('utility', 2, 17, 1);
 city.place('police', 5, 17, 1); city.place('fire', 8, 17, 1); city.place('clinic', 11, 17, 1);
 city.place('school', 14, 17, 1); city.place('garbage', 17, 17, 1); city.place('park', 20, 17, 1);
 sim.lastUpkeep = 800; sim.lastIncome = 850;
 const e = edit(autoStep(city, sim));
 if (e.t === 'road') assert.equal(roadPlan(city, sim.money, e.a, e.b, e.level ?? 1).bridges, 0, 'does not bridge a connected pond');

 // Direct check: an isolated 4x5 (20 < 24) dry island across water also does not trigger proactiveBridge
 const island = new City(32);
 island.terrain.fill(WATER);
 for (let y = 12; y < 20; y++) for (let x = 0; x < 10; x++) island.terrain[y*32+x] = 0;
 for (let x = 0; x < 10; x++) island.roads[16*32+x] = 1;
 for (let y = 14; y < 18; y++) for (let x = 14; x < 19; x++) island.terrain[y*32+x] = 0; // 4x5 = 20 dry tiles
 const roads = Array.from({ length: 10 }, (_, x) => 16 * 32 + x);
 const empty = (x: number, y: number) => island.inside(x, y) && !island.water(x, y) && !island.road(x, y);
 const access = roadAccess(island, 3), comp = roadComponents(island);
 const connected = new Uint8Array(32 * 32); for (const r of roads) connected[r] = 1;
 assert.equal(proactiveBridge(island, sim, roads, empty, access, connected, 10000, 3200), undefined);
});

test('proactiveBridge respects island challenge ford rules', () => {
 const city = createChallenge('island'), sim = newState(1);
 startChallenge(sim, 'island');
 sim.day = 61; sim.money = 30000; sim.pop = 300; sim.milestone = levelFor(300);
 sim.demand = { r: 1, c: 0.2, i: 0 };
 city.place('utility', 148, 125, 1);
 for (let x = 148; x <= 153; x++) city.roads[127*256+x] = 1;
 for (let k = 0; k < 20; k++) {
  const r = autoStep(city, sim);
  if ('pause' in r) break;
  if (r.edit.t === 'road') {
   const tiles = [];
   const sx = Math.sign(r.edit.b.x - r.edit.a.x), sy = Math.sign(r.edit.b.y - r.edit.a.y);
   for (let x = r.edit.a.x; ; x += sx) { tiles.push({ x, y: r.edit.a.y }); if (x === r.edit.b.x) break; }
   for (let y = r.edit.a.y + sy; sy !== 0; y += sy) { tiles.push({ x: r.edit.b.x, y }); if (y === r.edit.b.y) break; }
   assert.equal(bridgeRule(city, sim, tiles), '');
  }
  assert.ok(applyEdit(city, sim, r.edit).ok);
 }
});

test('holds discretionary facilities and transit at 80% power load when saving for next utility plant', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 61; sim.money = 5000; sim.pop = 1200; sim.milestone = levelFor(1200);
 sim.lastUpkeep = 1200; sim.lastIncome = 2400;
 for (let x = 0; x < 48; x++) city.roads[24*48+x] = 1;
 city.place('utility', 2, 25, 1);
 for (let x = 6; x < 30; x += 2) {
  const b = city.place('factory', x, 25, 1); if (b) b.occ = 1;
  const h = city.place('home', x, 22, 0, 0, { w: 2, d: 2, floors: 4 }); if (h) h.occ = 1;
 }
 const u = utilitySupply(city, 1);
 assert.ok(u.demand >= u.capacity * 0.8 && u.demand <= u.capacity, `expected 80-100% power load, got ${u.demand}/${u.capacity}`);
 const r = autoStep(city, sim);
 if ('edit' in r) {
  assert.ok(r.edit.t !== 'service' && r.edit.t !== 'stop' && r.edit.t !== 'track' && r.edit.t !== 'tunnel', `should hold discretionary facility/transit while saving for plant, got ${JSON.stringify(r.edit)}`);
 }
});

test('balanced multi-zone ordering prioritizes unbuffered commercial zones over excess empty homes', () => {
 const city = new City(32), sim = newState(1);
 sim.money = 20000;
 sim.demand = { r: 0.4, c: 0.2, i: 0 };
 for (let x = 0; x < 32; x++) city.roads[16 * 32 + x] = 1;
 city.place('utility', 0, 14, 1);
 // 24+ empty roadside residential tiles (zone=1), 0 commercial tiles (zone=2).
 for (let x = 4; x < 16; x++) {
  city.zones[15 * 32 + x] = 1;
  city.zones[17 * 32 + x] = 1;
 }
 const r = autoStep(city, sim);
 assert.ok('edit' in r && r.edit.t === 'zone', JSON.stringify(r));
 assert.ok(r.edit.z === 2 || r.edit.z === 6, `expected commercial/mixed zone when waiting home lots >= 24, got zone ${r.edit.z}`);
});

test('coverage builds missing core service before duplicates and incinerator uses radius-5/6 buffer without polluting homes', () => {
 const city = new City(32), sim = newState(1);
 sim.day = 61; sim.money = 30000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 1000; sim.milestone = levelFor(1000);
 for (let x = 0; x < 32; x++) city.roads[16 * 32 + x] = 1;
 city.place('powerplant', 0, 13, 1);
 city.place('police', 4, 14, 1);
 city.place('fire', 7, 14, 1);
 city.place('clinic', 10, 14, 1);
 city.place('garbage', 13, 14, 1);
 city.place('park', 16, 14, 1);
 // >= 4 homes outside both police and school coverage (distant along road at x=20..26).
 for (let x = 20; x <= 26; x += 2) {
  city.zones[17 * 32 + x] = 1; city.zones[17 * 32 + x + 1] = 1;
  city.place('home', x, 17, 1)!.occ = 1;
 }
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 400;
 const missingFirst = edit(autoStep(city, sim));
 assert.ok(missingFirst.t === 'service' && missingFirst.kind === 'school', `expected missing school before 2nd police, got ${JSON.stringify(missingFirst)}`);

 // Incinerator buffer check: home at x=10..11, y=14..15; block y=12..15 outside x=18..20 so only x=18..20, y=13..15 (dist 6 from home) fits 3x3 incinerator.
 const incCity = new City(32), incSim = newState(1);
 incSim.day = 1201; incSim.money = 30000; incSim.demand = { r: 0, c: 0, i: 0 };
 incSim.pop = 1000; incSim.milestone = levelFor(1000); incSim.sorting = true;
 incSim.happiness = 0.6; // catalogue path (incinerator siting), not coverage-heal uniques
 for (let x = 0; x < 32; x++) { incCity.roads[16 * 32 + x] = 1; incCity.roads[20 * 32 + x] = 1; }
 for (let y = 16; y <= 20; y++) incCity.roads[y * 32 + 0] = 1;
 for (let y = 13; y <= 15; y++) for (let x = 21; x < 32; x++) incCity.terrain[y * 32 + x] = WATER;
 for (let y = 13; y <= 15; y++) for (let x = 3; x < 10; x++) incCity.terrain[y * 32 + x] = WATER;
 assert.ok(incCity.place('powerplant', 0, 13, 1));
 assert.ok(incCity.place('police', 4, 17, 1)); assert.ok(incCity.place('fire', 7, 17, 1));
 assert.ok(incCity.place('clinic', 10, 17, 1)); assert.ok(incCity.place('home', 10, 14, 1));
 incCity.at(10, 14)!.occ = 1;
 assert.ok(incCity.place('school', 13, 17, 1)); assert.ok(incCity.place('garbage', 16, 17, 1)); assert.ok(incCity.place('park', 19, 17, 1));
 assert.ok(incCity.place('landfill', 21, 17, 1));
 assert.ok(incCity.place('station', 29, 17, 1));
 let bx = 1;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'solar', 'recycler', 'windmill'] as const) {
  assert.ok(incCity.place(k, bx, 21, 1), `place ${k}`);
  bx += 3;
 }
 const incUpk = projectedUpkeep(incCity, incSim, analyze(incCity, incSim));
 incSim.lastUpkeep = incUpk; incSim.lastIncome = incUpk + 400;
 const built = edit(autoStep(incCity, incSim));
 assert.ok(built.t === 'service' && built.kind === 'incinerator', `expected incinerator at dist 6, got ${JSON.stringify(built)}`);
 assert.equal(built.p.x, 18);
 assert.ok(applyEdit(incCity, incSim, built).ok);
 const aAfter = analyze(incCity, incSim);
 assert.ok(footprintPollution(aAfter.pollution, 32, incCity.at(10, 14)!) < POLLUTED_LOT);
});

test('balanced multi-zone order does not bypass clearForRedevelop higher-demand guard to bulldoze homes', () => {
 const city = new City(16), sim = newState(1);
 sim.money = 10000;
 sim.demand = { r: 0.4, c: 0.2, i: 0 };
 for (let x = 0; x < 16; x++) city.roads[8 * 16 + x] = 1;
 city.place('utility', 0, 6, 1);
 for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
  if (city.roads[y * 16 + x] || city.cells[y * 16 + x]) continue;
  city.zones[y * 16 + x] = 1;
 }
 for (let y = 0; y < 16; y += 2) for (let x = 0; x < 16; x += 2) {
  if (y + 1 >= 16 || x + 1 >= 16) continue;
  if ([y * 16 + x, y * 16 + x + 1, (y + 1) * 16 + x, (y + 1) * 16 + x + 1].some(i => city.roads[i] || city.cells[i])) continue;
  const h = city.place('home', x, y, 1, 0, { w: 2, d: 2, floors: 1 });
  if (h) h.occ = 0.2;
 }
 const r = autoStep(city, sim);
 if ('edit' in r) assert.notEqual(r.edit.t, 'clear', `should not clear homes for lower-demand commercial zone: ${JSON.stringify(r.edit)}`);
});

test('tiered coverage builds 2nd clinic before 3rd police once catalogue is clear', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 101; sim.money = 30000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 1600; sim.milestone = levelFor(400); sim.sorting = true;
 // Gap-heal ranks by uncovered residents, not the catalogue tier order this test checks.
 sim.happiness = 0.6;
 for (let x = 0; x < 48; x++) { city.roads[24 * 48 + x] = 1; city.roads[20 * 48 + x] = 1; }
 for (let y = 20; y <= 24; y++) city.roads[y * 48 + 0] = 1;
 city.place('powerplant', 0, 21, 1);
 city.place('police', 4, 21, 1); city.place('police', 10, 21, 1);
 city.place('fire', 7, 21, 1); city.place('fire', 13, 21, 1);
 city.place('clinic', 16, 21, 1);
 city.place('school', 19, 22, 1); city.place('school', 22, 22, 1);
 city.place('garbage', 25, 22, 1); city.place('garbage', 28, 22, 1);
 city.place('park', 31, 22, 1); city.place('park', 34, 22, 1);
 let bx = 1;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill'] as const) {
  assert.ok(city.place(k, bx, 17, 1), `place ${k}`);
  bx += 3;
 }
 // Distant homes along x=36..44 outside police#2 & clinic coverage.
 for (let x = 36; x <= 44; x += 2) {
  city.zones[25 * 48 + x] = 1; city.zones[25 * 48 + x + 1] = 1;
  city.place('home', x, 25, 1)!.occ = 1;
 }
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 500;
 const built = edit(autoStep(city, sim));
 assert.ok(built.t === 'service' && built.kind === 'clinic', `expected 2nd clinic (tier 1) before 3rd police (tier 2), got ${JSON.stringify(built)}`);
});

test('catalogue holds savings for station once map edge is open instead of spending on depot', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 101; sim.money = 7000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 1000; sim.milestone = levelFor(1000); sim.sorting = true;
 for (let x = 0; x < 48; x++) { city.roads[24 * 48 + x] = 3; city.roads[20 * 48 + x] = 1; }
 for (let y = 20; y <= 24; y++) city.roads[y * 48 + 0] = 1;
 city.place('powerplant', 0, 21, 1);
 city.place('police', 4, 21, 1); city.place('fire', 7, 21, 1); city.place('clinic', 10, 21, 1);
 city.place('school', 13, 21, 1); city.place('garbage', 16, 21, 1); city.place('park', 19, 21, 1);
 let bx = 1;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill'] as const) {
  assert.ok(city.place(k, bx, 17, 1), `place ${k}`);
  bx += 3;
 }
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 300;
 const r = autoStep(city, sim);
 assert.ok('pause' in r, `expected hold for station rather than spending on depot/incinerator, got ${JSON.stringify(r)}`);
});

test('facilitySite accepts installment builds when cash is below sticker cost', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 101; sim.money = 10000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 1000; sim.milestone = levelFor(1000); sim.sorting = true;
 sim.happiness = 0.6; // station installment path, not a heal unique
 for (let x = 0; x < 48; x++) { city.roads[24 * 48 + x] = 1; city.roads[20 * 48 + x] = 1; }
 for (let y = 20; y <= 24; y++) city.roads[y * 48 + 0] = 1;
 city.place('powerplant', 0, 21, 1);
 city.place('police', 4, 21, 1); city.place('fire', 7, 21, 1); city.place('clinic', 10, 21, 1);
 city.place('school', 13, 21, 1); city.place('garbage', 16, 21, 1); city.place('park', 19, 21, 1);
 let bx = 1;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill'] as const) {
  assert.ok(city.place(k, bx, 17, 1), `place ${k}`);
  bx += 3;
 }
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 500;
 const built = edit(autoStep(city, sim));
 assert.ok(built.t === 'service' && built.kind === 'station' && built.installments === true, `expected station on installments when cash < 12000, got ${JSON.stringify(built)}`);
 assert.ok(applyEdit(city, sim, built).ok, 'installment station edit applies');
});

test('after year 11, coverage-heal prefers a high school and retires a school in its reach', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 360 * 11 + 1; sim.money = 20000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 6400; sim.milestone = levelFor(6400);
 sim.happiness = 0.5;
 for (let x = 0; x < 48; x++) city.roads[24 * 48 + x] = 1;
 city.place('utility', 2, 25, 1);
 city.place('police', 6, 25, 1); city.place('fire', 9, 25, 1);
 city.place('clinic', 12, 25, 1); city.place('garbage', 15, 25, 1); city.place('park', 18, 25, 1);
 city.place('school', 21, 25, 1); city.place('school', 25, 25, 1);
 city.place('school', 29, 25, 1); city.place('school', 44, 25, 1);
 // Landfills come first after year 11; this test is the high-school upgrade after that.
 city.place('landfill', 1, 1, 1); city.place('landfill', 4, 1, 1); city.place('landfill', 7, 1, 1);
 for (let x = 4; x < 36; x += 2) { city.zones[22 * 48 + x] = 1; city.zones[22 * 48 + x + 1] = 1; city.place('home', x, 22, 1)!.occ = 1; }
 sim.lastUpkeep = 8000; sim.lastIncome = 8800;

 const up = edit(autoStep(city, sim, 'standard', analyze(city, sim)));
 assert.ok(up.t === 'service' && up.kind === 'highschool', JSON.stringify(up));
 assert.ok(applyEdit(city, sim, up).ok);

 assert.equal([...city.buildings.values()].filter(b => b.kind === 'highschool').length, 1);

 // A school sitting inside the high school's reach is retired even while mood is still 0.5.
 const hs = [...city.buildings.values()].find(b => b.kind === 'highschool')!;
 city.place('school', Math.max(0, hs.x - 2), hs.y, 1);
 city.place('school', hs.x + hs.w + 1, hs.y, 1);
 const erases: string[] = [];
 for (let k = 0; k < 6; k++) {
  const next = autoStep(city, sim);
  if (!('edit' in next)) break;
  if (next.edit.t === 'erase') {
   erases.push(city.buildings.get(next.edit.id)?.kind ?? '?');
   assert.equal(city.buildings.get(next.edit.id)?.kind, 'school');
  }
  assert.ok(applyEdit(city, sim, next.edit).ok);
 }
 assert.ok(erases.includes('school'), `retires a school inside the high school's reach, got ${erases.join(',')}`);
 assert.ok([...city.buildings.values()].filter(b => b.kind === 'school').length >= 2, 'keeps edge schools');
});

test('healWaste builds an incinerator after year 11 so garbage stations can empty', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 360 * 11 + 1; sim.money = 15000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 6400; sim.milestone = levelFor(6400);
 sim.happiness = 0.5;
 for (let x = 0; x < 48; x++) city.roads[24 * 48 + x] = 1;
 city.place('utility', 2, 25, 1);
 city.place('police', 6, 25, 1); city.place('fire', 9, 25, 1);
 city.place('clinic', 12, 25, 1); city.place('garbage', 15, 25, 1); city.place('park', 18, 25, 1);
 city.place('school', 21, 25, 1); city.place('school', 25, 25, 1);
 for (let x = 4; x < 36; x += 2) { city.zones[22 * 48 + x] = 1; city.zones[22 * 48 + x + 1] = 1; city.place('home', x, 22, 1)!.occ = 1; }
 sim.lastUpkeep = 8000; sim.lastIncome = 8600;
 const e = edit(autoStep(city, sim, 'standard', analyze(city, sim)));
 assert.ok(e.t === 'service' && e.kind === 'incinerator', JSON.stringify(e));
});

test('a full freight gate gets a depot even while low mood holds the catalogue (#270)', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 400; sim.money = 30000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 2400; sim.milestone = levelFor(2400);
 sim.happiness = 0.45;
 for (let x = 0; x < 48; x++) city.roads[24 * 48 + x] = 1;
 city.place('utility', 2, 25, 1);
 city.place('police', 6, 25, 1); city.place('fire', 9, 25, 1);
 city.place('clinic', 12, 25, 1); city.place('garbage', 15, 25, 1); city.place('park', 18, 25, 1);
 city.place('school', 21, 25, 1);
 sim.lastUpkeep = 3000; sim.lastIncome = 3400;
 sim.food = { ...sim.food, want: 2000 }; sim.daily = { ...sim.daily, want: 1000 };
 const steps: string[] = [];
 for (let k = 0; k < 4; k++) {
  const a = analyze(city, sim);
  a.freight.stats.heldIn = 400;
  const e = edit(autoStep(city, sim, 'standard', a));
  steps.push(e.t === 'service' ? e.kind : e.t === 'road' ? `road${e.level ?? ''}` : e.t);
  assert.ok(applyEdit(city, sim, e).ok, JSON.stringify(e));
  if (e.t === 'service' && e.kind === 'depot') break;
 }
 assert.ok(steps.includes('depot'), `builds a depot for held goods, got ${steps.join(',')}`);
});

test('the relief depot goes on the road network whose gate holds the goods (#270)', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 400; sim.money = 30000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 2400; sim.milestone = levelFor(2400); sim.happiness = 0.45;
 for (let x = 0; x < 48; x++) { city.roads[10 * 48 + x] = 3; city.roads[34 * 48 + x] = 1; }
 city.place('utility', 2, 11, 1); city.place('utility', 2, 35, 1);
 for (const [k, x] of [['police', 6], ['fire', 9], ['clinic', 12], ['garbage', 15], ['park', 18], ['school', 21]] as const) city.place(k, x, 11, 1);
 sim.lastUpkeep = 3000; sim.lastIncome = 3400;
 sim.food = { ...sim.food, want: 2000 }; sim.daily = { ...sim.daily, want: 1000 };
 const steps: Edit[] = [];
 for (let k = 0; k < 4; k++) {
  const a = analyze(city, sim), held = roadComponents(city)[34 * 48 + 5];
  a.freight.stats.heldIn = 400;
  a.freight.cargo = new Map([[held, { in: 0, out: 0, heldIn: 400, heldOut: 0 }]]);
  const e = edit(autoStep(city, sim, 'standard', a));
  steps.push(e);
  assert.ok(applyEdit(city, sim, e).ok, JSON.stringify(e));
  if (e.t === 'service' && e.kind === 'depot') break;
 }
 const depot = steps.find(e => e.t === 'service' && e.kind === 'depot');
 assert.ok(depot && depot.t === 'service' && depot.p.y > 22, `depot on the southern network, got ${JSON.stringify(steps)}`);
});

test('a gate with no room for a depot leaves the relief depot to the next held network (#270)', () => {
 const city = new City(48), sim = newState(1);
 sim.day = 400; sim.money = 30000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 2400; sim.milestone = levelFor(2400); sim.happiness = 0.45;
 for (let x = 0; x < 48; x++) { city.roads[10 * 48 + x] = 3; city.roads[47 * 48 + x] = 1; }
 for (let y = 40; y < 47; y++) for (let x = 0; x < 48; x++) city.terrain[y * 48 + x] = WATER;
 city.place('utility', 2, 11, 1);
 for (const [k, x] of [['police', 6], ['fire', 9], ['clinic', 12], ['garbage', 15], ['park', 18], ['school', 21]] as const) city.place(k, x, 11, 1);
 sim.lastUpkeep = 3000; sim.lastIncome = 3400;
 sim.food = { ...sim.food, want: 2000 }; sim.daily = { ...sim.daily, want: 1000 };
 const comp = roadComponents(city), a = analyze(city, sim);
 a.freight.stats.heldIn = 500;
 a.freight.cargo = new Map([[comp[47 * 48 + 5], { in: 0, out: 0, heldIn: 400, heldOut: 0 }], [comp[10 * 48 + 5], { in: 0, out: 0, heldIn: 100, heldOut: 0 }]]);
 const e = edit(autoStep(city, sim, 'standard', a));
 assert.ok(e.t === 'service' && e.kind === 'depot' && e.p.y < 20, `depot on the northern network, got ${JSON.stringify(e)}`);
});

test('low mood with half-empty homes holds new home lots until a year of flat mood (#270)', async () => {
 const { homeOccupancy } = await import('../src/autobuild');
 const setup = (occ: number, stalled = false) => {
  const city = new City(48), sim = newState(1);
  if (stalled) sim.history = Array.from({ length: 12 }, (_, k) => ({ day: 30 * k, pop: 600, happiness: 0.4 }) as unknown as typeof sim.history[number]);
  sim.day = 1500; sim.money = 9000; sim.demand = { r: 0.5, c: -0.5, i: -0.5 };
  sim.pop = 600; sim.milestone = levelFor(600); sim.happiness = 0.4;
  for (let x = 0; x < 48; x++) city.roads[24 * 48 + x] = 1;
  for (let y = 25; y < 40; y++) city.roads[y * 48 + 30] = 1;
  city.place('utility', 2, 25, 1);
  for (const [k, x] of [['police', 6], ['fire', 9], ['clinic', 12], ['school', 15], ['garbage', 18], ['park', 21]] as const) city.place(k, x, 25, 1);
  for (let x = 4; x < 40; x += 2) { city.zones[22 * 48 + x] = 1; city.zones[22 * 48 + x + 1] = 1; city.place('home', x, 22, 1)!.occ = occ; }
  sim.lastUpkeep = 1000; sim.lastIncome = 5000;
  return { city, sim };
 };
 const homeLots = (occ: number, stalled = false) => {
  const { city, sim } = setup(occ, stalled);
  let n = 0;
  for (let k = 0; k < 40; k++) {
   sim.money = 9000;
   const r = autoStep(city, sim, 'standard', analyze(city, sim));
   if (!('edit' in r)) continue;
   if (r.edit.t === 'zone' && housesPeople(r.edit.z)) n++;
   applyEdit(city, sim, r.edit);
  }
  return { n, occ: homeOccupancy(city) };
 };
 const half = homeLots(.4), full = homeLots(.95), flat = homeLots(.4, true);
 assert.ok(half.occ < .7 && full.occ > .7);
 assert.equal(half.n, 0, 'no new home lots while homes are 40% full and the month is in the black');
 assert.ok(full.n > 0, 'full homes still get new lots');
 assert.ok(flat.n > 0, 'a year of flat mood zones homes again');
});

test('rich coverage healing may run a small deficit only from year 3, not on the starting grant (#270)', () => {
 const step = (day: number) => {
  const city = new City(48), sim = newState(1);
  sim.day = day; sim.money = 19000; sim.demand = { r: 0, c: 0, i: 0 };
  sim.pop = 2400; sim.milestone = levelFor(2400); sim.happiness = 0.4;
  for (let x = 0; x < 48; x++) city.roads[24 * 48 + x] = 1;
  city.place('utility', 2, 25, 1);
  for (const [k, x] of [['police', 6], ['fire', 9], ['clinic', 12], ['school', 15], ['garbage', 18], ['park', 21]] as const) city.place(k, x, 25, 1);
  for (let x = 4; x < 46; x += 2) { city.zones[22 * 48 + x] = 1; city.zones[22 * 48 + x + 1] = 1; city.place('home', x, 22, 1)!.occ = .9; }
  sim.lastUpkeep = 3000; sim.lastIncome = 2900;
  return autoStep(city, sim, 'standard', analyze(city, sim));
 };
 const early = step(400), late = step(1500);
 assert.ok(!('edit' in early && early.edit.t === 'service'), `no station at a loss in year 2, got ${JSON.stringify(early)}`);
 assert.ok('edit' in late && late.edit.t === 'service', `a station at a small loss with ¥19,000 in year 5, got ${JSON.stringify(late)}`);
});

test('a workshop short of trucks gets a freight depot on its road network near it, with an avenue there first (#369)', () => {
 const setup = (avenue: boolean) => {
  const city = new City(48), sim = newState(1);
  sim.day = 61; sim.money = 60000; sim.demand = { r: 0, c: 0, i: 0 };
  sim.pop = 1200; sim.milestone = levelFor(1200);
  sim.lastUpkeep = 1200; sim.lastIncome = 3000;
  for (let x = 0; x < 48; x++) city.roads[24 * 48 + x] = avenue && x >= 34 ? 3 : 1;
  city.place('powerplant', 2, 25, 1);
  return { city, sim, factory: city.place('factory', 40, 25, 0, 0, { w: 2, d: 2, floors: 1 })! };
 };
 const next = (city: City, sim: ReturnType<typeof newState>, short?: number) => {
  const a = analyze(city, sim);
  if (short) a.food.noTruck.set(short, 500);
  return edit(autoStep(city, sim, 'standard', a));
 };
 const near = (p: { x: number; y: number }, f: { x: number; y: number }) => Math.abs(p.x - f.x) + Math.abs(p.y - f.y) <= 12;
 const isDepot = (e: Edit) => e.t === 'service' && e.kind === 'depot';
 const isAvenue = (e: Edit) => e.t === 'road' && e.level === 3;
 for (const avenue of [true, false]) {
  const { city, sim } = setup(avenue), calm = next(city, sim);
  assert.ok(!isDepot(calm) && !isAvenue(calm), `nothing short, got ${JSON.stringify(calm)}`);
 }
 const ready = setup(true), depot = next(ready.city, ready.sim, ready.factory.id);
 assert.ok(depot.t === 'service' && depot.kind === 'depot' && near(depot.p, ready.factory), `got ${JSON.stringify(depot)}`);
 const bare = setup(false), road = next(bare.city, bare.sim, bare.factory.id);
 assert.ok(road.t === 'road' && road.level === 3 && (near(road.a, bare.factory) || near(road.b, bare.factory)), `got ${JSON.stringify(road)}`);
 assert.ok(applyEdit(bare.city, bare.sim, road).ok);
 const after = next(bare.city, bare.sim, bare.factory.id);
 assert.ok(after.t === 'service' && after.kind === 'depot' && near(after.p, bare.factory), `then the depot, got ${JSON.stringify(after)}`);
});
