import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { newState, analyze, step, transitUpkeep } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { MODES, TUNNEL, METRO_COLORS, planTransit, Seats, busFlow, type BusLine } from '../src/transit';
import { computeTraffic, roadAccess, roadComponents } from '../src/traffic';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { SimHost, BuildingMirror, type FromHost, type Snapshot } from '../src/simhost';
import { unlockLevel, MILESTONES } from '../src/progress';
import { FESTIVAL } from '../src/festivals';

const N = 128;
const state = () => ({ ...newState(), money: 100000, milestone: unlockLevel('metro') });
const metro = (stops: number[], extra: Partial<BusLine> = {}): BusLine => ({ id: 1, name: '', color: METRO_COLORS[0], mode: 'metro', stops, ...extra });
test('metro construction stays inside bought blocks, including the whole station footprint', () => {
 const c = new City(64), s = state(); c.open.fill(0); c.open[0] = 1;
 const money = s.money, e: Edit = { t: 'tunnel', a: { x: 30, y: 5 }, b: { x: 33, y: 5 } };
 assert.match(applyEdit(c, s, e).msg!, /已开放/); assert.deepEqual(s.tunnels, []); assert.equal(s.money, money);
 c.roads[4*64+31] = 1; s.tunnels = [5*64+31];
 assert.match(applyEdit(c, s, { t: 'stop', mode: 'metro', p: { x: 31, y: 5 } }).msg!, /还没开放/);
 assert.equal(c.buildings.size, 0);
 c.open[1] = 1;
 assert.equal(applyEdit(c, s, e).ok, true);
 assert.equal(applyEdit(c, s, { t: 'stop', mode: 'metro', p: { x: 31, y: 5 } }).ok, true);
});
function corridor() {
 const c = new City(N);
 for (let x = 0; x <= 100; x++) c.roads[20*N+x] = 1;
 for (let x = 10; x < 30; x += 2) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let x = 90; x < 100; x += 2) c.place('factory', x, 21);
 c.place('utility', 32, 18);
 const a = c.place('stop', 20, 21)!, b = c.place('stop', 95, 19)!;
 const ma = c.place('metrostation', 22, 21)!, mb = c.place('metrostation', 97, 18)!;
 const tunnels = Array.from({ length: 76 }, (_, x) => 21*N+x+22);
 tunnels.push(20*N+97, 19*N+97, 18*N+97); tunnels.sort((a, b) => a-b);
 return { c, a: a.id, b: b.id, ma: ma.id, mb: mb.id, tunnels };
}
test('fingerprint: a corridor town with one metro line, 60 days', () => {
 FESTIVAL.effects = false;
 try {
  const { c, ma, mb, tunnels } = corridor(), s = { ...newState(7), money: 50000, milestone: 3, lines: [metro([ma, mb])], nextLine: 2, tunnels };
  let h = 0;
  for (let d = 0; d < 60; d++) { step(c, s);
   const v = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
   for (const ch of v) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  }
  assert.deepEqual({ h, pop: s.pop, money: s.money, rng: s.rng }, { h: 2923758405, pop: 63, money: 49967, rng: -107803554 });
 } finally { FESTIVAL.effects = true; }
});
test('metro numbers and 梦城 unlock', () => {
 assert.equal(MODES.metro.capacity, 320); assert.equal(MODES.metro.tileMinutes, .2);
 assert.equal(MODES.metro.usesRoad, false); assert.equal(MODES.metro.pcu, 0); assert.equal(MODES.metro.jam, 0);
 assert.ok(MODES.metro.walkReach > MODES.bus.walkReach);
 assert.equal(MILESTONES[unlockLevel('metro')].pop, 2000);
 assert.equal(TUNNEL.cost, 250); assert.equal(TUNNEL.upkeep, 6);
});
test('tunnels cross water, roads and buildings; a metro line runs beneath the river without road flow', () => {
 const { c, ma, mb, tunnels } = corridor(), s = state();
 for (let y = 0; y < N; y++) c.terrain[y*N+50] = WATER;
 for (let x = 22; x <= 97; x++) assert.equal(applyEdit(c, s, { t: 'tunnel', a: { x, y: 21 }, b: { x, y: 21 } }).ok, true);
 s.tunnels = tunnels;
 const line = metro([ma, mb]), p = planTransit(c, [line], 1, [], [], tunnels);
 assert.equal(p.lines[0].ok, true); assert.ok(p.lines[0].path.includes(21*N+50));
 assert.equal(p.lines[0].stopRoad[0], 20*N+22);
 const flow = new Float32Array(N*N); busFlow(p, flow); assert.equal(flow.some(Boolean), false);
 assert.equal(applyEdit(c, s, { t: 'line', line: { ...line, id: 0 } }).ok, true); assert.equal(s.lines[0].name, '地铁 1 号线');
 assert.equal(applyEdit(c, s, { t: 'vehicles', id: 1, n: 4 }).ok, true);
 const dispatched = analyze(c, s).transit.plan.lines[0];
 assert.equal(dispatched.roster, 4);
 assert.equal(dispatched.buses, 2);
 const broken = planTransit(c, [line], 1, [], [], tunnels.filter(i => i !== 21*N+50));
 assert.match(broken.lines[0].why, /没有隧道相连/);
 assert.equal(applyEdit(c, { ...s, lines: [] }, { t: 'line', line: metro([ma]) }).ok, false);
});
test('a stray tunnel under one corner of a station does not cut off its connected tunnel', () => {
 const { c, ma, mb, tunnels } = corridor();
 const fed = [...tunnels.filter(i => i !== 21*N+22 && i !== 21*N+23), 22*N+23, 22*N+24].sort((a, b) => a-b);
 assert.equal(planTransit(c, [metro([ma, mb])], 1, [], [], fed).lines[0].ok, true);
 const stray = [...fed, 21*N+22].sort((a, b) => a-b), p = planTransit(c, [metro([ma, mb])], 1, [], [], stray).lines[0];
 assert.equal(p.ok, true, p.why); assert.equal(p.path[0], 22*N+23);
});
test('a middle station reached on one corner can leave from another corner', () => {
 const c = new City(N);
 for (let x = 0; x <= 60; x++) c.roads[10*N+x] = 1;
 const [a, m, z] = [5, 30, 55].map(x => c.place('metrostation', x, 11)!.id);
 const row = (y: number, x0: number, x1: number) => Array.from({ length: x1-x0+1 }, (_, i) => y*N+x0+i);
 const tunnels = [...row(11, 5, 30), ...row(12, 5, 29), ...row(12, 31, 55)].sort((p, q) => p-q);
 const p = planTransit(c, [metro([a, m, z])], 1, [], [], tunnels).lines[0];
 assert.equal(p.ok, true, p.why); assert.equal(p.at.length, 3);
});
test('station refusals: locked, occupied, no road, no tunnel, money; free build', () => {
 const c = new City(32), s = state(), e: Edit = { t: 'stop', p: { x: 5, y: 5 }, mode: 'metro' };
 const refuse = (re: RegExp) => { const r = applyEdit(c, s, e); assert.equal(r.ok, false); assert.match(r.msg!, re); };
 s.milestone = 0; refuse(/解锁/); s.milestone = unlockLevel('metro');
 refuse(/临街/); c.roads[4*32+5] = 1; refuse(/隧道/);
 s.tunnels = [5*32+5]; const tree = c.place('tree', 6, 6)!; refuse(/2×2/); c.remove(tree.id);
 s.money = 0; refuse(/资金不够/);
 s.free = 1; s.milestone = 0;
 assert.equal(applyEdit(c, s, e).ok, true);
 const b = [...c.buildings.values()][0]; assert.equal(b.kind, 'metrostation'); assert.deepEqual([b.w, b.d, b.floors], [2, 2, 0]);
});
test('L-shaped tunnel lay/remove, partial overlap, money, upkeep, road independence and undo', () => {
 const c = new City(32), s = state(), e: Edit = { t: 'tunnel', a: { x: 4, y: 4 }, b: { x: 6, y: 6 } };
 const pre = beginUndo(c, s, e)!;
 assert.equal(applyEdit(c, s, e).ok, true); const u = finishUndo(c, s, pre)!;
 assert.equal(u.label, '铺隧道'); assert.equal(s.tunnels.length, 5); assert.equal(s.money, 100000-5*TUNNEL.cost);
 const p = planTransit(c, [], 1, [], [], s.tunnels);
 assert.equal(transitUpkeep(0, p), 5*TUNNEL.upkeep);
 for (let d = 0; d < 30; d++) step(c, s);
 assert.equal(s.ledger.transit, 30);
 assert.equal(applyEdit(c, s, { t: 'undo', rec: u }).ok, true); assert.deepEqual(s.tunnels, []);
 s.money = 100000;
 applyEdit(c, s, { t: 'tunnel', a: { x: 4, y: 4 }, b: { x: 4, y: 4 } });
 applyEdit(c, s, e); assert.equal(s.tunnels.length, 5); assert.equal(s.money, 100000-1250);
 applyEdit(c, s, { t: 'road', a: { x: 4, y: 4 }, b: { x: 6, y: 4 } });
 assert.equal(s.tunnels.length, 5);
 applyEdit(c, s, e); assert.deepEqual(s.tunnels, []);
 s.money = 0; assert.match(applyEdit(c, s, e).msg!, /资金不够/);
 s.milestone = 0; assert.match(applyEdit(c, s, e).msg!, /解锁/);
});
test('station undo restores its whole footprint and money', () => {
 const c = new City(32), s = state(); c.roads[4*32+5] = 1; s.tunnels = [5*32+5];
 const e: Edit = { t: 'stop', mode: 'metro', p: { x: 5, y: 5 } }, pre = beginUndo(c, s, e)!;
 assert.equal(applyEdit(c, s, e).ok, true); const u = finishUndo(c, s, pre)!;
 assert.equal(u.label, '建地铁站'); assert.equal(s.money, 94000);
 assert.equal(transitUpkeep(0, planTransit(c, [], 1, [], [], s.tunnels), 0, 1), 126);
 assert.equal(applyEdit(c, s, { t: 'undo', rec: u }).ok, true); assert.equal(c.buildings.size, 0); assert.equal(s.money, 100000);
 for (let y = 5; y < 7; y++) for (let x = 5; x < 7; x++) assert.equal(c.cells[y*32+x], 0);
});
test('metro carries cross-river workers without a road connection, including limited seats and tech jobs', () => {
 const c = new City(64), n = c.size;
 for (let y = 0; y < n; y++) for (let x = 25; x < 30; x++) c.terrain[y*n+x] = WATER;
 for (let x = 18; x < 25; x++) c.roads[20*n+x] = 1;
 for (let x = 30; x < 40; x++) c.roads[20*n+x] = 1;
 c.place('home', 21, 21, 0, 0, { w: 2, d: 2, floors: 4 });
 c.place('factory', 32, 21); c.place('lab', 35, 21);
 const a = c.place('metrostation', 21, 18)!, b = c.place('metrostation', 32, 18)!;
 const tunnels = Array.from({ length: 12 }, (_, x) => 18*n+x+21), comp = roadComponents(c), access = roadAccess(c, 3);
 const run = (lines: BusLine[], residents = 100) => computeTraffic(c, access, () => residents, 3, () => residents, comp, planTransit(c, lines, 1, [], [], tunnels));
 const empty = run([]), line = metro([a.id, b.id], { vehicles: 1 }), rail = run([line]);
 assert.equal(empty.transit.riders, 0); assert.equal(empty.commuters, 0); assert.ok(empty.employment.noRoute > 0);
 assert.ok(rail.transit.riders > 0); assert.equal(rail.commuters, rail.transit.riders);
 assert.ok((rail.employment.filled.get([...c.buildings.values()].find(b => b.kind === 'lab')!.id) ?? 0) > 0);
 assert.equal(rail.flow.some(Boolean), false);
 const overflow = run([line], 100000);
 assert.ok(overflow.transit.riders > 0); assert.ok(overflow.employment.noRoute > 0);
 assert.equal(overflow.employment.workers, overflow.employment.employed+overflow.employment.noRoute);
 assert.equal(overflow.flow.some(Boolean), false);
 const broken = run([metro([a.id])]);
 assert.equal(broken.transit.riders, 0); assert.equal(broken.commuters, 0);
});
test('metro beats a bus on a congested corridor; overflow riders still drive', () => {
 const { c, a, b, ma, mb, tunnels } = corridor();
 const run = (line: BusLine, residents = 60) => computeTraffic(c, roadAccess(c, 3), () => residents, 3, undefined, roadComponents(c), planTransit(c, [line], 1, [], [], tunnels));
 const bus = run({ id: 1, name: '', color: 0, stops: [a, b] }), rail = run(metro([ma, mb]));
 assert.equal(rail.commuters, bus.commuters);
 assert.ok(rail.transit.riders > bus.transit.riders, `${rail.transit.riders} vs ${bus.transit.riders}`);
 assert.ok(rail.avgCommute < bus.avgCommute, `${rail.avgCommute} vs ${bus.avgCommute}`);
 const p = planTransit(c, [metro([ma, mb], { vehicles: 1 })], 1, [], [], tunnels), seats = new Seats(p);
 const from = p.lines[0].stopRoad[0], to = p.lines[0].stopRoad[1], capacity = p.lines[0].capacity;
 const r = seats.board(from, to, capacity*10, 1000);
 assert.equal(seats.total, capacity); assert.ok(r);
 const overflow = run(metro([ma, mb], { vehicles: 1 }), 10000);
 assert.ok(overflow.commuters > overflow.transit.riders);
 assert.ok(overflow.flow.some(v => v > 0));
});
for (const mode of ['bus', 'tram'] as const) test(`metro ↔ ${mode} transfers use roadside catchments`, () => {
 const c = new City(64), n = c.size;
 for (let x = 2; x <= 55; x++) c.roads[20*n+x] = 1;
 const a = c.place('metrostation', 3, 21)!, b = c.place('metrostation', 27, 21)!;
 const kind = mode === 'bus' ? 'stop' : 'tramstop', d = c.place(kind, 29, 21)!, e = c.place(kind, 53, 21)!;
 const tunnels = Array.from({ length: 25 }, (_, k) => 21*n+k+3), tracks = Array.from({ length: 54 }, (_, k) => 20*n+k+2);
 const other: BusLine = { id: 2, name: '', color: 0, stops: [d.id, e.id], ...(mode === 'tram' ? { mode } : {}) };
 const p = planTransit(c, [metro([a.id, b.id]), other], 1, [], tracks, tunnels), seats = new Seats(p);
 assert.ok(p.lines.every(l => l.ok));
 for (const [from, to] of [[20*n+3, 20*n+53], [20*n+53, 20*n+3]]) {
  const trip = seats.trip(from, to)!; assert.ok(trip); assert.ok(trip.next >= 0);
  seats.board(from, to, 10, 1000);
 }
 assert.ok(seats.transfers > 0);
});
test('save 41 round-trip, v40 migration, tunnel validation and empty state', () => {
 const { c, ma, mb, tunnels } = corridor(), s = { ...state(), tunnels, lines: [metro([ma, mb])], nextLine: 2 };
 const raw = toStored({ city: c.serialize(), sim: s, savedAt: 1 }), back = readSave(raw);
 assert.equal(SAVE_VERSION, 67); assert.deepEqual(back.sim.tunnels, tunnels); assert.deepEqual(back.sim.lines, s.lines);
 assert.deepEqual(decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 1 })).sim.tunnels, tunnels);
 assert.equal(back.city.buildings.find(b => b.id === ma)!.kind, 'metrostation');
 const old = structuredClone(raw); old.version = 40; delete (old.sim as Partial<typeof s>).tunnels;
 assert.deepEqual(readSave(old).sim.tunnels, []);
 for (const tunnels of [[-1], [1.5], [N*N], ['bad'], null]) {
  assert.throws(() => readSave({ ...raw, sim: { ...s, tunnels } }));
 }
 assert.deepEqual(readSave(toStored({ city: new City(32).serialize(), sim: newState(), savedAt: 0 })).sim.tunnels, []);
});
test('worker ack, incremental/full snapshots, mirror and dump carry metro and tunnels', () => {
 const c = new City(32), s = state(); s.free = 1; c.roads[4*32+5] = 1;
 const posted: FromHost[] = [], h = new SimHost(m => posted.push(m), () => 0, m => posted.push(m));
 h.handle({ type: 'speed', speed: 0 }); h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s }); h.tick(0);
 const snaps = () => posted.filter((m): m is Snapshot => m.type === 'state'), mirror = new BuildingMirror();
 mirror.apply(structuredClone(snaps().at(-1)!.buildings));
 h.handle({ type: 'edit', seq: 2, edit: { t: 'tunnel', a: { x: 5, y: 5 }, b: { x: 7, y: 5 } } }); h.tick(1000);
 assert.deepEqual(snaps().at(-1)!.sim.tunnels, [165, 166, 167]);
 const ack = posted.find(m => m.type === 'ack' && m.seq === 2);
 assert.ok(ack?.type === 'ack' && ack.result.ok && ack.undo?.tunnels);
 h.handle({ type: 'edit', seq: 3, edit: { t: 'stop', mode: 'metro', p: { x: 5, y: 5 } } }); h.tick(2000);
 const delta = snaps().at(-1)!; assert.equal(delta.buildings.full, false); mirror.apply(structuredClone(delta.buildings));
 assert.equal(mirror.list(delta.buildings)[0].kind, 'metrostation');
 h.handle({ type: 'dump', id: 4 }); const dump = posted.find(m => m.type === 'dump')!;
 assert.ok(dump.type === 'dump'); assert.deepEqual(dump.sim.tunnels, [165, 166, 167]);
 h.handle({ type: 'load', seq: 5, city: structuredClone(dump.city), sim: structuredClone(dump.sim) }); h.tick(3000);
 assert.equal(snaps().at(-1)!.buildings.full, true);
 for (const m of posted) assert.doesNotThrow(() => structuredClone(m));
});
