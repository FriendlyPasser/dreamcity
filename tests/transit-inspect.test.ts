import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { newState, pinFree, ROAD_REACH, step } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { decodeSaveFile, encodeSaveFile } from '../src/savefile';
import { computeTraffic, roadAccess } from '../src/traffic';
import { planTransit } from '../src/transit';
import { emptyLine, inspectLine } from '../src/transitinspect';
import { emptyLineAt, inspectionHtml } from '../src/transitui';

function scenario() {
 const city = new City(64), n = city.size, road = (x: number, y: number) => y*n+x;
 for (let x = 5; x <= 40; x++) city.roads[road(x, 20)] = 1;
 const home = city.place('home', 8, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const work = city.place('shop', 34, 21, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const [first, far, near] = [5, 40, 36].map(x => city.place('stop', x, 19)!.id);
 const line = { id: 7, name: '空驶测试线', color: 0, vehicles: 1, stops: [first, far] };
 const inspect = (stops: number[], utility = new Float32Array(n*n).fill(1), day = 0, stopEditDay?: number) => {
  const plan = planTransit(city, [{ ...line, stops }]);
  const traffic = computeTraffic(city, roadAccess(city, ROAD_REACH), undefined, 0, undefined, undefined, plan);
  return { plan, traffic, data: inspectLine(city, plan, 0, traffic, ROAD_REACH, utility, day, { ...line, stops, stopEditDay }) };
 };
 return { city, road, home, work, line, first, far, near, inspect };
}

test('catchment follows the same road access as commuters and changes when a stop is replaced', () => {
 const { city, road, home, work, first, far, near, inspect } = scenario();
 city.terrain[road(6, 18)] = WATER;
 city.roads[road(6, 17)] = 1;
 city.place('shop', 7, 17);
 const before = inspect([first, far]);
 assert.equal(emptyLine(before.plan, before.traffic.transit.lines, 7), 0);
 assert.equal(emptyLineAt(before.plan, [0], road(25, 20), undefined, null), 7);
 assert.equal(emptyLineAt(before.plan, [1], road(25, 20), undefined, null), null);
 assert.equal(emptyLineAt(before.plan, [0], -1, far, null), 7);
 assert.equal(emptyLine(before.plan, [], 7), -1);
 assert.equal(before.data.line.near.has(road(6, 17)), false);
 assert.ok(before.data.stops[0].workers > 0);
 assert.equal(before.data.stops[1].jobs, 0);
 assert.deepEqual(before.data.buildings.map(e => [e.b.id, e.home, e.work]), [[home.id, true, false]]);
 assert.match(inspectionHtml(before.data).details, /岗位端未接到岗位/);
 const after = inspect([first, near]);
 assert.equal(after.data.stops[0].workers, before.data.stops[0].workers);
 assert.equal(after.data.stops[1].jobs, 12);
 assert.deepEqual(after.data.buildings.map(e => [e.b.id, e.home, e.work]), [[home.id, true, false], [work.id, false, true]]);
});

test('underground clicks only hit visible metro lines, while surface clicks can cycle through both', () => {
 const { first, near, road, inspect } = scenario();
 const { plan } = inspect([first, near]);
 const overlapping = { ...plan, lines: [plan.lines[0], { ...plan.lines[0], id: 8, kind: 'metro' as const }] };
 const tile = road(25, 20);
 assert.equal(emptyLineAt(overlapping, [0, 0], tile, undefined, null), 7);
 assert.equal(emptyLineAt(overlapping, [0, 0], tile, undefined, 7), 8);
 assert.equal(emptyLineAt(overlapping, [0, 0], tile, undefined, null, true), 8);
 assert.equal(emptyLineAt(overlapping, [0, 1], tile, undefined, null, true), null);
});

test('the direct line is compared only against an observed commute, with an unknown fallback', () => {
 const { first, near, inspect } = scenario();
 const { data, traffic, plan } = inspect([first, near]);
 assert.equal(data.example?.transit, false);
 assert.ok(data.example!.minutes < data.example!.direct);
 assert.match(inspectionHtml(data).details, /开车更快/);
 const { from, to, minutes, direct } = data.example!;
 assert.ok(inspectionHtml(data).summary.includes(`${from}→${to} · 开车 ${minutes}/${direct} 分`));
 assert.ok(inspectionHtml({ ...data, example: { ...data.example!, transit: true } }).summary.includes(`${from}→${to} · 其他线路 ${minutes}/${direct} 分`));
 const unknown = { ...data, example: null };
 assert.match(inspectionHtml(unknown).details, /现有通勤数据不足以解释/);
 assert.equal(emptyLine({ ...plan, lines: plan.lines.map(l => ({ ...l, ok: false })) }, traffic.transit.lines, 7), -1);
});

test('few jobs, no utilities, and a same-day stop edit appear together', () => {
 const { city, road, home, work, first, near, inspect } = scenario();
 home.floors = 3;
 work.occ = .15;
 const vacant = city.place('home', 37, 21)!;
 vacant.occ = 0;
 const utility = new Float32Array(city.size**2).fill(1);
 utility[road(vacant.x, vacant.y)] = 0;
 utility[road(work.x, work.y)] = 0;
 utility[road(home.x, home.y)] = .5;
 const today = inspect([first, near], utility, 5, 5).data;
 assert.equal(today.jobs, 2);
 assert.equal(today.unserved, 2);
 assert.equal(today.editedToday, true);
 assert.match(inspectionHtml(today).summary, /刚改站 · 未过一天[\s\S]*岗位少 2[\s\S]*缺水电 2/);
 assert.doesNotMatch(inspectionHtml(today).summary, /原因不明/);
 const tomorrow = inspect([first, near], utility, 6, 5).data;
 assert.doesNotMatch(inspectionHtml(tomorrow).summary, /刚改站/);
 assert.match(inspectionHtml(tomorrow).summary, /岗位少 2[\s\S]*缺水电 2/);
});

test('only a stop change records its day; it survives saving and undo records the new change', () => {
 const { city, line, first, near, far } = scenario(), sim = newState();
 sim.free = 1; pinFree(sim);
 sim.lines = [line]; sim.nextLine = 8;
 const unchanged: Edit = { t: 'line', line };
 assert.equal(applyEdit(city, sim, unchanged).ok, true);
 assert.equal(sim.lines[0].stopEditDay, undefined);
 const move: Edit = { t: 'line', line: { ...line, stops: [first, near] } };
 const pre = beginUndo(city, sim, move)!;
 assert.equal(applyEdit(city, sim, move).ok, true);
 const rec = finishUndo(city, sim, pre);
 assert.equal(sim.lines[0].stopEditDay, sim.day);
 const saved = decodeSaveFile(encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 }));
 assert.equal(saved.sim.lines[0].stopEditDay, sim.day);
 step(city, sim);
 assert.equal(applyEdit(city, sim, move).ok, true);
 assert.notEqual(sim.lines[0].stopEditDay, sim.day);
 assert.equal(applyEdit(city, sim, { t: 'undo', rec }).ok, true);
 assert.deepEqual(sim.lines[0].stops, [first, far]);
 assert.equal(sim.lines[0].stopEditDay, sim.day);
});
