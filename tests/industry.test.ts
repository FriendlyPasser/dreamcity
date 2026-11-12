// #103 step 5: let the player understand the industry loop. The industry panel (one row per commodity, the short link marked
// and pointing at a layer), a supply layer per commodity, where a business's goods come from on its card, trade by commodity in
// the finance drawer, and the industry letters and wish, which come in play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, ZONE_OF, createDemo, type Kind } from '../src/core';
import { analyze, newState, step, type Analysis, type SimState } from '../src/sim';
import { industryDistrict } from '../src/balance';
import { industryRows, shortfalls, worstShort, tradeByChain, CHAIN_LAYER, STAGES } from '../src/industry';
import { CHAINS, DAILY_CHAIN, APPL_CHAIN } from '../src/chains';
import { FOOD_CHAIN } from '../src/food';
import { inspectBuilding, sourceRows } from '../src/inspect';
import { LETTER_COPY, primeMailbox, worldMailKeys } from '../src/letters';
import { wishCandidates, wishStatus, describeWish, acceptWish, stepWishes, WISH_THANKS, REWARD, WISH } from '../src/wishes';
import { readSave, toStored, migrate, SAVE_VERSION, SaveContentError } from '../src/savefile';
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

test('industry panel: one row per commodity, five links from imports to exports, nothing marked in a city that has it all', () => {
 const { rows, sim } = run('self');
 assert.deepEqual(rows.map(r => r.name), ['食物', '日用品', '电器']);
 for (const r of rows) {
  assert.deepEqual(r.nodes.map(n => n.stage), STAGES);
  assert.equal(r.short, null, `${r.name}: ${r.note}`); assert.ok(r.nodes.every(n => !n.short));
  assert.match(r.note, /够用。居民买到 \d+%/);
 }
 // The numbers are the day's totals: raw grown, goods made over capacity, sold over wanted.
 const food = rows[0];
 assert.equal(food.nodes[1].value, `${Math.round(sim.food.raw).toLocaleString('zh-CN')} 份`);
 assert.equal(food.nodes[3].value, `${Math.round(sim.food.sold).toLocaleString('zh-CN')} / ${Math.round(sim.food.want).toLocaleString('zh-CN')} 份`);
 // Appliances have no raw site: parts only come from outside.
 assert.equal(rows[2].nodes[1].value, '只能从城外运来');
 assert.deepEqual(rows.map(r => r.layer), ['supply', 'supplyDaily', 'supplyAppl']);
});
test('industry panel: the short link is marked and points at its layer (no gate: parts; no forestry: wood)', () => {
 const cut = run('cutNoWood').rows;
 const daily = cut[1], appl = cut[2];
 assert.equal(daily.short, 'raw'); assert.ok(daily.nodes.find(n => n.stage === 'raw')!.short);
 assert.match(daily.note, /木材不够：划一片林业区/); assert.equal(daily.layer, 'supplyDaily');
 assert.equal(appl.short, 'cutoff'); assert.ok(appl.nodes.find(n => n.stage === 'import')!.short);
 assert.match(appl.note, /零件只能从城外运来/); assert.equal(appl.layer, 'supplyAppl');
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
 assert.equal(freight.short, 'freight'); assert.equal(freight.layer, 'traffic'); assert.match(freight.note, /货运站/);
});
test('industry panel: without an analysis (just loaded) it reads the saved day totals', () => {
 const { sim } = run('cut');
 const rows = industryRows(input(null, sim));
 assert.equal(rows[2].short, 'cutoff'); assert.equal(rows[0].nodes[3].value, `${Math.round(sim.food.sold).toLocaleString('zh-CN')} / ${Math.round(sim.food.want).toLocaleString('zh-CN')} 份`);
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
test('letters: shops selling daily goods from outside, and a workshop hiring within a walk, write in play', () => {
 const { city, sim } = industryDistrict('imports'); primeMailbox(city, sim);
 for (let d = 0; d < 130; d++) step(city, sim);
 const imp = sim.letters.filter(l => l.trigger === 'imports');
 assert.equal(imp.length, 2, 'once, then again after the cooldown');
 assert.ok(imp[1].day-imp[0].day >= 120);
 for (const l of imp) { assert.ok(LETTER_COPY.imports.includes(l.body)); assert.ok(housesPeople(city, l.building)); }
 assert.ok(LETTER_COPY.imports.includes('家具店的木头，今天是从城外运来的。价钱贵了一点。'));
 // A self-sufficient city does not write it.
 const self = industryDistrict('self'); primeMailbox(self.city, self.sim);
 for (let d = 0; d < 130; d++) step(self.city, self.sim);
 assert.equal(self.sim.letters.filter(l => l.trigger === 'imports').length, 0);
 // Hiring: three towers whose workers have no job, and a workshop opening next door.
 const N = 64, c = new City(N); for (let x = 0; x <= 60; x++) c.roads[20*N+x] = 1;
 const put = (k: Kind, x: number, y: number, floors = 1, occ = 1) => { const b = c.place(k, x, y, 0, 0, { w: 2, d: 2, floors })!; b.occ = occ; return b; };
 [4, 6, 8].forEach(x => put('highrise', x, 18, 3)); [4, 6].forEach(x => put('shop', x, 21));
 const s = newState(1); primeMailbox(c, s);
 const mill = put('factory', 10, 21, 1, .3);
 step(c, s); step(c, s);
 const hire = s.letters.filter(l => l.trigger === 'hiring');
 assert.equal(hire.length, 1); assert.ok(LETTER_COPY.hiring.includes(hire[0].body)); assert.ok(LETTER_COPY.hiring.includes('工坊在招人。走路就能到，想去试试。'));
 assert.ok(s.mailSeen.includes(`hiring:${mill.id}`), 'once per workplace');
 for (let d = 0; d < 40; d++) step(c, s);
 assert.equal(s.letters.filter(l => l.trigger === 'hiring').length, 1);
 // Workshops already there when a city is opened do not write (the mailbox is primed with them).
 assert.ok(worldMailKeys(c, s).includes(`hiring:${mill.id}`));
});
function housesPeople(c: City, id: number) { const b = c.buildings.get(id); return !!b && [1, 4, 5, 6].includes(ZONE_OF[b.kind]); }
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
 assert.ok(sim.letters.some(l => l.trigger === 'wish' && l.body === WISH_THANKS.wood));
 // A self-sufficient city never asks.
 const self = run('self', 20);
 assert.equal(wishCandidates(self.city, self.sim, self.a).some(w => w.kind === 'wood'), false);
});
test('save 21: industry letters and the wood wish load; an older save relabels; an unknown trigger is still refused', () => {
 assert.ok(SAVE_VERSION >= 21); // 22: challenge maps (#84), see tests/challenges.test.ts
 const { city, sim } = industryDistrict('imports'); primeMailbox(city, sim);
 for (let d = 0; d < 25; d++) step(city, sim);
 // The wish stream offered it in play (the open wishes after 25 days of the importing district).
 assert.ok(sim.wishes.some(w => w.kind === 'wood'), JSON.stringify(sim.wishes));
 assert.ok(sim.letters.some(l => l.trigger === 'imports'));
 const g = { city: city.serialize(), sim: structuredClone(sim), savedAt: 1 };
 const back = readSave(structuredClone(toStored(g)));
 assert.deepEqual(back.sim.letters, sim.letters); assert.deepEqual(back.sim.wishes, sim.wishes);
 const old = structuredClone({ ...toStored(g), version: 20 }) as any; old.sim.letters = old.sim.letters.filter((l: any) => l.trigger !== 'imports'); old.sim.wishes = [];
 assert.deepEqual(migrate(structuredClone(old), 21), { ...structuredClone(old), version: 21 });
 assert.doesNotThrow(() => readSave(structuredClone(old)));
 const bad = structuredClone(toStored(g)) as any; bad.sim.letters[0].trigger = 'rumour';
 assert.throws(() => readSave(bad), (e: unknown) => e instanceof SaveContentError);
});
test('presentation only: the panel, layers, cards and letters leave the day-by-day simulation as it was', () => {
 // Two demos, one read through the panel and cards every day: same money, population and rng.
 const run2 = (look: boolean) => {
  const c = createDemo(), s = newState(7);
  for (let d = 0; d < 60; d++) { step(c, s); if (look) { const a = analyze(c, s); industryRows(input(a, s)); tradeByChain(input(a, s)); for (const b of [...c.buildings.values()].slice(0, 40)) inspectBuilding(c, s, a, b); } }
  return { pop: s.pop, money: s.money, rng: s.rng, letters: s.letters.length };
 };
 assert.deepEqual(run2(true), run2(false));
 assert.equal(CHAINS.length, 3);
});
