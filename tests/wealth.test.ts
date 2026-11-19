import test from 'node:test';
import assert from 'node:assert/strict';
import {
 City,
 LEGACY_SIZE,
 MAP_SIZE,
 SAVINGS_CAP,
 SAVINGS_RAW_MAX,
 SAVINGS_SCALE,
 WATER,
 cloneBuilding,
 createDemo,
} from '../src/core';
import { SimHost, type FromHost, type Snapshot } from '../src/simhost';
import { FREE_MONEY, analyze, newState, openDemo, step } from '../src/sim';
import { ECON } from '../src/wages';
import { LINE_COLORS, MODES, busShare } from '../src/transit';
import {
 SAVE_VERSION,
 SaveContentError,
 decodeSaveFile,
 encodeSaveFile,
 migrate,
 readSave,
 toStored,
} from '../src/savefile';
import { artKey, drawBuilding } from '../src/art';
import { formatBuildingCard, inspectBuilding } from '../src/inspect';
import { measureTextureKeys } from '../src/perf';
import { SHOPS } from '../src/shops';
import { BAD_HIGH, LAYER_ICON, LAYERS, RAIL_LAYERS } from '../src/tools';
import {
 SAVINGS_DECAY,
 WEALTH_BANDS,
 WEALTH_EFFECTS,
 WEALTH_LABEL,
 applianceWealthScale,
 computeWealthLayer,
 diluteSavingsOnArrival,
 explainWealth,
 nextWealthTier,
 resTaxRate,
 seedSteadyWealth,
 setWealthTier,
 settleDailySavings,
 syncWealthTiers,
 wealthSummary,
 wealthTierOf,
} from '../src/wealth';

const putHome = (c: City, x: number, y: number, kind: 'home' | 'cottage' | 'highrise' | 'mixed' = 'home', floors = 2) => {
 const b = c.place(kind, x, y, 0, 0, { w: 2, d: 2, floors });
 assert.ok(b, `placed ${kind} at (${x},${y})`);
 b.occ = 1;
 return b;
};

test('City.savings serializes bit-exactly across recentering, omits when empty, and tracks remove/restore/setBuildings', () => {
 const empty = new City(64);
 putHome(empty, 4, 4);
 const emptyData = empty.serialize();
 assert.equal(Object.hasOwn(emptyData, 'savings'), false, 'empty savings omits savings buffer from serialized CityData');
 assert.equal(City.from(emptyData).savings.size, 0, 'deserializing empty savings leaves map empty');

 const legacy = new City(LEGACY_SIZE);
 const h1 = putHome(legacy, 10, 12);
 const h2 = putHome(legacy, 14, 12);
 const h3 = putHome(legacy, 18, 12);
 setWealthTier(h1, 'poor');
 setWealthTier(h2, 'mid');
 setWealthTier(h3, 'rich');
 assert.equal(Object.hasOwn(h2, 'wealth'), false, 'mid wealth omits own wealth property');

 // Insert out of id order and include boundary rounding / clamping cases.
 legacy.setSavings(h3.id, 28.456);
 legacy.setSavings(h1.id, 3.001);
 legacy.setSavings(h2.id, 0.0004);
 assert.equal(legacy.savings.has(h2.id), false, 'sub-milli savings rounds to 0 and deletes entry');
 legacy.setSavings(h2.id, 55);
 assert.equal(legacy.savingsOf(h2.id), SAVINGS_CAP, 'savings clamps to SAVINGS_CAP');
 legacy.setSavings(h2.id, Number.NaN);
 assert.equal(legacy.savingsOf(h2.id), 0, 'non-finite savings resets to 0');
 legacy.setSavings(h2.id, 12.345);

 const packed = legacy.serialize();
 assert.ok(packed.savings instanceof Uint8Array, 'non-empty savings serializes as Uint8Array');
 assert.equal(packed.savings.byteLength, 3 * 8, 'packed savings holds one 8-byte record per non-zero building');
 const view = new DataView(packed.savings.buffer, packed.savings.byteOffset, packed.savings.byteLength);
 assert.deepEqual(
  [view.getUint32(0, true), view.getUint32(8, true), view.getUint32(16, true)],
  [h1.id, h2.id, h3.id],
  'serialized savings records are sorted ascending by building id',
 );

 const recentered = City.from(packed, MAP_SIZE);
 assert.equal(recentered.size, MAP_SIZE, 'legacy city recenters into MAP_SIZE');
 assert.equal(recentered.savings.get(h1.id), Math.round(3.001 * SAVINGS_SCALE), 'h1 raw millis survive 128->256 recentering');
 assert.equal(recentered.savings.get(h2.id), 12345, 'h2 raw millis survive 128->256 recentering');
 assert.equal(recentered.savings.get(h3.id), 28456, 'h3 raw millis survive 128->256 recentering');
 assert.equal(recentered.buildings.get(h1.id)!.wealth, 'poor', 'poor tier survives City.from');
 assert.equal(Object.hasOwn(recentered.buildings.get(h2.id)!, 'wealth'), false, 'mid tier stays omitted after City.from');
 assert.equal(recentered.buildings.get(h3.id)!.wealth, 'rich', 'rich tier survives City.from');

 // Unpacking skips unknown IDs, truncates over-cap raw values, and ignores malformed byte lengths.
 const orphanBuf = new Uint8Array(16);
 const ov = new DataView(orphanBuf.buffer);
 ov.setUint32(0, 999999, true);
 ov.setUint32(4, 5000, true);
 ov.setUint32(8, h1.id, true);
 ov.setUint32(12, SAVINGS_RAW_MAX + 500, true);
 const clampedCity = City.from({ ...packed, savings: orphanBuf }, MAP_SIZE);
 assert.equal(clampedCity.savings.has(999999), false, 'orphan building id in savings buffer is ignored');
 assert.equal(clampedCity.savings.get(h1.id), SAVINGS_RAW_MAX, 'raw millis above cap clamp to SAVINGS_RAW_MAX');
 const badLenCity = City.from({ ...packed, savings: new Uint8Array(7) }, MAP_SIZE);
 assert.equal(badLenCity.savings.size, 0, 'malformed non-8-byte savings buffer is ignored');

 // remove / restore / setBuildings lifecycle.
 const snapH3 = cloneBuilding(h3);
 assert.ok(legacy.remove(h3.id), 'remove deletes existing building');
 assert.equal(legacy.savings.has(h3.id), false, 'remove clears building savings');
 assert.equal(legacy.restore(cloneBuilding(h1), 9), false, 'failed restore on occupied id keeps existing savings intact');
 assert.equal(legacy.savingsOf(h1.id), 3.001, 'failed restore does not overwrite existing building savings');
 assert.equal(legacy.restore(snapH3, 28.456), true, 'restore puts building back on freed footprint');
 assert.equal(legacy.savingsOf(h3.id), 28.456, 'restore reinstates savedYuan');
 assert.equal(legacy.buildings.get(h3.id)!.wealth, 'rich', 'restore preserves wealth tier');

 legacy.setBuildings([cloneBuilding(h1)], legacy.nextId);
 assert.equal(legacy.savings.has(h1.id), true, 'setBuildings keeps savings for retained buildings');
 assert.equal(legacy.savings.has(h3.id), false, 'setBuildings prunes savings for removed buildings');
});

test('SimHost delta detects Building.wealth changes across snapshots', () => {
 const c = new City(64);
 const h = putHome(c, 10, 10);
 const posted: FromHost[] = [];
 let t = 0;
 const host = new SimHost((s: Snapshot) => posted.push(s), () => (t += 1), m => posted.push(m));
 host.handle({ type: 'load', seq: 1, city: c.serialize(), sim: newState(1) });
 host.tick(0);
 const first = posted.filter((m): m is Snapshot => m.type === 'state').at(-1)!;
 assert.equal(first.buildings.full, true, 'first snapshot is full');

 setWealthTier(host.city.buildings.get(h.id)!, 'rich');
 host.handle({ type: 'edit', seq: 2, edit: { t: 'taxes', taxes: { r: 10, c: 9, i: 9 } } });
 assert.equal(host.tick(0), true, 'dirty host publishes snapshot after edit');
 const snaps2 = posted.filter((m): m is Snapshot => m.type === 'state');
 assert.equal(snaps2.length, 2, 'second snapshot was emitted');
 const second = snaps2.at(-1)!;
 assert.equal(second.buildings.full, false, 'subsequent snapshot is incremental');
 assert.equal(second.buildings.set.find(b => b.id === h.id)?.wealth, 'rich', 'incremental delta includes building whose wealth changed');

 // Unchanged wealth emits no building in incremental delta; resetting to mid emits building without wealth.
 host.handle({ type: 'edit', seq: 3, edit: { t: 'taxes', taxes: { r: 11, c: 9, i: 9 } } });
 assert.equal(host.tick(0), true, 'dirty host publishes third snapshot');
 const snaps3 = posted.filter((m): m is Snapshot => m.type === 'state');
 assert.equal(snaps3.length, 3, 'third snapshot was emitted');
 assert.equal(snaps3.at(-1)!.buildings.set.length, 0, 'unchanged wealth emits no delta entry');

 setWealthTier(host.city.buildings.get(h.id)!, 'mid');
 host.handle({ type: 'edit', seq: 4, edit: { t: 'taxes', taxes: { r: 9, c: 9, i: 9 } } });
 assert.equal(host.tick(0), true, 'dirty host publishes fourth snapshot');
 const snaps4 = posted.filter((m): m is Snapshot => m.type === 'state');
 assert.equal(snaps4.length, 4, 'fourth snapshot was emitted');
 const backToMid = snaps4.at(-1)!.buildings.set.find(b => b.id === h.id);
 assert.ok(backToMid, 'resetting wealth to mid emits incremental delta entry');
 assert.equal(Object.hasOwn(backToMid!, 'wealth'), false, 'mid building in delta omits wealth field');
});

test('wealth modifiers scale residential taxes and appliance demand by zone and tier', () => {
 assert.equal(resTaxRate({ r: 10 }, 'poor', 0.006), 10 * 1.0 * 0.006);
 assert.equal(resTaxRate({ r: 10 }, 'mid', 0.006), 10 * 1.0 * 0.006);
 assert.equal(resTaxRate({ r: 10 }, 'rich', 0.006), 10 * 1.15 * 0.006);

 assert.equal(applianceWealthScale(5, 'poor'), 1.0);
 assert.equal(applianceWealthScale(5, 'mid'), 1.0);
 assert.equal(applianceWealthScale(5, 'rich'), 1.35);
 assert.equal(applianceWealthScale(1, 'mid'), 0);
 assert.equal(applianceWealthScale(1, 'rich'), 0);
 assert.equal(applianceWealthScale(4, 'rich'), 0);
 assert.equal(applianceWealthScale(6, 'rich'), 0);
 assert.equal(applianceWealthScale(2, 'rich'), 0, 'non-residential zones get 0 appliance scale');
});

test('nextWealthTier hysteresis prevents adjacent-day oscillation across poor/mid and mid/rich bands', () => {
 assert.equal(nextWealthTier('poor', 7.0, 0.2, 0), 'poor');
 assert.equal(nextWealthTier('poor', 9.99, 0.2, 0), 'poor', 'poor holds below 10.0 even on high net');
 assert.equal(nextWealthTier('poor', 10.0, 0.0, 0), 'mid', 'poor promotes to mid at 10.0');
 assert.equal(nextWealthTier('poor', 22.0, 0.0, 0), 'rich', 'poor can jump straight to rich at 22.0');

 assert.equal(nextWealthTier('mid', 7.0, 0.08, 0), 'mid', 'mid holds at 7.0 when net >= 0.08 and noPay == 0');
 assert.equal(nextWealthTier('mid', 7.0, 0.079, 0), 'poor', 'mid drops to poor at 7.0 when net < 0.08');
 assert.equal(nextWealthTier('mid', 7.0, 0.20, 0.01), 'poor', 'mid drops to poor at 7.0 when unaffordable demand > 0');
 assert.equal(nextWealthTier('mid', 21.99, 0.25, 0), 'mid', 'mid holds below 22.0');
 assert.equal(nextWealthTier('mid', 22.0, 0.25, 0), 'rich', 'mid promotes to rich at 22.0');

 assert.equal(nextWealthTier('rich', 18.01, 0.0, 0), 'rich', 'rich holds above 18.0');
 assert.equal(nextWealthTier('rich', 18.0, 0.0, 0), 'mid', 'rich demotes to mid at 18.0');
 assert.equal(nextWealthTier('rich', 7.0, 0.05, 0), 'poor', 'rich demotes directly to poor on severe crash');

 // Daily oscillation of +-0.8 around mid-band boundaries does not flip tiers back and forth.
 let tLow = nextWealthTier('poor', 8.5, 0.1, 0);
 for (let d = 0; d < 20; d++) {
  const sav = d % 2 === 0 ? 7.7 : 9.3;
  tLow = nextWealthTier(tLow, sav, 0.06, 0);
  assert.equal(tLow, 'poor', `day ${d} stays poor under 7.7/9.3 jitter`);
 }
 let tHigh = nextWealthTier('rich', 20.0, 0.2, 0);
 for (let d = 0; d < 20; d++) {
  const sav = d % 2 === 0 ? 19.2 : 20.8;
  tHigh = nextWealthTier(tHigh, sav, 0.2, 0);
  assert.equal(tHigh, 'rich', `day ${d} stays rich under 19.2/20.8 jitter`);
 }
});

test('exponential savings equilibrium separates poor, mid, and rich homes monotonically without oscillation', () => {
 const c = new City(64);
 const poorHome = putHome(c, 4, 4);
 const midHome = putHome(c, 8, 4);
 const richHome = putHome(c, 12, 4);
 const emptyHome = putHome(c, 16, 4);
 emptyHome.occ = 0;
 setWealthTier(emptyHome, 'rich');
 c.setSavings(emptyHome.id, 15);

 // Daily net values: 0.04 -> eq 4.0 (poor), 0.14 -> eq 14.0 (mid), 0.28 -> eq 28.0 (rich).
 const book = (b: typeof poorHome, netPerPerson: number) => {
  const pop = b.w * b.d * b.floors * 4;
  return { income: pop * (1 + netPerPerson), tax: pop * 0.2, spend: pop * 0.8, find: [1], bought: [1] };
 };
 const homes = new Map([
  [poorHome.id, book(poorHome, 0.04)],
  [midHome.id, book(midHome, 0.14)],
  [richHome.id, book(richHome, 0.28)],
 ]);

 const tailTiers: Record<number, Set<string>> = {
  [poorHome.id]: new Set(),
  [midHome.id]: new Set(),
  [richHome.id]: new Set(),
 };
 let prevRich = 0;
 for (let day = 0; day < 800; day++) {
  settleDailySavings(c, homes);
  syncWealthTiers(c, homes);
  const curRich = c.savingsOf(richHome.id);
  assert.ok(curRich >= prevRich, `day ${day} rich savings increases monotonically (${curRich} >= ${prevRich})`);
  prevRich = curRich;
  if (day >= 650) {
   tailTiers[poorHome.id].add(wealthTierOf(poorHome));
   tailTiers[midHome.id].add(wealthTierOf(midHome));
   tailTiers[richHome.id].add(wealthTierOf(richHome));
  }
 }

 assert.equal(c.savingsOf(emptyHome.id), 0, 'empty lot savings resets to 0');
 assert.equal(wealthTierOf(emptyHome), 'mid', 'empty lot wealth resets to mid');
 assert.equal(Object.hasOwn(emptyHome, 'wealth'), false, 'empty lot omits wealth property');

 // Fixed-point milli rounding stops advancing once step < 0.0005 yuan (within 0.05 yuan of net / SAVINGS_DECAY).
 assert.ok(Math.abs(c.savingsOf(poorHome.id) - 0.04 / SAVINGS_DECAY) < 0.06, 'poor equilibrium converges within rounding band of net/decay = 4');
 assert.ok(Math.abs(c.savingsOf(midHome.id) - 0.14 / SAVINGS_DECAY) < 0.06, 'mid equilibrium converges within rounding band of net/decay = 14');
 assert.ok(Math.abs(c.savingsOf(richHome.id) - 0.28 / SAVINGS_DECAY) < 0.06, 'rich equilibrium converges within rounding band of net/decay = 28');
 assert.deepEqual([...tailTiers[poorHome.id]], ['poor'], 'poor home settles without limit cycles');
 assert.deepEqual([...tailTiers[midHome.id]], ['mid'], 'mid home settles without limit cycles');
 assert.deepEqual([...tailTiers[richHome.id]], ['rich'], 'rich home settles without limit cycles');

 // seedSteadyWealth matches the analytical steady state immediately.
 const seeded = new City(64);
 const sPoor = putHome(seeded, 4, 4);
 const sMid = putHome(seeded, 8, 4);
 const sRich = putHome(seeded, 12, 4);
 const sHomes = new Map([
  [sPoor.id, book(sPoor, 0.04)],
  [sMid.id, book(sMid, 0.14)],
  [sRich.id, book(sRich, 0.28)],
 ]);
 seedSteadyWealth(seeded, sHomes);
 assert.equal(seeded.savingsOf(sPoor.id), 4);
 assert.equal(seeded.savingsOf(sMid.id), 14);
 assert.equal(seeded.savingsOf(sRich.id), 28);
 assert.equal(wealthTierOf(sPoor), 'poor');
 assert.equal(wealthTierOf(sMid), 'mid');
 assert.equal(wealthTierOf(sRich), 'rich');
});

test('diluteSavingsOnArrival scales savings proportionally and resets empty lots', () => {
 const c = new City(64);
 const h = putHome(c, 6, 6);
 c.setSavings(h.id, 20);
 diluteSavingsOnArrival(c, h, 100, 100);
 assert.equal(c.savingsOf(h.id), 10, 'doubling population with zero-savings newcomers halves per-capita savings');

 diluteSavingsOnArrival(c, h, 200, 0);
 assert.equal(c.savingsOf(h.id), 10, 'zero arrivals leaves savings untouched');

 diluteSavingsOnArrival(c, h, 0, 10);
 assert.equal(c.savingsOf(h.id), 0, 'arrivals to an empty lot start with 0 savings');
});

test('computeWealthLayer, wealthSummary, and explainWealth produce band-aligned values and distinct Chinese reasons', () => {
 const c = new City(64);
 const poor = putHome(c, 4, 4);
 const mid = putHome(c, 8, 4);
 const rich = putHome(c, 12, 4);
 c.place('shop', 16, 4);

 setWealthTier(poor, 'poor');
 c.setSavings(poor.id, 5);
 setWealthTier(mid, 'mid');
 c.setSavings(mid.id, 14.5);
 setWealthTier(rich, 'rich');
 c.setSavings(rich.id, 30);

 const layer = computeWealthLayer(c);
 const vPoor = layer[4 * 64 + 4];
 const vMid = layer[4 * 64 + 8];
 const vRich = layer[4 * 64 + 12];
 const vShop = layer[4 * 64 + 16];
 const vEmpty = layer[0];
 assert.equal(vShop, -1, 'non-residential building tiles stay -1 in wealth layer');
 assert.equal(vEmpty, -1, 'unbuilt tiles stay -1 in wealth layer');
 assert.ok(vPoor >= 0.04 && vPoor <= 0.28, `poor layer value ${vPoor} in [0.04, 0.28]`);
 assert.ok(vMid >= 0.42 && vMid <= 0.62, `mid layer value ${vMid} in [0.42, 0.62]`);
 assert.ok(vRich >= 0.74 && vRich <= 1.0, `rich layer value ${vRich} in [0.74, 1.00]`);
 assert.ok(vPoor < vMid && vMid < vRich, 'wealth layer preserves strict tier ordering');

 const sum = wealthSummary(c);
 assert.equal(sum.pop, 3 * 32, 'summary sums all occupied residential populations');
 assert.equal(sum.poor, 32);
 assert.equal(sum.mid, 32);
 assert.equal(sum.rich, 32);
 assert.equal(sum.poor + sum.mid + sum.rich, sum.pop);
 assert.ok(Math.abs(sum.avgSavings - (5 + 14.5 + 30) / 3) < 1e-6);

 const overridden = wealthSummary(c, new Map([[rich.id, { savings: 36 }]]));
 assert.ok(Math.abs(overridden.avgSavings - (5 + 14.5 + 36) / 3) < 1e-6, 'wealthSummary prefers homes override savings');
 assert.deepEqual(wealthSummary(new City(32)), { poor: 0, mid: 0, rich: 0, pop: 0, avgSavings: 0 });

 // explainWealth reason coverage across high wage, long commute, high price, savings draw, and unaffordable goods.
 const simLowTax = { taxes: { r: 9 } };
 const simHighTax = { taxes: { r: 14 } };

 const richHighWage = explainWealth(
  rich,
  c,
  {
   econ: { homes: new Map([[rich.id, { income: 30, wages: 14, tax: 2, spend: 16, find: [10], bought: [10] }]]) },
   traffic: { employment: { homes: new Map([[rich.id, { by: [0, 0, 0, 0, 0, 0, 0, 20], minutes: 20 }]]) } },
  },
  simLowTax,
 );
 assert.equal(richHighWage.label, WEALTH_LABEL.rich);
 assert.match(richHighWage.reason, /工资高/);
 assert.match(richHighWage.reason, /通勤近/);

 const midLongCommute = explainWealth(
  mid,
  c,
  {
   econ: { homes: new Map([[mid.id, { income: 20, wages: 8, tax: 1.5, spend: 17, find: [10], bought: [10] }]]) },
   traffic: { employment: { homes: new Map([[mid.id, { by: [0, 0, 18], minutes: 45 }]]) } },
  },
  simLowTax,
 );
 assert.match(midLongCommute.reason, /通勤远扣了工资/);

 const midHighPrice = explainWealth(
  mid,
  c,
  {
   econ: {
    homes: new Map([
     [mid.id, { income: 20, wages: 9, tax: 1.5, spend: 17, find: [10], bought: [10], pricePremium: 0.08 }],
    ]),
   },
   traffic: { employment: { homes: new Map([[mid.id, { by: [0, 0, 18], minutes: 20 }]]) } },
  },
  simLowTax,
 );
 assert.match(midHighPrice.reason, /东西贵/);

 const midDraw = explainWealth(
  mid,
  c,
  {
   econ: { homes: new Map([[mid.id, { income: 14, wages: 6, tax: 1, spend: 16, find: [10], bought: [10], draw: 0.2 }]]) },
   traffic: { employment: { homes: new Map([[mid.id, { by: [0, 0, 18], minutes: 20 }]]) } },
  },
  simLowTax,
 );
 assert.match(midDraw.reason, /动用积蓄/);

 const poorHighTaxNoPay = explainWealth(
  poor,
  c,
  {
   econ: { homes: new Map([[poor.id, { income: 10, wages: 2, tax: 1, spend: 9, find: [10], bought: [7] }]]) },
   traffic: { employment: { homes: new Map([[poor.id, { by: [0, 0, 18], minutes: 20 }]]) } },
  },
  simHighTax,
 );
 assert.equal(poorHighTaxNoPay.reason, '住宅税偏高，开销吃紧');

 const poorCommuteNoPay = explainWealth(
  poor,
  c,
  {
   econ: { homes: new Map([[poor.id, { income: 10, wages: 2, tax: 1, spend: 9, find: [10], bought: [7] }]]) },
   traffic: { employment: { homes: new Map([[poor.id, { by: [0, 0, 18], minutes: 42 }]]) } },
  },
  simLowTax,
 );
 assert.equal(poorCommuteNoPay.reason, '通勤远扣了工资，买不起东西');

 const poorJoblessNoPay = explainWealth(
  poor,
  c,
  {
   econ: { homes: new Map([[poor.id, { income: 8, wages: 0, tax: 0.5, spend: 7.5, find: [10], bought: [6] }]]) },
   traffic: { employment: { homes: new Map([[poor.id, { by: [0, 0, 0], minutes: Infinity }]]) } },
  },
  simLowTax,
 );
 assert.equal(poorJoblessNoPay.reason, '待业人多，买不起东西');

 const nullAnalysis = explainWealth(poor, c, null, simLowTax);
 assert.equal(nullAnalysis.tier, 'poor');
 assert.equal(nullAnalysis.savings, 5);
 assert.equal(nullAnalysis.net, 0);
 assert.equal(nullAnalysis.draw, 0);
 assert.equal(nullAnalysis.reason, '工资偏低，积蓄不多');
 assert.ok(WEALTH_BANDS.midToPoor < WEALTH_BANDS.poorToMid);
});

const stripRoad = (c: City, x0: number, y: number, x1: number) => {
 for (let x = x0; x <= x1; x++) c.roads[y * c.size + x] = 1;
};

const putBuilding = (
 c: City,
 kind: Parameters<City['place']>[0],
 x: number,
 y: number,
 floors = 2,
 occ = 1,
) => {
 const b = c.place(kind, x, y, 0, 0, { w: 2, d: 2, floors });
 assert.ok(b, `placed ${kind} at (${x},${y})`);
 b.occ = occ;
 return b;
};

const idxOf = (c: City, b: { x: number; y: number }) => b.y * c.size + b.x;

test('high-wage short-commute lot reaches rich tier, pays 1.15x tax, raises appl demand, and amplifies noise/green/shore effects', () => {
 const c = new City(64);
 stripRoad(c, 0, 32, 63);
 c.place('utility', 8, 30, 0, 0);
 putBuilding(c, 'shop', 10, 30, 2, 1);
 putBuilding(c, 'lab', 16, 30, 4, 1);
 putBuilding(c, 'lab', 20, 30, 4, 1);
 c.place('police', 26, 30, 0, 0);
 c.place('fire', 28, 30, 0, 0);
 c.place('school', 30, 30, 0, 0);
 c.place('clinic', 32, 30, 0, 0);
 putBuilding(c, 'farm', 42, 30, 1, 1);
 putBuilding(c, 'forest', 44, 30, 1, 1);
 putBuilding(c, 'factory', 46, 30, 1, 1);
 const home = putBuilding(c, 'home', 18, 30, 2, 1);
 const hr = putBuilding(c, 'highrise', 22, 30, 2, 1);
 const s = newState(3);
 s.milestone = 3;

 for (let d = 0; d < 300; d++) step(c, s);
 assert.equal(wealthTierOf(home), 'rich', 'high-wage home accumulates savings into rich tier');
 assert.ok(c.savingsOf(home.id) >= WEALTH_BANDS.midToRich, `savings ${c.savingsOf(home.id)} >= ${WEALTH_BANDS.midToRich}`);
 assert.equal(wealthTierOf(hr), 'rich', 'high-wage highrise accumulates savings into rich tier');

 const aRich = analyze(c, s, false);
 const hbRich = aRich.econ.homes.get(home.id)!;
 assert.ok(
  Math.abs(hbRich.tax - hbRich.income * s.taxes.r * ECON.resTax * 1.15) < 1e-6,
  'rich residential lot pays 1.15x residential income tax',
 );

 const cMid = City.from(structuredClone(c.serialize()));
 setWealthTier(cMid.buildings.get(home.id)!, 'mid');
 setWealthTier(cMid.buildings.get(hr.id)!, 'mid');
 const aMid = analyze(cMid, s, false);
 assert.equal(aRich.appl.role.get(home.id)?.need ?? 0, 0, 'rich Zone-1 home generates zero appliance demand');
 assert.equal(aMid.appl.role.get(home.id)?.need ?? 0, 0, 'mid Zone-1 home generates zero appliance demand');
 assert.ok(
  Math.abs((aRich.appl.role.get(hr.id)?.need ?? 0) / (aMid.appl.role.get(hr.id)?.need ?? 1) - 1.35) < 1e-6,
  'rich highrise generates 1.35x appliance demand of mid highrise',
 );

 const iHome = idxOf(c, home);
 {
  const richNoisy = City.from(structuredClone(c.serialize()));
  const midNoisy = City.from(structuredClone(cMid.serialize()));
  richNoisy.place('powerplant', 18, 33, 0, 0);
  midNoisy.place('powerplant', 18, 33, 0, 0);
  const aRN = analyze(richNoisy, s, false);
  const aMN = analyze(midNoisy, s, false);
  const richNoiseDrop = aRich.needs.living[iHome] - aRN.needs.living[iHome];
  const midNoiseDrop = aMid.needs.living[iHome] - aMN.needs.living[iHome];
  assert.ok(richNoiseDrop > midNoiseDrop, `rich noise penalty ${richNoiseDrop} > mid ${midNoiseDrop}`);
 }

 {
  const richGreen = City.from(structuredClone(c.serialize()));
  const midGreen = City.from(structuredClone(cMid.serialize()));
  for (const target of [richGreen, midGreen]) {
   target.place('park', 18, 33, 0, 0);
   target.place('tree', 20, 30, 0, 0);
   target.place('tree', 20, 31, 0, 0);
  }
  const aRG = analyze(richGreen, s, false);
  const aMG = analyze(midGreen, s, false);
  const richJoyGain = aRG.needs.joy[iHome] - aRich.needs.joy[iHome];
  const midJoyGain = aMG.needs.joy[iHome] - aMid.needs.joy[iHome];
  assert.ok(richJoyGain > midJoyGain, `rich park/tree joy gain ${richJoyGain} > mid ${midJoyGain}`);
 }

 {
  const richShore = City.from(structuredClone(c.serialize()));
  const midShore = City.from(structuredClone(cMid.serialize()));
  for (const target of [richShore, midShore]) {
   for (let y = 27; y <= 29; y++) for (let x = 18; x <= 20; x++) target.terrain[y * target.size + x] = WATER;
  }
  const aRS = analyze(richShore, s, false);
  const aMS = analyze(midShore, s, false);
  const richShoreGain = aRS.needs.living[iHome] - aRich.needs.living[iHome];
  const midShoreGain = aMS.needs.living[iHome] - aMid.needs.living[iHome];
  assert.ok(richShoreGain > midShoreGain, `rich waterfront living gain ${richShoreGain} > mid ${midShoreGain}`);
 }
});

test('cash-strapped lot draws savings before noAfford, becomes poor, and amplifies tax/price/shortage penalties and transit riders', () => {
 const c = new City(64);
 stripRoad(c, 0, 32, 63);
 c.place('utility', 8, 30, 0, 0);
 putBuilding(c, 'shop', 10, 30, 2, 1);
 const hr = putBuilding(c, 'highrise', 16, 30, 3, 1);
 c.setSavings(hr.id, 0.25);

 const s = newState(4);
 const aDay0 = analyze(c, s, false);
 const hb0 = aDay0.econ.homes.get(hr.id)!;
 assert.ok(hb0.draw > 0, `savings drawdown covers deficit on day 0 (draw=${hb0.draw})`);
 assert.equal(aDay0.econ.stats.noAfford, 0, 'noAfford stays 0 while savings cushion covers shortfall');

 for (let d = 0; d < 15; d++) step(c, s);
 assert.ok(c.savingsOf(hr.id) < 0.01, `savings drained to ${c.savingsOf(hr.id)}`);
 assert.equal(wealthTierOf(hr), 'poor', 'depleted cash-strapped home transitions to poor');

 const aPoorNow = analyze(c, s, false);
 assert.ok(aPoorNow.econ.stats.noAfford > 0, 'noAfford becomes positive after savings run out');

 const makeTwinMid = (src: City) => {
  const m = City.from(structuredClone(src.serialize()));
  setWealthTier(m.buildings.get(hr.id)!, 'mid');
  return m;
 };

 const iHr = idxOf(c, hr);
 {
  const cPoorTax = City.from(structuredClone(c.serialize()));
  putBuilding(cPoorTax, 'shop', 18, 30, 2, 1);
  const cMidTax = makeTwinMid(cPoorTax);
  const sHighTax = { ...newState(4), taxes: { r: 15, c: 9, i: 9 } };
  const aPT = analyze(cPoorTax, sHighTax, false);
  const aMT = analyze(cMidTax, sHighTax, false);
  assert.ok(aPT.needs.work[iHr] < aMT.needs.work[iHr], `poor work score ${aPT.needs.work[iHr]} < mid ${aMT.needs.work[iHr]} under high tax`);
 }

 {
  const cPoorImp = City.from(structuredClone(c.serialize()));
  cPoorImp.setSavings(hr.id, 5);
  const cMidImp = makeTwinMid(cPoorImp);
  const aPI = analyze(cPoorImp, s, false);
  const aMI = analyze(cMidImp, s, false);
  assert.ok((aPI.econ.homes.get(hr.id)?.pricePremium ?? 0) > 0, 'import-fed shops charge a shelf price premium');
  assert.ok(aPI.needs.goods[iHr] < aMI.needs.goods[iHr], `poor goods score ${aPI.needs.goods[iHr]} < mid ${aMI.needs.goods[iHr]} under import price premium`);
 }

 {
  const cPoorShort = new City(64);
  stripRoad(cPoorShort, 4, 32, 40);
  cPoorShort.place('utility', 8, 30, 0, 0);
  putBuilding(cPoorShort, 'shop', 10, 30, 2, 1);
  const smallFarm = cPoorShort.place('farm', 12, 30, 0, 0, { w: 1, d: 1, floors: 1 })!;
  smallFarm.occ = 1;
  putBuilding(cPoorShort, 'factory', 14, 30, 1, 1);
  const pHome = putBuilding(cPoorShort, 'home', 16, 30, 2, 1);
  setWealthTier(pHome, 'poor');
  cPoorShort.setSavings(pHome.id, 5);
  const cMidShort = City.from(structuredClone(cPoorShort.serialize()));
  setWealthTier(cMidShort.buildings.get(pHome.id)!, 'mid');

  const aPS = analyze(cPoorShort, s, false);
  const aMS = analyze(cMidShort, s, false);
  const iP = idxOf(cPoorShort, pHome);
  assert.ok(aPS.food.share.get(pHome.id)! < 1, 'isolated network creates partial food shortage');
  assert.ok(aPS.needs.goods[iP] < aMS.needs.goods[iP], `poor goods ${aPS.needs.goods[iP]} < mid ${aMS.needs.goods[iP]} under supply shortage`);
 }

 {
  assert.ok(
   busShare(20, 20, MODES.bus, WEALTH_EFFECTS.poor.busBiasMin, WEALTH_EFFECTS.poor.busMaxShareDelta) > busShare(20, 20, MODES.bus),
   'busShare is strictly higher for poor tier',
  );
  const cBusPoor = new City(64);
  stripRoad(cBusPoor, 0, 32, 63);
  cBusPoor.place('utility', 6, 30, 0, 0);
  const bHome = putBuilding(cBusPoor, 'highrise', 10, 30, 3, 1);
  setWealthTier(bHome, 'poor');
  putBuilding(cBusPoor, 'lab', 46, 30, 4, 1);
  const s1 = cBusPoor.place('stop', 10, 33, 0, 0)!;
  const s2 = cBusPoor.place('stop', 46, 33, 0, 0)!;
  const sBus = {
   ...newState(4),
   milestone: 3,
   lines: [{ id: 1, name: '1 路', color: LINE_COLORS[0], stops: [s1.id, s2.id], vehicles: 4 }],
  };
  const cBusMid = City.from(structuredClone(cBusPoor.serialize()));
  setWealthTier(cBusMid.buildings.get(bHome.id)!, 'mid');
  const aPoorBus = analyze(cBusPoor, sBus, false);
  const aMidBus = analyze(cBusMid, sBus, false);
  assert.ok(
   aPoorBus.traffic.transit.riders > aMidBus.traffic.transit.riders,
   `poor transit riders ${aPoorBus.traffic.transit.riders} > mid ${aMidBus.traffic.transit.riders}`,
  );
 }
});

test('near-threshold simulation stepping holds hysteresis bands without adjacent-day tier oscillation', () => {
 const c = new City(64);
 stripRoad(c, 0, 32, 63);
 c.place('utility', 8, 30, 0, 0);
 c.place('police', 24, 30, 0, 0);
 c.place('fire', 26, 30, 0, 0);
 c.place('school', 28, 30, 0, 0);
 c.place('clinic', 30, 30, 0, 0);
 putBuilding(c, 'shop', 10, 30, 2, 1);
 putBuilding(c, 'farm', 12, 30, 1, 1);
 putBuilding(c, 'forest', 14, 30, 1, 1);
 putBuilding(c, 'factory', 16, 30, 2, 1);
 const nearLowA = putBuilding(c, 'home', 18, 30, 2, 1);
 const nearLowB = putBuilding(c, 'home', 20, 30, 2, 1);
 const nearHighA = putBuilding(c, 'home', 32, 30, 2, 1);
 const nearHighB = putBuilding(c, 'home', 34, 30, 2, 1);

 setWealthTier(nearLowA, 'poor');
 c.setSavings(nearLowA.id, 8.5);
 setWealthTier(nearLowB, 'mid');
 c.setSavings(nearLowB.id, 8.5);

 setWealthTier(nearHighA, 'mid');
 c.setSavings(nearHighA.id, 20.0);
 setWealthTier(nearHighB, 'rich');
 c.setSavings(nearHighB.id, 20.0);

 const tracked = [nearLowA, nearLowB, nearHighA, nearHighB];
 const history = new Map<number, string[]>(tracked.map(b => [b.id, [wealthTierOf(b)]]));
 const s = newState(7);
 s.milestone = 3;

 for (let d = 0; d < 30; d++) {
  s.taxes.r = d % 2 === 0 ? 8 : 13;
  step(c, s);
  for (const b of tracked) {
   history.get(b.id)!.push(wealthTierOf(b));
  }
 }
 for (const [id, seq] of history) {
  let changes = 0;
  for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) changes++;
  assert.ok(changes <= 1, `building #${id} changes tier at most once (monotonically), never oscillating: ${seq.join(',')}`);
 }
});

test('free-build mode runs identical wealth and savings simulation as normal mode', () => {
 const cNorm = openDemo();
 const cFree = City.from(structuredClone(cNorm.serialize()));
 const sNorm = newState(9);
 sNorm.milestone = 3;
 const sFree = { ...newState(9), milestone: 3, free: 1, money: FREE_MONEY };

 for (let d = 0; d < 30; d++) {
  const rNorm = step(cNorm, sNorm);
  const rFree = step(cFree, sFree);
  assert.deepEqual([...cFree.savings.entries()], [...cNorm.savings.entries()], `day ${d} free-build savings match normal mode`);
  assert.deepEqual(wealthSummary(cFree), wealthSummary(cNorm), `day ${d} free-build wealth summary matches normal mode`);
  assert.equal(Buffer.compare(Buffer.from(rFree.analysis.wealth.buffer), Buffer.from(rNorm.analysis.wealth.buffer)), 0, `day ${d} wealth overlay matches`);
 }
});

test('SAVE_VERSION 31 migrates v30 cleanly, round-trips savings/wealth, validates bounds, and supports clear + undo via SimHost', () => {
 assert.ok(SAVE_VERSION >= 31);
 const c = createDemo();
 const s = newState(11);
 for (let d = 0; d < 40; d++) step(c, s);

 const homes = [...c.buildings.values()].filter(b => b.kind === 'home' || b.kind === 'tower');
 assert.ok(homes.length >= 2);
 const bRich = homes[0];
 const bPoor = homes[1];
 setWealthTier(bRich, 'rich');
 c.setSavings(bRich.id, 27.345);
 setWealthTier(bPoor, 'poor');
 c.setSavings(bPoor.id, 2.5);

 // v30 -> v31 migration starts at savings = 0, omits 'wealth' -> 'mid', and steps deterministically with no grace period.
 const v30 = structuredClone(toStored({ city: c.serialize(), sim: s, savedAt: 1 })) as Record<string, any>;
 v30.version = 30;
 delete v30.city.savings;
 for (const b of v30.city.buildings) delete b.wealth;
 const migrated = migrate(structuredClone(v30), SAVE_VERSION) as { version: number };
 assert.equal(migrated.version, SAVE_VERSION);

 const loadedOld = readSave(structuredClone(v30));
 assert.equal(loadedOld.city.savings, undefined, 'v30 migration leaves city.savings empty');
 for (const b of loadedOld.city.buildings) {
  assert.equal(Object.hasOwn(b, 'wealth'), false, 'v30 migration keeps building.wealth omitted (mid)');
 }

 const cOldA = City.from(loadedOld.city, MAP_SIZE);
 const sOldA = structuredClone(loadedOld.sim);
 const loadedOldB = readSave(structuredClone(v30));
 const cOldB = City.from(loadedOldB.city, MAP_SIZE);
 const sOldB = loadedOldB.sim;
 step(cOldA, sOldA);
 step(cOldB, sOldB);
 assert.ok([...cOldA.savings.values()].some(v => v > 0), 'v30 save settles savings immediately on day 1 (no grace period)');
 for (let d = 0; d < 15; d++) {
  step(cOldA, sOldA);
  step(cOldB, sOldB);
 }
 assert.deepEqual([...cOldA.savings.entries()], [...cOldB.savings.entries()], 'v30 migration steps deterministically');
 assert.equal(sOldA.money, sOldB.money);
 assert.equal(sOldA.rng, sOldB.rng);

 // v31 save/load + encodeSaveFile/decodeSaveFile roundtrip preserves exact city.savings and b.wealth.
 const stored = toStored({ city: c.serialize(), sim: s, savedAt: 123456 });
 const encoded = encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 123456 });
 const decoded = decodeSaveFile(encoded);
 const cBack = City.from(decoded.city, MAP_SIZE);
 assert.deepEqual([...cBack.savings.entries()], [...c.savings.entries()], 'encode/decode roundtrip preserves exact savings millis');
 assert.equal(cBack.buildings.get(bRich.id)?.wealth, 'rich');
 assert.equal(cBack.buildings.get(bPoor.id)?.wealth, 'poor');

 // Explicit 'mid' in raw save JSON is normalized (omitted) by checkCity.
 const explicitMid = structuredClone(stored) as Record<string, any>;
 explicitMid.city.buildings[0].wealth = 'mid';
 const normMid = readSave(explicitMid);
 assert.equal(Object.hasOwn(normMid.city.buildings[0], 'wealth'), false, 'explicit mid wealth is omitted after checkCity');

 // Corrupt o.wealth and invalid raw.savings throw SaveContentError.
 const badWealth = structuredClone(stored) as Record<string, any>;
 badWealth.city.buildings[0].wealth = 'billionaire';
 assert.throws(
  () => readSave(badWealth),
  (e: unknown) => e instanceof SaveContentError && e.kind === 'corrupt' && /富裕档位无效/.test(e.detail),
 );

 const badLen = structuredClone(stored) as Record<string, any>;
 badLen.city.savings = new Uint8Array(7);
 assert.throws(
  () => readSave(badLen),
  (e: unknown) => e instanceof SaveContentError && e.kind === 'corrupt' && /居民积蓄数据长度无效/.test(e.detail),
 );

 const badId = structuredClone(stored) as Record<string, any>;
 badId.city.savings = new Uint8Array(8);
 new DataView(badId.city.savings.buffer).setUint32(0, 0, true);
 new DataView(badId.city.savings.buffer).setUint32(4, 1000, true);
 assert.throws(
  () => readSave(badId),
  (e: unknown) => e instanceof SaveContentError && e.kind === 'corrupt' && /居民积蓄数据无效/.test(e.detail),
 );

 const overCap = structuredClone(stored) as Record<string, any>;
 overCap.city.savings = new Uint8Array(8);
 new DataView(overCap.city.savings.buffer).setUint32(0, bRich.id, true);
 new DataView(overCap.city.savings.buffer).setUint32(4, SAVINGS_RAW_MAX + 1, true);
 assert.throws(
  () => readSave(overCap),
  (e: unknown) => e instanceof SaveContentError && e.kind === 'corrupt' && /居民积蓄数据无效/.test(e.detail),
 );

 const badByteArray = structuredClone(stored) as Record<string, any>;
 badByteArray.city.savings = [1, 0, 0, 0, 256, 0, 0, 0];
 assert.throws(
  () => readSave(badByteArray),
  (e: unknown) => e instanceof SaveContentError && e.kind === 'corrupt' && /居民积蓄数据无效/.test(e.detail),
 );

 // Plain number[] of valid 8-byte savings records is accepted.
 const validArray = structuredClone(stored) as Record<string, any>;
 validArray.city.savings = [bRich.id & 0xff, (bRich.id >> 8) & 0xff, 0, 0, 0xe8, 0x03, 0, 0];
 const loadedArr = readSave(validArray);
 assert.equal(City.from(loadedArr.city, MAP_SIZE).savingsOf(bRich.id), 1);

 // Demolition (clear) + undo restores BOTH b.wealth and city.savingsOf(b.id) through SimHost ack.
 const posted: FromHost[] = [];
 let t = 0;
 const host = new SimHost((snap: Snapshot) => posted.push(snap), () => (t += 1), m => posted.push(m));
 host.handle({ type: 'load', seq: 1, city: c.serialize(), sim: structuredClone(s) });
 host.tick(0);

 host.handle({
  type: 'edit',
  seq: 2,
  edit: { t: 'clear', a: { x: bRich.x, y: bRich.y }, b: { x: bRich.x + bRich.w - 1, y: bRich.y + bRich.d - 1 } },
 });
 const clearAck = posted.find(
  (m): m is Extract<FromHost, { type: 'ack' }> => m.type === 'ack' && m.seq === 2,
 );
 assert.ok(clearAck?.result.ok && clearAck.undo, 'clear edit succeeded and returned undo record');
 assert.equal(host.city.buildings.has(bRich.id), false, 'cleared building removed');
 assert.equal(host.city.savings.has(bRich.id), false, 'cleared building savings removed');
 assert.deepEqual(clearAck.undo.before.savings, [[bRich.id, 27.345]], 'undo record snapshots removed building savings');
 assert.equal(host.city.savingsOf(bPoor.id), 2.5, 'untouched building savings stay intact');

 host.handle({ type: 'edit', seq: 3, edit: { t: 'undo', rec: structuredClone(clearAck.undo) } });
 const undoAck = posted.find(
  (m): m is Extract<FromHost, { type: 'ack' }> => m.type === 'ack' && m.seq === 3,
 );
 assert.ok(undoAck?.result.ok, 'undo clear succeeded');
 assert.equal(host.city.buildings.get(bRich.id)?.wealth, 'rich', 'undo restores building wealth tier');
 assert.equal(host.city.savingsOf(bRich.id), 27.345, 'undo restores building savings');
 assert.equal(host.city.savingsOf(bPoor.id), 2.5, 'untouched building keeps its savings');
});

test('artKey distinguishes poor/mid/rich only on residential kinds and preserves stress texture budget', () => {
 const resKinds = [
  { kind: 'cottage', w: 2, d: 2, floors: 1 },
  { kind: 'home', w: 2, d: 2, floors: 2 },
  { kind: 'tower', w: 2, d: 2, floors: 4 },
  { kind: 'highrise', w: 2, d: 2, floors: 3 },
  { kind: 'mixed', w: 2, d: 2, floors: 3, id: 7 },
 ] as const;
 for (const spec of resKinds) {
  const base = { ...spec, color: 2, variant: 0 };
  const kUndef = artKey(base, 'autumn', false);
  const kMid = artKey({ ...base, wealth: 'mid' }, 'autumn', false);
  const kPoor = artKey({ ...base, wealth: 'poor' }, 'autumn', false);
  const kRich = artKey({ ...base, wealth: 'rich' }, 'autumn', false);
  assert.equal(kMid, kUndef, `${spec.kind}: mid keeps identical key to undefined`);
  assert.equal(new Set([kPoor, kMid, kRich]).size, 3, `${spec.kind}: poor/mid/rich produce 3 distinct keys`);
  assert.notEqual(
   artKey({ ...base, wealth: 'rich' }, 'autumn', true),
   artKey({ ...base, wealth: 'poor' }, 'autumn', true),
   `${spec.kind}: facade mode preserves wealth distinction`,
  );
 }

 for (const kind of ['shop', 'factory', 'lab'] as const) {
  const base = { kind, w: 2, d: kind === 'shop' ? 1 : 2, floors: 2, color: 1, variant: 0, id: 5 };
  const kUndef = artKey(base, 'spring');
  assert.equal(artKey({ ...base, wealth: 'poor' }, 'spring'), kUndef, `${kind}: poor ignored`);
  assert.equal(artKey({ ...base, wealth: 'mid' }, 'spring'), kUndef, `${kind}: mid ignored`);
  assert.equal(artKey({ ...base, wealth: 'rich' }, 'spring'), kUndef, `${kind}: rich ignored`);
 }

 const t = measureTextureKeys('stress');
 assert.ok(
  t.keysPerSeason.every(k => k <= 66 + SHOPS.length * 3 - 15),
  `stress keysPerSeason stays within <= 81 budget: ${t.keysPerSeason.join(',')}`,
 );
});

test('drawBuilding renders three distinct wealth tiers cleanly across residential kinds and leaves non-residential unchanged', () => {
 const cases = [
  { kind: 'cottage', w: 2, d: 2, floors: 1, color: 0, variant: 0 },
  { kind: 'cottage', w: 1, d: 1, floors: 1, color: 1, variant: 1 },
  { kind: 'home', w: 2, d: 2, floors: 2, color: 2, variant: 0 },
  { kind: 'home', w: 2, d: 2, floors: 2, color: 3, variant: 2 },
  { kind: 'home', w: 1, d: 1, floors: 1, color: 2, variant: 1 },
  { kind: 'home', w: 1, d: 2, floors: 1, color: 4, variant: 1 },
  { kind: 'highrise', w: 2, d: 2, floors: 3, color: 1, variant: 0 },
  { kind: 'tower', w: 2, d: 2, floors: 4, color: 3, variant: 1 },
  { kind: 'mixed', w: 2, d: 2, floors: 3, color: 0, variant: 2, id: 12 },
  { kind: 'mixed', w: 2, d: 1, floors: 2, color: 2, variant: 0 },
 ] as const;

 for (const base of cases) {
  const arts = (['poor', 'mid', 'rich'] as const).map(wealth => ({
   wealth,
   art: drawBuilding({ ...base, wealth }, 'autumn', base.floors >= 3),
  }));
  const bounds = arts.map(({ art }) => art.g.getLocalBounds());
  for (const [idx, bb] of bounds.entries()) {
   assert.ok(bb.width > 0 && bb.height > 0, `${base.kind} ${base.w}x${base.d} ${arts[idx].wealth} draws non-empty bounds`);
  }
  const counts = arts.map(({ art }) => art.g.context.instructions.length);
  assert.ok(
   counts[0] > counts[1] && counts[2] > counts[1],
   `${base.kind} ${base.w}x${base.d}f${base.floors} poor (${counts[0]}) and rich (${counts[2]}) add detail over mid (${counts[1]})`,
  );
  // Night glow relies only on the building's deterministic seed, never on wealth tier.
  const glowCounts = arts.map(({ art }) => art.glow.context.instructions.length);
  assert.equal(glowCounts[0], glowCounts[1], `${base.kind}: poor glow matches mid`);
  assert.equal(glowCounts[2], glowCounts[1], `${base.kind}: rich glow matches mid`);
  for (const { art } of arts) {
   art.g.destroy();
   art.glow.destroy();
   for (const f of art.flags) f.destroy();
  }
 }

 for (const nonRes of [
  { kind: 'shop', w: 2, d: 1, floors: 2, color: 0, variant: 0, id: 4 },
  { kind: 'factory', w: 2, d: 2, floors: 1, color: 2, variant: 1 },
 ] as const) {
  const poor = drawBuilding({ ...nonRes, wealth: 'poor' }, 'autumn');
  const mid = drawBuilding({ ...nonRes, wealth: 'mid' }, 'autumn');
  const rich = drawBuilding({ ...nonRes, wealth: 'rich' }, 'autumn');
  assert.equal(poor.g.context.instructions.length, mid.g.context.instructions.length, `${nonRes.kind}: poor matches mid`);
  assert.equal(rich.g.context.instructions.length, mid.g.context.instructions.length, `${nonRes.kind}: rich matches mid`);
  assert.deepEqual(poor.g.getLocalBounds(), mid.g.getLocalBounds());
  assert.deepEqual(rich.g.getLocalBounds(), mid.g.getLocalBounds());
  for (const art of [poor, mid, rich]) {
   art.g.destroy();
   art.glow.destroy();
   for (const f of art.flags) f.destroy();
  }
 }
});

test('wealth layer catalog and building card show tier pill, per-capita savings, and driver reason only on residential buildings', () => {
 assert.ok(LAYERS.some(([k, label]) => k === 'wealth' && label === '富裕程度'));
 assert.ok(RAIL_LAYERS.some(([k, label]) => k === 'wealth' && label === '富裕程度'));
 assert.match(LAYER_ICON.wealth, /^<svg /);
 assert.equal(BAD_HIGH.has('wealth'), false);

 const c = createDemo();
 const s = newState(1);
 const a = analyze(c, s, false);
 const homes = [...c.buildings.values()].filter(b => b.kind === 'home' || b.kind === 'tower');
 assert.ok(homes.length >= 2);
 const richHome = homes[0];
 const poorHome = homes[1];
 setWealthTier(richHome, 'rich');
 c.setSavings(richHome.id, 28.4);
 setWealthTier(poorHome, 'poor');
 c.setSavings(poorHome.id, 3.2);
 // Keep analyzer economy map aligned with updated savings/tier.
 const a2 = analyze(c, s, false);

 const rRich = inspectBuilding(c, s, a2, richHome);
 assert.ok(rRich.wealth);
 assert.equal(rRich.wealth.tier, 'rich');
 assert.equal(rRich.wealth.label, '宽裕');
 const htmlRich = formatBuildingCard(rRich);
 assert.match(htmlRich, /<span>富裕程度<\/span>/);
 assert.match(htmlRich, new RegExp(`<span class="wealth-pill rich">宽裕</span>人均 ¥${rRich.wealth.savings.toFixed(1)} · ${rRich.wealth.reason}`));
 assert.ok(htmlRich.indexOf('class="needs-bar"') < htmlRich.indexOf('<p class="voice">'));
 assert.ok(htmlRich.indexOf('<p class="voice">') < htmlRich.indexOf('<div class="stat">'));
 assert.ok(htmlRich.indexOf('富裕程度') < htmlRich.indexOf('<span>满意度</span>'));
 if (htmlRich.includes('<span>收入</span>')) {
  assert.ok(htmlRich.indexOf('<span>收入</span>') < htmlRich.indexOf('<span>富裕程度</span>'));
 }

 const rPoor = inspectBuilding(c, s, a2, poorHome);
 assert.ok(rPoor.wealth);
 const htmlPoor = formatBuildingCard(rPoor);
 assert.match(htmlPoor, new RegExp(`<span class="wealth-pill poor">拮据</span>人均 ¥${rPoor.wealth.savings.toFixed(1)} · ${rPoor.wealth.reason}`));

 const mixed = [...c.buildings.values()].find(b => b.kind === 'mixed');
 if (mixed) {
  const rMixed = inspectBuilding(c, s, a2, mixed);
  assert.ok(rMixed.wealth);
  assert.match(formatBuildingCard(rMixed), /富裕程度/);
 }

 const shop = [...c.buildings.values()].find(b => b.kind === 'shop')!;
 const factory = [...c.buildings.values()].find(b => b.kind === 'factory' || b.kind === 'lab' || b.kind === 'farm')!;
 for (const nonRes of [shop, factory]) {
  const r = inspectBuilding(c, s, a, nonRes);
  assert.equal(r.wealth, undefined, `${nonRes.kind} omits wealth report`);
  const html = formatBuildingCard(r);
  assert.equal(html.includes('富裕程度'), false, `${nonRes.kind} card omits 富裕程度`);
  assert.equal(html.includes('wealth-pill'), false, `${nonRes.kind} card omits .wealth-pill`);
 }
});
