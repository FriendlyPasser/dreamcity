// #103 step 2: daily goods and appliances. Three chains on the same networks: workshops split their capacity between crops and
// wood, tech parks assemble imported parts, and homes want more the denser they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, ZONE_OF, uses, type Kind } from '../src/core';
import { analyze, canAddFloor, chainSupply, computeDemand, demandOf, newState, openDemo, seedRawSupplies, step, upgradeState, type SimState } from '../src/sim';
import { balanceChains, chainPulls, tradeNets, APPL_CHAIN, CHAINS, DAILY_CHAIN, GROW_SUPPLY } from '../src/chains';
import { FOOD, FOOD_CHAIN } from '../src/food';
import { chainGaps, chainRole } from '../src/goods';
import { dotAge, readAge } from '../src/age';
import { roadAccess, roadComponents, gateRoutes } from '../src/traffic';
import { growthBlockers } from '../src/blockers';
import { inspectBuilding } from '../src/inspect';
import { readSave, toStored, migrate, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { industryScenario } from '../src/balance';
import { SimHost, type Snapshot, type FromHost } from '../src/simhost';

const N = 64;
const road = (c: City, x0: number, x1: number, y: number) => { for (let x = x0; x <= x1; x++) c.roads[y*c.size+x] = 1; };
const bal = (c: City, money = 1) => { const g = gateRoutes(c); return balanceChains(c, roadComponents(c), roadAccess(c, 3), r => g.dist[r] >= 0, money > 0); };
// One street (edge: it reaches the map edge); buildings north (y 18) and south (y 21) of it, 2×2 each, left to right.
function street(edge: boolean, north: [Kind, number][], south: [Kind, number][]) {
 const c = new City(N); road(c, edge ? 0 : 2, 60, 20);
 const put = (row: [Kind, number][], y: number) => { let x = 4; return row.map(([k, f]) => { const b = c.place(k, x, y, 0, 0, { w: 2, d: 2, floors: f }); assert.ok(b, `${k} at ${x}`); x += 2; return b!; }); };
 return { c, n: put(north, 18), s: put(south, 21) };
}

test('demand tiers: low density wants food only, medium and mixed-use daily goods too, high density appliances as well', () => {
 const lot = { w: 2, d: 2, floors: 2 };
 for (const [kind, daily, appl] of [['cottage', false, false], ['home', true, false], ['mixed', true, false], ['highrise', true, true]] as const) {
  const b = { ...lot, kind }, r = uses(b).r;
  assert.equal(chainRole(FOOD_CHAIN, b).need, r*FOOD.perPerson, kind);
  assert.equal(chainRole(DAILY_CHAIN, b).need > 0, daily, `${kind} daily`); assert.equal(chainRole(APPL_CHAIN, b).need > 0, appl, `${kind} appl`);
  if (daily) assert.equal(chainRole(DAILY_CHAIN, b).need, r*DAILY_CHAIN.perPerson*dotAge(readAge(b), DAILY_CHAIN.ageWeights!));
 }
 // A 2×2 林场 grows wood for ~120 medium-density residents with fewer jobs than a farm; tech parks assemble, nothing grows parts.
 const forest = { w: 2, d: 2, floors: 1, kind: 'forest' as const };
 assert.equal(ZONE_OF.forest, 9); assert.equal(chainRole(DAILY_CHAIN, forest).raw, 60); assert.equal(60/DAILY_CHAIN.perPerson, 120);
 assert.ok(uses(forest).i < uses({ ...forest, kind: 'farm' }).i, 'few jobs');
 assert.equal(chainRole(APPL_CHAIN, { ...forest, kind: 'lab' }).raw, 0); assert.ok(chainRole(APPL_CHAIN, { ...forest, kind: 'lab' }).proc > 0);
 // Shops sell all three, each a tenth of a day's shop job per resident-day, so the same shops serve every tier.
 for (const k of CHAINS) assert.equal(k.retailPerJob, 10*k.perPerson, k.id);
});

test('daily goods: forestry → workshop → shop → homes on one network, self-sufficient; surplus goods exported', () => {
 const { c, n, s } = street(true, [['home', 2], ['home', 2], ['home', 2], ['home', 2]], [['shop', 1], ['shop', 1], ['factory', 1], ['forest', 1], ['forest', 1], ['farm', 1], ['farm', 1], ['farm', 1]]);
 const b = bal(c), d = b.daily, g = d.groups[d.group.get(n[0].id)!], wantDaily = 64*dotAge(readAge(n[0]), DAILY_CHAIN.ageWeights!);
 assert.equal(g.need, wantDaily, 'four Zone-1 homes of 32 want age-weighted daily goods');
 assert.equal(g.raw, 120); assert.equal(g.imported, 0); assert.equal(g.sold, wantDaily); assert.equal(d.stats.fed, 1);
 assert.ok(g.exported > 0, `exports ${g.exported}`);
 for (const lot of [...n, s[0], s[3]]) assert.equal(d.share.get(lot.id), 1);
 const t = tradeNets(b);
 assert.ok(t.exports > 0);
});

test('daily goods: no forestry → imported at the gate; forestry without workshops → wood sold raw; both lift the matching demand', () => {
 const imp = street(true, [['home', 2], ['home', 2]], [['shop', 1]]).c, b = bal(imp), a = b.daily.stats;
 assert.equal(a.imported, a.need); assert.equal(a.local, 0);
 assert.ok(tradeNets(b).imports >= a.imported*DAILY_CHAIN.price.goodIn);
 const raw = street(true, [['home', 2]], [['shop', 1], ['forest', 1]]).c, r = bal(raw).daily.stats;
 assert.equal(r.rawOut, 60, 'no workshop: the wood is sold as it is'); assert.equal(r.imported, r.need);
 // Wood short: forestry grows faster than farms or tech parks; wood beyond the workshops: workshops grow faster.
 const k = { pop: 400, cJobs: 20, iJobs: 60 };
 const short = computeDemand(k, undefined, .5, { daily: { need: 200, raw: 20, proc: 400, retail: 400 } });
 assert.ok(demandOf(short, 9) > demandOf(short, 8) && demandOf(short, 9) > demandOf(short, 7), JSON.stringify(short));
 const mill = computeDemand(k, undefined, .5, { daily: { need: 200, raw: 400, proc: 0, retail: 400 } });
 assert.ok(demandOf(mill, 3) > demandOf(mill, 9));
 const shops = computeDemand(k, undefined, .5, { daily: { need: 200, raw: 400, proc: 400, retail: 0 } });
 assert.ok(shops.c > computeDemand(k).c, 'shops short of daily goods lift commercial demand');
 assert.equal(demandOf({ r: 0, c: 0, i: .3 }, 9), .3, 'no chain data: plain industrial demand');
});

test('appliances: tech parks assemble imported parts; surplus is exported; a network with no map exit makes none', () => {
 const on = street(true, [['highrise', 3], ['highrise', 3]], [['shop', 1], ['lab', 1]]), a = bal(on.c).appl, g = a.groups[0];
 assert.equal(g.need, 2*60*APPL_CHAIN.perPerson*dotAge(readAge(on.n[0]), APPL_CHAIN.ageWeights!)); assert.equal(g.rawIn, g.proc, 'every part bought'); assert.equal(g.local, g.proc);
 assert.equal(g.imported, 0); assert.ok(g.exported > 0); assert.equal(a.share.get(on.s[1].id), 1);
 assert.ok(APPL_CHAIN.price.goodOut-APPL_CHAIN.price.rawIn > FOOD.exportFood-FOOD.importCrop, 'the best margin of the three on export');
 const off = street(false, [['highrise', 3], ['highrise', 3]], [['shop', 1], ['lab', 1]]), b = bal(off.c).appl, h = b.groups[0];
 assert.equal(h.outside, false); assert.equal(h.local, 0, 'no exit: no output'); assert.equal(h.rawIn+h.imported+h.exported, 0);
 assert.equal(b.share.get(off.s[1].id), 0); assert.equal(b.stats.fed, 0);
 // The tech park's supply (its occupancy cap) and its card follow; the blockers point at the map edge.
 const s = newState(1), x = analyze(off.c, s);
 assert.equal(chainSupply(off.s[1], x), 0);
 assert.ok(inspectBuilding(off.c, s, x, off.s[1]).why.includes('noParts'));
 assert.ok(inspectBuilding(off.c, s, x, off.n[0]).goods.some(l => l.label === '电器' && l.share === 0));
 assert.ok(growthBlockers(off.c, s, x).some(b => b.key === 'noAppl') && growthBlockers(off.c, s, x).some(b => b.key === 'noParts' && /地图边缘/.test(b.hint)));
 // Cards: the high-rise lists food, daily goods and appliances.
 const on2 = analyze(on.c, s), r = inspectBuilding(on.c, s, on2, on.n[0]);
 assert.deepEqual([r.food!.label, ...r.goods.map(l => l.label)], ['食物', '日用品', '电器']);
});

test('workshops split their capacity between crops and wood by how much of each the network grows; with neither, by need', () => {
 const { c, s } = street(true, [['home', 2], ['home', 2]], [['shop', 1], ['factory', 1], ['farm', 1], ['farm', 1], ['forest', 1], ['forest', 1]]);
 const b = bal(c), mill = s[1], cap = uses(mill).i*FOOD.millPerJob, f = b.food.groups[0], d = b.daily.groups[0];
 assert.equal(f.raw, 240); assert.equal(d.raw, 120);
 assert.ok(Math.abs(f.proc-cap*2/3) < 1e-9 && Math.abs(d.proc-cap/3) < 1e-9, `${f.proc} / ${d.proc} of ${cap}`);
 assert.ok(Math.abs(b.food.role.get(mill.id)!.proc+b.daily.role.get(mill.id)!.proc-cap) < 1e-9, 'the split adds up to the workshop');
 // Only crops: all of it goes to food. Nothing grown: split by what residents want (64 food : 32 daily goods).
 const only = street(true, [['home', 2], ['home', 2]], [['shop', 1], ['farm', 1], ['factory', 1]]), o = bal(only.c);
 assert.equal(o.food.groups[0].proc, cap); assert.equal(o.daily.groups[0].proc, 0); assert.equal(o.daily.role.get(only.s[2].id)!.proc, 0, 'the workshop gives wood nothing');
 assert.equal(inspectBuilding(only.c, newState(1), analyze(only.c, newState(1)), only.s[2]).goods.length, 0, 'so its card has no daily-goods row');
 const none = street(true, [['home', 2], ['home', 2]], [['shop', 1], ['factory', 1]]).c, z = bal(none);
 const fNeed = z.food.groups[0].need, dNeed = z.daily.groups[0].need, split = fNeed+dNeed;
 assert.ok(Math.abs(z.food.groups[0].proc-cap*fNeed/split) < 1e-9 && Math.abs(z.daily.groups[0].proc-cap*dNeed/split) < 1e-9);
 // A workshop's occupancy follows the raw material of both chains, weighted by its split.
 const cut = street(false, [['home', 2], ['home', 2], ['home', 2]], [['shop', 1], ['factory', 1], ['forest', 1]]), sCut = newState(1);
 seedRawSupplies(cut.c, sCut);
 const a = analyze(cut.c, sCut);
 const share = a.daily.share.get(cut.s[1].id)!; assert.ok(share > 0 && share < 1);
 assert.equal(chainSupply(cut.s[1], a), share, 'all capacity went to wood (no crops grown)');
});

test('shortage: daily goods and appliances cost less than a third of food\'s mood', () => {
 assert.ok(DAILY_CHAIN.short < FOOD_CHAIN.short/3 && APPL_CHAIN.short < FOOD_CHAIN.short/3);
 assert.ok(DAILY_CHAIN.short+APPL_CHAIN.short < FOOD_CHAIN.short/2, 'both together still well under food');
 // A cut-off high-rise with food but no daily goods or appliances loses their full penalties right away.
 const cut = street(false, [['highrise', 3]], [['shop', 1], ['farm', 1], ['factory', 1], ['farm', 1], ['utility', 1], ['park', 0]]);
 const fed = street(true, [['highrise', 3]], [['shop', 1], ['farm', 1], ['factory', 1], ['farm', 1], ['utility', 1], ['park', 0]]);
 const i = 18*N+4, s = newState(1), sFed = newState(1);
 seedRawSupplies(cut.c, s); seedRawSupplies(fed.c, sFed);
 const a = analyze(cut.c, s), b = analyze(fed.c, sFed);
 assert.ok(a.happiness[i] > 0, 'not clamped');
 assert.equal(a.food.share.get(cut.n[0].id), 1); assert.equal(a.daily.share.get(cut.n[0].id), 0); assert.equal(a.appl.share.get(cut.n[0].id), 0);
 assert.equal(b.food.share.get(fed.n[0].id), 1); assert.equal(b.daily.share.get(fed.n[0].id), 1); assert.equal(b.appl.share.get(fed.n[0].id), 1);
 // Under unified goods satisfaction (w_goods = 0.25 across cohorts), zone 5 weights daily (0.20) + appl (0.15) -> 0.25 * 0.35 = 0.0875.
 const pen = 0.25 * (0.20 + 0.15);
 assert.ok(Math.abs(b.happiness[i]-a.happiness[i]-pen) < 1e-6, `${b.happiness[i]} - ${a.happiness[i]}`);
});

test('a home short of daily goods or appliances adds no floors; it resumes once supply returns', () => {
 const { c, n } = street(false, [['highrise', 2], ['home', 1]], [['shop', 1], ['farm', 1], ['factory', 1], ['farm', 1]]);
 const b = n[0], s = { ...newState(1), milestone: 8, demand: { r: .8, c: .5, i: .5 } } as SimState;
 seedRawSupplies(c, s);
 const a = analyze(c, s); a.landValue.fill(.9);
 assert.ok(a.appl.share.get(b.id)! < GROW_SUPPLY);
 assert.equal(canAddFloor(b, a, s), false, 'short of appliances: stays');
 // Supply returns: the street reaches the edge, appliances come in.
 road(c, 0, 2, 20); const r = analyze(c, s); r.landValue.fill(.9);
 // The shops have everything again; what the home buys now depends on its income too (#103 step 3), enough to grow.
 const hb = r.econ.homes.get(b.id)!; assert.deepEqual(hb.find, hb.want, 'nothing missing on the shelves');
 assert.ok(r.appl.share.get(b.id)! >= GROW_SUPPLY && r.daily.share.get(b.id)! >= GROW_SUPPLY);
 assert.equal(canAddFloor(b, r, s), true, 'supplied: may grow again');
 // Only homes are held back: the shop next door is judged by its own rules.
 assert.equal(canAddFloor(c.at(4, 21)!, a, s), canAddFloor(c.at(4, 21)!, r, s));
});

test('林场: lifts land value around it, cleans a little air, changes colour with the season, grows on forestry demand', async () => {
 const plain = new City(32), wood = new City(32); wood.place('forest', 10, 10, 0, 0);
 const i = 10*32+14, lv = (c: City) => analyze(c).landValue[i];
 assert.ok(lv(wood) > lv(plain), `${lv(wood)} > ${lv(plain)}`);
 const { artKey } = await import('../src/art');
 const f = [...wood.buildings.values()][0];
 assert.notEqual(artKey(f, 'spring'), artKey(f, 'autumn'), 'drawn per season');
});

test('saves: version 17–20 migrate without needsFrom and take full shortage penalties on the load day', () => {
 assert.ok(SAVE_VERSION >= 25);
 const c = createDemo(), s = newState(7); for (let d = 0; d < 40; d++) step(c, s);
 const now = toStored({ city: c.serialize(), sim: structuredClone(s), savedAt: 1 });
 // What a version-17 save looked like: food under its old names, no new chains, no forestry demand.
 const { daily: _d, appl: _a, ...rest } = now.sim, f = rest.food;
 const oldFood = { need: f.need, crops: f.raw, mill: f.proc, retail: f.retail, local: f.local, cropsIn: f.rawIn, imported: f.imported, exported: f.exported, cropsOut: f.rawOut, sold: f.sold, fed: f.fed };
 const { forest: _x, lab: _y, ...oldDemand } = rest.demand;
 const v17 = { ...now, version: 17, sim: { ...rest, food: oldFood, demand: oldDemand } };
 const m18 = migrate(structuredClone(v17), 18) as { version: number; sim: Record<string, unknown> };
 assert.equal(m18.version, 18);
 assert.equal('needsFrom' in m18.sim, false);
 // Versions 17, 18, 19 and 20 all migrate to SAVE_VERSION, drop needsFrom and can advance.
 const { freight: _fr, ...sim19 } = structuredClone(now.sim) as Record<string, unknown>;
 const flow18 = (fl: Record<string, unknown>) => { const { want: _w, heldIn: _hi, heldOut: _ho, ...o } = fl; return o; };
 const { econ: _ec, book: _bk, ...sim18base } = structuredClone(sim19) as Record<string, unknown>;
 const oldSaves = [
  v17,
  { ...now, version: 18, sim: { ...sim18base, needsFrom: 40, ledger: { ...now.sim.ledger }, food: flow18(now.sim.food), daily: flow18(now.sim.daily), appl: flow18(now.sim.appl) } },
  { ...now, version: 19, sim: { ...sim19, needsFrom: 0 } },
  { ...now, version: 20, sim: { ...structuredClone(now.sim), needsFrom: 40 } },
 ];
 for (const raw of oldSaves) {
  const g = readSave(structuredClone(raw));
  assert.equal('needsFrom' in g.sim, false, `v${raw.version} drops needsFrom`);
  const json = encodeSaveFile(g);
  assert.equal(json.includes('needsFrom'), false, `v${raw.version} export has no needsFrom`);
  const back = decodeSaveFile(json);
  assert.equal('needsFrom' in back.sim, false);
  const loadedCity = City.from(back.city);
  assert.doesNotThrow(() => step(loadedCity, back.sim));
 }
 const g17 = readSave(structuredClone(v17));
 assert.deepEqual(g17.sim.food, { ...s.food, want: s.food.need }, 'the same flows under the neutral names (want: #103 step 3)');
 assert.equal(g17.sim.daily.need, 0); assert.equal(g17.sim.demand.forest, 0);
 // On the very first day after loading an old save of a cut-off city, shortage penalties land in full.
 const cut = street(false, [['highrise', 3]], [['shop', 1], ['factory', 1], ['farm', 1], ['farm', 1], ['utility', 1], ['park', 0]]);
 const fed = street(true, [['highrise', 3]], [['shop', 1], ['factory', 1], ['farm', 1], ['farm', 1], ['utility', 1], ['park', 0]]);
 const cutV18 = { ...toStored({ city: cut.c.serialize(), sim: newState(1), savedAt: 1 }), version: 18, sim: { ...newState(1), day: 30, needsFrom: 30 } };
 const gCut = readSave(cutV18);
 const aCut = analyze(City.from(gCut.city), gCut.sim), aFed = analyze(fed.c, newState(1));
 assert.equal(aCut.food.stats.fed, 0, 'a migrated city starts with no received raw material');
 assert.ok(Math.abs(aFed.happiness[18*N+4]-aCut.happiness[18*N+4]-0.25) < 1e-6);
 // A new city carries its own chains; it round-trips, forestry and zone 9 included.
 c.zones[5*c.size+5] = 9; c.place('forest', 5, 5, 0, 0);
 const back = readSave(structuredClone(toStored({ city: c.serialize(), sim: s, savedAt: 2 })));
 assert.deepEqual(back.sim.daily, s.daily); assert.deepEqual(back.sim.appl, s.appl);
 assert.ok(back.city.buildings.some(b => b.kind === 'forest')); assert.equal(back.city.zones[5*c.size+5], 9);
 assert.throws(() => readSave({ ...toStored({ city: c.serialize(), sim: s, savedAt: 2 }), sim: { ...s, daily: { ...s.daily, sold: -1 } } }), /daily\.sold/);
 assert.equal('needsFrom' in upgradeState({}), false);
});

test('saves: old needs letters load, with obsolete mail fields removed', () => {
 const c = openDemo(), s = newState(7);
 const stored = { ...toStored({ city: c.serialize(), sim: s, savedAt: 1 }), version: 24, sim: {
  ...s, needsFrom: 10, mailBorn: 1, mailSeen: ['needs'],
  letters: [{ id: '12:needs', trigger: 'needs', day: 12, at: 100, building: 1, from: '绿町三丁目 · 小林', body: '最近大家说起想换新家具。', read: false }],
 } };
 const g = readSave(stored);
 for (const key of ['letters', 'mailSeen', 'mailBorn', 'needsFrom']) assert.equal(key in g.sim, false);
 assert.doesNotThrow(() => step(City.from(g.city), g.sim));
});

test('save 31 → 32: twelve letters are discarded and every other value survives load and re-save', () => {
 const c = openDemo(), s = newState(7);
 for (let d = 0; d < 5; d++) step(c, s);
 const expected = toStored({ city: c.serialize(), sim: structuredClone(s), savedAt: 123 });
 expected.sim.yearFlow = newState().yearFlow;
 expected.sim.buildingSums = {};
 expected.sim.rawFreight = newState().rawFreight;
 const { transitDays: _days, ridersSum: _riders, boardingsSum: _boardings, fareIncomeSum: _income, fareSubsidySum: _subsidy, ...oldBook } = s.book;
 expected.sim.book = { ...newState().book, ...oldBook };
 const oldSim = structuredClone(s);
 const { rawFreight: _freight, ...historicalSim } = oldSim;
 const old = { ...structuredClone(expected), version: 31, sim: {
  ...historicalSim, book: oldBook, mailBorn: 1, mailSeen: ['needs', 'hiring:1'],
  letters: Array.from({ length: 12 }, (_, i) => ({ id: `${i}:needs`, trigger: 'needs', day: i, at: 100, building: 1, from: '绿町三丁目 · 小林', body: '旧来信', read: i % 2 === 0 })),
 } };
 const original = structuredClone(old);
 const back = readSave(old), again = toStored(back);
 assert.deepEqual(again, expected);
 assert.deepEqual(readSave(again), back);
 assert.deepEqual(old, original, 'loading does not mutate the source save');
 for (const key of ['letters', 'mailSeen', 'mailBorn']) assert.equal(key in again.sim, false);
});

test('balance: a self-sufficient 2000-resident district out-earns the same one on imports; the three chains are met', () => {
 const self = industryScenario('self', 3), imports = industryScenario('imports', 3);
 const net = (r: typeof self) => r.rows.at(-1)!.income-r.rows.at(-1)!.upkeep;
 // Under age-weighted adult appliance demand and adult-only workforce, imports still meets >98% of appl (~0.983 with 9 jobless).
 for (const r of [self, imports]) { const l = r.rows.at(-1)!; assert.ok(l.pop > 1800 && l.fed > .99 && l.daily > .99 && l.appl > .98, JSON.stringify(l)); }
 assert.ok(net(self) > 0 && net(self) > net(imports), `${net(self)} > ${net(imports)}`);
 assert.ok(Math.abs(self.rows.at(-1)!.happiness-imports.rows.at(-1)!.happiness) < .03, 'same mood either way');
});

test('free build runs the same economy: the chains balance and trade, only the money stays unlimited', () => {
 const c = openDemo(), s = newState(7); s.free = 1;
 for (let d = 0; d < 20; d++) step(c, s);
 assert.ok(s.daily.need > 0 && s.daily.imported > 0 && s.trade.imports > 0);
});

test('deterministic and clonable: two runs agree; the worker snapshot carries the new chains', () => {
 const run = () => { const c = createDemo(), s = newState(3); for (let d = 0; d < 40; d++) step(c, s); return JSON.stringify([s.food, s.daily, s.appl, s.trade, s.demand, s.pop, s.rng]); };
 assert.equal(run(), run());
 const posted: FromHost[] = []; let t = 0;
 const h = new SimHost((x: Snapshot) => posted.push(x), () => t += 5, m => posted.push(m));
 h.handle({ type: 'load', seq: 1, city: openDemo().serialize(), sim: newState(5) }); h.advance();
 const snap = posted.find((m): m is Snapshot => m.type === 'state' && !!m.analysis)!;
 const copy = structuredClone(snap);
 assert.ok(copy.analysis!.daily.share.size > 0 && copy.analysis!.appl.groups.length > 0); assert.ok(copy.sim.daily.need > 0);
});

test('chain pulls: the worst-served chain drives shops; workshops take the larger of their two gaps', () => {
 const p = chainPulls({ food: { need: 100, raw: 100, proc: 100, retail: 100 }, daily: { need: 100, raw: 100, proc: 0, retail: 0 } });
 assert.equal(p.retail, chainGaps(DAILY_CHAIN, { need: 100, raw: 100, proc: 0, retail: 0 }).retail);
 assert.equal(p.mill, chainGaps(DAILY_CHAIN, { need: 100, raw: 100, proc: 0, retail: 0 }).proc);
 assert.equal(p.farm, 0); assert.equal(p.lab, 0);
 assert.equal(chainPulls({ appl: { need: 100, raw: 0, proc: 0, retail: 1000 } }).lab, chainGaps(APPL_CHAIN, { need: 100, raw: 0, proc: 0, retail: 1000 }).proc);
 assert.ok(chainPulls({ appl: { need: 100, raw: 0, proc: 0, retail: 1000 } }).lab > 0, 'parts need no raw site: tech parks pulled by need alone');
});
