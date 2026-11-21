import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { newState, analyze, census, transitUpkeep } from '../src/sim';
import { applyEdit, beginUndo, finishUndo } from '../src/edits';
import { planTransit, stopRoad, Seats, busFlow, MODES, FERRY_COLORS, colorsOf, type BusLine } from '../src/transit';
import { computeTraffic, roadAccess, roadComponents } from '../src/traffic';
import { draftLine, draftText, lineListHtml, routeColors } from '../src/transitui';
import { readSave, toStored } from '../src/savefile';
import { MILESTONES, unlockLevel } from '../src/progress';

const N = 128;
function river(bridge = false, remoteJob = false) {
 const c = new City(N), s = newState(); s.money = 1e6; s.milestone = unlockLevel('ferry');
 for (let y = 0; y < N; y++) for (let x = 40; x < 80; x++) c.terrain[y*N+x] = WATER;
 for (let x = 0; x < N; x++) if (x < 40 || x >= 80) c.roads[20*N+x] = 1;
 if (bridge) {
  for (let y = 20; y <= 100; y++) { c.roads[y*N+30] = 1; c.roads[y*N+90] = 1; }
  for (let x = 30; x <= 90; x++) c.roads[100*N+x] = 1;
 }
 const a = c.place('pier', 38, 21)!, b = c.place('pier', 80, 21)!;
 const home = c.place('home', 34, 18, 0, 0, { w: 2, d: 2, floors: 20 })!;
 c.place('factory', remoteJob ? 110 : 80, 18, 0, 0, { w: 2, d: 2, floors: 20 });
 const line: BusLine = { id: 1, name: '渡轮 1 号线', color: FERRY_COLORS[0], mode: 'ferry', stops: [a.id, b.id], vehicles: 2 };
 return { c, s, a, b, home, line };
}
const commute = (c: City, plan?: ReturnType<typeof planTransit>) => computeTraffic(c, roadAccess(c, 3), () => 10000, 3, undefined, roadComponents(c), plan);

test('ferry mode: 80 seats, slower than bus, no road use or PCU, dearer vehicles, unlocked at 河港', () => {
 const f = MODES.ferry;
 assert.equal(f.name, '渡轮'); assert.equal(f.capacity, 80); assert.ok(f.tileMinutes > MODES.bus.tileMinutes);
 assert.equal(f.usesRoad, false); assert.equal(f.pcu, 0); assert.equal(f.jam, 0);
 assert.ok(f.vehicleUpkeep > MODES.bus.vehicleUpkeep); assert.deepEqual(colorsOf('ferry'), FERRY_COLORS);
 assert.equal(MILESTONES[unlockLevel('ferry')].name, '河港'); assert.equal(MILESTONES[unlockLevel('ferry')].pop, 3000);
});
test('two piers across a river without a bridge: commuters ride water BFS, with road walking catchments', () => {
 const { c, a, b, line, home } = river(), plan = planTransit(c, [line]), l = plan.lines[0];
 assert.ok(l.ok, l.why); assert.equal(stopRoad(c, a.id), 20*N+38); assert.equal(stopRoad(c, b.id), 20*N+80);
 assert.ok(l.path.every(i => c.terrain[i] === WATER && !c.roads[i]));
 assert.ok(l.path.every((i, k) => !k || Math.abs(i-l.path[k-1]) === 1 || Math.abs(i-l.path[k-1]) === N));
 assert.equal(commute(c).commuters, 0);
 const traffic = commute(c, plan), jobs = traffic.employment.homes.get(home.id)!;
 assert.ok(traffic.transit.riders > 0); assert.equal(traffic.commuters, traffic.transit.riders);
 assert.equal(jobs.commuting+jobs.jobless+jobs.internal, jobs.workers);
 const flow = new Float32Array(N*N); busFlow(plan, flow); assert.ok(flow.every(v => v === 0));
 assert.equal(transitUpkeep(0, plan), l.buses*MODES.ferry.vehicleUpkeep);
 assert.equal(census(c).freightUpkeep, 2*MODES.ferry.stopUpkeep);
 const colors = routeColors(plan, N*N); assert.equal(colors[l.path[0]], line.color);
});
test('a full ferry leaves overflow driving on the available road detour, with no lost commuters', () => {
 const { c, line } = river(true), plan = planTransit(c, [line]), none = commute(c), traffic = commute(c, plan);
 assert.equal(traffic.transit.riders, plan.lines[0].capacity);
 assert.equal(traffic.commuters, none.commuters);
 assert.equal(traffic.trips.reduce((sum, t) => sum+t.n, 0)+traffic.transit.riders, traffic.commuters);
 assert.ok(traffic.trips.length > 0); assert.ok(traffic.flow[100*N+60] > 0);
 assert.equal(traffic.flow[plan.lines[0].path[10]], 0);
});
test('ferry refuses missing piers and disconnected water; terrain changes invalidate cached plans', () => {
 const { c, s, line } = river();
 assert.equal(planTransit(c, [{ ...line, stops: [] }]).lines[0].why, '至少要两个客运码头');
 assert.equal(planTransit(c, [{ ...line, stops: [line.stops[0]] }]).lines[0].why, '至少要两个客运码头');
 s.lines = [line]; s.nextLine = 2;
 assert.ok(analyze(c, s).transit.plan.lines[0].ok);
 for (let y = 0; y < N; y++) c.terrain[y*N+60] = 0;
 const p = planTransit(c, [line]).lines[0];
 assert.equal(p.ok, false); assert.equal(p.why, '有两个码头之间没有水路相连');
 assert.equal(analyze(c, s).transit.plan.lines[0].ok, false);
 assert.equal(applyEdit(c, s, { t: 'line', line: { ...line, id: 0 } }).msg, p.why);
});
for (const mode of ['bus', 'tram'] as const) test(`ferry ↔ ${mode}: existing one-change logic carries commuters between separate road networks`, () => {
 const { c, line } = river(false, true), kind = mode === 'tram' ? 'tramstop' : 'stop';
 const a = c.place(kind, 81, 19)!, b = c.place(kind, 110, 21)!;
 const other: BusLine = { id: 2, name: '接驳线', color: FERRY_COLORS[1], stops: [a.id, b.id], ...(mode === 'tram' ? { mode } : {}) };
 const tracks = mode === 'tram' ? Array.from({ length: 48 }, (_, x) => 20*N+80+x) : [];
 const plan = planTransit(c, [line, other], 1, [], tracks), seats = new Seats(plan);
 for (const [from, to] of [[20*N+34, 20*N+110], [20*N+110, 20*N+34]]) {
  const trip = seats.trip(from, to); assert.ok(trip); assert.ok(trip.next >= 0);
  assert.ok(seats.board(from, to, 100, Infinity));
 }
 assert.ok(seats.transfers > 0); assert.equal(seats.riders[0], seats.riders[1]);
 const traffic = commute(c, plan); assert.ok(traffic.transit.transfers > 0);
 assert.equal(traffic.transit.transfers, traffic.transit.riders);
});
test('ferry edits, free-build unlock, save round-trip, undo and line-tool helpers retain ferry mode', () => {
 const { c, s, line } = river(), edit = { t: 'line' as const, line: { ...line, id: 0, name: '' } };
 assert.match(applyEdit(c, { ...s, milestone: unlockLevel('ferry')-1 }, edit).msg!, /渡轮.*3000/);
 assert.ok(applyEdit(c, { ...s, milestone: 0, free: 1, lines: [] }, edit).ok);
 const pre = beginUndo(c, s, edit)!; assert.ok(applyEdit(c, s, edit).ok);
 const rec = finishUndo(c, s, pre), saved = readSave(toStored({ city: c.serialize(), sim: s, savedAt: 1 }));
 assert.equal(saved.sim.lines[0].mode, 'ferry'); assert.match(saved.sim.lines[0].name, /渡轮/);
 assert.ok(planTransit(City.from(saved.city), saved.sim.lines).lines[0].ok);
 const draft = { id: 0, stops: line.stops, mode: 'ferry' as const }, out = draftLine(draft, [], 1);
 assert.equal(out.mode, 'ferry'); assert.ok(FERRY_COLORS.includes(out.color)); assert.match(draftText(draft, null), /客运码头/);
 assert.match(lineListHtml(s.lines, planTransit(c, s.lines), [0]), /渡轮/);
 assert.ok(applyEdit(c, s, { t: 'line', line: { ...s.lines[0], mode: undefined } }).ok); assert.equal(s.lines[0].mode, 'ferry');
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok); assert.equal(s.lines.length, 0);
});
