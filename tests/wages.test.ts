// #103 step 3: wages, spending and shop books. Residents earn by the jobs their commute gives them and buy what their income
// pays for; shops and workshops keep books, and their profit moves their occupancy; residential tax is a share of income.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, uses, type Kind } from '../src/core';
import { analyze, census, newState, openDemo, step, targetOcc, upgradeState, type SimState } from '../src/sim';
import { balanceChains, CHAINS } from '../src/chains';
import { FOOD_CHAIN } from '../src/food';
import { shelfPrice } from '../src/goods';
import { commutePay, economyBooks, homeBudgets, profitTarget, ECON, PROFIT, WAGE } from '../src/wages';
import { roadAccess, roadComponents } from '../src/traffic';
import { inspectBuilding, formatBuildingCard } from '../src/inspect';
import { readSave, toStored, migrate, SAVE_VERSION } from '../src/savefile';
import { SimHost, type Snapshot, type FromHost } from '../src/simhost';
import { inboundFinishedGoods } from './fleet-fixture';

const N = 64;
const road = (c: City, x0: number, x1: number, y: number) => { for (let x = x0; x <= x1; x++) c.roads[y*c.size+x] = 1; };
const put = (c: City, k: Kind, x: number, y: number, floors = 1) => { const b = c.place(k, x, y, 0, 0, { w: 2, d: 2, floors }); assert.ok(b, `${k} at ${x},${y}`); b!.occ = 1; return b!; };

// One street from the map edge (x 0) to x 60. West: three high-rises (north) and two shops (south). East, past x 30: six farms,
// where most of the high-rises' workers have their jobs. Cutting x 30–31 strands those workers; the shops stay with the homes.
function commuteTown(size = N) {
 const c = new City(size); road(c, 0, 60, 20);
 const homes = [4, 6, 8].map(x => put(c, 'highrise', x, 18, 3)), shops = [4, 6].map(x => put(c, 'shop', x, 21));
 const farms = [36, 38, 40, 42, 44, 46].map(x => put(c, 'farm', x, 21));
 return { c, homes, shops, farms };
}
const sum = (xs: number[]) => xs.reduce((a, b) => a+b, 0);
function denseCommuteTown() {
 const town = commuteTown(128);
 for (let i = 0; i < 4000; i++) town.c.place('tree', i%128, 50+Math.floor(i/128));
 return town;
}

test('workshops are not paid by shops for stock that no household buys', () => {
 const c = new City(N), s = newState();
 road(c, 3, 60, 20);
 put(c, 'home', 38, 18);
 const shop = put(c, 'shop', 5, 21), workshop = put(c, 'factory', 12, 21);
 const bal = balanceChains(c, roadComponents(c), roadAccess(c, 3), () => false, false,
  undefined, undefined, undefined, undefined, new Map([[workshop.id, { food: 100 }]]));
 const employment = analyze(c, s).traffic.employment;
 const { homes } = homeBudgets(c, employment, s.taxes);
 const econ = economyBooks(c, bal, homes, employment, s.taxes), { food } = bal;
 const g = food.groups[food.group.get(shop.id)!];
 assert.ok(g.ordered! > 0);
 assert.equal(g.sold, 0);
 assert.equal(econ.firms.get(shop.id)!.stock, 0);
 assert.equal(econ.firms.get(workshop.id)!.turnover, 0);
});

test('unused shelf orders do not buy imports or reserve local output from export', () => {
 const c = new City(N);
 road(c, 0, 60, 20);
 put(c, 'home', 38, 18);
 const shop = put(c, 'shop', 5, 21), workshop = put(c, 'factory', 12, 21);
 const bal = balanceChains(c, roadComponents(c), roadAccess(c, 3), () => true, true,
  undefined, new Map([[0, { cap: 3, ship: 0 }]]), undefined, undefined,
  new Map([[workshop.id, { food: 8 }]]));
 const g = bal.food.groups[bal.food.group.get(shop.id)!];
 assert.ok(Math.min(g.need, g.retail) > g.local);
 assert.equal(g.sold, 0);
 assert.equal(g.imported, 0);
 assert.equal(g.exported, 3);
 assert.equal(g.heldOut, 5);
});

test('freed shelf stock is sold only to households that can pay for it', () => {
 const c = new City(N), s = newState();
 road(c, 0, 60, 20);
 const near = put(c, 'highrise', 4, 18, 8), far = put(c, 'highrise', 12, 18, 8);
 const shop = put(c, 'shop', 4, 21);
 const access = roadAccess(c, 3), comp = roadComponents(c);
 const balance = (afford?: Map<number, number[]>, cash?: Map<number, number>) =>
  balanceChains(c, comp, access, () => true, true, afford, undefined, undefined, undefined, undefined, undefined, undefined, undefined, cash);
 const first = balance();
 assert.ok(first.food.share.get(near.id)! > 0);
 assert.equal(first.food.share.get(far.id), 0);
 const afford = new Map([[near.id, [0, 1, 1]]]), cash = new Map([[near.id, 0], [far.id, 1]]);
 const final = balance(afford, cash);
 const g = final.food.groups[final.food.group.get(shop.id)!];
 const paid = 1/shelfPrice(FOOD_CHAIN, g);
 assert.ok(Math.abs(final.food.sales.get(shop.id)!-paid) < 1e-9);
 assert.ok(Math.abs(final.food.share.get(far.id)!*final.food.role.get(far.id)!.need-paid) < 1e-9);
 assert.equal(final.food.purchases.size, 1);
});

test('a cash-limited buyer finds shelf stock without taking it from later buyers', () => {
 const c = new City(N);
 road(c, 0, 60, 20);
 const near = put(c, 'highrise', 4, 18, 8), far = put(c, 'highrise', 12, 18, 8);
 const shop = put(c, 'shop', 4, 21);
 const comp = roadComponents(c), access = roadAccess(c, 3), cash = new Map([[near.id, 0], [far.id, 1]]);
 const { food } = balanceChains(c, comp, access, () => true, true, undefined, undefined, undefined,
  undefined, undefined, undefined, undefined, undefined, cash);
 const g = food.groups[food.group.get(shop.id)!], price = shelfPrice(FOOD_CHAIN, g);
 assert.equal(food.found?.get(near.id), food.role.get(shop.id)!.retail);
 assert.equal(food.share.get(near.id), 0);
 assert.ok(Math.abs(food.sales.get(shop.id)!-1/price) < 1e-9);
 assert.equal(food.purchases.size, 1);
});

test('industry affordability counts shared unsold stock only once', () => {
 const c = new City(N);
 road(c, 0, 60, 20);
 const near = put(c, 'highrise', 4, 18, 8), far = put(c, 'highrise', 12, 18, 8);
 const shop = put(c, 'shop', 4, 21), cash = new Map([[near.id, 0], [far.id, 0]]);
 const access = roadAccess(c, 3), comp = roadComponents(c);
 const balance = () => balanceChains(c, comp, access, () => true, true, undefined, undefined, undefined,
  undefined, undefined, undefined, undefined, undefined, cash).food;
 const food = balance(), stock = food.role.get(shop.id)!.retail;
 assert.equal(food.found?.get(near.id), stock);
 assert.equal(food.found?.get(far.id), stock);
 assert.equal(food.stats.unaffordable, stock);
 cash.set(far.id, 1);
 const partial = balance();
 assert.ok(partial.stats.sold > 0);
 assert.equal(partial.stats.unaffordable, stock-partial.stats.sold);
});

test('chain settlement reuses unchanged inputs and refreshes after tax, construction and demolition', () => {
 const { c, homes, shops } = denseCommuteTown(), s = newState(1), id = homes[0].id;
 const before = analyze(c, s);
 const supply = structuredClone(before.supply, { transfer: [before.supply.buffer] });
 const unchanged = analyze(c, s);
 assert.equal(unchanged.econ, before.econ);
 assert.equal(unchanged.food, before.food);
 assert.deepEqual(unchanged.supply, supply);
 structuredClone(unchanged.supply, { transfer: [unchanged.supply.buffer] });
 assert.deepEqual(analyze(c, s).supply, supply);
 s.taxes.r *= 2;
 const taxed = analyze(c, s);
 assert.ok(taxed.econ.homes.get(id)!.tax > unchanged.econ.homes.get(id)!.tax);
 assert.deepEqual(taxed, analyze(c, s, false));
 for (const b of shops) c.remove(b.id);
 const after = analyze(c, s);
 assert.equal(after.econ.homes.get(id)!.bought[0], 0);
 assert.deepEqual(after, analyze(c, s, false));
 put(c, 'shop', 4, 21);
 const rebuilt = analyze(c, s);
 assert.ok(rebuilt.econ.homes.get(id)!.bought[0] > 0);
 assert.deepEqual(rebuilt, analyze(c, s, false));
});

test('chain books update when passenger capacity moves tourist spending between networks', () => {
 const { c } = denseCommuteTown(), s = newState(1);
 road(c, 0, 10, 40);
 c.place('station', 0, 17);
 const before = analyze(c, s);
 assert.ok(before.touristTax > 0);
 c.place('station', 0, 37);
 const after = analyze(c, s);
 assert.equal(after.tourists, before.tourists);
 assert.ok(after.touristTax < before.touristTax);
 assert.deepEqual(after, analyze(c, s, false));
});

test('wages: cut a residential area off its jobs and its income, spending and the nearby shops\' turnover all fall', () => {
 const { c, homes, shops } = commuteTown(), s = newState(1);
 const look = () => {
  const a = analyze(c, s), hb = homes.map(h => a.econ.homes.get(h.id)!);
  return { a, income: sum(hb.map(h => h.income)), wages: sum(hb.map(h => h.wages)), spend: sum(hb.map(h => h.spend)), bought: sum(hb.flatMap(h => h.bought)), turnover: sum(shops.map(b => a.econ.firms.get(b.id)!.turnover)) };
 };
 const before = look();
 assert.ok(before.a.traffic.employment.homes.get(homes[0].id)!.by[8] > 0, 'they work on the farms');
 road(c, 30, 31, 20); c.roads[20*N+30] = 0; c.roads[20*N+31] = 0;
 const after = look();
 assert.ok(after.wages < before.wages*.5, `wages ${after.wages} < ${before.wages}`);
 assert.ok(after.income < before.income, `income ${after.income} < ${before.income}`);
 assert.ok(after.spend < before.spend && after.bought < before.bought, `spend ${after.spend} < ${before.spend}`);
 assert.ok(after.turnover < before.turnover, `shop turnover ${after.turnover} < ${before.turnover}`);
 // What they could not pay for is 买不起, said apart from 买不到 (the shelves still had it).
 const hb = after.a.econ.homes.get(homes[0].id)!;
 assert.deepEqual(hb.find, hb.want, 'nothing missing on the shelves');
 assert.ok(hb.bought[2] < hb.find[2], 'but not every appliance was paid for');
 const card = formatBuildingCard(inspectBuilding(c, s, after.a, homes[0]));
 assert.match(card, /买不起/); assert.match(card, /缺货（买不到） 0%/); assert.match(card, /收入/);
 assert.ok(after.a.econ.stats.noAfford > 0 && after.a.econ.stats.noFind === 0);
});

test('wages: by job kind (farms low, tech parks high), a long commute pays less, the jobless earn only the base', () => {
 assert.ok(WAGE[8] < WAGE[2] && WAGE[2] <= WAGE[3] && WAGE[3] < WAGE[7] && WAGE[9] === WAGE[8]);
 assert.equal(commutePay(20), 1); assert.ok(commutePay(60) < 1 && commutePay(600) === 1-ECON.commute.max);
 const c = new City(N); road(c, 0, 60, 20); const h = put(c, 'home', 4, 18, 2);
 const alone = analyze(c, newState(1)).econ.homes.get(h.id)!;
 assert.equal(alone.wages, 0); assert.ok(Math.abs(alone.income-uses(h).r*ECON.base) < 1e-9, 'jobless: the base only');
 put(c, 'shop', 4, 21); const near = analyze(c, newState(1)).econ.homes.get(h.id)!;
 assert.ok(near.wages > 0 && near.income > alone.income);
});

test('spending goes food first, then daily goods, then appliances', () => {
 const { c, homes } = commuteTown(); c.roads[20*N+30] = 0; c.roads[20*N+31] = 0;
 const a = analyze(c, newState(1)), hb = a.econ.homes.get(homes[0].id)!;
 const got = hb.bought.map((b, i) => b/hb.want[i]);
 assert.ok(got[0] >= got[1] && got[1] >= got[2] && got[0] === 1, got.join(' '));
});

// Two networks in one city, each reaching the map edge: west, homes and shops that import everything; east, the same homes
// and shops with farms, forestry and a workshop of their own.
function twoNetworks() {
 const c = new City(N); road(c, 0, 28, 20); road(c, 34, 63, 40);
 const imp = { homes: [4, 6, 8].map(x => put(c, 'home', x, 18, 2)), shops: [put(c, 'shop', 4, 21)] };
 const loc = { homes: [38, 40, 42].map(x => put(c, 'home', x, 38, 2)), shops: [put(c, 'shop', 38, 41)] };
 put(c, 'farm', 42, 41); put(c, 'forest', 44, 41); const factory = put(c, 'factory', 46, 41); put(c, 'farm', 48, 41);
 return { c, imp, loc, factory };
}
test('profit: shops on a network with its own complete chain earn more than shops living on imports; residents pay less', () => {
 const { c, imp, loc, factory } = twoNetworks(), s = newState(1);
 inboundFinishedGoods(c, s, factory, loc.shops[0], 'food', 120);
 inboundFinishedGoods(c, s, factory, loc.shops[0], 'daily', 120);
 const a = step(c, s).analysis;
 const p = (b: { id: number }) => a.econ.firms.get(b.id)!;
 assert.ok(a.food.share.get(loc.homes[0].id) === 1 && a.food.share.get(imp.homes[0].id) === 1, 'both fed');
 assert.ok(p(loc.shops[0]).profit > p(imp.shops[0]).profit, `${p(loc.shops[0]).profit} > ${p(imp.shops[0]).profit}`);
 assert.ok(p(imp.shops[0]).imported > 0 && p(loc.shops[0]).imported === 0);
 const g = (id: number) => a.food.groups[a.food.group.get(id)!];
 assert.ok(shelfPrice(FOOD_CHAIN, g(loc.homes[0].id)) < shelfPrice(FOOD_CHAIN, g(imp.homes[0].id)), 'freight reaches the shelf');
 const spend = (h: { id: number }) => a.econ.homes.get(h.id)!.spend;
 assert.ok(spend(loc.homes[0]) < spend(imp.homes[0]), 'the same basket costs less');
});

test('profit: a long-losing shop empties slowly and is not gone within a month; profit moves the target both ways', () => {
 assert.ok(profitTarget(.6, 1) > .6 && profitTarget(.6, 0) === .6 && profitTarget(.6, -1) === PROFIT.floor && profitTarget(.9, -1) < .9 && profitTarget(.2, -1) === .2);
 assert.equal(profitTarget(.6, .05), .6, 'small wobbles keep the target');
 // Many shops for a few homes: every shop pays its staff and hardly sells.
 const c = new City(N); road(c, 0, 60, 20); put(c, 'cottage', 4, 18);
 const shops = [8, 10, 12, 14, 16, 18].map(x => put(c, 'shop', x, 21, 2));
 for (let x = 20; x < 40; x += 2) put(c, 'home', x, 18, 2);
 c.place('utility', 50, 18, 0, 0);
 const s = newState(1), a = analyze(c, s), b = shops[1];
 assert.ok(a.econ.firms.get(b.id)!.profit < 0, 'losing');
 assert.ok(targetOcc(b, a, s) < targetOcc(b, { ...a, econ: { ...a.econ, firms: new Map() } }, s), 'losses lower the target');
 assert.ok(inspectBuilding(c, s, a, b).why.includes('loss'));
 assert.doesNotMatch(formatBuildingCard(inspectBuilding(c, s, a, b)), /最近在亏本|入住率会慢慢降下来/);
 const start = b.occ!;
 for (let d = 0; d < 30; d++) step(c, s);
 const settled = s.buildingMonth!.reports[b.id];
 assert.ok(settled.why.includes('loss'));
 assert.ok(settled.books.some(([label, value]) => label === '上月利润' && value.startsWith('−')));
 assert.ok(c.buildings.has(b.id), 'still open after a month');
 assert.ok(b.occ! < start && b.occ! > .2, `occupancy ${b.occ} fell from ${start}, not to the abandonment line`);
});

// What a version-18 save looked like: no econ, no book, no taxR / wages, no want.
function asV18(c: City, s: SimState) {
 const now = toStored({ city: c.serialize(), sim: structuredClone(s), savedAt: 1 });
 const { econ: _e, book: _b, ...sim } = now.sim, { taxR: _t, wages: _w, ...ledger } = sim.ledger;
 const flows = (f: typeof s.food) => { const { want: _x, ...rest } = f; return rest; };
 return { ...now, version: 18, sim: { ...sim, ledger, food: flows(sim.food), daily: flows(sim.daily), appl: flows(sim.appl) } };
}
test('saves: version 19 round-trips the books; a version-18 city starts an empty book and its first month stays in range', () => {
 assert.ok(SAVE_VERSION >= 19);
 const c = openDemo(), s = newState(7); for (let d = 0; d < 45; d++) step(c, s);
 const back = readSave(structuredClone(toStored({ city: c.serialize(), sim: s, savedAt: 2 })));
 assert.deepEqual(back.sim.econ, s.econ); assert.deepEqual(back.sim.book, s.book); assert.equal(back.sim.ledger.taxR, s.ledger.taxR);
 assert.throws(() => readSave({ ...toStored({ city: c.serialize(), sim: s, savedAt: 2 }), sim: { ...s, book: { ...s.book, days: -1 } } }), /book\.days/);
 assert.throws(() => readSave({ ...toStored({ city: c.serialize(), sim: s, savedAt: 2 }), sim: { ...s, econ: { ...s.econ, wages: Number.NaN } } }), /econ\.wages/);
 const old = asV18(c, s), m = migrate(structuredClone(old), 19) as { version: number; sim: SimState };
 assert.equal(m.version, 19); assert.deepEqual(m.sim.book, { r: 0, b: 0, w: 0, days: 0 }); assert.equal(m.sim.food.want, s.food.need);
 // Loaded mid-month (day 45): the month is settled from the 15 days counted, scaled to 30, and lands near the old figure.
 const g = readSave(structuredClone(old)), oc = City.from(g.city), os = g.sim;
 const before = census(oc), was = before.pop*os.taxes.r*.13+before.cJobs*os.taxes.c*.1+before.iJobs*os.taxes.i*.1;
 for (let d = 45; d < 60; d++) step(oc, os);
 assert.ok(Math.abs(os.ledger.tax/was-1) <= .15, `first month after loading: ${os.ledger.tax} vs ${Math.round(was)} before`);
 assert.deepEqual(upgradeState({}).book, { r: 0, b: 0, w: 0, days: 0, transitDays: 0, ridersSum: 0, boardingsSum: {}, fareIncomeSum: 0, fareSubsidySum: 0 });
});

test('deterministic, clonable and the same in free build: two runs agree, the worker carries the books', () => {
 const run = (free: number) => { const c = createDemo(), s = newState(5); s.free = free; for (let d = 0; d < 40; d++) step(c, s); return s; };
 const a = run(0), b = run(0), f = run(1);
 assert.deepEqual(a.econ, b.econ); assert.equal(a.money, b.money); assert.equal(a.rng, b.rng);
 assert.ok(f.econ.wages > 0 && f.econ.turnover > 0 && f.econ.taxR > 0, 'free build runs the same economy');
 const c = openDemo(), an = analyze(c, newState(1));
 assert.deepEqual(structuredClone(an.econ), an.econ);
 const posted: FromHost[] = []; let t = 0;
 const h = new SimHost((x: Snapshot) => posted.push(x), () => t += 5, m => posted.push(m));
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: newState(5) }); h.advance();
 const snap = structuredClone(posted.find((m): m is Snapshot => m.type === 'state' && !!m.analysis)!);
 assert.ok(snap.analysis!.econ.firms.size > 0 && snap.analysis!.econ.homes.size > 0 && snap.sim.econ.income > 0);
 assert.equal(CHAINS.length, 3);
});
