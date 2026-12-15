import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo } from '../src/core';
import { newState, step, analyze, census, type SimState } from '../src/sim';
import { densityScenario } from '../src/balance';
import { computeTraffic, roadAccess, congestedCost, loadOf } from '../src/traffic';
import { ROAD_LEVELS, levelCost } from '../src/roads';
import { applyEdit, beginUndo, finishUndo, roadPlan } from '../src/edits';
import { readSave, loadCity, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { FESTIVAL } from '../src/festivals';
import type { IncidentDispatch } from '../src/incidents';

// Road levels (#57). 街道 keeps the old road numbers, so every existing city (all roads = 1) runs exactly as before.
// Fingerprints recorded on main before levels landed (b40831d): a hash of pop, jobs, money, rng, commute, happiness and building
// count after every one of 90 days.
function fingerprint(c: City, s: SimState, days: number, dispatch?: IncidentDispatch) {
 let h = 0;
 for (let d = 0; d < days; d++) {
  step(c, s, true, undefined, dispatch);
  const v = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
  for (const ch of v) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
 }
 return { h, pop: s.pop, money: s.money, rng: s.rng };
}
test('road levels: cities of plain 街道 simulate deterministically day by day', () => {
 // The demo's own numbers were re-recorded when its layout changed (#80): the layout from before that change still gives
 // { h: 3973977702, pop: 835, money: 33658, rng: -571578819 } on the same sim.
 // Festivals (#82) add money and mood on their days; with their effects off the old numbers hold (tests/festivals.test.ts).
 // Re-pinned for step 2 of #103 (daily goods and appliances): the demo was { h: 772985296, pop: 827, money: 31820 } (it now
 // also buys daily goods, same pop and rng), the high-density street { h: 1212970865, pop: 504, money: 30421,
 // rng: -2100615452 } (its towers now also want daily goods and appliances).
 // Re-pinned for step 3 of #103 (wages, tax on income, shop books): the demo was { h: 3163113752, pop: 827, money: 31653 } (same
 // rng), the high-density street { h: 4048988118, pop: 471, money: 30103, rng: 1692970694 }.
 // Re-pinned for step 4 of #103 (freight: trucks count on the roads the commute uses): the demo was { h: 1056618398, pop: 839,
 // money: 31539 } (same pop and rng), the high-density street { h: 2927827323, pop: 494, money: 29937, rng: 1199641138 }.
 // Re-pinned for #111 step 3 (age-differentiated service loads, workforce, commodity demand, and 5-need happiness weights): the demo
 // was { h: 2766355291, pop: 839, money: 31537, rng: -572905870 }, the high-density street { h: 775294987, pop: 501, money: 29946, rng: -1698127696 }.
 // Re-pinned for #111 step 4 (household savings drawdown and wealth tier modifiers): demo stayed { h: 4017029987, pop: 843, money: 31541, rng: -572905870 },
 // the high-density street was { h: 897131367, pop: 456, money: 30177, rng: -1042736382 }.
 FESTIVAL.effects = false;
 try {
  // Re-pinned: residential floor upgrades keep headcount (new rooms fill via newcomers). The demo was { h: 245989885, pop: 831, money: 30433, rng: -1683171937 }. The high-density street is unchanged.
  // Rotating emergency response estimates changes the daily happiness series (#358).
  assert.deepEqual(fingerprint(createDemo(), newState(7), 90, () => 0), { h: 536655905, pop: 864, money: 29743, rng: 1790919090 });
  const d = densityScenario('high', { twoSided: true, seed: 7 });
  assert.deepEqual(fingerprint(d.city, d.sim, 90, () => 0), { h: 3272919184, pop: 888, money: 30275, rng: -1938504922 });
 } finally { FESTIVAL.effects = true; }
});
test('road levels: an old (version 6) save loads as all 街道 and keeps running day by day like the original', () => {
 const c = createDemo(), s = newState(7); for (let d = 0; d < 20; d++) step(c, s);
 const old = { ...toStored({ city: c.serialize(), sim: structuredClone(s), savedAt: 1 }), version: 6 };
 old.city = { ...old.city, roads: Array.from(old.city.roads) as unknown as Uint8Array };
 const g = readSave(old), { city } = loadCity(g, 0);
 s.rawFreight = newState().rawFreight;
 assert.ok(city.roads.every(v => v === 0 || v === 1), 'only 街道');
 assert.deepEqual(fingerprint(city, g.sim, 40), fingerprint(City.from(c.serialize()), s, 40));
 assert.ok(SAVE_VERSION >= 7);
});
test('road levels: capacity, free-flow speed, cost and upkeep per level', () => {
 const [lane, street, avenue] = [ROAD_LEVELS[2], ROAD_LEVELS[1], ROAD_LEVELS[3]];
 assert.equal(street.capacity, 80); assert.equal(lane.capacity, street.capacity/2); assert.equal(avenue.capacity, street.capacity*2);
 assert.ok(lane.cost < street.cost && street.cost < avenue.cost);
 assert.ok(lane.upkeep < street.upkeep && street.upkeep < avenue.upkeep);
 assert.ok(lane.noise < street.noise && street.noise < avenue.noise);
 // Free flow: 大道 is faster, 小路 slower; each level slows down at its own capacity.
 assert.ok(congestedCost(0, 3) < congestedCost(0, 1) && congestedCost(0, 1) === 1 && congestedCost(0, 2) > 1);
 for (const l of [1, 2, 3]) {
  const cap = ROAD_LEVELS[l as 1].capacity, free = congestedCost(0, l);
  assert.ok(congestedCost(cap*.5, l)/free < 1.02, `level ${l} is free at half capacity`);
  assert.ok(congestedCost(cap*2, l)/free > 3, `level ${l} jams at twice capacity`);
 }
 // 120 commuters jam a 小路, slow a 街道 and barely touch a 大道.
 assert.ok(congestedCost(120, 2) > congestedCost(120, 1) && congestedCost(120, 1) > congestedCost(120, 3)*1.3);
 assert.equal(levelCost(0, 3), avenue.cost); assert.equal(levelCost(1, 3), avenue.cost-street.cost); assert.equal(levelCost(3, 1), 0);
 const c = new City(16); c.roads[0] = 1; c.roads[1] = 2; c.roads[2] = 3;
 assert.deepEqual([census(c).roads, census(c).roadUpkeep], [3, street.upkeep+lane.upkeep+avenue.upkeep]);
});
// Homes on the west end of one street, workshops on the east end (as in traffic.test.ts).
function corridor() {
 const c = new City(128);
 for (let x = 0; x <= 70; x++) c.roads[20*128+x] = 1;
 for (let x = 10; x < 30; x += 2) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let x = 60; x < 70; x += 2) c.place('factory', x, 21);
 c.place('utility', 32, 18);
 return c;
}
test('road levels: upgrading a jammed corridor to 大道 clears the congestion layer and shortens commutes', () => {
 const residents = () => 28, jammed = corridor(), before = computeTraffic(jammed, roadAccess(jammed, 3), residents);
 const wide = corridor(); for (let x = 0; x <= 70; x++) wide.roads[20*128+x] = 3;
 const after = computeTraffic(wide, roadAccess(wide, 3), residents), mid = 20*128+45;
 assert.ok(loadOf(jammed.roads, before.flow, mid) > 1.5, 'the 街道 corridor is jammed');
 assert.ok(loadOf(wide.roads, after.flow, mid) < loadOf(jammed.roads, before.flow, mid)*.6, 'the 大道 reads far less full');
 assert.ok(after.avgCommute < before.avgCommute*.8, `${after.avgCommute} vs ${before.avgCommute}`);
 // A 小路 corridor is worse than either.
 const narrow = corridor(); for (let x = 0; x <= 70; x++) narrow.roads[20*128+x] = 2;
 assert.ok(computeTraffic(narrow, roadAccess(narrow, 3), residents).avgCommute > before.avgCommute);
});
test('road levels: noise and land value follow the level', () => {
 const at = (l: number) => { const c = new City(64); for (let x = 0; x < 64; x++) c.roads[30*64+x] = l; const a = analyze(c, newState()); return { noise: a.noise[31*64+20], lv: a.landValue[31*64+20] }; };
 const lane = at(2), street = at(1), avenue = at(3);
 assert.ok(lane.noise < street.noise && street.noise < avenue.noise);
 assert.ok(lane.lv > street.lv && street.lv > avenue.lv);
});
test('road levels: dragging over roads upgrades or downgrades them, paying only the difference, and undo restores the level', () => {
 const c = new City(32), s = newState(); s.money = 1000;
 for (let x = 0; x < 10; x++) c.roads[5*32+x] = 1;
 // A 大道 over the street plus two fresh tiles: 10 upgrades at the difference, 2 new tiles at full price.
 const plan = roadPlan(c, s.money, { x: 0, y: 5 }, { x: 11, y: 5 }, 3);
 assert.equal(plan.changed.length, 10); assert.equal(plan.fresh.length, 2);
 assert.equal(plan.cost, 10*(ROAD_LEVELS[3].cost-ROAD_LEVELS[1].cost)+2*ROAD_LEVELS[3].cost);
 const e = { t: 'road' as const, a: { x: 0, y: 5 }, b: { x: 11, y: 5 }, level: 3 as const }, pre = beginUndo(c, s, e)!;
 assert.ok(applyEdit(c, s, e).ok);
 const rec = finishUndo(c, s, pre);
 assert.equal(s.money, 1000-plan.cost);
 for (let x = 0; x < 12; x++) assert.equal(c.roads[5*32+x], 3);
 assert.equal(applyEdit(c, s, e).ok, false, 'already a 大道');
 // Downgrading is free.
 const down = { t: 'road' as const, a: { x: 0, y: 5 }, b: { x: 3, y: 5 }, level: 2 as const }, preDown = beginUndo(c, s, down)!, money = s.money;
 assert.ok(applyEdit(c, s, down).ok); assert.equal(s.money, money);
 const recDown = finishUndo(c, s, preDown);
 assert.ok(applyEdit(c, s, { t: 'undo', rec: recDown }).ok);
 for (let x = 0; x < 4; x++) assert.equal(c.roads[5*32+x], 3);
 assert.ok(applyEdit(c, s, { t: 'undo', rec }).ok);
 assert.equal(s.money, 1000);
 for (let x = 0; x < 10; x++) assert.equal(c.roads[5*32+x], 1);
 assert.equal(c.roads[5*32+10], 0); assert.equal(c.roads[5*32+11], 0);
 // The edit without a level is the old 街道 edit.
 assert.equal(applyEdit(c, s, { t: 'road', a: { x: 0, y: 7 }, b: { x: 3, y: 7 } }).ok, true); assert.equal(c.roads[7*32+2], 1);
});
test('road levels: levels survive save files, export and import', () => {
 const c = createDemo(), s = newState(3);
 for (let x = 60; x < 70; x++) c.roads[63*c.size+x] = c.roads[63*c.size+x] ? 3 : c.roads[63*c.size+x];
 c.roads[0] = 2;
 c.roads[1] = 4;
 const text = encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 5 }), g = decodeSaveFile(text), back = loadCity(g, 0).city;
 assert.deepEqual(Array.from(back.roads), Array.from(c.roads));
 const bad = { ...toStored({ city: c.serialize(), sim: s, savedAt: 1 }) }; bad.city = { ...bad.city, roads: c.roads.slice() }; bad.city.roads[1] = 5;
 assert.throws(() => readSave(bad), /道路数据/);
});
