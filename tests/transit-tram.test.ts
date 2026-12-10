import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, step, pinFree, analyze, type SimState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { planTransit, Seats, busFlow, MODES, TRACK, tramQuiet, TRAM_QUIET_CAP, TRAM_COLORS, LINE_COLORS, STOP_KIND, type BusLine } from '../src/transit';
import { computeTraffic, roadAccess, roadComponents } from '../src/traffic';
import { stampRoadTraffic } from '../src/roadenvironment';
import { lineListHtml, draftLine, draftText, trackCostTag, routeColors } from '../src/transitui';
import { trackPlan } from '../src/transit';
import { readSave, toStored, migrate, SAVE_VERSION } from '../src/savefile';
import { MILESTONES, unlockLevel } from '../src/progress';
import { FESTIVAL } from '../src/festivals';

// #108 step 2: trams. Same corridor as transit-lines.test.ts: homes at the west end of one long 街道, workshops at the east
// end; a bus stop and a tram stop side by side at each end, and track along the whole street.
const N = 128;
function corridor(len = 70) {
 const c = new City(N);
 for (let x = 0; x <= len; x++) c.roads[20*N+x] = 1;
 for (let x = 10; x < 30; x += 2) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let x = len-10; x < len; x += 2) c.place('factory', x, 21);
 c.place('utility', 32, 18);
 const a = c.place('stop', 20, 21, 2)!, b = c.place('stop', len-5, 19, 2)!;
 const ta = c.place('tramstop', 21, 21, 2)!, tb = c.place('tramstop', len-6, 19, 2)!;
 return { c, a: a.id, b: b.id, ta: ta.id, tb: tb.id, tracks: Array.from({ length: len+1 }, (_, x) => 20*N+x) };
}
const block = (money = 50000): SimState => ({ ...newState(), money, milestone: 3 });
const bus = (stops: number[], extra: Partial<BusLine> = {}): BusLine => ({ id: 1, name: '1 路', color: LINE_COLORS[0], stops, ...extra });
const tram = (stops: number[], extra: Partial<BusLine> = {}): BusLine => ({ id: 1, name: '电车 1 号线', color: TRAM_COLORS[0], stops, mode: 'tram', ...extra });
const commute = (c: City, plan?: ReturnType<typeof planTransit>, residents = 60) => computeTraffic(c, roadAccess(c, 3), () => residents, 3, undefined, roadComponents(c), plan);

test('same riders on the same corridor: tram lowers road and roadside noise, but bus and unused track do not', () => {
 const { c, a, b, ta, tb, tracks } = corridor(), base = analyze(c, block()).noise;
 const bp = planTransit(c, [bus([a, b])]), tp = planTransit(c, [tram([ta, tb])], 1, [], tracks);
 const busNoise = base.slice(), tramNoise = base.slice();
 tramQuiet(c, bp, [80], busNoise); tramQuiet(c, tp, [80], tramNoise);
 assert.deepEqual(busNoise, base);
 for (const i of tp.lines[0].path) assert.ok(tramNoise[i] < busNoise[i]);
 const i = 20*N+40;
 assert.ok(tramNoise[i-N] < busNoise[i-N]);
 assert.equal(tramNoise[0], base[0]);
 for (const [p, riders] of [[tp, 0], [planTransit(c, [tram([ta, tb])]), 80]] as const) {
  const quiet = base.slice(); tramQuiet(c, p, [riders], quiet); assert.deepEqual(quiet, base);
 }
 const loud = base.slice(); tramQuiet(c, tp, [1e9], loud);
 assert.ok(loud[i] >= base[i]-.25*TRAM_QUIET_CAP-1e-7);
 const s = block(); s.lines = [tram([ta, tb])]; s.tracks = tracks;
 const active = analyze(c, s);
 assert.ok(active.traffic.transit.lines[0] > 0);
 assert.equal(active.noise[i], base[i], 'a new line is not part of yesterday’s traffic');
 assert.deepEqual(analyze(c, s).noise, active.noise, 'cached stamps do not accumulate discounts');
 s.lines = []; assert.deepEqual(analyze(c, s).noise, base);
});

test('ridden trams leave saturated airport noise at one while discounting an unsaturated route tile', () => {
 const { c, ta, tb, tracks } = corridor(), airport = c.place('airport', 40, 21)!;
 assert.ok(airport); assert.ok(c.place('incinerator', 41, 17)); assert.ok(c.place('factory', 38, 21));
 const buildings = City.from(c.serialize()); buildings.roads.fill(0);
 const buildingNoise = analyze(buildings, block()).noise;
 const bare = block(), s = { ...bare, lines: [tram([ta, tb])], tracks };
 const first = step(c, s).analysis;
 const plain = analyze(c, bare), active = analyze(c, s);
 assert.ok(first.traffic.transit.lines[0] > 0);
 assert.ok(active.traffic.transit.lines[0] > 0);
 for (const i of [airport.y*N+airport.x+1, (airport.y-1)*N+airport.x+1]) {
  assert.equal(buildingNoise[i], 1, 'buildings alone saturate the airport area');
  assert.equal(plain.noise[i], 1);
  assert.equal(active.noise[i], 1, 'road savings cannot reduce saturated building noise');
 }
 const quiet = 20*N+24;
 assert.ok(plain.noise[quiet] > 0 && plain.noise[quiet] < 1);
 const raw = plain.noise.slice();
 stampRoadTraffic(c, first.traffic.flow, first.freight.flow, first.transit.plan, new Float32Array(N*N), raw, new Uint8Array(N*N));
 assert.ok(active.noise[quiet] < raw[quiet], 'yesterday’s tram discount applies to the unsaturated road');
 assert.deepEqual(analyze(c, s).noise, active.noise, 'cache retains the unclamped stamped sum');
 assert.deepEqual(analyze(c, s, false).noise, active.noise);
 assert.deepEqual(analyze(c, bare).noise, plain.noise, 'removing the line restores the original noise');
});

test('tram numbers: three buses a run, a little faster, never slowed by cars, dearer, unlocked at 街区', () => {
 const t = MODES.tram, b = MODES.bus;
 assert.equal(t.capacity, 120); assert.ok(t.tileMinutes < b.tileMinutes); assert.equal(t.jam, 0); assert.ok(t.pcu > 0 && t.usesRoad);
 assert.ok(t.stopCost > b.stopCost && t.vehicleUpkeep > b.vehicleUpkeep && TRACK.cost > 0 && TRACK.upkeep > 0);
 assert.equal(MILESTONES[unlockLevel('tram')].name, '街区'); assert.equal(MILESTONES[unlockLevel('tram')].pop, 400);
 assert.deepEqual(STOP_KIND, { bus: 'stop', tram: 'tramstop', ferry: 'pier', metro: 'metrostation' });
});
test('acceptance: at equal fares on the same jammed corridor, a tram carries clearly more and shortens the commute', () => {
 const surcharge = MODES.tram.fare; MODES.tram.fare = MODES.bus.fare;
 try {
 const { c, a, b, ta, tb, tracks } = corridor();
 const none = commute(c), withBus = commute(c, planTransit(c, [bus([a, b])], 1, [], tracks)), withTram = commute(c, planTransit(c, [tram([ta, tb])], 1, [], tracks));
 let jam = 0; for (const v of none.flow) jam = Math.max(jam, v); assert.ok(jam > 80*1.5, `the street is jammed (${jam})`);
 assert.equal(withTram.commuters, withBus.commuters, 'the same commuters either way');
 assert.ok(withTram.transit.riders >= withBus.transit.riders*1.15, `riders: tram ${withTram.transit.riders} vs bus ${withBus.transit.riders}`);
 assert.ok(withTram.avgCommute <= withBus.avgCommute*.9, `commute: tram ${withTram.avgCommute} vs bus ${withBus.avgCommute}`);
 assert.ok(withBus.avgCommute < none.avgCommute);
 } finally { MODES.tram.fare = surcharge; }
});
test('a tram is not slowed by a jam, but each run takes its share of the street, even on a bus lane', () => {
 const { c, ta, tb, tracks } = corridor(), plan = planTransit(c, [tram([ta, tb])], 1, [], tracks), l = plan.lines[0];
 assert.ok(l.ok, l.why); assert.equal(l.kind, 'tram'); assert.equal(l.capacity, l.runs*120);
 const free = new Float32Array(N*N), jam = new Float32Array(N*N); for (let i = 0; i < N*N; i++) if (c.roads[i]) { free[i] = 1; jam[i] = 4; }
 assert.equal(new Seats(plan, jam, c.roads).ride(0, 0, 1), new Seats(plan, free, c.roads).ride(0, 0, 1));
 const flow = new Float32Array(N*N); busFlow(plan, flow); assert.equal(flow[l.path[3]], l.runs*MODES.tram.pcu);
 for (let x = 0; x <= 70; x++) c.roads[20*N+x] = 3;
 const laned = planTransit(c, [tram([ta, tb])], 1, tracks, tracks), f2 = new Float32Array(N*N); busFlow(laned, f2);
 assert.equal(f2[laned.lines[0].path[3]], laned.lines[0].runs*MODES.tram.pcu, 'a bus lane does not hide the tram');
});
test('a tram line runs only on track, between tram stops; bus stops in it are left out', () => {
 const { c, a, ta, tb, tracks } = corridor();
 assert.equal(planTransit(c, [tram([ta, tb])]).lines[0].why, '至少要两个挨着轨道的电车站', 'no track, no stop');
 const gap = tracks.filter(i => i !== 20*N+40), cut = planTransit(c, [tram([ta, tb])], 1, [], gap).lines[0];
 assert.equal(cut.ok, false); assert.equal(cut.why, '有两站之间没有轨道相连');
 const mixed = planTransit(c, [tram([ta, a, tb])], 1, [], tracks).lines[0];
 assert.ok(mixed.ok); assert.deepEqual(mixed.stops, [ta, tb]);
 assert.ok(mixed.path.every(i => tracks.includes(i)));
 // Track on a 小路 does not count.
 c.roads[20*N+40] = 2; assert.equal(planTransit(c, [tram([ta, tb])], 1, [], tracks).tracks.includes(20*N+40), false);
});
test('track: not on 小路, the refusal says why; a second drag takes it up; unlock, cost, free build', () => {
 const c = new City(N), s = block(5000);
 for (let x = 0; x <= 20; x++) c.roads[10*N+x] = 2;
 for (let x = 0; x <= 20; x++) c.roads[12*N+x] = 1;
 for (let x = 0; x <= 20; x++) c.roads[14*N+x] = 3;
 const lane = applyEdit(c, s, { t: 'track', a: { x: 0, y: 10 }, b: { x: 20, y: 10 } });
 assert.equal(lane.ok, false); assert.match(lane.msg!, /小路太窄/); assert.match(lane.msg!, /街道、大道和步行商店街/);
 assert.match(applyEdit(c, s, { t: 'track', a: { x: 0, y: 30 }, b: { x: 9, y: 30 } }).msg!, /已有的街道、大道或步行商店街/);
 assert.match(trackCostTag(trackPlan(c, s.tracks, { x: 0, y: 10 }, { x: 20, y: 10 }), s.money).text, /小路太窄/);
 assert.equal(applyEdit(c, { ...s, milestone: 2 }, { t: 'track', a: { x: 0, y: 12 }, b: { x: 5, y: 12 } }).ok, false, 'locked below 街区');
 const r = applyEdit(c, s, { t: 'track', a: { x: 0, y: 12 }, b: { x: 9, y: 12 } }); assert.ok(r.ok, r.msg);
 assert.equal(s.tracks.length, 10); assert.equal(s.money, 5000-10*TRACK.cost);
 assert.ok(applyEdit(c, s, { t: 'track', a: { x: 0, y: 14 }, b: { x: 4, y: 14 } }).ok); assert.equal(s.tracks.length, 15);
 const off = applyEdit(c, s, { t: 'track', a: { x: 0, y: 14 }, b: { x: 4, y: 14 } }); assert.ok(off.ok); assert.match(off.msg!, /拆掉了 5 格/);
 assert.equal(s.tracks.length, 10);
 const f = { ...newState(), free: 1, milestone: 0 }; pinFree(f); const m = f.money;
 assert.ok(applyEdit(c, f, { t: 'track', a: { x: 0, y: 14 }, b: { x: 20, y: 14 } }).ok); assert.equal(f.money, m, 'free build: no charge, unlocked');
});
test('track toast describes sharing with pedestrians only if all newly laid tiles are promenades', () => {
 const c = new City(N), s = block(5000);
 c.roads.set([4, 4, 1, 4], 12*N);
 const lay = (a: number, b: number) => applyEdit(c, s, { t: 'track', a: { x: a, y: 12 }, b: { x: b, y: 12 } });
 assert.match(lay(0, 1).msg!, /电车和行人共享步行商店街/);
 assert.match(lay(1, 3).msg!, /电车和汽车同走一条街/);
});
test('tearing up the road takes the track with it, and undo brings both back; 大道 → 街道 keeps it, → 小路 does not', () => {
 const c = new City(N), s = block();
 for (let x = 0; x <= 20; x++) c.roads[12*N+x] = 3;
 assert.ok(applyEdit(c, s, { t: 'track', a: { x: 0, y: 12 }, b: { x: 20, y: 12 } }).ok); assert.equal(s.tracks.length, 21);
 const clear: Edit = { t: 'clear', a: { x: 5, y: 12 }, b: { x: 7, y: 12 } }, pre = beginUndo(c, s, clear)!;
 assert.ok(applyEdit(c, s, clear).ok); const rec = finishUndo(c, s, pre);
 assert.equal(s.tracks.length, 18); assert.ok(!s.tracks.includes(12*N+6));
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok); assert.equal(s.tracks.length, 21); assert.equal(c.roads[12*N+6], 3);
 assert.ok(applyEdit(c, s, { t: 'road', a: { x: 0, y: 12 }, b: { x: 3, y: 12 }, level: 1 }).ok); assert.equal(s.tracks.length, 21, '街道 keeps the track');
 const down: Edit = { t: 'road', a: { x: 10, y: 12 }, b: { x: 13, y: 12 }, level: 2 }, dpre = beginUndo(c, s, down)!;
 assert.ok(applyEdit(c, s, down).ok); const drec = finishUndo(c, s, dpre); assert.equal(s.tracks.length, 17, 'a 小路 cannot hold it');
 assert.ok(applyEdit(c, s, { t: 'undo', rec: drec }).ok); assert.equal(s.tracks.length, 21);
 // Undo of the track itself, and refusing an undo once the track changed since.
 const lay: Edit = { t: 'track', a: { x: 0, y: 12 }, b: { x: 20, y: 12 } }, lpre = beginUndo(c, s, lay)!;
 assert.ok(applyEdit(c, s, lay).ok); const lrec = finishUndo(c, s, lpre); assert.equal(s.tracks.length, 0);
 assert.ok(applyEdit(c, s, { t: 'undo', rec: lrec }).ok); assert.equal(s.tracks.length, 21);
});
test('tram stop: beside a tracked road only, ¥800; a tram line joins tram stops and keeps its mode', () => {
 const c = new City(N), s = block(10000);
 for (let x = 0; x <= 40; x++) c.roads[12*N+x] = 1;
 const no = applyEdit(c, s, { t: 'stop', p: { x: 5, y: 13 }, mode: 'tram' }); assert.equal(no.ok, false); assert.match(no.msg!, /铺了轨道/);
 assert.ok(applyEdit(c, s, { t: 'track', a: { x: 0, y: 12 }, b: { x: 40, y: 12 } }).ok);
 const m0 = s.money, e: Edit = { t: 'stop', p: { x: 5, y: 13 }, mode: 'tram' }, pre = beginUndo(c, s, e)!;
 assert.ok(applyEdit(c, s, e).ok); assert.equal(c.at(5, 13)?.kind, 'tramstop'); assert.equal(s.money, m0-MODES.tram.stopCost);
 assert.equal(finishUndo(c, s, pre).label, '建电车站');
 assert.ok(applyEdit(c, s, { t: 'stop', p: { x: 35, y: 11 }, mode: 'tram' }).ok);
 assert.ok(applyEdit(c, s, { t: 'stop', p: { x: 20, y: 13 } }).ok); // a bus stop
 const ids = [c.at(5, 13)!.id, c.at(20, 13)!.id, c.at(35, 11)!.id];
 assert.equal(applyEdit(c, { ...s, milestone: 2 }, { t: 'line', line: tram(ids, { id: 0 }) }).ok, false, 'locked below 街区');
 const r = applyEdit(c, s, { t: 'line', line: tram(ids, { id: 0, name: '', color: 0 }) }); assert.ok(r.ok); assert.match(r.msg!, /电车的声音/);
 assert.deepEqual(s.lines[0], { id: 1, name: '电车 1 号线', color: TRAM_COLORS[0], stops: [ids[0], ids[2]], mode: 'tram' });
 assert.equal(applyEdit(c, s, { t: 'line', line: bus([ids[0], ids[2]], { id: 0 }) }).ok, false, 'a bus line does not take tram stops');
 // Editing keeps the mode, even if the edit forgets it.
 assert.ok(applyEdit(c, s, { t: 'line', line: { id: 1, name: '电车 1 号线', color: TRAM_COLORS[0], stops: [ids[2], ids[0]] } }).ok); assert.equal(s.lines[0].mode, 'tram');
 assert.ok(applyEdit(c, s, { t: 'vehicles', id: 1, n: 3 }).ok); assert.match(applyEdit(c, s, { t: 'vehicles', id: 1, n: 4 }).msg!, /¥100/);
 const html = lineListHtml(s.lines, null, null); assert.match(html, /class="tram"/); assert.match(html, /电车<\/em>/);
 assert.equal(draftLine({ id: 0, stops: ids, mode: 'tram' }, s.lines, 2).color, TRAM_COLORS[1]);
 assert.match(draftText({ id: 0, stops: [ids[0]], mode: 'tram' }, null), /新电车线路.*电车站/);
});
// An L of streets, as in transit-lines.test.ts: a tram on the west arm, a bus down the east arm.
test('transfers: a tram and a bus that meet share riders, one change at most', () => {
 const c = new City(N);
 for (let x = 0; x <= 60; x++) c.roads[20*N+x] = 1;
 for (let y = 20; y <= 80; y++) c.roads[y*N+60] = 1;
 for (let x = 4; x < 24; x += 2) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let y = 66; y < 80; y += 2) c.place('factory', 61, y);
 c.place('utility', 30, 18);
 const t1 = c.place('tramstop', 14, 21, 2)!, t2 = c.place('tramstop', 58, 21, 2)!, s3 = c.place('stop', 61, 21, 2)!, s4 = c.place('stop', 59, 72, 2)!;
 const tracks = Array.from({ length: 61 }, (_, x) => 20*N+x);
 const plan = planTransit(c, [tram([t1.id, t2.id]), bus([s3.id, s4.id], { id: 2, name: '2 路' })], 1, [], tracks);
 assert.ok(plan.lines.every(l => l.ok)); assert.ok(plan.xfer[1].length > 0);
 const t = commute(c, plan, 28);
 assert.ok(t.transit.riders > 0 && t.transit.transfers === t.transit.riders, `${t.transit.riders} ride, ${t.transit.transfers} change`);
 const trip = new Seats(plan).trip(plan.lines[0].stopRoad[0], plan.lines[1].stopRoad[1])!;
 assert.deepEqual([trip.line, trip.next], [0, 1]);
 // The layer: both routes coloured, each in its own mode's colour.
 const col = routeColors(plan, N*N); assert.equal(col[20*N+30], TRAM_COLORS[0]); assert.equal(col[70*N+60], LINE_COLORS[0]);
});
test('upkeep counts tram stops, track and tram cars; lots along a running tram line are worth a little more', () => {
 const { c, ta, tb, tracks } = corridor();
 const month = (lines: BusLine[], tr: number[]) => { const s = { ...block(), lines, nextLine: 2, tracks: tr }, cc = corridor().c; for (let d = 0; d < 30; d++) step(cc, s); return s.ledger.transit; };
 const bare = month([], []), laid = month([], tracks), run = month([tram([ta, tb])], tracks);
 const stops = 2*MODES.tram.stopUpkeep+2*MODES.bus.stopUpkeep;
 assert.equal(bare, Math.round(stops)); assert.equal(laid, Math.round(stops+tracks.length*TRACK.upkeep));
 assert.equal(run, Math.round(stops+tracks.length*TRACK.upkeep+2*MODES.tram.vehicleUpkeep));
 const s = block(), plain = analyze(c, s), lifted = analyze(c, { ...s, lines: [tram([ta, tb])], tracks });
 const lot = 19*N+45, quietValue = (plain.noise[lot]-lifted.noise[lot])*.12;
 assert.ok(Math.abs(lifted.landValue[lot]-plain.landValue[lot]-TRACK.value-quietValue) < 1e-6);
 assert.equal(lifted.landValue[5*N+5], plain.landValue[5*N+5], 'far away: unchanged');
});
test('save 24: track, tram stops and tram lines are saved; a version-23 save loads with no track, its lines all buses', () => {
 assert.ok(SAVE_VERSION >= 24); // 25: drop needsFrom (#110), see tests/chains.test.ts
 const { c, ta, tb, tracks } = corridor(), s = { ...block(), lines: [tram([ta, tb], { vehicles: 3 })], nextLine: 2, tracks };
 const back = readSave(toStored({ city: c.serialize(), sim: s, savedAt: 1 }));
 assert.deepEqual(back.sim.tracks, tracks); assert.deepEqual(back.sim.lines, s.lines);
 assert.equal(back.city.buildings.find(x => x.id === ta)?.kind, 'tramstop');
 assert.throws(() => readSave(toStored({ city: c.serialize(), sim: { ...s, tracks: [-1] }, savedAt: 1 })));
 assert.throws(() => readSave(toStored({ city: c.serialize(), sim: { ...s, lines: [{ ...s.lines[0], mode: 'airplane' as 'tram' }] }, savedAt: 1 })));
 const { tracks: _t, ...oldSim } = structuredClone({ ...s, lines: [bus([ta, tb])] }), old = { ...toStored({ city: c.serialize(), sim: s, savedAt: 1 }), version: 23, sim: oldSim };
 const up = migrate(structuredClone(old), 24); assert.equal(up.version, 24); assert.deepEqual((up.sim as SimState).tracks, []);
 const g = readSave(structuredClone(old)); assert.deepEqual(g.sim.tracks, []); assert.equal(g.sim.lines[0].mode, undefined);
});
// New for #108 step 2: the corridor town with a tram line instead of the bus (transit-lines.test.ts pins the bus one).
// Re-pinned for #111 step 3 (age-differentiated workforce, service loads, commodity demand, and 5-need happiness weights):
// was { h: 4006968510, pop: 70, money: 49869, rng: 824466515 }.
// Re-pinned for #111 step 4 (household savings drawdown and wealth tier modifiers): was { h: 3708320632, pop: 70, money: 49848, rng: -398659272 }.
test('fingerprint: a corridor town with one tram line, 60 days', () => {
 FESTIVAL.effects = false;
 try {
  const { c, ta, tb, tracks } = corridor(), s = { ...newState(7), money: 50000, milestone: 3, lines: [tram([ta, tb])], nextLine: 2, tracks };
  let h = 0;
  for (let d = 0; d < 60; d++) { step(c, s);
   const v = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
   for (const ch of v) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; }
 // #112 step 5: above-¥30,000 balances now earn reserve interest; #233 B.2 adds remainder accumulation, captive share & tram corridor calibration (pop & rng unchanged).
  assert.deepEqual({ h, pop: s.pop, money: s.money, rng: s.rng }, { h: 2252639395, pop: 83, money: 50110, rng: -1725062204 });
 } finally { FESTIVAL.effects = true; }
});
