import test from 'node:test';
import assert from 'node:assert/strict';
import {
 City,
 LEGACY_SIZE,
 MAP_SIZE,
 SAVINGS_CAP,
 SAVINGS_RAW_MAX,
 SAVINGS_SCALE,
 cloneBuilding,
} from '../src/core';
import { SimHost, type FromHost, type Snapshot } from '../src/simhost';
import { newState } from '../src/sim';
import {
 SAVINGS_DECAY,
 WEALTH_BANDS,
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
 assert.equal(resTaxRate({ r: 10 }, 'rich', 0.006), 10 * 1.25 * 0.006);

 assert.equal(applianceWealthScale(5, 'poor'), 0.75);
 assert.equal(applianceWealthScale(5, 'mid'), 1.0);
 assert.equal(applianceWealthScale(5, 'rich'), 1.25);
 assert.equal(applianceWealthScale(1, 'mid'), 0);
 assert.equal(applianceWealthScale(1, 'rich'), 0.35);
 assert.equal(applianceWealthScale(4, 'rich'), 0.35);
 assert.equal(applianceWealthScale(6, 'rich'), 0.35);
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
