// #53 part two: food demand and the farm → workshop → shop → home chain, balanced per road network, with trade at the gates.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, uses } from '../src/core';
import { analyze, computeDemand, demandOf, newState, seedRawSupplies, step, targetOcc, upgradeState, type SimState } from '../src/sim';
import { FOOD, FOOD_CHAIN } from '../src/food';
import { chainGaps, chainRole, chainTrade } from '../src/goods';
import { balanceChains } from '../src/chains';
import { roadAccess, roadComponents, gateRoutes } from '../src/traffic';
import { growthBlockers } from '../src/blockers';
import { formatBuildingCard, inspectBuilding } from '../src/inspect';
import { foodScenario, runScenario } from '../src/balance';
import { readSave, toStored, SAVE_VERSION } from '../src/savefile';
import { trendRows } from '../src/trends';

const N = 64;
const road = (c: City, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y*c.size+x] = 1; };
const days = (c: City, s: SimState, n: number) => { for (let i = 0; i < n; i++) step(c, s); };
const balance = (c: City, money = 1) => { const g = gateRoutes(c); return balanceChains(c, roadComponents(c), roadAccess(c, 3), r => g.dist[r] >= 0, money > 0).food; };
// One street; edge: whether it runs to the map edge. Homes (2×2, 2 floors: 32 residents each) north, the rest south.
function street(edge: boolean, o: { homes?: number; shops?: number; mills?: number; farms?: number } = {}) {
 const c = new City(N); road(c, edge ? 0 : 2, 20, 60, 20);
 const put = (kind: Parameters<City['place']>[0], x: number, y: number) => { const b = c.place(kind, x, y, 0, 0, { w: 2, d: 2, floors: kind === 'home' ? 2 : 1 }); assert.ok(b, `${kind} at ${x}`); return b!; };
 const homes = Array.from({ length: o.homes ?? 4 }, (_, k) => put('home', 4+k*2, 18));
 const shops = Array.from({ length: o.shops ?? 1 }, (_, k) => put('shop', 4+k*2, 21));
 const mills = Array.from({ length: o.mills ?? 0 }, (_, k) => put('factory', 20+k*2, 21));
 const farms = Array.from({ length: o.farms ?? 0 }, (_, k) => put('farm', 34+k*2, 21));
 return { c, homes, shops, mills, farms };
}

test('roles: residents eat, farms grow crops, workshops process, shops sell — all scaled by occupancy', () => {
 const home = { w: 2, d: 2, floors: 2, kind: 'home' as const };
 assert.equal(chainRole(FOOD_CHAIN, home).need, 32*FOOD.perPerson);
 assert.equal(chainRole(FOOD_CHAIN, { ...home, occ: .5 }).need, 16);
 assert.equal(chainRole(FOOD_CHAIN, { w: 2, d: 2, floors: 1, kind: 'farm' }).raw, 4*FOOD.farmPerTile);
 assert.equal(chainRole(FOOD_CHAIN, { w: 2, d: 2, floors: 1, kind: 'factory' }).proc, 40*FOOD.millPerJob);
 assert.equal(chainRole(FOOD_CHAIN, { w: 2, d: 2, floors: 1, kind: 'shop' }).retail, 12*FOOD.shopPerJob);
 assert.deepEqual(chainRole(FOOD_CHAIN, { w: 2, d: 2, floors: 1, kind: 'lab' }), { need: 0, raw: 0, proc: 0, retail: 0 }, 'tech parks are not in the chain');
 const mixed = chainRole(FOOD_CHAIN, { w: 2, d: 2, floors: 3, kind: 'mixed' });
 assert.ok(mixed.need > 0 && mixed.retail > 0, 'mixed-use eats and sells');
 // A 2×2 farm feeds about 120; a one-floor workshop processes about three farms; a small shop serves about 120.
 assert.equal(4*FOOD.farmPerTile, 120); assert.ok(40*FOOD.millPerJob/(4*FOOD.farmPerTile) > 3);
});

test('farm output and the staffing warning follow the workers who can reach the farm', () => {
 const { c } = street(true, { homes: 0, shops: 0 }), s = newState();
 c.place('utility', 1, 17);
 const farm = c.place('farm', 34, 23)!;
 const jobs = uses(farm).i, fullYield = farm.w*farm.d*FOOD.farmPerTile;
 let a = analyze(c, s), r = inspectBuilding(c, s, a, farm);
 assert.ok(r.landValue < .3, 'the farm is on cheap land');
 assert.equal(r.filled, 0);
 assert.equal(a.food.stats.raw, 0);
 assert.equal(a.food.stats.rawOut, 0);
 assert.equal(a.freight.stats.trucks, 0);
 assert.match(formatBuildingCard(r), /缺少工人<\/span><b>0 \/ 12<\/b>/);
 assert.match(r.food!.value, /^0 份\/天/);

 // Workers on a different road network cannot fill these jobs.
 road(c, 34, 30, 40, 30);
 c.place('home', 35, 31, 0, 0, { w: 2, d: 2, floors: 2 });
 assert.equal(analyze(c, s).food.stats.raw, 0);

 c.place('home', 34, 18, 0, 0, { w: 2, d: 2, floors: 1 });
 a = analyze(c, s); r = inspectBuilding(c, s, a, farm);
 assert.ok(r.filled !== null && r.filled > 0 && r.filled < jobs);
 assert.equal(a.food.stats.raw, fullYield*r.filled/jobs);
 assert.equal(r.why[0], 'farmWorkers');

 c.place('home', 37, 18, 0, 0, { w: 2, d: 2, floors: 1 });
 a = analyze(c, s); r = inspectBuilding(c, s, a, farm);
 assert.equal(r.filled, jobs);
 assert.equal(a.food.stats.raw, fullYield);
 assert.doesNotMatch(formatBuildingCard(r), /缺少工人|客流不足/);
 const index = farm.y*c.size+farm.x, landValue = a.landValue.slice();
 landValue[index] = 1;
 assert.equal(targetOcc(farm, a, s), targetOcc(farm, { ...a, landValue }, s));
});

test('a self-sufficient network: farms → workshop → shop → homes, no imports, the surplus is exported', () => {
 const { c, homes, shops, mills, farms } = street(true, { homes: 4, shops: 2, mills: 1, farms: 2 });
 const f = balance(c), g = f.groups[f.group.get(homes[0].id)!];
 assert.equal(f.groups.length, 1, 'one road network');
 assert.equal(g.need, 128); assert.equal(g.raw, 240); assert.equal(g.proc, 400); assert.equal(g.retail, 240);
 assert.equal(g.sold, 128); assert.equal(g.imported, 0, 'no food bought');
 assert.ok(g.exported > 0, `exports ${g.exported}`);
 assert.equal(f.stats.fed, 1);
 for (const b of [...homes, ...shops, ...farms]) assert.equal(f.share.get(b.id), 1);
 assert.equal(f.share.get(mills[0].id), 1, 'the workshop tops up on bought crops');
 assert.ok(g.rawIn > 0);
});

test('cut off from the map edge: no trade; short stages show in shares, mood, the card and the blockers', () => {
 const { c, homes, shops, mills } = street(false, { homes: 4, shops: 2, mills: 1 });
 const f = balance(c), g = f.groups[0];
 assert.equal(g.outside, false); assert.equal(g.imported+g.rawIn+g.exported, 0);
 assert.equal(f.stats.fed, 0, 'no farms, no way to buy: nobody eats');
 assert.equal(f.share.get(mills[0].id), 0, 'the workshop has no crops');
 assert.equal(f.share.get(shops[0].id), 0, 'the shop has nothing to sell');
 const s = newState(1), fed = street(true, { homes: 4, shops: 2, mills: 1 }).c, a = analyze(c, s), b = analyze(fed, s), i = 18*N+4;
 // Hunger costs FOOD.hunger of mood, or all of it when there is less (mood never goes below zero).
 assert.ok(Math.abs(b.happiness[i]-a.happiness[i]-Math.min(FOOD.hunger, b.happiness[i])) < .02, `hunger costs mood: ${b.happiness[i]} vs ${a.happiness[i]}`);
 assert.equal(a.supply[i], 0); assert.equal(b.supply[i], 1); assert.equal(a.supply[30*N+30], -1, 'off the chain');
 const card = inspectBuilding(c, s, a, homes[0]);
 assert.ok(card.food && /买到 0%/.test(card.food.value), card.food?.value);
 assert.ok(card.why.includes('cutoff'), card.why.join(' / '));
 assert.ok(inspectBuilding(c, s, a, shops[0]).why.includes('noStock'));
 assert.ok(inspectBuilding(c, s, a, mills[0]).why.includes('noCrops'));
 const keys = growthBlockers(c, s, a).map(x => x.key);
 for (const k of ['noFood', 'noGoods', 'noCrops'] as const) assert.ok(keys.includes(k), `${k} in ${keys.join()}`);
});

test('imports: homes and shops only are fed from outside while the city can pay; broke, they go hungry', () => {
 const { c, homes } = street(true, { homes: 4, shops: 2 });
 const f = balance(c), g = f.groups[0];
 assert.equal(g.imported, 128); assert.equal(f.stats.fed, 1);
 assert.deepEqual(chainTrade(FOOD_CHAIN, f.stats), { imports: 128*FOOD.importPrice, exports: 0 });
 const broke = balance(c, -5);
 assert.equal(broke.stats.fed, 0); assert.equal(broke.stats.imported, 0);
 const s = { ...newState(1), money: -5 }, a = analyze(c, s);
 assert.ok(inspectBuilding(c, s, a, homes[0]).why.includes('noFood'));
 assert.ok(growthBlockers(c, s, a).some(b => b.key === 'noFood' && /资金为负/.test(b.hint)));
 // A month of imports shows up in the ledger and the month point. Since #103 step 3 the shops pay for it, not the city.
 const t = newState(2); days(c, t, 30);
 assert.ok(t.ledger.imports > 0, `imports ¥${t.ledger.imports}`);
 assert.equal(t.lastUpkeep, t.ledger.roads+t.ledger.services+t.ledger.trees+t.ledger.transit, 'not on the city\'s bill');
 assert.equal(t.history[0].imports, t.ledger.imports); assert.equal(t.history[0].fed, t.food.fed);
 assert.ok(growthBlockers(c, t, analyze(c, t)).some(b => b.key === 'imports'));
});

test('too few shops: residents cannot buy enough even when food is plentiful', () => {
 const { c, homes } = street(true, { homes: 6, shops: 1 });
 const f = balance(c);
 assert.equal(f.stats.sold, 120); assert.equal(f.share.get(homes[0].id), 1); assert.equal(f.share.get(homes.at(-1)!.id), 0);
 const s = newState(1), a = analyze(c, s);
 assert.ok(inspectBuilding(c, s, a, homes.at(-1)!).why.includes('noFood'));
 assert.ok(growthBlockers(c, s, a).some(b => b.key === 'noFood' && /增建商业区/.test(b.hint)));
 // With no food at all, more shops would not help: the card blames the supply, not the shops.
 const bare = street(false, { homes: 6, shops: 1 }), ab = analyze(bare.c, s), why = inspectBuilding(bare.c, s, ab, bare.homes[0]).why.join(' / ');
 assert.ok(why.includes('noFood'), why);
 assert.ok(!growthBlockers(bare.c, s, ab).some(b => b.key === 'noFood' && /增建商业区/.test(b.hint)));
});

test('no workshops: crops pile up and are sold raw, food is imported, and the hint points at processing', () => {
 const { c } = street(true, { homes: 4, shops: 2, farms: 2 });
 const f = balance(c);
 assert.equal(f.stats.local, 0); assert.equal(f.stats.rawOut, 240); assert.equal(f.stats.imported, 128);
 const b = growthBlockers(c, newState(1), analyze(c));
 assert.ok(b.some(x => x.key === 'imports' && /加工跟不上/.test(x.hint)), b.map(x => x.hint).join(' / '));
 const cut = street(false, { homes: 4, shops: 2, farms: 2 }).c, bc = growthBlockers(cut, newState(1), analyze(cut));
 assert.ok(bc.some(x => x.key === 'noGoods' && /加工跟不上/.test(x.hint)), bc.map(x => `${x.key}: ${x.hint}`).join(' / '));
});

test('demand: food gaps lift shops, farms and workshops, and never hold them back', () => {
 assert.deepEqual(chainGaps(FOOD_CHAIN, { need: 0, raw: 0, proc: 0, retail: 0 }), { retail: 0, raw: 0, proc: 0 });
 const g = chainGaps(FOOD_CHAIN, { need: 400, raw: 100, proc: 0, retail: 200 });
 assert.ok(g.retail > 0 && g.raw > 0 && g.proc > 0);
 assert.deepEqual(chainGaps(FOOD_CHAIN, { need: 100, raw: 500, proc: 900, retail: 900 }), { retail: 0, raw: 0, proc: 0 }, 'surpluses do not suppress');
 const k = { pop: 400, cJobs: 20, iJobs: 60 }, plain = computeDemand(k), fed = computeDemand(k, undefined, .5, { food: { need: 400, raw: 100, proc: 0, retail: 200 } });
 assert.ok(fed.c > plain.c);
 assert.ok(demandOf(fed, 8) > demandOf(fed, 7), 'farms grow faster than tech parks when crops are short');
 assert.ok(demandOf(fed, 3) > demandOf(fed, 7), 'workshops too, when crops outrun processing');
 assert.equal(demandOf({ r: 0, c: 0, i: .3 }, 8), .3, 'no food data: plain industrial demand');
});

test('scenarios: the full chain feeds itself and exports; cutting it off stops trade but not the local chain', () => {
 const city = new City(40), sim = newState(7), y = 20;
 city.roads.fill(3,y*city.size,y*city.size+34);
 const place = (kind: Parameters<City['place']>[0], x: number, row: number, w: number, d: number, floors = 1) =>
  assert.ok(city.place(kind,x,row,0,0,{w,d,floors}), `${kind} at ${x},${row}`);
 for (const x of [8,10,12,14,16]) place('highrise',x,y+1,2,2,7);
 place('farm',3,y-3,5,3);
 place('factory',8,y-2,2,2,2);
 place('shop',10,y-2,4,2,4);
 place('depot',3,y+1,3,3);
 for (const [kind,x] of [['utility',19],['garbage',22],['school',24],['park',26],['clinic',28],['police',30],['fire',32]] as const)
  assert.ok(city.place(kind,x,y+1));
 seedRawSupplies(city,sim);
 const rows = runScenario(city, sim, 12), last = rows[11];
 assert.ok(last.pop > 300 && last.fed > .99, `${last.pop} residents, fed ${last.fed}`);
 // Workers keep their jobs (#355), so a fully employed town staffs new workshops slowly: imports still only top up local food.
 assert.ok(sim.food.imported < sim.food.sold*.5, 'imports only top up gaps between deliveries');
 assert.ok(last.exports > 0, `the chain exports its surplus for ¥${last.exports}`);
 const imports = foodScenario('imports');
 for (const x of [44, 56, 68, 80, 92]) imports.city.place('shop', x, 65, 0, 0, { w: 2, d: 2, floors: 2 });
 const r2 = runScenario(imports.city, imports.sim, 6)[5];
 assert.ok(r2.fed > .99 && r2.imports > 0, `fed ${r2.fed} on ¥${r2.imports} of imports`);
 city.roads[y*city.size]=0;
 const cut = runScenario(city, sim, 3), fed = cut.reduce((s, r) => s+r.fed, 0)/cut.length;
 assert.equal(cut[2].imports+cut[2].exports, 0);
 // Monthly fed share swings with delivery timing; the local chain still feeds most residents.
 assert.ok(fed > .7, `local chain still feeds: ${fed}`);
});

test('saves: version 6 carries food and trade; older saves get no invented food history', () => {
 assert.ok(SAVE_VERSION >= 6);
 const c = street(true, { homes: 4, shops: 2 }).c, s = newState(3); days(c, s, 45);
 const g = readSave(toStored({ city: c.serialize(), sim: s, savedAt: 1 }));
 assert.deepEqual(g.sim.food, s.food); assert.deepEqual(g.sim.trade, s.trade); assert.equal(g.sim.ledger.imports, s.ledger.imports);
 const v5 = { ...toStored({ city: c.serialize(), sim: s, savedAt: 1 }), version: 5 } as Record<string, unknown>;
 const old = v5.sim as Record<string, unknown>;
 delete old.food; delete old.trade; old.ledger = { tax: 1, roads: 2, services: 3, trees: 4 }; old.demand = { r: .1, c: .2, i: .3 };
 old.history = (s.history as object[]).map(p => { const q = { ...p } as Record<string, unknown>; delete q.food; delete q.fed; delete q.imports; delete q.exports; return q; });
 const m = readSave(v5).sim;
 assert.deepEqual(m.history.map(p => [p.food, p.fed, p.imports, p.exports]), [[0, 1, 0, 0]]);
 assert.equal(m.ledger.imports, 0); assert.equal(m.food.fed, 1); assert.equal(m.demand.farm, 0);
 assert.equal(upgradeState({}).trade.imports, 0);
 const row = trendRows(s.history).find(r => r.key === 'food')!;
 assert.ok(row && /进口/.test(row.note!));
});
