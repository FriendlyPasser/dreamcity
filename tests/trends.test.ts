// #28: monthly history, growth blockers, empty-lot reasons and locating, all checked against the simulation's own behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, iso, type Building } from '../src/core';
import { analyze, newState, step, upgradeState, lotBlock, HISTORY_MONTHS, type SimState } from '../src/sim';
import { readSave, encodeSaveFile, decodeSaveFile, toStored, SAVE_VERSION, SAVE_FORMAT, SaveContentError } from '../src/savefile';
import { trendRows, historyNote, formatTrends, sparkPoints } from '../src/trends';
import { growthBlockers, inspectLot, lotFood, cycle, centerOn, clusters } from '../src/blockers';

const N = 64;
const put = (c: City, ...a: Parameters<City['place']>): Building => { const b = c.place(...a); assert.ok(b, `placed ${a[0]}`); return b; };
const days = (c: City, s: SimState, n: number) => { for (let i = 0; i < n; i++) step(c, s); };
const zone = (c: City, z: number, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.zones[y*N+x] = z; };
const road = (c: City, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y*N+x] = 1; };
// A street with a plant, homes on one side and shops / industry on the other: grows on its own. The street runs to the map
// edge so newcomers can move in (#53).
function town() {
 const c = new City(N); road(c, 0, 30, 60, 30); put(c, 'utility', 2, 31, 0, 0);
 zone(c, 1, 8, 27, 40, 29); zone(c, 2, 8, 31, 24, 33); zone(c, 3, 26, 31, 40, 33);
 return { c, s: newState(3) };
}

test('one history point per month end, matching the month\'s figures, and never more than 36 (#112)', () => {
 const { c, s } = town();
 days(c, s, 29); assert.equal(s.history.length, 0);
 days(c, s, 1); assert.equal(s.history.length, 1);
 const p = s.history[0];
 assert.equal(p.day, 30); assert.equal(p.pop, s.pop); assert.equal(p.jobs, s.jobs); assert.equal(p.money, s.money);
 assert.equal(p.income, s.lastIncome); assert.equal(p.upkeep, s.lastUpkeep); assert.equal(p.employed, s.employed); assert.equal(p.jobless, s.jobless);
 days(c, s, 30*(HISTORY_MONTHS+1));
 assert.equal(s.history.length, HISTORY_MONTHS);
 assert.equal(s.history[HISTORY_MONTHS-1].day, 30*(HISTORY_MONTHS+2)); assert.equal(s.history[0].day, 30*3, 'oldest months drop off');
 const rows = trendRows(s.history), pop = rows.find(r => r.key === 'pop')!;
 assert.deepEqual(pop.lines[0].values, s.history.map(h => h.pop));
 assert.equal(pop.latest, s.history[HISTORY_MONTHS-1].pop.toLocaleString('zh-CN'));
 const y1 = formatTrends(s, 12), y3 = formatTrends(s, 36);
 assert.match(y1, /共 12 个月/); assert.match(y3, new RegExp(`共 ${HISTORY_MONTHS} 个月`));
});

test('raising the residential tax shows up in the income trend the next month', () => {
 const { c, s } = town(); days(c, s, 30*4);
 const c2 = City.from(c.serialize()), s2 = structuredClone(s);
 s2.taxes.r = 15;
 days(c, s, 30); days(c2, s2, 30);
 const a = s.history[s.history.length-1], b = s2.history[s2.history.length-1];
 assert.ok(b.income > a.income, `income ${a.income} → ${b.income} at 15%`);
 const net = (h: SimState['history']) => trendRows(h).find(r => r.key === 'net')!;
 assert.equal(net(s2.history).lines[0].values.at(-1), b.income);
});

test('connecting cut-off homes to jobs: stranded workers fall in the next month\'s point and the blocker clears', () => {
 const c = new City(N);
 road(c, 0, 20, 30, 20); put(c, 'utility', 2, 21, 0, 0); zone(c, 1, 6, 17, 28, 19); // reaches the map edge (#53)
 road(c, 40, 20, 60, 20); put(c, 'utility', 40, 21, 0, 0); zone(c, 3, 42, 21, 58, 23); // industry on a separate street
 const s = newState(5); days(c, s, 30*3);
 const before = s.history.at(-1)!;
 assert.ok(before.stranded > 0 && before.stranded === before.jobless, `stranded ${before.stranded}`);
 const blocked = growthBlockers(c, s, analyze(c, s));
 const st = blocked.find(b => b.key === 'stranded'); assert.ok(st && st.spots.length && st.spots.every(p => p.id != null && c.buildings.get(p.id)!.y < 20));
 road(c, 31, 20, 39, 20);
 days(c, s, 30);
 const after = s.history.at(-1)!;
 assert.equal(after.stranded, 0); assert.ok(after.employed > before.employed);
 assert.ok(!growthBlockers(c, s, analyze(c, s)).some(b => b.key === 'stranded'));
 const emp = trendRows(s.history).find(r => r.key === 'employed')!;
 assert.equal(emp.trend, 'up'); assert.equal(emp.good, true);
});

test('blockers name the real rule and point at the lots: far from road, no utility, plants full, no demand, no room', () => {
 const c = new City(N), s = newState(1);
 road(c, 0, 10, 40, 10);
 zone(c, 1, 2, 4, 8, 9);           // rows 4–6 are beyond reach (3) of the road on row 10
 zone(c, 2, 20, 11, 24, 12);       // no plant at all yet → no utility
 let a = analyze(c, s), bs = growthBlockers(c, s, a);
 const far = bs.find(b => b.key === 'road' && b.zone === 1)!; assert.ok(far, bs.map(b => b.title).join(' | '));
 assert.equal(far.count, 7*3); assert.deepEqual([far.spots[0].y, far.spots[0].d], [4, 3]);
 assert.equal(lotBlock(c, a, s, 4*N+2), 'road'); assert.equal(lotBlock(c, a, s, 9*N+2), 'utility');
 assert.match(inspectLot(c, s, a, 2, 4)!.reasons[0], /离道路太远/);
 assert.ok(bs.some(b => b.key === 'utility' && b.zone === 2));
 // A plant: reachable lots can grow, unless demand is negative.
 put(c, 'utility', 30, 11, 0, 0); a = analyze(c, s);
 assert.equal(lotBlock(c, a, s, 9*N+2), null); assert.match(inspectLot(c, s, a, 2, 9)!.reasons[0], /等待开发/);
 const low = { ...s, demand: { r: -.3, c: .4, i: 0 } };
 bs = growthBlockers(c, low, a);
 assert.ok(bs.some(b => b.key === 'demand' && b.zone === 1 && /-0\.30/.test(b.title)));
 assert.ok(!bs.some(b => b.key === 'demand' && b.zone === 2), 'commercial demand is fine');
 // Plants at capacity stop growth on their road network, and it is listed first.
 const full = { ...a, utilityNetworks: new Map([[a.utilityComponent[9*N+2], { demand: 5000, capacity: 2000 }]]) };
 bs = growthBlockers(c, s, full); assert.equal(bs[0].key, 'plantFull'); assert.match(bs[0].title, /需求 5000 \/ 供给 2000/);
 // Every commercial tile built: demand with nowhere to grow.
 for (let x = 20; x <= 24; x++) put(c, 'shop', x, 11, 0, 0, { w: 1, d: 2, floors: 1 });
 bs = growthBlockers(c, low, analyze(c, low));
 const room = bs.find(b => b.key === 'space' && b.zone === 2)!; assert.ok(room, bs.map(b => b.title).join(' | '));
 assert.deepEqual([room.spots[0].x, room.spots[0].w], [20, 5]);
});

test('what lotBlock calls blocked does not grow; what it calls open does', () => {
 const c = new City(N), s = newState(9);
 road(c, 0, 10, 40, 10); put(c, 'utility', 30, 11, 0, 0); zone(c, 1, 2, 4, 20, 9);
 days(c, s, 60);
 let grewFar = 0, grewNear = 0;
 for (const b of c.buildings.values()) if (b.kind !== 'utility' && b.kind !== 'tree') { if (b.y+b.d-1 < 7) grewFar++; else grewNear++; }
 assert.equal(grewFar, 0); assert.ok(grewNear > 0);
});

test('an old (version 2) save loads with no invented history, and recorded history survives save and reload', () => {
 const c = createDemo(), s = newState(7); days(c, s, 75);
 const v2 = { format: SAVE_FORMAT, version: 2, savedAt: 1, city: c.serialize(), sim: { ...s, history: undefined, historyFrom: undefined } };
 const old = readSave(v2);
 assert.deepEqual(old.sim.history, []); assert.equal(old.sim.historyFrom, 75);
 assert.match(historyNote(old.sim), /旧存档：此前的月份没有记录/);
 assert.equal(trendRows(old.sim.history).length, 0); assert.doesNotMatch(formatTrends(old.sim), /<svg/);
 // Play on: the first point is the next month end, and the note keeps saying where recording began.
 const c2 = City.from(old.city), s2 = upgradeState(old.sim); days(c2, s2, 45);
 assert.deepEqual(s2.history.map(p => p.day), [90, 120]); assert.match(historyNote(s2), /旧存档/);
 const back = decodeSaveFile(encodeSaveFile({ city: c2.serialize(), sim: s2, savedAt: 2 }));
 assert.deepEqual(back.sim.history, s2.history); assert.equal(back.sim.historyFrom, 75);
 assert.equal(toStored({ city: c2.serialize(), sim: s2, savedAt: 2 }).version, SAVE_VERSION);
 assert.ok(SAVE_VERSION >= 6);
 // A new city starts recording from day 0.
 assert.equal(newState().historyFrom, 0); assert.equal(historyNote(newState()), '第一个月结束后开始记录');
});

test('a save\'s history is checked: bad points are rejected, an over-long list is trimmed to HISTORY_MONTHS', () => {
 const c = createDemo(), s = newState(7); days(c, s, 30*3);
 const raw = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
 const bad = structuredClone(raw); (bad.sim.history[0] as { pop: unknown }).pop = 'many';
 assert.throws(() => readSave(bad), (e: unknown) => e instanceof SaveContentError && e.kind === 'corrupt' && /history\.pop/.test(e.detail));
 const total = HISTORY_MONTHS + 8;
 const long = structuredClone(raw); long.sim.history = Array.from({ length: total }, (_, i) => ({ ...s.history[0], day: 30*(i+1) }));
 const got = readSave(long).sim.history; assert.equal(got.length, HISTORY_MONTHS); assert.equal(got[HISTORY_MONTHS-1].day, 30*total);
});

test('spark lines span the box, and locating steps through spots and centres them at any zoom', () => {
 assert.equal(sparkPoints([0, 5, 10], 100, 20), '0.0,19.0 50.0,10.0 100.0,1.0');
 assert.equal(cycle(0, 3, 1), 1); assert.equal(cycle(2, 3, 1), 0); assert.equal(cycle(0, 3, -1), 2); assert.equal(cycle(0, 0, 1), 0);
 const view = { x0: 60, y0: 50, x1: 1280, y1: 600 }, spot = { x: 100, y: 40, w: 2, d: 2 };
 for (const zoom of [.3, .9, 2]) {
  const cam = centerOn(spot, view, zoom), q = iso(101, 41);
  assert.ok(cam.zoom >= .9 && cam.zoom >= zoom);
  assert.ok(Math.abs(cam.x+q.x*cam.zoom-(view.x0+view.x1)/2) < 1e-9 && Math.abs(cam.y+q.y*cam.zoom-(view.y0+view.y1)/2) < 1e-9);
 }
 const m = new Uint8Array(16); for (const i of [0, 1, 4, 10, 11, 14, 15]) m[i] = 1;
 const cl = clusters(4, m);
 assert.deepEqual(cl.map(s => [s.x, s.y, s.w, s.d, s.tiles]), [[2, 2, 2, 2, 4], [0, 0, 2, 2, 3]]);
 assert.ok(cl.every(s => m[s.ty*4+s.tx]), 'the representative tile is in the group');
});

test('lot card names the food chain gap of its road network (#59): shops, then farms, then workshops', () => {
 const c = new City(N), s = newState(1);
 road(c, 0, 10, 50, 10);
 for (let x = 0; x < 20; x += 2) put(c, 'home', x, 11, 0, 0, { w: 2, d: 2, floors: 3 });
 zone(c, 2, 30, 8, 31, 9); zone(c, 8, 34, 8, 35, 9); zone(c, 3, 38, 8, 39, 9); zone(c, 1, 42, 8, 43, 9);
 let a = analyze(c, s);
 // No shop, no farm: nobody can buy food. The commercial lot is the fix; other lots point at it.
 assert.match(lotFood(c, a, 30, 9)!, /商店不够.*这块地/);
 assert.match(lotFood(c, a, 42, 9)!, /缺商店.*划商业区/);
 assert.ok(inspectLot(c, s, a, 30, 9)!.reasons.some(r => /商店不够/.test(r)), 'the lot card shows it');
 // Shops enough: the gap is crops now.
 for (let x = 20; x < 28; x += 2) put(c, 'shop', x, 11, 0, 0, { w: 2, d: 2, floors: 2 });
 a = analyze(c, s);
 assert.match(lotFood(c, a, 34, 9)!, /缺作物：农田在这里/);
 assert.match(lotFood(c, a, 42, 9)!, /缺农田.*划农业区/);
 // Farms enough, no workshop: the crops cannot be processed.
 for (let x = 0; x < 24; x += 3) put(c, 'farm', x, 13, 0, 0, { w: 3, d: 3, floors: 1 });
 a = analyze(c, s);
 assert.match(lotFood(c, a, 38, 9)!, /工坊加工不过来：工坊在这里/);
 assert.match(lotFood(c, a, 42, 9)!, /缺工坊.*划工业区/);
 // A lot whose road network has nobody to feed says nothing.
 road(c, 0, 40, 10, 40); zone(c, 2, 2, 41, 3, 42);
 assert.equal(lotFood(c, analyze(c, s), 2, 41), null);
});
