import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { ROAD_REACH } from '../src/sim';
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
 const inspect = (stops: number[]) => {
  const plan = planTransit(city, [{ ...line, stops }]);
  const traffic = computeTraffic(city, roadAccess(city, ROAD_REACH), undefined, 0, undefined, undefined, plan);
  return { plan, traffic, data: inspectLine(city, plan, 0, traffic, ROAD_REACH) };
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
 assert.match(inspectionHtml(before.data), /岗位端未接到岗位/);
 const after = inspect([first, near]);
 assert.equal(after.data.stops[0].workers, before.data.stops[0].workers);
 assert.equal(after.data.stops[1].jobs, 12);
 assert.deepEqual(after.data.buildings.map(e => [e.b.id, e.home, e.work]), [[home.id, true, false], [work.id, false, true]]);
});

test('the direct line is compared only against an observed commute, with an unknown fallback', () => {
 const { first, near, inspect } = scenario();
 const { data, traffic, plan } = inspect([first, near]);
 assert.equal(data.example?.transit, false);
 assert.ok(data.example!.minutes < data.example!.direct);
 assert.match(inspectionHtml(data), /开车更快/);
 const unknown = { ...data, example: null };
 assert.match(inspectionHtml(unknown), /现有通勤数据不足以解释/);
 assert.equal(emptyLine({ ...plan, lines: plan.lines.map(l => ({ ...l, ok: false })) }, traffic.transit.lines, 7), -1);
});
