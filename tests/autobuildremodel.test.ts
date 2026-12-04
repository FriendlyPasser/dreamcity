import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER, ZONE_OF, housesPeople, type Zone } from '../src/core';
import {
 GROW_MIN_DEMAND, POLLUTED_LOT, POLLUTION_EMISSIONS, ROAD_REACH, SERVICES,
 analyze, demandOf, newState, step, type Analysis, type SimState,
} from '../src/sim';
import { applyEdit } from '../src/edits';
import { autoStep } from '../src/autobuild';
import { facilities } from '../src/autobuildneeds';
import { developmentRoad, roadReservations } from '../src/autobuildroads';
import {
 BASE_ZONE, austerityTrim, buildingLoss,
 clearForCorridor, clearForRedevelop, clearForRepair, clearForSite,
 clearForUtility, clearPolluter, clearRectCheck,
 isRemovableForSpace, projectedUpkeep, type RemodelCtx,
} from '../src/autobuildremodel';
import { neighbours, roadAccess, roadComponents } from '../src/traffic';

function buffer(n: number) {
 const stride = n + 1, grid = new Int32Array(stride * stride);
 return {
  add(x: number, y: number, w: number, d: number, r: number) {
   const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r);
   const x1 = Math.min(n, x + w + r), y1 = Math.min(n, y + d + r);
   grid[y0 * stride + x0]++; grid[y0 * stride + x1]--; grid[y1 * stride + x0]--; grid[y1 * stride + x1]++;
  },
  finish() {
   const out = new Uint8Array(n * n);
   for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * stride + x;
    grid[i] += (x ? grid[i - 1] : 0) + (y ? grid[i - stride] : 0) - (x && y ? grid[i - stride - 1] : 0);
    out[y * n + x] = grid[i] > 0 ? 1 : 0;
   }
   return out;
  },
 };
}

function makeCtx(city: City, sim: SimState, analysis?: Analysis): RemodelCtx {
 const a = analysis ?? analyze(city, sim);
 const n = city.size;
 const connected = new Uint8Array(n * n), roads: number[] = [];
 for (let i = 0; i < n * n; i++) {
  if (city.roads[i] && (i % n === 0 || i % n === n - 1 || i < n || i >= n * (n - 1))) {
   connected[i] = 1;
   roads.push(i);
  }
 }
 for (let h = 0; h < roads.length; h++) {
  for (const j of neighbours(roads[h], n)) {
   if (j >= 0 && city.roads[j] && !connected[j]) { connected[j] = 1; roads.push(j); }
  }
 }
 const access = roadAccess(city, ROAD_REACH);
 const comp = roadComponents(city);
 const empty = (x: number, y: number) => {
  if (!city.inside(x, y) || !city.isOpen(x, y) || city.water(x, y) || city.roads[y * n + x] || city.zones[y * n + x]) return false;
  const b = city.at(x, y);
  return !b || !!b.wild;
 };
 const available = (x: number, y: number) => empty(x, y) && access[y * n + x] >= 0 && !!connected[access[y * n + x]];
 const reserved = roadReservations(city, roads, empty);

 const homes = buffer(n), wasteHomes = buffer(n), polluters = buffer(n);
 const radius = POLLUTION_EMISSIONS.factory!.radius, wasteRadius = POLLUTION_EMISSIONS.landfill!.radius;
 for (let i = 0; i < n * n; i++) {
  const z = city.zones[i] as Zone, x = i % n, y = (i / n) | 0;
  if (housesPeople(z)) { homes.add(x, y, 1, 1, radius); wasteHomes.add(x, y, 1, 1, wasteRadius); }
  if (z === 3 || z === 7) polluters.add(x, y, 1, 1, POLLUTION_EMISSIONS[z === 3 ? 'factory' : 'lab']!.radius);
 }
 for (const b of city.buildings.values()) {
  if (housesPeople(ZONE_OF[b.kind])) { homes.add(b.x, b.y, b.w, b.d, radius); wasteHomes.add(b.x, b.y, b.w, b.d, wasteRadius); }
  const p = POLLUTION_EMISSIONS[b.kind];
  if (p) polluters.add(b.x, b.y, b.w, b.d, p.radius);
 }
 const unsafeIndustry = homes.finish(), unsafeWaste = wasteHomes.finish(), unsafeHome = polluters.finish();
 const unsafeFor = (z: Zone) => (z === 3 || z === 7) ? unsafeIndustry : housesPeople(z) ? unsafeHome : null;

 const zones = ([1, 2, 3, 7, 8, 9] as const)
  .filter(z => demandOf(sim.demand, z) > GROW_MIN_DEMAND)
  .sort((p, q) => demandOf(sim.demand, q) - demandOf(sim.demand, p));

 const waiting = () => {
  const out = new Array<number>(10).fill(0);
  for (let i = 0; i < n * n; i++) {
   const z = city.zones[i] as Zone;
   if (z && !city.cells[i] && !city.roads[i] && a.dist[i] <= ROAD_REACH && a.coverage.utility[i] > 0) out[BASE_ZONE[z]]++;
  }
  return out;
 };

 const distance = (x: number, y: number) => (x - n / 2) ** 2 + (y - n / 2) ** 2;
 const needsUtility = a.utility.capacity <= a.utility.demand && (a.utility.demand > 0 || city.zones.some(Boolean) || zones.length > 0);
 const reserve = SERVICES.utility.upkeep + (needsUtility ? SERVICES.utility.cost : 0);

 return {
  city, sim, a, n, reserve, needsUtility, utility: a.utility,
  reserved, roads, access, connected, unsafeIndustry, unsafeWaste, distance,
  zones, empty, available, unsafeHome, unsafeFor, waiting, comp,
 };
}

function addRoadLine(city: City, x0: number, y0: number, x1: number, y1: number) {
 const n = city.size;
 for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) city.roads[y * n + x] = 1;
}

test('isRemovableForSpace and clearRectCheck keep wanted buildings and leave the city untouched', () => {
 const city = new City(16), sim = newState(1);
 const normal = city.place('home', 12, 4, 0, 0, { w: 2, d: 2, floors: 1 })!;
 normal.occ = 0.1;
 assert.equal(isRemovableForSpace(normal, sim), true);
 const lived = city.place('home', 1, 10, 0, 0, { w: 2, d: 2, floors: 1 })!;
 lived.occ = 0.9; sim.demand = { r: .5, c: 0, i: 0 };
 assert.equal(isRemovableForSpace(lived, sim), false, 'a full home whose zone is wanted stays');
 const overLived = clearRectCheck(city, sim, 1, 10, 2, 2, { flat: true, allow: b => isRemovableForSpace(b, sim) });
 assert.equal(overLived.ok, false);
 sim.demand = { r: 0, c: 0, i: 0 };
 assert.equal(isRemovableForSpace(lived, sim), true, 'nobody wants homes: it may go');

 const overNormal = clearRectCheck(city, sim, 13, 5, 2, 2, { flat: true, allow: b => isRemovableForSpace(b, sim) });
 assert.equal(overNormal.ok, true);
 if (overNormal.ok) {
  assert.equal(overNormal.buildings.size, 1);
  assert.ok(overNormal.buildings.has(normal.id));
  assert.equal(overNormal.score, buildingLoss(normal, sim));
 }
 assert.ok(city.buildings.has(normal.id), 'checking does not demolish');
});

test('projectedUpkeep matches month-end settled upkeep across services, transit, loans, installments, and funding', () => {
 const city = new City(32), sim = newState(1);
 sim.money = 50000;
 sim.milestone = 4;
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 2, 14, 1);
 city.place('police', 6, 14, 1);
 city.place('park', 10, 14, 1);
 city.place('tree', 12, 14, 1);
 const s1 = city.place('stop', 4, 15, 2)!;
 const s2 = city.place('stop', 20, 15, 2)!;
 assert.ok(applyEdit(city, sim, { t: 'line', line: { id: 0, name: '1路', color: 0, stops: [s1.id, s2.id] } }).ok);
 assert.ok(applyEdit(city, sim, { t: 'borrow', tier: 'small' }).ok);
 assert.ok(applyEdit(city, sim, { t: 'service', kind: 'highschool', p: { x: 14, y: 13 }, installments: true }).ok);
 sim.budgets.police = 0.8;
 sim.funding = { ...sim.funding, festival: 'low' };
 for (let d = 0; d < 30; d++) step(city, sim);
 assert.equal(sim.day, 30);
 const projected = projectedUpkeep(city, sim, analyze(city, sim));
 for (let d = 0; d < 30; d++) step(city, sim);
 assert.equal(sim.day, 60);
 assert.equal(projected, sim.lastUpkeep);
});

test('austerityTrim follows tier priority, respects power/duplicate guards, and stops once upkeep <= income', () => {
 const city = new City(32), sim = newState(1);
 addRoadLine(city, 0, 16, 31, 16);
 city.place('home', 2, 14, 1)!.occ = 1;
 const plant1 = city.place('utility', 4, 14, 1)!;
 const plant2 = city.place('utility', 6, 14, 1)!;
 const police1 = city.place('police', 8, 14, 1)!;
 const police2 = city.place('police', 10, 14, 1)!;
 const park = city.place('park', 12, 14, 1)!;
 const uni = city.place('university', 16, 12, 1)!;
 const orphanStop = city.place('stop', 22, 15, 2)!;
 const used1 = city.place('stop', 24, 15, 2)!;
 const used2 = city.place('stop', 26, 15, 2)!;
 sim.lines = [{ id: 1, name: '1', color: 0, stops: [used1.id, used2.id] }];
 city.terrain[20 * 32 + 20] = 1;
 const pier = city.place('pier', 20, 18, 0)!;

 sim.day = 60;
 sim.austerity = { active: true, deficitMonths: 3 };
 sim.lastIncome = 500;
 const a = analyze(city, sim);
 assert.ok(projectedUpkeep(city, sim, a) > sim.lastIncome);

 assert.deepEqual(austerityTrim(city, sim, a), { t: 'erase', id: orphanStop.id });
 city.remove(orphanStop.id);

 assert.deepEqual(austerityTrim(city, sim, analyze(city, sim)), { t: 'erase', id: uni.id });
 city.remove(uni.id);
 assert.deepEqual(austerityTrim(city, sim, analyze(city, sim)), { t: 'erase', id: park.id });
 city.remove(park.id);

 const ePower = austerityTrim(city, sim, analyze(city, sim));
 assert.ok(ePower && ePower.t === 'erase' && (ePower.id === plant1.id || ePower.id === plant2.id));
 city.remove(ePower.id);

 const ePolice = austerityTrim(city, sim, analyze(city, sim));
 assert.ok(ePolice && ePolice.t === 'erase' && (ePolice.id === police1.id || ePolice.id === police2.id));
 city.remove(ePolice.id);

 assert.deepEqual(austerityTrim(city, sim, analyze(city, sim)), { t: 'erase', id: pier.id });
 sim.scenario = 'islands';
 assert.equal(austerityTrim(city, sim, analyze(city, sim)), undefined);
 sim.scenario = '';
 city.remove(pier.id);

 assert.equal(austerityTrim(city, sim, analyze(city, sim)), undefined);

 city.place('park', 12, 14, 1);
 sim.lastIncome = 10000;
 assert.equal(austerityTrim(city, sim, analyze(city, sim)), undefined);
});

test('clearPolluter clears factories before landfills, unblocks residential zones, and protects incinerator power', () => {
 const city = new City(32), sim = newState(1);
 sim.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 2, 17, 1);
 city.place('home', 14, 14, 1)!.occ = 1;
 const fac = city.place('factory', 16, 14, 1)!;
 const landfill = city.place('landfill', 14, 11, 0)!;

 const ctx1 = makeCtx(city, sim);
 assert.ok(ctx1.a.pollution[14 * 32 + 14] >= POLLUTED_LOT);
 const e1 = clearPolluter(ctx1, false);
 assert.deepEqual(e1, { t: 'clear', a: { x: fac.x, y: fac.y }, b: { x: fac.x + 1, y: fac.y + 1 } });
 assert.ok(applyEdit(city, sim, e1!).ok);

 const e2 = clearPolluter(makeCtx(city, sim), false);
 assert.deepEqual(e2, { t: 'clear', a: { x: landfill.x, y: landfill.y }, b: { x: landfill.x + 2, y: landfill.y + 2 } });

 city.remove(landfill.id);
 city.remove(city.at(14, 14)!.id);
 const blocker = city.place('factory', 14, 14, 1)!;
 const e3 = clearPolluter(makeCtx(city, sim), true);
 assert.deepEqual(e3, { t: 'clear', a: { x: blocker.x, y: blocker.y }, b: { x: blocker.x + 1, y: blocker.y + 1 } });

 city.remove(blocker.id);
 city.remove(city.at(2, 17)!.id);
 city.place('home', 4, 14, 1)!.occ = 1;
 city.place('garbage', 10, 14, 1)!.store = 100;
 city.place('incinerator', 6, 13, 1);
 const ctxInc = makeCtx(city, sim);
 assert.equal(clearPolluter(ctxInc, false), undefined);
});

test('clearPolluter blockedOnly leaves civic waste facilities alone and catalogue avoids 7-tile landfill buffer', () => {
 const city = new City(32), sim = newState(1);
 sim.day = 40; sim.money = 50000; sim.lastIncome = 5000; sim.lastUpkeep = 100; sim.milestone = 4;
 sim.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 0, 14, 1);
 city.place('home', 10, 14, 1)!.occ = 1;
 city.place('police', 4, 14, 1);
 city.place('fire', 6, 14, 1);
 city.place('clinic', 12, 14, 1);
 city.place('school', 14, 14, 1);
 city.place('garbage', 16, 14, 1);
 city.place('park', 18, 14, 1);
 city.place('shrine', 2, 17, 1);
 city.place('bathhouse', 4, 17, 1);
 city.place('community', 6, 17, 1);
 city.place('nursery', 8, 17, 1);
 city.place('library', 10, 17, 1);

 const e = facilities(makeCtx(city, sim));
 assert.ok(e && e.t === 'service' && e.kind === 'landfill', `expected landfill, got ${JSON.stringify(e)}`);
 // Home sits at x=10..11, so 7-tile landfill radius requires x >= 19 or x+2 <= 2
 assert.ok(e.p.x >= 19 || e.p.x + 2 <= 2, `landfill too close to home: x=${e.p.x}`);
 assert.ok(applyEdit(city, sim, e).ok);
 assert.equal(clearPolluter(makeCtx(city, sim), true), undefined);
});

test('clearForRepair punches blocked shortest path while respecting reserve', () => {
 const city = new City(32), sim = newState(1);
 sim.money = 5000;
 sim.demand = { r: 1, c: 0, i: 0 };
 for (let y = 0; y < 32; y++) for (let x = 10; x <= 13; x++) if (y !== 16) city.terrain[y * 32 + x] = 1;
 city.terrain[15 * 32 + 11] = 0; city.terrain[15 * 32 + 12] = 0;
 addRoadLine(city, 0, 16, 9, 16);
 addRoadLine(city, 14, 16, 22, 16);
 city.place('utility', 2, 14, 1);
 city.place('home', 16, 14, 1)!.occ = 1;
 const blocker = city.place('shop', 11, 15, 1, 0, { w: 2, d: 2, floors: 1 })!;
 blocker.occ = 0.1;

 const e = clearForRepair(makeCtx(city, sim), SERVICES.utility.upkeep);
 assert.ok(e && e.t === 'clear');
 assert.ok(applyEdit(city, sim, e).ok);
 assert.equal(city.buildings.has(blocker.id), false);

 const city2 = new City(16), sim2 = newState(1);
 sim2.money = 5000;
 for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) city2.terrain[y * 16 + x] = 1;
 for (let x = 0; x < 16; x++) city2.terrain[8 * 16 + x] = 0;
 addRoadLine(city2, 0, 8, 5, 8);
 addRoadLine(city2, 8, 8, 13, 8);
 for (const [x, y] of [[1, 6], [2, 6], [1, 7], [2, 7], [6, 7], [7, 7], [6, 8], [7, 8], [10, 6], [11, 6], [10, 7], [11, 7]]) {
  city2.terrain[y * 16 + x] = 0;
 }
 city2.place('utility', 1, 6, 1);
 city2.place('home', 10, 6, 1)!.occ = 1;
 const ks = city2.place('shop', 6, 7, 1, 0, { w: 2, d: 2, floors: 1 })!;
 assert.equal(clearForRepair(makeCtx(city2, sim2), SERVICES.utility.upkeep), undefined);
});

test('clearForSite and autobuildneeds coverage clear obstacles for essential services without cooldown, skip parks, and protect stationCap pop floor', () => {
 const city = new City(32), sim = newState(1);
 sim.day = 40;
 sim.money = 20000;
 sim.lastIncome = 2000;
 sim.lastUpkeep = 200;
 sim.milestone = 2;
 // Coverage-heal ranks school above police (weight 0.45 vs 0.35). This case
 // is the police clear-and-build path, so the other core services stay off.
 for (const k of ['fire', 'clinic', 'school', 'garbage', 'park'] as const) sim.budgets[k] = 0;
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 0, 14, 1);
 for (let x = 2; x < 32; x += 2) {
  if (x === 28) {
   city.place('tree', x, 14, 1);
   city.place('tree', x + 1, 14, 1);
   city.place('tree', x, 15, 1);
   city.place('tree', x + 1, 15, 1);
  } else {
   city.place('home', x, 14, 1)!.occ = 1;
  }
  city.place('home', x, 17, 1)!.occ = 1;
 }
 const ctx = makeCtx(city, sim);
 const first = facilities(ctx);
 assert.ok(first && first.t === 'clear', `expected clear, got ${JSON.stringify(first)}`);
 assert.deepEqual(first, { t: 'clear', a: { x: 28, y: 14 }, b: { x: 29, y: 15 } });
 assert.ok(applyEdit(city, sim, first).ok);

 const second = facilities(makeCtx(city, sim));
 assert.ok(second && second.t === 'service' && second.kind === 'police', `expected police, got ${JSON.stringify(second)}`);
 assert.deepEqual(second.p, { x: 28, y: 14 });

 const citySmall = new City(32), simSmall = newState(1);
 simSmall.day = 40; simSmall.money = 20000; simSmall.lastIncome = 2000; simSmall.lastUpkeep = 200; simSmall.milestone = 2;
 addRoadLine(citySmall, 0, 16, 31, 16);
 citySmall.place('utility', 0, 14, 1);
 const hIds = new Set<number>();
 for (const x of [4, 6, 8, 10]) {
  const h = citySmall.place('home', x, 14, 1)!;
  h.occ = 0.1;
  hIds.add(h.id);
 }
 const ctxSmall = makeCtx(citySmall, simSmall);
 assert.equal(clearForSite(ctxSmall, 'police', 4, 14, {
  spacing: 8, maxDist: 16, minUncovered: { uncoveredIds: hIds, total: 4, threshold: 4 },
 }), undefined);

 // Guard against dropping sim.pop below the 800-resident stationCap threshold
 const cityCap = new City(32), simCap = newState(1);
 simCap.day = 40; simCap.money = 20000; simCap.lastIncome = 2000; simCap.lastUpkeep = 200; simCap.milestone = 2;
 // Heal (happiness < 0.60) ignores stationCap. This case checks the cap when heal is off.
 simCap.happiness = 0.6;
 simCap.pop = 805;
 for (const k of ['fire', 'clinic', 'school', 'garbage', 'park'] as const) simCap.budgets[k] = 0;
 addRoadLine(cityCap, 0, 16, 31, 16);
 cityCap.place('utility', 0, 14, 1);
 cityCap.place('police', 2, 14, 1);
 for (let x = 0; x < 32; x += 2) {
  if (x >= 4) cityCap.place('home', x, 14, 1)!.occ = 1;
  cityCap.place('home', x, 17, 1)!.occ = 1;
 }
 assert.equal(facilities(makeCtx(cityCap, simCap)), undefined);

 const cityPark = new City(16), simPark = newState(1);
 simPark.day = 40; simPark.money = 20000; simPark.lastIncome = 2000; simPark.lastUpkeep = 200;
 simPark.happiness = 0.6;
 addRoadLine(cityPark, 0, 8, 15, 8);
 cityPark.place('utility', 0, 6, 1);
 for (let x = 2; x < 16; x += 2) {
  cityPark.place('home', x, 6, 1)!.occ = 1;
  cityPark.place('home', x, 9, 1)!.occ = 1;
 }
 for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
  if (!cityPark.roads[y * 16 + x] && !cityPark.cells[y * 16 + x]) cityPark.place('tree', x, y, 1);
 }
 assert.equal(facilities(makeCtx(cityPark, simPark)), undefined);
});

test('facilitySite and catalogue avoid unsafeIndustry buffer for landfill and incinerator', () => {
 const city = new City(32), sim = newState(1);
 sim.day = 40; sim.money = 50000; sim.lastIncome = 5000; sim.lastUpkeep = 100;
 sim.milestone = 4;
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 0, 14, 1);
 city.place('home', 10, 14, 1)!.occ = 1;
 city.place('police', 4, 14, 1);
 city.place('fire', 6, 14, 1);
 city.place('clinic', 12, 14, 1);
 city.place('school', 14, 14, 1);
 city.place('garbage', 16, 14, 1);
 city.place('park', 18, 14, 1);
 city.place('shrine', 2, 17, 1);
 city.place('bathhouse', 4, 17, 1);
 city.place('community', 6, 17, 1);
 city.place('nursery', 8, 17, 1);
 city.place('library', 10, 17, 1);

 const ctx = makeCtx(city, sim);
 assert.ok(ctx.unsafeWaste);
 const e = facilities(ctx);
 assert.ok(e && e.t === 'service' && e.kind === 'landfill', `expected landfill, got ${JSON.stringify(e)}`);
 for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) {
  assert.equal(ctx.unsafeWaste[(e.p.y + oy) * 32 + e.p.x + ox], 0);
 }
});

test('clearForUtility clears a site when utility demand exceeds supply and no free site exists', () => {
 const city = new City(16), sim = newState(1);
 sim.money = 10000;
 sim.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city, 0, 8, 15, 8);
 for (let y = 6; y < 8; y++) for (let x = 0; x < 16; x++) city.place('tree', x, y, 1);
 for (let y = 9; y < 11; y++) for (let x = 0; x < 16; x++) city.place('tree', x, y, 1);
 const e = clearForUtility(makeCtx(city, sim));
 assert.ok(e && e.t === 'clear');
 assert.ok(applyEdit(city, sim, e).ok);
 const ctxAfter = makeCtx(city, sim);
 assert.ok(ctxAfter.roads.length > 0);
});

test('clearForCorridor prioritizes dead ends and grid lines, punches <=4 tiles, and guards priority-2 thrashing', () => {
 const city = new City(32), sim = newState(1);
 sim.money = 10000;
 sim.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city, 0, 16, 8, 16);
 city.place('utility', 2, 14, 1);
 city.place('tree', 9, 16, 1);
 city.place('tree', 10, 16, 1);

 const e = clearForCorridor(makeCtx(city, sim));
 assert.deepEqual(e, { t: 'clear', a: { x: 9, y: 16 }, b: { x: 10, y: 16 } });
 assert.ok(applyEdit(city, sim, e!).ok);
 const ctx2 = makeCtx(city, sim);
 const road = developmentRoad(city, sim, [...ctx2.roads], ctx2.empty, ctx2.available, () => true, ctx2.reserved, ctx2.distance, ctx2.reserve);
 assert.ok(road.edit && road.edit.t === 'road');

 const city2 = new City(32), sim2 = newState(1);
 sim2.money = 10000;
 sim2.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city2, 0, 16, 12, 16);
 addRoadLine(city2, 8, 10, 8, 16);
 city2.place('utility', 2, 14, 1);
 for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
  const near = Math.abs(x - 8) <= 3 || Math.abs(y - 16) <= 3;
  if (near && !city2.roads[y * 32 + x] && !city2.cells[y * 32 + x]) {
   const h = city2.place('home', x, y, 1, 0, { w: 1, d: 1, floors: 1 });
   if (h) h.occ = 1;
  }
 }
 for (let y = 11; y <= 12; y++) for (let x = 9; x <= 11; x++) {
  const b = city2.at(x, y);
  if (b) city2.remove(b.id);
 }
 const b2x2 = city2.place('home', 9, 11, 1, 0, { w: 2, d: 2, floors: 1 })!;
 b2x2.occ = 1;
 assert.equal(clearForCorridor(makeCtx(city2, sim2)), undefined);
});

test('clearForRedevelop swaps low-occ/unwanted zones, guards same-zone/higher-zone stealing, and densifies cottages with lvDrop margin', () => {
 const city = new City(16), sim = newState(1);
 sim.money = 10000;
 sim.demand = { r: 1, c: 0, i: -0.2 };
 addRoadLine(city, 0, 8, 15, 8);
 city.place('utility', 0, 6, 1);
 const fac = city.place('factory', 4, 6, 1)!;
 fac.occ = 1;
 const emptyShop = city.place('shop', 12, 6, 1, 0, { w: 2, d: 2, floors: 1 })!;
 emptyShop.occ = 0.1;

 const zoneFor = (z: Zone, _i: number) => z;
 const e1 = clearForRedevelop(makeCtx(city, sim), zoneFor, { low: .295, high: .37, mixedPop: 400 });
 assert.deepEqual(e1, { t: 'clear', a: { x: 12, y: 6 }, b: { x: 13, y: 7 } });

 // Same-zone newly grown home at occ=0 is never cleared by Pass 1
 const citySame = new City(16), simSame = newState(1);
 simSame.money = 10000;
 simSame.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(citySame, 0, 8, 15, 8);
 citySame.place('utility', 0, 6, 1);
 citySame.place('home', 12, 6, 1)!.occ = 0;
 assert.equal(clearForRedevelop(makeCtx(citySame, simSame), zoneFor, { low: .295, high: .37, mixedPop: 400 }), undefined);

 // Higher-demand z=1 with >= 8 waiting lots prevents Pass 1 from clearing for z=2 on a home-safe spot
 const citySteal = new City(16), simSteal = newState(1);
 simSteal.money = 10000;
 simSteal.demand = { r: 1, c: 0.6, i: -0.2 };
 addRoadLine(citySteal, 0, 8, 15, 8);
 citySteal.place('utility', 0, 6, 1);
 for (let x = 2; x < 10; x++) citySteal.zones[7 * 16 + x] = 1;
 for (let x = 2; x < 6; x++) citySteal.zones[6 * 16 + x] = 1;
 citySteal.place('home', 10, 6, 1)!.occ = 1;
 citySteal.place('home', 14, 6, 1)!.occ = 1;
 const badShop = citySteal.place('farm', 12, 6, 1)!;
 badShop.occ = 0.1;
 assert.equal(clearForRedevelop(makeCtx(citySteal, simSteal), zoneFor, { low: .295, high: .37, mixedPop: 400 }), undefined);

 const city2 = new City(16), sim2 = newState(1);
 sim2.money = 10000;
 sim2.pop = 500;
 sim2.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city2, 0, 8, 15, 8);
 city2.place('utility', 0, 6, 1);
 for (const [hx, hy] of [[4, 6], [8, 6], [6, 4]] as const) {
  const k = city2.place('home', hx, hy, 1)!;
  k.occ = 1;
 }
 const cot = city2.place('cottage', 6, 6, 1, 0, { w: 2, d: 1, floors: 1 })!;
 cot.occ = 1;
 city2.place('tree', 6, 7, 1);
 const a2 = analyze(city2, sim2);
 // Cottage (0.03) + tree (0.07) needs > 0.295 + 0.105 = 0.40
 a2.landValue[6 * 16 + 6] = 0.36;
 assert.equal(clearForRedevelop(makeCtx(city2, sim2, a2), (_z, i) => a2.landValue[i] < 0.295 ? 4 : 1, { low: .295, high: .37, mixedPop: 400 }), undefined);
 a2.landValue[6 * 16 + 6] = 0.41;
 assert.equal(clearForRedevelop(makeCtx(city2, sim2, a2), (_z, i) => a2.landValue[i] < 0.295 ? 4 : 1, { low: .295, high: .37, mixedPop: 400 }), undefined, 'a full cottage is not knocked down to densify');
 cot.occ = 0.2;
 const e2 = clearForRedevelop(makeCtx(city2, sim2, a2), (_z, i) => a2.landValue[i] < 0.295 ? 4 : 1, { low: .295, high: .37, mixedPop: 400 });
 assert.deepEqual(e2, { t: 'clear', a: { x: 6, y: 6 }, b: { x: 7, y: 7 } });
});

test('remodeling planners on a 256x256 city stay below 50 ms CPU budget', t => {
 const city = new City(256), sim = newState(1);
 sim.money = 50000;
 sim.day = 60;
 sim.lastIncome = 500;
 sim.demand = { r: 1, c: 0.4, i: 0.4 };
 for (let x = 0; x < 64; x++) city.roads[128 * 256 + x] = 1;
 for (let y = 100; y <= 156; y++) city.roads[y * 256 + 32] = 1;
 city.place('utility', 10, 125, 1);
 city.place('park', 14, 125, 1);
 city.place('factory', 40, 125, 1);
 city.place('home', 44, 125, 1)!.occ = 1;
 const ctx = makeCtx(city, sim);

 const runSuite = () => {
  austerityTrim(city, sim, ctx.a);
  clearPolluter(ctx, false);
  clearForRepair(ctx, SERVICES.utility.upkeep);
  clearForUtility(ctx);
  clearForCorridor(ctx);
  clearForRedevelop(ctx, z => z, { low: .295, high: .37, mixedPop: 400 });
 };
 runSuite();

 const cpu: number[] = [], wall: number[] = [];
 for (let k = 0; k < 3; k++) {
  const start = process.cpuUsage(), at = performance.now();
  runSuite();
  const used = process.cpuUsage(start);
  cpu.push((used.user + used.system) / 1000);
  wall.push(performance.now() - at);
 }
 t.diagnostic(`256x256 remodel suite best of 3: ${Math.min(...cpu).toFixed(1)} ms CPU, ${Math.min(...wall).toFixed(1)} ms wall`);
 assert.ok(Math.min(...cpu) < 50, `expected < 50 ms CPU, got ${cpu.map(v => v.toFixed(1)).join(', ')} ms CPU`);
});

test('E2E scenario 1 (austerityTrim): autoStep trims discretionary upkeep during austerity deficit', () => {
 const city = new City(32), sim = newState(1);
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 2, 14, 1);
 city.place('home', 4, 14, 1)!.occ = 1;
 const park = city.place('park', 8, 14, 1)!;
 sim.day = 61; sim.money = -100; sim.austerity = { active: true, deficitMonths: 3 };
 sim.budgets = { garbage: .8, utility: 1, police: .8, fire: .8, school: .8, clinic: .8, park: .8 };
 sim.lastIncome = 100; sim.lastUpkeep = 500;
 const r = autoStep(city, sim);
 assert.ok('edit' in r && r.edit.t === 'erase' && r.edit.id === park.id, `expected erase park, got ${JSON.stringify(r)}`);
});

test('E2E scenario 2 (clearPolluter): autoStep clears polluter blocking homes and converges', () => {
 const city = new City(32), sim = newState(1);
 sim.money = 10000; sim.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 2, 17, 1);
 city.place('home', 14, 14, 1)!.occ = 1;
 const fac = city.place('factory', 16, 14, 1)!;
 const r = autoStep(city, sim);
 assert.ok('edit' in r && r.edit.t === 'clear' && r.edit.a.x === fac.x && r.edit.a.y === fac.y, `expected clear factory, got ${JSON.stringify(r)}`);
});

test('clearPolluter blockedOnly keeps a factory the town still wants (#270)', () => {
 const city = new City(32), sim = newState(1);
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 2, 17, 1);
 const fac = city.place('factory', 14, 14, 1)!;
 sim.demand = { r: 1, c: 0, i: 0 };
 assert.deepEqual(clearPolluter(makeCtx(city, sim), true), { t: 'clear', a: { x: fac.x, y: fac.y }, b: { x: fac.x + 1, y: fac.y + 1 } });
 sim.demand = { r: 1, c: 0, i: 0.5 };
 assert.equal(clearPolluter(makeCtx(city, sim), true), undefined);
});

test('E2E scenario 3 (clearForRepair): autoStep clears obstacle blocking road repair and reconnects', () => {
 const city = new City(32), sim = newState(1);
 sim.money = 10000; sim.demand = { r: 1, c: 0, i: 0 };
 for (let y = 0; y < 32; y++) for (let x = 10; x <= 13; x++) if (y !== 16) city.terrain[y * 32 + x] = 1;
 city.terrain[15 * 32 + 11] = 0; city.terrain[15 * 32 + 12] = 0;
 addRoadLine(city, 0, 16, 9, 16);
 addRoadLine(city, 14, 16, 22, 16);
 city.place('utility', 2, 14, 1);
 city.place('home', 16, 14, 1)!.occ = 1;
 city.place('shop', 11, 15, 1, 0, { w: 2, d: 2, floors: 1 })!.occ = 0.1;
 const r1 = autoStep(city, sim);
 assert.ok('edit' in r1 && r1.edit.t === 'clear', `expected clear, got ${JSON.stringify(r1)}`);
 assert.ok(applyEdit(city, sim, r1.edit).ok);
 const r2 = autoStep(city, sim);
 assert.ok('edit' in r2 && r2.edit.t === 'road', `expected road repair, got ${JSON.stringify(r2)}`);
});

test('E2E scenario 4 (clearForUtility): autoStep clears obstacle for utility plant and builds it', () => {
 const city = new City(16), sim = newState(1);
 sim.money = 10000; sim.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city, 0, 8, 15, 8);
 for (let y = 6; y < 8; y++) for (let x = 0; x < 16; x++) city.place('tree', x, y, 1);
 for (let y = 9; y < 11; y++) for (let x = 0; x < 16; x++) city.place('tree', x, y, 1);
 const r1 = autoStep(city, sim);
 assert.ok('edit' in r1 && r1.edit.t === 'clear', `expected clear, got ${JSON.stringify(r1)}`);
 assert.ok(applyEdit(city, sim, r1.edit).ok);
 const r2 = autoStep(city, sim);
 assert.ok('edit' in r2 && r2.edit.t === 'service' && r2.edit.kind === 'utility', `expected utility, got ${JSON.stringify(r2)}`);
});

test('autoStep does not clear a utility site in a different network from the shortage', () => {
 const city = new City(32), sim = newState();
 sim.money = 10000; sim.demand = { r: 1, c: 0, i: 0 };
 city.terrain.fill(WATER);
 for (const y of [8, 24]) {
  city.terrain.fill(0, y * 32, (y + 1) * 32);
  addRoadLine(city, 0, y, 31, y);
 }
 city.terrain[7 * 32 + 8] = 0;
 city.zones[7 * 32 + 8] = 1;
 for (const y of [22, 23]) for (const x of [3, 4, 12, 13]) city.terrain[y * 32 + x] = 0;
 assert.ok(city.place('utility', 3, 22, 1));
 assert.ok(city.place('shop', 12, 22, 1, 0, { w: 2, d: 2, floors: 1 }));

 const planned = autoStep(city, sim);
 assert.ok('pause' in planned, JSON.stringify(planned));
});

test('E2E scenario 5 (clearForSite): autoStep clears trees for essential police station and builds it', () => {
 const city = new City(32), sim = newState(1);
 sim.day = 40; sim.money = 20000; sim.lastIncome = 2000; sim.lastUpkeep = 200; sim.milestone = 2;
 sim.demand = { r: 0, c: 0, i: 0 };
 for (const k of ['fire', 'clinic', 'school', 'garbage', 'park'] as const) sim.budgets[k] = 0;
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 0, 14, 1);
 for (let x = 2; x < 32; x += 2) {
  if (x === 28) {
   for (let oy = 14; oy <= 15; oy++) for (let ox = x; ox <= x + 1; ox++) city.place('tree', ox, oy, 1);
  } else {
   city.place('home', x, 14, 1)!.occ = 1;
  }
  city.place('home', x, 17, 1)!.occ = 1;
 }
 const r1 = autoStep(city, sim);
 assert.ok('edit' in r1 && r1.edit.t === 'clear', `expected clear, got ${JSON.stringify(r1)}`);
 assert.ok(applyEdit(city, sim, r1.edit).ok);
 const r2 = autoStep(city, sim);
 assert.ok('edit' in r2 && r2.edit.t === 'service' && r2.edit.kind === 'police', `expected police, got ${JSON.stringify(r2)}`);
});

test('E2E scenario 6 (clearForCorridor): autoStep punches road corridor past trees to open land', () => {
 const city = new City(32), sim = newState(1);
 sim.money = 10000; sim.demand = { r: 1, c: 0, i: 0 };
 addRoadLine(city, 0, 16, 8, 16);
 city.place('utility', 2, 14, 1);
 for (let y = 13; y <= 19; y++) for (let x = 0; x <= 10; x++) {
  if (!city.roads[y * 32 + x] && !city.cells[y * 32 + x]) city.place('tree', x, y, 1);
 }
 const r1 = autoStep(city, sim);
 assert.ok('edit' in r1 && r1.edit.t === 'clear', `expected clear, got ${JSON.stringify(r1)}`);
 assert.ok(applyEdit(city, sim, r1.edit).ok);
 const r2 = autoStep(city, sim);
 assert.ok('edit' in r2 && r2.edit.t === 'road', `expected road, got ${JSON.stringify(r2)}`);
});

test('E2E scenario 7 (clearForRedevelop): autoStep clears unwanted building and rezones on next step', () => {
 const city = new City(16), sim = newState(1);
 sim.money = 10000; sim.demand = { r: 1, c: 0, i: -0.2 };
 addRoadLine(city, 0, 8, 15, 8);
 city.place('utility', 0, 6, 1);
 for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
  if (!city.roads[y * 16 + x] && !city.cells[y * 16 + x]) {
   const s = city.place('shop', x, y, 1, 0, { w: 1, d: 1, floors: 1 });
   if (s) s.occ = x === 12 && (y === 6 || y === 7) ? 0.1 : 1;
  }
 }
 const r1 = autoStep(city, sim);
 assert.ok('edit' in r1 && r1.edit.t === 'clear', `expected clear, got ${JSON.stringify(r1)}`);
 assert.ok(applyEdit(city, sim, r1.edit).ok);
 const r2 = autoStep(city, sim);
 assert.ok('edit' in r2 && r2.edit.t === 'zone' && r2.edit.z === 1, `expected zone 1, got ${JSON.stringify(r2)}`);
});

test('E2E landfill siting via autoStep stays outside residential unsafeWaste buffer', () => {
 const city = new City(32), sim = newState(1);
 sim.day = 40; sim.money = 50000; sim.lastIncome = 5000; sim.lastUpkeep = 100; sim.milestone = 4;
 sim.demand = { r: 0, c: 0, i: 0 };
 addRoadLine(city, 0, 16, 31, 16);
 city.place('utility', 0, 14, 1);
 city.place('home', 10, 14, 1)!.occ = 1;
 city.place('police', 4, 14, 1);
 city.place('fire', 6, 14, 1);
 city.place('clinic', 12, 14, 1);
 city.place('school', 14, 14, 1);
 city.place('garbage', 16, 14, 1);
 city.place('park', 18, 14, 1);
 city.place('shrine', 2, 17, 1);
 city.place('bathhouse', 4, 17, 1);
 city.place('community', 6, 17, 1);
 city.place('nursery', 8, 17, 1);
 city.place('library', 10, 17, 1);
 const r = autoStep(city, sim);
 assert.ok('edit' in r && r.edit.t === 'service' && r.edit.kind === 'landfill', `expected landfill, got ${JSON.stringify(r)}`);
 assert.ok(r.edit.p.x >= 19 || r.edit.p.x + 2 < 10 - POLLUTION_EMISSIONS.landfill!.radius);
});
