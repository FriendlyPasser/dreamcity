// #103 step 5: let the player understand the industry loop. The industry panel (one row per commodity, the short link marked
// and pointing at a layer), a supply layer per commodity, where a business's goods come from on its card, trade by commodity in
// the finance drawer, and the industry wish, which come in play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, type Kind } from '../src/core';
import { analyze, newState, step, type Analysis, type SimState } from '../src/sim';
import { industryDistrict } from '../src/balance';
import { industryRows, shortfalls, worstShort, tradeByChain, CHAIN_LAYER, STAGES } from '../src/industry';
import { CHAINS, DAILY_CHAIN, APPL_CHAIN, tradeNets } from '../src/chains';
import { AIRPORT } from '../src/airport';
import { FOOD_CHAIN } from '../src/food';
import { inspectBuilding, sourceRows } from '../src/inspect';
import { wishCandidates, wishStatus, describeWish, acceptWish, stepWishes, WISH_THANKS, REWARD, WISH } from '../src/wishes';
import { readSave, toStored, migrate, SAVE_VERSION } from '../src/savefile';
import { SimHost, analysisBuffers, type Snapshot, type FromHost } from '../src/simhost';
import { LAYERS } from '../src/tools';

const input = (a: Analysis | null, s: SimState) => ({ food: { bal: a?.food, stats: s.food }, daily: { bal: a?.daily, stats: s.daily }, appl: { bal: a?.appl, stats: s.appl } });
function run(plan: Parameters<typeof industryDistrict>[0], days = 40) {
 const { city, sim } = industryDistrict(plan);
 for (let d = 0; d < days; d++) step(city, sim);
 const a = analyze(city, sim);
 return { city, sim, a, rows: industryRows(input(a, sim)) };
}
const byKind = (c: City, k: Kind) => [...c.buildings.values()].filter(b => b.kind === k).sort((p, q) => p.id-q.id);

test('industry panel: one row per commodity, five stations from imports to residents, nothing marked in a city that has it all', () => {
 const { rows, sim } = run('self');
 assert.deepEqual(rows.map(r => r.name), ['食物', '日用品', '电器']);
 for (const r of rows) {
  assert.deepEqual(r.nodes.filter(n => n.stage !== 'export').map(n => n.stage), STAGES);
  assert.equal(r.short, null, `${r.name}: ${r.shortText}`); assert.ok(r.nodes.every(n => !n.short));
  assert.equal(r.shortText, '');
 }
 // The numbers are the day's totals: raw grown, goods made over capacity, sold over wanted.
 const food = rows[0];
 assert.equal(food.nodes[1].value, sim.food.raw);
 assert.equal(food.nodes[3].value, sim.food.sold);
 // Appliances have no raw site: parts only come from outside.
 assert.equal(rows[2].nodes[1].value, sim.appl.rawIn);
 assert.equal(food.nodes[4].capacity, sim.food.want);
 assert.deepEqual(rows.map(r => r.layer), ['supply', 'supplyDaily', 'supplyAppl']);
});
test('industry panel: the short link is marked and points at its layer (no gate: parts; no forestry: wood)', () => {
 const cut = run('cutNoWood').rows;
 const daily = cut[1], appl = cut[2];
 assert.equal(daily.short, 'raw'); assert.ok(daily.nodes.find(n => n.stage === 'raw')!.short);
 assert.match(daily.shortText, /木材不够：划一片林业区/); assert.equal(daily.layer, 'supplyDaily');
 assert.equal(appl.short, 'cutoff'); assert.ok(appl.nodes.find(n => n.stage === 'import')!.short);
 assert.match(appl.shortText, /零件只能从城外运来/); assert.equal(appl.layer, 'supplyAppl');
 // A city with wood but no gate: daily goods are fine, appliances still short.
 const wood = run('cut').rows;
 assert.equal(wood[1].short, null); assert.equal(wood[2].short, 'cutoff');
});
test('industry panel: too few shops, residents short of money, the freight cap and exports held back each name their link', () => {
 const k = FOOD_CHAIN, g = (o: Partial<Record<string, number | boolean>>) => ({ comp: 0, outside: true, want: 100, need: 100, raw: 0, proc: 0, retail: 100, local: 0, rawIn: 0, imported: 100, exported: 0, rawOut: 0, sold: 100, heldIn: 0, heldOut: 0, ship: 0, ...o }) as any;
 assert.equal(worstShort(shortfalls(k, [g({ retail: 40, sold: 40 })])), 'shops');
 assert.equal(worstShort(shortfalls(k, [g({ need: 60, sold: 60 })])), 'poor');
 assert.equal(worstShort(shortfalls(k, [g({ imported: 50, heldIn: 50, sold: 50 })])), 'freight');
 assert.equal(worstShort(shortfalls(k, [g({ imported: 50, sold: 50 })])), 'broke');
 assert.equal(worstShort(shortfalls(k, [g({ heldOut: 30 })])), 'out');
 // Networks are judged one by one: a surplus in one does not hide another's gap.
 assert.equal(worstShort(shortfalls(k, [g({ local: 300, imported: 0, exported: 200 }), g({ outside: false, imported: 0, raw: 0, proc: 50, local: 0, sold: 0 })])), 'raw');
 // A sliver of a big city's need is not a short link.
 const big = { want: 10000, need: 9990, raw: 0, proc: 0, retail: 10000, local: 0, rawIn: 0, imported: 9990, exported: 0, rawOut: 0, sold: 9990, heldIn: 0, heldOut: 0, fed: .999 };
 assert.equal(industryRows({ food: { stats: big }, daily: { stats: { ...big, want: 0, need: 0, sold: 0, imported: 0, retail: 0 } }, appl: { stats: { ...big, want: 0, need: 0, sold: 0, imported: 0, retail: 0 } } })[0].short, null);
 // The freight cap jumps to the traffic layer, where the trucks are.
 const freight = industryRows({ food: { bal: { groups: [g({ imported: 50, heldIn: 50, sold: 50 })] } as any, stats: { ...big, want: 100, need: 100, sold: 50, imported: 50, heldIn: 50, fed: .5 } }, daily: { stats: big }, appl: { stats: big } })[0];
 assert.equal(freight.short, 'freight'); assert.equal(freight.layer, 'traffic'); assert.match(freight.shortText, /货运站/);
});
test('industry panel: without an analysis (just loaded) it reads the saved day totals', () => {
 const { sim } = run('cut');
 const rows = industryRows(input(null, sim));
 assert.equal(rows[2].short, 'cutoff'); assert.equal(rows[0].nodes[3].value, sim.food.sold);
});
test('supply layers: one per commodity, -1 off its buildings, each building its share in that chain', () => {
 const { city, a } = run('self'), n = city.size;
 for (const [k, m] of [[FOOD_CHAIN, a.supply], [DAILY_CHAIN, a.supplyDaily], [APPL_CHAIN, a.supplyAppl]] as const) {
  const bal = a[k.id as 'food' | 'daily' | 'appl'];
  for (const b of city.buildings.values()) {
   const v = m[b.y*n+b.x], s = bal.share.get(b.id);
   if (s === undefined) assert.equal(v, -1, `${k.id} ${b.kind}`); else assert.ok(Math.abs(v-s) < 1e-6, `${k.id} ${b.kind} ${v} ${s}`);
  }
 }
 // Daily goods: low-density homes do not want them, high-rises do; appliances only high-rises and tech parks / shops.
 const hi = byKind(city, 'highrise')[0], lab = byKind(city, 'lab')[0], farm = byKind(city, 'farm')[0];
 assert.ok(a.supplyDaily[hi.y*n+hi.x] >= 0 && a.supplyAppl[hi.y*n+hi.x] >= 0 && a.supplyAppl[lab.y*n+lab.x] >= 0);
 assert.equal(a.supplyDaily[farm.y*n+farm.x], -1); assert.equal(a.supplyAppl[farm.y*n+farm.x], -1);
 assert.deepEqual(LAYERS.filter(([k]) => k.startsWith('supply')).map(([, l]) => l), ['食物供应', '日用品供应', '电器供应']);
 assert.deepEqual(Object.values(CHAIN_LAYER), ['supply', 'supplyDaily', 'supplyAppl']);
});
test('supply layers: the worker sends them as transferable buffers', () => {
 const posted: FromHost[] = [], transfers: ArrayBuffer[][] = []; let clock = 0;
 const { city, sim } = industryDistrict('self');
 const host = new SimHost((s, t) => { posted.push(s as unknown as FromHost); transfers.push(t); }, () => clock++);
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim }); host.tick(0);
 const snap = posted.at(-1) as unknown as Snapshot, a = snap.analysis!;
 assert.ok(a.supplyDaily instanceof Float32Array && a.supplyAppl instanceof Float32Array);
 assert.ok(analysisBuffers(a).includes(a.supplyDaily.buffer as ArrayBuffer) && analysisBuffers(a).includes(a.supplyAppl.buffer as ArrayBuffer));
 assert.ok(a.supplyDaily.some(v => v >= 0) && a.supplyAppl.some(v => v >= 0));
});
test('building cards: a home says what it wants and gets; a shop where its goods come from; a workshop its raw material and buyers', () => {
 const imp = run('imports'), self = run('self');
 const home = inspectBuilding(self.city, self.sim, self.a, byKind(self.city, 'highrise')[0]);
 assert.match(home.books[0][1], /^每天 ¥[\d.,]+（工资 ¥[\d.,]+）· 交税/);
 assert.match(home.food!.value, /^想买 \d+ 份\/天 · 买到 \d+%/); assert.match(home.goods[0].value, /^想买 \d+ 件\/天/);
 const row = (r: [string, string][], k: string) => r.find(([l]) => l === k)?.[1];
 const shopImp = inspectBuilding(imp.city, imp.sim, imp.a, byKind(imp.city, 'shop')[0]).books, shopSelf = inspectBuilding(self.city, self.sim, self.a, byKind(self.city, 'shop')[0]).books;
 assert.ok(row(shopImp, '今天营业额') && row(shopImp, '今天利润'));
 assert.match(row(shopImp, '货从哪里来')!, /食品 城外；家具杂货 城外/);
 assert.match(row(shopSelf, '货从哪里来')!, /食品 本地；家具杂货 本地；电器 本地/);
 const mill = inspectBuilding(self.city, self.sim, self.a, byKind(self.city, 'factory')[0]).books;
 assert.match(row(mill, '原料从哪里来')!, /作物 .*；木材 /); assert.match(row(mill, '货卖到哪里')!, /食品 本城商店/);
 const forest = inspectBuilding(self.city, self.sim, self.a, byKind(self.city, 'forest')[0]).books;
 assert.match(row(forest, '货卖到哪里')!, /^木材 本城工坊/);
 const lab = sourceRows(self.a, byKind(self.city, 'lab')[0].id);
 assert.equal(row(lab, '原料从哪里来'), '零件 城外');
 // A home has no source rows.
 assert.deepEqual(sourceRows(self.a, byKind(self.city, 'highrise')[0].id), []);
});

test('home purchase segments use final books rather than the pre-cap balance share', () => {
 const { city, sim, a } = run('self'), home = byKind(city, 'highrise')[0], hb = a.econ.homes.get(home.id)!;
 a.food.share.set(home.id, .9);
 hb.want[0] = 100; hb.find[0] = 80; hb.bought[0] = 50;
 const p = inspectBuilding(city, sim, a, home).food!.purchase!;
 assert.equal(p.short, .2); assert.equal(p.poor, .3); assert.equal(p.bought, .5);
 assert.equal(p.bought+p.short+p.poor, 1);
 hb.want[0] = 0;
 const fallback = inspectBuilding(city, sim, a, home).food!.purchase!;
 assert.equal(fallback.bought+fallback.short+fallback.poor, 1);
 assert.equal(fallback.bought, .9);
});
test('finance drawer: trade by commodity adds up to the day\'s trade, at each network\'s freight discount', () => {
 for (const plan of ['imports', 'self'] as const) {
  const { a, sim } = run(plan), t = tradeByChain(input(a, sim));
  assert.deepEqual(t.map(r => r.name), ['食物', '日用品', '电器']);
  const sum = (f: 'imports' | 'exports') => t.reduce((v, r) => v+r[f], 0);
  assert.ok(Math.abs(sum('imports')-a.trade.imports) < 1e-6 && Math.abs(sum('exports')-a.trade.exports) < 1e-6, plan);
  assert.ok(Math.abs(t[0].unitsIn-(sim.food.imported+sim.food.rawIn)) < 1e-6);
 }
 const { a, sim } = run('imports'), t = tradeByChain(input(a, sim));
 assert.ok(t[0].imports > 0 && t[1].imports > 0 && t[2].imports > 0, 'an importing city pays for all three');
});
test('finance drawer: airport premium belongs to daily appliance exports and agrees with the monthly books', () => {
 const city = new City(64), sim = newState(9);
 for (let x = 0; x < 64; x++) city.roads[20*64+x] = 1;
 city.place('lab', 30, 21); const airport = city.place('airport', 8, 21)!;
 sim.day = 29; const a = step(city, sim).analysis;
 const ordinary = tradeByChain(input(a, sim)), premium = a.trade.exports-tradeNets(a).exports;
 const rows = tradeByChain(input(a, sim), { appl: premium });
 assert.ok(Math.abs(premium-AIRPORT.cargo*AIRPORT.premium) < 1e-9);
 assert.ok(Math.abs(rows[2].exports-ordinary[2].exports-premium) < 1e-9);
 assert.ok(Math.abs(rows.reduce((sum, r) => sum+r.exports, 0)-a.trade.exports) < 1e-9);
 assert.equal(Math.round(rows.reduce((sum, r) => sum+r.exports, 0)), sim.ledger.exports);
 assert.deepEqual(rows.slice(0, 2), ordinary.slice(0, 2));
 assert.deepEqual(rows.map(r => [r.imports, r.unitsIn, r.unitsOut]), ordinary.map(r => [r.imports, r.unitsIn, r.unitsOut]));
 city.remove(airport.id); const absent = analyze(city, sim);
 assert.deepEqual(tradeByChain(input(absent, sim), { appl: absent.trade.exports-tradeNets(absent).exports }), tradeByChain(input(absent, sim)));
 const empty = analyze(new City(64), newState());
 assert.ok(tradeByChain(input(empty, newState()), { appl: empty.trade.exports-tradeNets(empty).exports }).every(r => r.imports === 0 && r.exports === 0));
});
test('wish: a home whose shops sell furniture from outside wishes for local furniture; workshops on its roads fulfil it', () => {
 const { city, sim } = industryDistrict('imports');
 for (let d = 0; d < 20; d++) step(city, sim);
 let a = analyze(city, sim);
 const draft = wishCandidates(city, sim, a).find(w => w.kind === 'wood');
 assert.ok(draft, 'offered');
 const t = describeWish(city, sim, { ...draft!, id: 1, day: 0, accepted: false });
 assert.equal(t.title, '想买本地做的家具'); assert.match(t.hint, /林业区/); assert.equal(t.reward, `¥${REWARD.wood.money!.toLocaleString('zh-CN')}`);
 sim.wishes = [{ ...draft!, id: 99, day: sim.day, accepted: false }]; acceptWish(sim, 99);
 assert.equal(wishStatus(city, sim, a, sim.wishes[0]), 'open');
 // Workshops on the same roads make the furniture in town.
 const n = city.size;
 for (const bx of [1, 2, 3]) for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
  const x = 6+9*bx+i*2+(i === 2 ? 1 : 0), y = 15+j*2+(j === 2 ? 1 : 0);
  for (let yy = y; yy < y+2; yy++) for (let xx = x; xx < x+2; xx++) city.zones[yy*n+xx] = 3;
  const b = city.place('factory', x, y, 0, 0, { w: 2, d: 2, floors: 1 }); if (b) b.occ = .8;
 }
 a = analyze(city, sim);
 assert.equal(wishStatus(city, sim, a, sim.wishes[0]), 'done');
 const money = sim.money, done = stepWishes(city, sim, a);
 assert.equal(done.length, 1); assert.equal(sim.money, money+(WISH.effects ? REWARD.wood.money! : 0));
 assert.equal(done[0].thanks, WISH_THANKS.wood);
 // A self-sufficient city never asks.
 const self = run('self', 20);
 assert.equal(wishCandidates(self.city, self.sim, self.a).some(w => w.kind === 'wood'), false);
});
test('save 21: the wood wish loads and an older save relabels', () => {
 assert.ok(SAVE_VERSION >= 21); // 22: challenge maps (#84), see tests/challenges.test.ts
 const { city, sim } = industryDistrict('imports');
 for (let d = 0; d < 25; d++) step(city, sim);
 const wood = wishCandidates(city, sim, analyze(city, sim)).find(w => w.kind === 'wood');
 assert.ok(wood);
 sim.wishes = [{ ...wood, id: sim.wishSeq++, day: sim.day, accepted: false }];
 const g = { city: city.serialize(), sim: structuredClone(sim), savedAt: 1 };
 const back = readSave(structuredClone(toStored(g)));
 assert.deepEqual(back.sim.wishes, sim.wishes);
 const old = structuredClone({ ...toStored(g), version: 20 }) as any; old.sim.wishes = [];
 assert.deepEqual(migrate(structuredClone(old), 21), { ...structuredClone(old), version: 21 });
 assert.doesNotThrow(() => readSave(structuredClone(old)));
});
test('presentation only: the panel, layers, and cards leave the day-by-day simulation as it was', () => {
 // Two demos, one read through the panel and cards every day: same money, population and rng.
 const run2 = (look: boolean) => {
  const c = createDemo(), s = newState(7);
  for (let d = 0; d < 60; d++) { step(c, s); if (look) { const a = analyze(c, s); industryRows(input(a, s)); tradeByChain(input(a, s)); for (const b of [...c.buildings.values()].slice(0, 40)) inspectBuilding(c, s, a, b); } }
  return { pop: s.pop, money: s.money, rng: s.rng };
 };
 assert.deepEqual(run2(true), run2(false));
 assert.equal(CHAINS.length, 3);
});
