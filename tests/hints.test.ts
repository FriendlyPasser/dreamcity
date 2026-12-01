import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER } from '../src/core';
import { analyze, newState, ROAD_REACH, SERVICE_LOAD, POLLUTED_LOT } from '../src/sim';
import { createNew, BRIDGE_EXTRA } from '../src/terrain';
import { TUTORIAL, MILESTONES, unlockLevel } from '../src/progress';
import { ROAD_LEVELS } from '../src/roads';
import { TRACK } from '../src/transit';
import { carCapacity } from '../src/traffic';
import { dueHints, helpParagraphs, HINT_ORDER, HINT_GAP_DAYS, HINT_QUIET_MS, hintReady } from '../src/hints';

const N = 64;
const road = (c: City, x0: number, y0: number, x1: number, y1: number) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y * c.size + x] = 1;
};

test('tutorial step 2 explains outside road connection', () => {
  assert.match(TUTORIAL[1].body, /城外/);
});

test('dueHints suppresses output during demo, tutorial, missing analysis, or seen ids', () => {
  const c = new City(N);
  road(c, 5, 10, 15, 10);
  c.place('home', 6, 8);
  const s = newState(0);
  s.tutorial = -1;
  const a = analyze(c, s);

  assert.equal(dueHints({ city: c, sim: s, analysis: a })[0]?.id, 'outside');
  assert.deepEqual(dueHints({ city: c, sim: s, analysis: a, demo: true }), []);
  assert.deepEqual(dueHints({ city: c, sim: s, analysis: null }), []);
  const sTut = newState(0);
  sTut.tutorial = 0;
  assert.deepEqual(dueHints({ city: c, sim: sTut, analysis: a }), []);
  assert.equal(dueHints({ city: c, sim: s, analysis: a, seen: new Set(['outside']) }).find(h => h.id === 'outside'), undefined);
});

test('all 8 contextual hints trigger with valid targets in priority order', () => {
  // 1. outside
  {
    const c = new City(N);
    road(c, 8, 12, 16, 12);
    c.place('home', 10, 10);
    const s = newState(0); s.tutorial = -1;
    const hints = dueHints({ city: c, sim: s, analysis: analyze(c, s) });
    assert.equal(hints[0]?.id, 'outside');
    assert.equal(hints[0]?.target.tool, 'road');
    assert.ok(hints[0]?.target.spot);
  }

  // 2. expand (with open area >= 70% used and expansion quota available)
  {
    const c = createNew(N, { preset: 'plain', seed: 1 });
    const s = newState(0); s.tutorial = -1; s.milestone = 2;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (c.isOpen(x, y) && c.terrain[y * N + x] !== WATER && !c.roads[y * N + x]) c.zones[y * N + x] = 1;
    }
    const hints = dueHints({ city: c, sim: s, analysis: analyze(c, s) });
    const expand = hints.find(h => h.id === 'expand');
    assert.ok(expand, 'expand hint triggers when open blocks >= 70% used');
    assert.equal(expand.target.expand, true);
  }

  // 3. food
  {
    const c = new City(N);
    road(c, 0, 20, 30, 20);
    const home = c.place('home', 10, 18)!;
    const s = newState(0); s.tutorial = -1; s.pop = 100; s.day = 5;
    s.food = { ...s.food, need: 100, sold: 20 };
    const a = analyze(c, s);
    a.supply[home.y * N + home.x] = 0.2;
    const food = dueHints({ city: c, sim: s, analysis: a, foodLowDays: 3 }).find(h => h.id === 'food');
    assert.ok(food, 'food hint triggers on sustained shortage');
    assert.equal(food.target.layer, 'supply');
    assert.equal(food.target.tool, 'zoneI');
    assert.ok(food.target.spot);
  }

  // 4. road & 5. bus
  {
    const c = new City(N);
    road(c, 0, 20, 30, 20);
    const i = 20 * N + 10;
    const s = newState(0); s.tutorial = -1;
    s.milestone = unlockLevel('bus');
    s.commute = 25;
    const a = analyze(c, s);
    a.traffic.flow[i] = carCapacity(c.roads[i]) * 2;
    const hints = dueHints({ city: c, sim: s, analysis: a });
    const roadHint = hints.find(h => h.id === 'road');
    const busHint = hints.find(h => h.id === 'bus');
    assert.ok(roadHint, 'road hint triggers on overloaded street');
    assert.equal(roadHint.target.tool, 'road');
    assert.equal(roadHint.target.layer, 'traffic');
    assert.ok(roadHint.target.spot);
    assert.ok(busHint, 'bus hint triggers once bus is unlocked with high commute/traffic');
    assert.equal(busHint.target.tool, 'transit');
    assert.equal(busHint.target.layer, 'transit');
    assert.ok(hints.indexOf(roadHint) < hints.indexOf(busHint), 'respects HINT_ORDER priority');
  }

  // 6. bridge
  {
    const c = new City(N);
    road(c, 0, 20, 10, 20);
    c.terrain[20 * N + 11] = WATER;
    const s = newState(0); s.tutorial = -1;
    const bridge = dueHints({ city: c, sim: s, analysis: analyze(c, s) }).find(h => h.id === 'bridge');
    assert.ok(bridge, 'bridge hint triggers when road stops near water without a bridge');
    assert.equal(bridge.target.tool, 'road');
    assert.ok(bridge.target.spot);
  }

  // 7. highrise
  {
    const c = new City(N);
    road(c, 0, 20, 20, 20);
    c.place('highrise', 8, 17);
    const school = c.place('school', 12, 18)!;
    const s = newState(0); s.tutorial = -1; s.pop = 450;
    const a = analyze(c, s);
    a.serviceLoad.school = { residents: 600, capacity: SERVICE_LOAD.school!, share: 0.6, groups: [] };
    const highrise = dueHints({ city: c, sim: s, analysis: a }).find(h => h.id === 'highrise');
    assert.ok(highrise, 'highrise hint triggers on high-density home or overloaded service');
    assert.equal(highrise.target.layer, 'school');
    assert.equal(highrise.target.service, 'school');
    assert.deepEqual(highrise.target.spot, { x: school.x, y: school.y, w: school.w, d: school.d, tx: school.x, ty: school.y, tiles: school.w * school.d, id: school.id });
  }

  // 8. pollution
  {
    const c = new City(N);
    road(c, 0, 20, 20, 20);
    const home = c.place('home', 8, 18)!;
    const s = newState(0); s.tutorial = -1;
    const a = analyze(c, s);
    a.pollution[home.y * N + home.x] = POLLUTED_LOT + 0.05;
    const pollution = dueHints({ city: c, sim: s, analysis: a }).find(h => h.id === 'pollution');
    assert.ok(pollution, 'pollution hint triggers when home sits in workshop pollution');
    assert.equal(pollution.target.layer, 'pollution');
    assert.equal(pollution.target.tool, 'tree');
    assert.ok(pollution.target.spot);
  }

  assert.deepEqual(HINT_ORDER, ['outside', 'expand', 'food', 'road', 'bus', 'bridge', 'highrise', 'pollution']);
});

test('hintReady allows the first hint, then waits for quiet time and game days together', () => {
 const loadedAt = 10_000, closedAt = 20_000;
 assert.equal(hintReady({ loadedAt, closedDay: null, closedAt: null }, 0, loadedAt), true);
 const pace = { loadedAt, closedDay: 100, closedAt };
 assert.equal(hintReady(pace, 100+HINT_GAP_DAYS, loadedAt+HINT_QUIET_MS-1), false, 'within five real minutes');
 assert.equal(hintReady(pace, 100+HINT_GAP_DAYS-1, loadedAt+HINT_QUIET_MS), false, 'before thirty game days');
 assert.equal(hintReady(pace, 100+HINT_GAP_DAYS, loadedAt+HINT_QUIET_MS), true, 'both boundaries met');
 assert.equal(hintReady(pace, 100+HINT_GAP_DAYS+10, loadedAt+HINT_QUIET_MS+10), true);
});

test('helpParagraphs stays synced with live simulation constants', () => {
  const help = helpParagraphs();
  const joined = [help.lead, ...help.items.map(i => `${i.title}:${i.body}`), help.foot].join('\n');
  assert.ok(joined.includes(`${ROAD_REACH} 格`));
  assert.ok(joined.includes(`¥${ROAD_LEVELS[2].cost}/格`));
  assert.ok(joined.includes(`¥${ROAD_LEVELS[1].cost}/格`));
  assert.ok(joined.includes(`¥${ROAD_LEVELS[3].cost}/格`));
  assert.ok(joined.includes(`¥${BRIDGE_EXTRA}`));
  assert.ok(joined.includes(`${SERVICE_LOAD.police} 人`));
  assert.ok(joined.includes(`${SERVICE_LOAD.school} 人`));
  assert.ok(joined.includes(`${MILESTONES[unlockLevel('bus')].pop} 人`));
  assert.ok(joined.includes(`${MILESTONES[unlockLevel('tram')].pop} 人`));
  assert.ok(joined.includes(`¥${TRACK.cost}/格`));
});
