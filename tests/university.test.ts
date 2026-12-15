import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, specs } from '../src/core';
import { newState, analyze, census, seedRawSupplies, step, FREE_MONEY } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, serviceSpot } from '../src/edits';
import { UNIVERSITY, universityIn, universityCustom, workingUniversity } from '../src/university';
import { canUse, levelFor } from '../src/progress';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { facilityHint, inspectBuilding, formatBuildingCard, serviceCostTag } from '../src/inspect';
import { artKey } from '../src/art';
import { FESTIVAL } from '../src/festivals';

function street() {
 const c = new City(64), s = newState(7); s.money = 100000; s.milestone = levelFor(5000);
 for (let x = 0; x < c.size; x++) c.roads[20*c.size+x] = 1;
 return { c, s };
}
test('university: 5000 unlock, 4×4 frontage, cost, one per city with coordinates, undo and free build', () => {
 const { c, s } = street(), e = { t: 'service', kind: 'university', p: { x: 4, y: 21 } } as const;
 s.milestone = levelFor(4999); assert.equal(canUse(s, 'university'), false);
 assert.equal(applyEdit(c, s, e).ok, false);
 s.milestone = levelFor(5000); assert.equal(canUse(s, 'university'), true);
 assert.equal(serviceSpot(c, s, 'university', { x: 4, y: 30 }).ok, false);
 c.place('tree', 7, 24); assert.equal(serviceSpot(c, s, 'university', e.p).ok, false); c.remove(c.at(7, 24)!.id);
 s.money = UNIVERSITY.cost-1; assert.equal(applyEdit(c, s, e).ok, false); s.money = 100000;
 const pre = beginUndo(c, s, e)!; assert.equal(applyEdit(c, s, e).ok, true);
 const campus = universityIn(c)!; assert.deepEqual([campus.w, campus.d], [4, 4]);
 assert.equal(s.money, 100000-UNIVERSITY.cost); assert.equal(census(c).serviceUpkeep, UNIVERSITY.upkeep);
 const second = applyEdit(c, s, { ...e, p: { x: 12, y: 21 } });
 assert.equal(second.ok, false); assert.match(second.msg!, /每座城市只能有一座，已经建在 \(4, 21\)/);
 assert.equal(applyEdit(c, s, { t: 'undo', rec: finishUndo(c, s, pre) }).ok, true);
 assert.equal(universityIn(c), undefined); assert.equal(s.money, 100000);
 s.free = 1; s.milestone = 0; s.money = FREE_MONEY;
 assert.equal(canUse(s, 'university'), true); assert.equal(applyEdit(c, s, e).ok, true); assert.equal(s.money, FREE_MONEY);
 assert.equal(applyEdit(c, s, { ...e, p: { x: 12, y: 21 } }).ok, false);
});
test('university: bounded 20% tech output, no bonus without campus or when its frontage is removed', () => {
 const { c, s } = street(); const lab = c.place('lab', 30, 21)!;
 c.place('home', 30, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 c.place('home', 12, 18, 0, 0, { w: 2, d: 2, floors: 12 })!.edu = 1;
 seedRawSupplies(c, s);
 const before = analyze(c, s).appl, capacity = before.role.get(lab.id)!.proc;
 assert.ok(before.made.get(lab.id)! > 0);
 const campus = c.place('university', 4, 21)!;
 assert.equal(workingUniversity(c)?.id, campus.id);
 seedRawSupplies(c, s);
 const after = analyze(c, s).appl;
 assert.equal(after.role.get(lab.id)!.proc, capacity*(1+UNIVERSITY.output));
 assert.ok(after.made.get(lab.id)! > before.made.get(lab.id)!);
 for (let x = 4; x < 8; x++) c.roads[20*c.size+x] = 0;
 assert.equal(workingUniversity(c), undefined);
 assert.equal(analyze(c, s).appl.role.get(lab.id)!.proc, capacity);
 c.remove(campus.id); assert.equal(analyze(c, s).appl.role.get(lab.id)!.proc, capacity);
});
test('university: monthly upkeep uses education budget counts as one education facility', () => {
 const { c, s } = street(); c.place('university', 4, 21); s.budgets.school = 1.5; s.day = 29;
 assert.equal(census(c).services.school, 1); step(c, s);
 assert.equal(s.ledger.services, UNIVERSITY.upkeep*1.5);
});
test('university absent: the demo has a stable daily fingerprint', () => {
 const c = createDemo(), s = newState(7); let hash = 0;
 FESTIVAL.effects = false;
 try {
  for (let day = 0; day < 90; day++) {
   step(c, s, true, undefined, () => 0);
   const value = `${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;
   for (const ch of value) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  }
  // Re-pinned: residential floor upgrades keep headcount (new rooms fill via newcomers). Was { hash: 245989885, pop: 831, money: 30433, rng: -1683171937 }.
  // Rotating emergency response estimates changes the daily happiness series (#358).
  assert.deepEqual({ hash, pop: s.pop, money: s.money, rng: s.rng }, { hash: 536655905, pop: 864, money: 29743, rng: 1790919090 });
 } finally { FESTIVAL.effects = true; }
});
test('university: local shop custom falls linearly, outside ten tiles and disconnected campus unchanged', () => {
 const { c, s } = street();
 const shops = [10, 14, 30].map(x => c.place('shop', x, 21)!);
 for (const x of [36, 38, 40, 42]) c.place('home', x, 21);
 c.place('home', 10, 18, 0, 0, { w: 2, d: 2, floors: 12 })!.edu = 1;
 const before = analyze(c, s), campus = c.place('university', 4, 21)!;
 assert.ok(universityCustom(campus, shops[0]) > universityCustom(campus, shops[1]));
 assert.equal(universityCustom(campus, { x: 18, y: 21 }), 0);
 assert.equal(universityCustom(undefined, shops[0]), 0);
 const after = analyze(c, s);
 for (const b of shops) {
  const base = before.econ.firms.get(b.id)!.turnover, now = after.econ.firms.get(b.id)!.turnover;
  assert.ok(base > 0); assert.equal(now, base*(1+universityCustom(campus, b)));
 }
 assert.equal(after.econ.firms.get(shops[2].id)!.turnover, before.econ.firms.get(shops[2].id)!.turnover);
 for (let x = 4; x < 8; x++) c.roads[20*c.size+x] = 0;
 const cut = analyze(c, s); assert.equal(cut.econ.firms.get(shops[0].id)!.turnover, before.econ.firms.get(shops[0].id)!.turnover);
});
test('university: save round trip, version-only 38 migration, malformed footprint and duplicate rejected', () => {
 const { c, s } = street(); c.place('university', 4, 21);
 const game = { city: c.serialize(), sim: s, savedAt: 1 }, stored = toStored(game); assert.equal(SAVE_VERSION, 70);
 const saved = decodeSaveFile(encodeSaveFile(game));
 assert.equal(saved.city.buildings[0].kind, 'university'); assert.equal(saved.city.buildings[0].w, 4);
 const old = structuredClone(stored); old.version = 38; old.city.buildings = [];
 assert.equal(toStored(readSave(old)).version,SAVE_VERSION);
 const bad = structuredClone(stored); bad.city.buildings[0].w = 3;
 assert.throws(() => readSave(bad), /大学占地无效/);
 const duplicate = structuredClone(stored); duplicate.city.buildings.push({ ...duplicate.city.buildings[0], id: 500, x: 20 });
 assert.throws(() => readSave(duplicate), /大学每座城市只能有一座/);
});
test('university: cards, hints and seasonal art keys carry the actual effects and 4×4 lot', () => {
 const { c, s } = street(), b = c.place('university', 4, 21)!;
 assert.deepEqual(specs.university, { w: 4, d: 4, floors: 4, label: '大学' });
 const card = formatBuildingCard(inspectBuilding(c, s, analyze(c, s), b));
 for (const phrase of ['大学', '4×4', '+20%', '10 格', '+15%', '¥600', '不代替小学']) assert.ok(card.includes(phrase), phrase);
 assert.match(facilityHint('university', 1), /4×4.*每城一座.*20%.*15%/);
 assert.match(facilityHint('university', 1, true), /免费/);
 assert.match(serviceCostTag(c, s, 'university', { x: 12, y: 21 }).text, /每城一座/);
 assert.notEqual(artKey(b, 'summer'), artKey(b, 'winter'));
});
