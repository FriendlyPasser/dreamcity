// #103 step 4: freight. Map-edge lanes carry a capped amount of goods a day by road level; a freight depot (next to an
// avenue) and a dock (on the water's edge) raise the cap of their road network and take some freight off its prices; trucks
// from the day's trade are drawn between the ways out and the buildings and count on the roads the commute uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, specs, type Building, type Kind } from '../src/core';
import { analyze, newState, seedRawSupplies, step, census, type SimState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Facility } from '../src/edits';
import { SimHost, BuildingMirror, type FromHost, type Snapshot } from '../src/simhost';
import { readSave, decodeSaveFile, encodeSaveFile, toStored, migrate, SAVE_VERSION, SaveContentError } from '../src/savefile';
import { FREIGHT_SITES, FREIGHT_KINDS, LANE_CARGO, TRUCK, freightNets } from '../src/freight';
import { FREIGHT_SHARE, tradePrice } from '../src/goods';
import { FOOD_CHAIN } from '../src/food';
import { balanceChains } from '../src/chains';
import { MILESTONES, canUse } from '../src/progress';
import { serviceCostTag, inspectBuilding, formatBuildingCard, freightHint } from '../src/inspect';
import { roadAccess, roadComponents, computeTraffic } from '../src/traffic';
import { roadSpec } from '../src/roads';

// A 64×64 map with a street along y = 20 from edge to edge (two lanes out: x = 0 and x = 63). level: the street's road level.
function town(level = 1, milestone = 8, money = 1e6) {
 const c = new City(64), s = newState(1); s.milestone = milestone; s.money = money;
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = level;
 return { c, s };
}
const build = (c: City, s: SimState, kind: Facility, x: number, y = 20-specs[kind].d) => applyEdit(c, s, { t: 'service', kind, p: { x, y } });
// Tall homes and nearby shops that want far more than one lane of 小路 carries: imports to the cap.
function hungry(level = 2) {
 const t = town(level);
 for (let k = 0; k < 12; k++) t.c.place('highrise', 2+k*2, 21, 0, 0, { w: 2, d: 2, floors: 10 });
 for (let k = 0; k < 10; k++) t.c.place('shop', 8+k*2, 18, 0, 0, { w: 2, d: 2, floors: 3 });
 return t;
}
function farmingTown(level: number, plots: number) {
 const t = town(level);
 for (let k = 0; k < plots; k++) {
  const x = 2+k*2;
  t.c.place('highrise', x, 18, 0, 0, { w: 2, d: 2, floors: 2 });
  t.c.place('farm', x, 21);
 }
 return t;
}
const cargo = (a: ReturnType<typeof analyze>) => a.freight.stats;

test('each map-edge lane carries LANE_CARGO a day by road level, an avenue the most; the cap is per road network', () => {
 assert.ok(LANE_CARGO[2] < LANE_CARGO[1] && LANE_CARGO[1] < LANE_CARGO[3]);
 for (const level of [1, 2, 3] as const) {
  const { c } = town(level), nets = freightNets(c, roadComponents(c));
  assert.deepEqual([...nets.values()].map(n => [n.lanes, n.cap, n.ship]), [[2, 2*LANE_CARGO[level], 0]], `level ${level}`);
 }
 // A second street, cut off from the first and from the edge, has no way out: no freight at all.
 const { c } = town(); for (let x = 10; x < 20; x++) c.roads[40*64+x] = 1;
 assert.equal(freightNets(c, roadComponents(c)).size, 1);
});

test('imports above the cap stay outside: shops run short and say why; an avenue out lets them in', () => {
 const lane = hungry(2), a = analyze(lane.c, lane.s), st = cargo(a), cap = 2*LANE_CARGO[2];
 assert.equal(st.cap, cap);
 assert.ok(Math.abs(st.cargoIn-cap) < 1e-6, `${st.cargoIn} in, the cap is ${cap}`);
 assert.ok(st.heldIn > 1000, `${st.heldIn} held`);
 assert.ok(a.food.stats.fed < .9, `fed ${a.food.stats.fed}`);
 const shop = [...lane.c.buildings.values()].find(b => b.kind === 'shop')!;
 const frontage = 20*64+shop.x;
 assert.ok(a.freight.trips.some(t => t.from === 20*64 && t.to === frontage));
 assert.ok(inspectBuilding(lane.c, lane.s, a, shop).why.includes('noStock'));
 assert.doesNotMatch(formatBuildingCard(inspectBuilding(lane.c, lane.s, a, shop)), /出入口的货运满了，进城的货排不上/);
 const wide = hungry(3), w = analyze(wide.c, wide.s);
 assert.equal(cargo(w).heldIn, 0); assert.ok(w.food.stats.fed > .99);
 assert.ok(cargo(w).cargoIn > st.cargoIn);
});

test('exports above the cap go unsold', () => {
 const { c, s } = farmingTown(2, 28);
 const a = analyze(c, s), st = cargo(a), raw = a.food.stats.raw, cap = 2*LANE_CARGO[2];
 assert.ok(raw > cap, `${raw} grown`);
 assert.ok(Math.abs(st.cargoOut-cap) < 1e-6 && Math.abs(st.heldOut-(raw-cap)) < 1e-6, JSON.stringify(st));
});

test('finished goods leave the workshop on its own trucks for the gate and local shops', () => {
 const { c, s } = town(3);
 c.place('highrise', 5, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 c.place('highrise', 8, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 c.place('farm', 6, 21, 0, 0, { w: 3, d: 3, floors: 1 });
 const factory = c.place('factory', 12, 21, 0, 0, { w: 2, d: 2, floors: 2 })!;
 const shop = c.place('shop', 18, 21, 0, 0, { w: 1, d: 1, floors: 1 })!;
 seedRawSupplies(c,s);
 const access = roadAccess(c,3), from = access[factory.y*64+factory.x], to = access[shop.y*64+shop.x], ends = new Set<string>();
 for (let day = 0; day < 10; day++) {
  const a = step(c,s);
  assert.ok(!a.analysis.freight.trips.some(t=>t.from===from), 'no truck of the day\'s balance leaves the workshop');
  for (const t of s.rawFreight.trucks) if (t.factory===factory.id && (t.leg==='deliver' || t.leg==='export')) { assert.equal(t.path[0], from); ends.add(`${t.leg} ${t.path.at(-1)}`); }
 }
 assert.ok(ends.has(`export ${20*64}`), 'a full load for the gate');
 assert.ok(ends.has(`deliver ${to}`), 'the shop\'s goods');
});

test('out-of-range households do not use up the inbound freight cap for nearby shoppers', () => {
 const { c } = town();
 const near = c.place('cottage', 4, 21, 0, 0, { w: 1, d: 1, floors: 2 })!;
 const far = c.place('cottage', 60, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const shop = c.place('shop', 5, 21, 0, 0, { w: 1, d: 1, floors: 1 })!;
 shop.occ = .4;
 c.place('shop', 30, 21, 0, 0, { w: 1, d: 1, floors: 1 });
 const comp = roadComponents(c), access = roadAccess(c, 3);
 const cap = 6, nets = new Map([[comp[20*64], { cap, ship: 0 }]]);
 const { food } = balanceChains(c, comp, access, () => true, true, undefined, nets);
 assert.ok(food.role.get(far.id)!.need > 0);
 assert.equal(food.share.get(far.id), 0);
 assert.equal(food.share.get(near.id), 1);
 assert.equal(food.stats.imported, food.role.get(near.id)!.need);
 assert.equal(food.stats.heldIn, 0);
});

test('a 货运站 needs an avenue along one side; it raises the cap and takes freight off the prices', () => {
 const street = town(1);
 const no = build(street.c, street.s, 'depot', 4);
 assert.equal(no.ok, false); assert.equal(no.msg, '货运站要挨着大道：货车大，要走四车道。先把门前的路改成大道。');
 assert.deepEqual(serviceCostTag(street.c, street.s, 'depot', { x: 4, y: 17 }), { text: '货运站 · 要挨着大道', bad: true });
 const plain = hungry(3), withDepot = hungry(3);
 assert.deepEqual(serviceCostTag(withDepot.c, withDepot.s, 'depot', { x: 40, y: 17 }), { text: '货运站 · ¥6,000 · 月 ¥200', bad: false });
 const r = build(withDepot.c, withDepot.s, 'depot', 40);
 assert.equal(r.ok, true); assert.match(r.msg!, /^货运站建好了。.*每天多走 4,000 件货/);
 const a0 = analyze(plain.c, plain.s), a1 = analyze(withDepot.c, withDepot.s);
 assert.equal(cargo(a1).cap, cargo(a0).cap+FREIGHT_SITES.depot.cap);
 assert.equal(a1.food.groups.find(g => g.outside)!.ship, FREIGHT_SITES.depot.ship);
 // Imports cost less and exports earn more by FREIGHT_SHARE × ship.
 const p = tradePrice(FOOD_CHAIN, { ship: .3 }), d = .3*FREIGHT_SHARE;
 assert.ok(Math.abs(p.goodIn-FOOD_CHAIN.price.goodIn*(1-d)) < 1e-12 && Math.abs(p.goodOut-FOOD_CHAIN.price.goodOut*(1+d)) < 1e-12);
 // The same shops pay less for the same imported stock, and the day's import bill is lower.
 const shop = [...plain.c.buildings.values()].find(b => b.kind === 'shop')!.id;
 assert.ok(a1.econ.firms.get(shop)!.stock < a0.econ.firms.get(shop)!.stock-1e-6);
 assert.ok(a1.trade.imports < a0.trade.imports);
 // Its card: what it adds, and today's freight against the cap.
 const html = formatBuildingCard(inspectBuilding(withDepot.c, withDepot.s, a1, withDepot.c.at(41, 18)!));
 assert.match(html, /货运站<small>货运 · 3×3<\/small>/); assert.ok(html.includes(FREIGHT_SITES.depot.line));
 assert.match(html, /今天进城 \/ 上限<\/span><b>[\d,]+ \/ 12,000 件/);
 assert.match(freightHint('depot'), /要挨着大道（出城每条车道每天：小路 800 · 街道 2,000 · 大道 4,000 件）/);
});

test("a 码头 only stands on the water's edge, on a map that has water; it is a way out of its own and the cheapest freight", () => {
 const dry = town(1);
 assert.equal(build(dry.c, dry.s, 'dock', 4).msg, '这张地图没有河，也没有海，建不了码头。');
 assert.deepEqual(serviceCostTag(dry.c, dry.s, 'dock', { x: 4, y: 17 }), { text: '码头 · 这张地图没有水面', bad: true });
 const { c, s } = town(1);
 for (let y = 0; y <= 16; y++) for (let x = 30; x < 46; x++) c.terrain[y*64+x] = 1;
 const far = build(c, s, 'dock', 4);
 assert.equal(far.ok, false); assert.equal(far.msg, '码头要挨着水边，船才靠得了岸。往河边或海边挪一挪。');
 assert.deepEqual(serviceCostTag(c, s, 'dock', { x: 4, y: 17 }), { text: '码头 · 要挨着水边', bad: true });
 assert.match(build(c, s, 'dock', 32, 14).msg!, /水面不能建造/);
 const ok = build(c, s, 'dock', 32);
 assert.equal(ok.ok, true, ok.msg); assert.match(ok.msg!, /^码头建好了。/);
 const nets = [...freightNets(c, roadComponents(c)).values()];
 assert.deepEqual(nets.map(n => [n.cap, n.ship, n.docks]), [[2*LANE_CARGO[1]+FREIGHT_SITES.dock.cap, FREIGHT_SITES.dock.ship, 1]]);
 assert.ok(FREIGHT_SITES.dock.ship > FREIGHT_SITES.depot.ship);
 // Cut the street from both edges: the dock alone still trades (ships), with only its own cap.
 c.roads[20*64] = 0; c.roads[20*64+63] = 0;
 for (let k = 0; k < 6; k++) c.place('shop', 2+k*2, 21, 0, 0, { w: 2, d: 2, floors: 2 });
 for (let k = 0; k < 6; k++) c.place('home', 16+k*2, 21, 0, 0, { w: 2, d: 2, floors: 3 });
 const a = analyze(c, s);
 assert.equal(cargo(a).cap, FREIGHT_SITES.dock.cap); assert.ok(a.food.stats.imported > 0 && a.food.groups.every(g => g.outside));
 assert.ok(a.entry.every(v => v < 0), 'newcomers still need a road out of town');
});

test('freight docks need truck frontage and depots use the avenue beside their footprint', () => {
 const dock = town(4), x = 32;
 for (let y = 0; y <= 16; y++) for (let i = x; i < x+specs.dock.w; i++) dock.c.terrain[y*64+i] = 1;
 const money = dock.s.money;
 assert.equal(build(dock.c, dock.s, 'dock', x).ok, false);
 assert.equal(dock.s.money, money);
 dock.c.roads[20*64+x] = 1;
 assert.equal(build(dock.c, dock.s, 'dock', x).ok, true);
 dock.c.place('home', x, 21, 0, 0, { w: 2, d: 2, floors: 4 });
 assert.equal(analyze(dock.c, dock.s).freight.stats.cap, FREIGHT_SITES.dock.cap);

 const depot = town(3);
 depot.c.roads.fill(4, 16*64+4, 16*64+7);
 depot.c.roads.fill(1, 17*64, 17*64+4);
 assert.equal(build(depot.c, depot.s, 'depot', 4).ok, true);
 depot.c.place('home', 8, 21, 0, 0, { w: 2, d: 2, floors: 4 });
 const a = analyze(depot.c, depot.s), b = depot.c.at(4, 17)!;
 assert.equal(a.freight.nets.get(a.freight.sites.get(b.id)!)?.cap, 2*LANE_CARGO[3]+FREIGHT_SITES.depot.cap);
});

test('an isolated frontage does not pull a working dock or depot off its truck network', () => {
 for (const kind of ['dock', 'depot'] as const) {
  const level = kind === 'dock' ? 1 : 3, { c, s } = town(level), x = 32;
  if (kind === 'dock') {
   c.roads[20*64] = c.roads[20*64+63] = 0;
   for (let y = 0; y <= 17; y++) c.terrain[y*64+x-1] = 1;
  }
  assert.ok(build(c, s, kind, x).ok);
  const b = c.at(x, 17)!;
  c.place('home', 10, 21);
  c.place('shop', 13, 21);
  c.place('home', 23, 21, 0, 0, { w: 2, d: 2, floors: 4 });
  const before = analyze(c, s);
  assert.ok(before.food.stats.imported > 0);
  assert.ok(before.freight.stats.trucks > 0);
  const isolated = 16*64+x, connected = 20*64+x;
  c.roads[isolated] = level;
  const comp = roadComponents(c), after = analyze(c, s), site = after.freight.sites.get(b.id)!;
  assert.notEqual(comp[isolated], comp[connected]);
  assert.equal(site, comp[connected]);
  assert.equal(after.freight.nets.get(site)?.cap, before.freight.stats.cap);
  assert.equal(after.food.stats.imported, before.food.stats.imported);
  assert.deepEqual(after.freight.trips, before.freight.trips);
 }
});

test('a dock keeps trading for its network when the other frontage gains a gate', () => {
 const { c, s } = town(3), x = 32;
 c.roads[20*64] = 0;
 c.roads.fill(0, 20*64+51, 21*64);
 c.roads.fill(3, 16*64+x, 16*64+63);
 for (let y = 0; y <= 17; y++) c.terrain[y*64+x-1] = 1;
 assert.ok(build(c, s, 'dock', x).ok);
 assert.ok(build(c, s, 'depot', 42).ok);
 const dock = c.at(x, 17)!, depot = c.at(42, 17)!;
 c.place('home', 10, 21);
 c.place('shop', 13, 21);
 c.place('home', 23, 21, 0, 0, { w: 2, d: 2, floors: 4 });
 const before = analyze(c, s);
 assert.ok(before.food.stats.imported > 0);
 assert.equal(before.freight.stats.cap, FREIGHT_SITES.dock.cap+FREIGHT_SITES.depot.cap);
 c.roads[16*64+63] = 3;
 const comp = roadComponents(c), after = analyze(c, s), ungated = comp[20*64+x], gated = comp[16*64+x];
 assert.equal(after.freight.sites.get(dock.id), ungated);
 assert.equal(after.freight.sites.get(depot.id), ungated);
 assert.equal(after.freight.nets.get(ungated)?.cap, before.freight.stats.cap);
 assert.equal(after.freight.nets.get(gated)?.cap, LANE_CARGO[3]);
 assert.equal(after.food.stats.imported, before.food.stats.imported);
});

test('a depot prefers a smaller avenue network that trades through a gate or a dock', () => {
 for (const via of ['gate', 'dock'] as const) {
  const { c, s } = town(3), x = 32;
  c.roads.fill(0, 20*64+39, 21*64);
  if (via === 'dock') {
   c.roads.fill(0, 20*64, 20*64+3);
   for (let y = 24; y < 64; y++) c.terrain[y*64+8] = 1;
   assert.ok(build(c, s, 'dock', 8, 21).ok);
  }
  assert.ok(build(c, s, 'depot', x).ok);
  c.place('home', 20, 21, 0, 0, { w: 2, d: 2, floors: 4 });
  const depot = c.at(x, 17)!;
  const cap = FREIGHT_SITES.depot.cap+(via === 'gate' ? LANE_CARGO[3] : FREIGHT_SITES.dock.cap);
  assert.equal(analyze(c, s).freight.stats.cap, cap);
  c.roads.fill(3, 16*64+1, 16*64+63);
  const after = analyze(c, s).freight, comp = roadComponents(c), connected = comp[20*64+x];
  assert.notEqual(comp[16*64+x], connected);
  assert.equal(after.sites.get(depot.id), connected, via);
  assert.equal(after.nets.get(connected)?.cap, cap, via);
 }
});

test('the depot unlocks at 城区 and the dock at 河港; free build has both; upkeep reaches the ledger', () => {
 const at = (k: Kind) => MILESTONES.find(m => (m.unlocks as string[]).includes(k))!.name;
 assert.deepEqual(FREIGHT_KINDS.map(at), ['城区', '河港']);
 const { c, s } = town(3, 3); s.milestone = 3;
 assert.match(build(c, s, 'depot', 4).msg!, /货运站在居民达到 1000 人时解锁/);
 assert.ok(canUse({ milestone: 0, free: 1 }, 'dock') && canUse({ milestone: 4 }, 'depot') && !canUse({ milestone: 5 }, 'dock'));
 const t = town(3); build(t.c, t.s, 'depot', 4);
 assert.equal(census(t.c).serviceUpkeep, FREIGHT_SITES.depot.upkeep);
 for (let d = 0; d < 30; d++) step(t.c, t.s);
 assert.equal(t.s.ledger.services, FREIGHT_SITES.depot.upkeep);
 const f = town(3, 0); f.s.free = 1; const r = build(f.c, f.s, 'depot', 4); assert.equal(r.ok, true); assert.equal(f.s.money, 1_000_000_000);
});

test('trucks run between the ways out and industry, and the more freight, the busier the roads by it', () => {
 const few = farmingTown(3, 4), many = farmingTown(3, 16), af = analyze(few.c, few.s), am = analyze(many.c, many.s), exit = 20*64+63;
 // Trucks carry the crops to the nearer edge; the busiest trip runs from a farm to a gate.
 const top = am.freight.trips[0]; assert.ok(top.to === 20*64 || top.to === exit, `${top.to}`);
 assert.ok(am.freight.stats.trucks > af.freight.stats.trucks*3);
 assert.ok(am.freight.flow[20*64] > af.freight.flow[20*64]*3, 'more trucks at the gate');
 assert.ok(Math.abs(am.freight.stats.trucks-(am.freight.stats.cargoOut)/TRUCK.load) < 1e-6);
 // The trucks are in the traffic flow and its congested cost.
 for (const a of [af, am]) assert.ok(a.traffic.flow[20*64] >= a.freight.flow[20*64]-1e-3);
 assert.ok(am.traffic.cost[20*64] > af.traffic.cost[20*64]);
 // Commuters route on that cost: base traffic slows a corridor down.
 const c = town(1).c; for (let x = 4; x < 20; x += 2) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 3 }); for (let x = 40; x < 56; x += 2) c.place('factory', x, 21);
 const access = roadAccess(c, 3), base = new Float32Array(64*64); for (let x = 0; x < 64; x++) base[20*64+x] = roadSpec(1).capacity;
 const free = computeTraffic(c, access), busy = computeTraffic(c, access, undefined, 3, undefined, undefined, undefined, base);
 assert.ok(busy.avgCommute > free.avgCommute+2, `${busy.avgCommute} vs ${free.avgCommute}`);
});

test('freight: the same seed gives the same days; undo takes a depot back and refunds it', () => {
 const run = () => { const t = hungry(3); build(t.c, t.s, 'depot', 40); for (let d = 0; d < 40; d++) step(t.c, t.s); return [t.s.pop, t.s.money, t.s.rng, t.s.freight]; };
 assert.deepEqual(run(), run());
 const { c, s } = town(3); const e = { t: 'service', kind: 'depot', p: { x: 4, y: 17 } } as const, pre = beginUndo(c, s, e)!;
 applyEdit(c, s, e); const rec = finishUndo(c, s, pre); assert.equal(rec.spent, FREIGHT_SITES.depot.cost);
 applyEdit(c, s, { t: 'undo', rec }); assert.equal(c.at(5, 18), undefined); assert.equal(s.money, 1e6);
});

test('depots and docks survive the worker snapshot, save, export / import; save 19 → 20 holds nothing at the gate', () => {
 const posted: FromHost[] = [], h = new SimHost(x => posted.push(x), () => 0, m => posted.push(m));
 const { c, s } = hungry(3); for (let y = 0; y <= 16; y++) for (let x = 40; x < 56; x++) c.terrain[y*64+x] = 1;
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.handle({ type: 'edit', seq: 2, edit: { t: 'service', kind: 'depot', p: { x: 4, y: 17 } } });
 h.handle({ type: 'edit', seq: 3, edit: { t: 'service', kind: 'dock', p: { x: 44, y: 17 } } });
 h.advance(); h.advance();
 const mirror = new BuildingMirror(), snaps = posted.filter((m): m is Snapshot => m.type === 'state');
 for (const x of snaps) mirror.apply(x.buildings);
 const sites = (l: Building[]) => l.filter(b => b.kind === 'depot' || b.kind === 'dock').map(b => `${b.kind}@${b.x},${b.y}`).sort();
 assert.deepEqual(sites(mirror.list(snaps.at(-1)!.buildings)), ['depot@4,17', 'dock@44,17']);
 for (const m of posted) assert.doesNotThrow(() => structuredClone(m));
 assert.ok(snaps.at(-1)!.analysis!.freight.stats.trucks > 0 && h.sim.freight.cap === 2*LANE_CARGO[3]+FREIGHT_SITES.depot.cap+FREIGHT_SITES.dock.cap);
 const g = { city: h.city.serialize(), sim: structuredClone(h.sim), savedAt: 1 };
 const back = readSave(structuredClone(toStored(g)));
 assert.deepEqual(sites(back.city.buildings), sites([...h.city.buildings.values()])); assert.deepEqual(back.sim.freight, h.sim.freight);
 assert.deepEqual(sites(decodeSaveFile(encodeSaveFile(g)).city.buildings), sites([...h.city.buildings.values()]));
 assert.ok(SAVE_VERSION >= 20); // 21: #103 step 5 (industry letters), see tests/industry.test.ts
 // A version-19 city: nothing was ever held at a gate; the freight totals start at zero.
 const d = createDemo(), ds = newState(3); for (let i = 0; i < 3; i++) step(d, ds);
 const old = structuredClone({ ...toStored({ city: d.serialize(), sim: ds, savedAt: 2 }), version: 19 }) as any;
 delete old.sim.freight; for (const k of ['food', 'daily', 'appl']) { delete old.sim[k].heldIn; delete old.sim[k].heldOut; }
 const up = migrate(structuredClone(old), 20) as any;
 assert.equal(up.version, 20); assert.deepEqual(up.sim.freight, { cap: 0, cargoIn: 0, cargoOut: 0, heldIn: 0, heldOut: 0, trucks: 0 });
 assert.deepEqual([up.sim.food.heldIn, up.sim.daily.heldOut, up.sim.appl.heldIn], [0, 0, 0]);
 const loaded = readSave(old); assert.equal(loaded.sim.freight.trucks, 0);
 const bad = structuredClone(toStored(g)) as any; bad.city.buildings.find((b: Building) => b.kind === 'dock').w = 2;
 assert.throws(() => readSave(bad), (e: unknown) => e instanceof SaveContentError && /货运设施占地无效/.test(e.message));
 const neg = structuredClone(toStored(g)) as any; neg.sim.freight.cargoIn = -1;
 assert.throws(() => readSave(neg), (e: unknown) => e instanceof SaveContentError && /freight\.cargoIn/.test(e.message));
});
