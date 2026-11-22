import test from 'node:test';
import assert from 'node:assert/strict';
import { City, residentsOf } from '../src/core';
import { participationOf, workforceShareOf, workersOf } from '../src/age';
import { applyEdit, beginUndo, finishUndo } from '../src/edits';
import { inspectBuilding, formatBuildingCard, facilityHint, serviceCostTag } from '../src/inspect';
import { NURSERY, nurseryCoverage } from '../src/neighborhood';
import { canUse } from '../src/progress';
import { decodeSaveFile, encodeSaveFile, readSave, toStored, SAVE_VERSION } from '../src/savefile';
import { analyze, census, demandWorkers, FREE_MONEY, newState, step } from '../src/sim';
import { computeTraffic, roadAccess } from '../src/traffic';
import { wishCandidates, describeWish, wishStatus, type Wish } from '../src/wishes';
import { serviceRows } from '../src/services';

const street = (c: City, y = 10) => c.roads.fill(1, y*c.size, (y+1)*c.size);
const fixture = () => {
 const city = new City(32), sim = newState(); sim.milestone = 2;
 street(city);
 const near = city.place('home', 6, 11)!, far = city.place('home', 24, 11)!;
 city.place('factory', 12, 11, 0, 0, { w: 2, d: 2, floors: 8 });
 return { city, sim, near, far };
};

test('nursery raises local adult participation only, shared by allocation, census and demand', () => {
 const { city, near, far } = fixture();
 const allocation = () => computeTraffic(city, roadAccess(city, 3)).employment;
 const before = allocation(), original = census(city);
 assert.equal(nurseryCoverage(city).size, 0);
 assert.equal(participationOf(), 11/12);
 assert.equal(participationOf(1), .99);
 assert.equal(participationOf(2), .99);
 assert.ok(Math.abs(workforceShareOf(near)-.55) < 1e-9);
 assert.equal(before.homes.get(near.id)!.workers, workersOf(near));
 city.place('nursery', 4, 11);
 const coverage = nurseryCoverage(city), strength = coverage.get(near.y*32+near.x)!;
 assert.ok(strength > 0 && strength < 1);
 assert.equal(coverage.get(far.y*32+far.x), undefined);
 const after = allocation(), count = census(city);
 assert.ok(after.homes.get(near.id)!.workers > before.homes.get(near.id)!.workers);
 assert.equal(after.homes.get(near.id)!.workers, workersOf(near, strength));
 assert.equal(after.homes.get(far.id)!.workers, before.homes.get(far.id)!.workers);
 assert.equal(count.workers, [...after.homes.values()].reduce((sum, h) => sum+h.workers, 0));
 assert.equal(demandWorkers(count), count.workers);
 assert.ok(count.workers > original.workers);
 city.place('nursery', 4, 8);
 assert.equal(nurseryCoverage(city).get(near.y*32+near.x), strength, 'overlap never stacks');
 city.roads.fill(0);
 assert.equal(nurseryCoverage(city).size, 0, 'closed without street frontage');
 assert.equal(census(city).workers, original.workers);
 assert.equal(workersOf({ ...near, age: [1, 0, 0] }, 1), 0, 'children do not become workers');
 assert.ok(residentsOf(near) > workersOf(near, 1));
});

test('nurseries count as education facilities alongside primary and secondary schools', () => {
 const { city, sim } = fixture();
 const row = () => serviceRows(city, sim, analyze(city, sim)).find(r => r.kind === 'school')!;
 assert.equal(census(city).services.school, 0);
 assert.equal(row().count, 0);
 city.place('nursery', 4, 8);
 assert.equal(census(city).services.school, 1);
 assert.equal(row().count, 1);
 assert.equal(row().upkeep, NURSERY.upkeep);
 city.place('school', 8, 8);
 city.place('highschool', 16, 7);
 assert.equal(row().count, 3);
});

test('nursery placement, town unlock, cost, school-budget upkeep, undo and free build', () => {
 const { city, sim } = fixture(), p = { x: 4, y: 11 };
 sim.milestone = 1;
 assert.equal(canUse(sim, 'nursery'), false);
 assert.equal(applyEdit(city, sim, { t: 'service', kind: 'nursery', p }).ok, false);
 sim.milestone = 2;
 assert.equal(canUse(sim, 'nursery'), true);
 assert.equal(applyEdit(city, sim, { t: 'service', kind: 'nursery', p: { x: 4, y: 20 } }).ok, false);
 sim.money = 0;
 assert.equal(applyEdit(city, sim, { t: 'service', kind: 'nursery', p }).ok, false);
 sim.money = 5000;
 const edit = { t: 'service', kind: 'nursery', p } as const, before = beginUndo(city, sim, edit)!;
 const built = applyEdit(city, sim, edit), undo = finishUndo(city, sim, before);
 assert.ok(built.ok);
 assert.equal(sim.money, 5000-NURSERY.cost);
 assert.deepEqual([city.at(4, 11)!.w, city.at(4, 11)!.d], [2, 2]);
 assert.equal(census(city).upkeepByService.school, NURSERY.upkeep);
 assert.ok(applyEdit(city, sim, { t: 'undo', rec: undo }).ok);
 assert.equal(city.at(4, 11), undefined);
 assert.equal(sim.money, 5000);
 assert.ok(applyEdit(city, sim, edit).ok);
 sim.budgets.school = 1.5; sim.day = 29;
 step(city, sim);
 assert.equal(sim.ledger.services, Math.round(NURSERY.upkeep*1.5));
 const free = fixture();
 free.sim.milestone = 0; free.sim.free = 1; free.sim.money = FREE_MONEY;
 assert.ok(applyEdit(free.city, free.sim, { t: 'service', kind: 'nursery', p }).ok);
 assert.equal(free.sim.money, FREE_MONEY);
 assert.match(serviceCostTag(free.city, free.sim, 'nursery', { x: 18, y: 11 }).text, /自由建造 · 免费/);
 assert.match(facilityHint('nursery', 1, true), /2×2.*免费/);
 assert.equal(applyEdit(free.city, free.sim, { t: 'service', kind: 'nursery', p: { x: 18, y: 20 } }).ok, false);
});

test('nursery kind and education survive v40 saves; invalid nursery footprints fail', () => {
 const { city, sim, near } = fixture(); city.place('nursery', 4, 11); near.edu = .65;
 const game = { city: city.serialize(), sim, savedAt: 1 };
 assert.equal(SAVE_VERSION, 42);
 const back = decodeSaveFile(encodeSaveFile(game));
 assert.equal(back.city.buildings.find(b => b.kind === 'nursery')!.w, 2);
 assert.equal(back.city.buildings.find(b => b.id === near.id)!.edu, .65);
 const raw = toStored(game);
 raw.city.buildings.find(b => b.kind === 'nursery')!.w = 3;
 assert.throws(() => readSave(raw), /占地无效/);
});

test('residence cards explain education, tech income and local nursery uplift; facilities have no education row', () => {
 const { city, sim, near, far } = fixture(); city.place('nursery', 4, 11); near.edu = .6;
 const a = analyze(city, sim);
 const report = (b: typeof near) => inspectBuilding(city, sim, a, b);
 assert.match(formatBuildingCard(report(near)), /受教育程度.*中等 · 60%/s);
 assert.match(formatBuildingCard(report(near)), /教育与收入.*未受教育.*科技园日薪/s);
 assert.match(formatBuildingCard(report(near)), /保育园托育.*劳动力 \+1 人/s);
 assert.doesNotMatch(formatBuildingCard(report(far)), /保育园托育/);
 near.edu = 1;
 assert.match(formatBuildingCard(report(near)), /高 · 100%/);
 near.edu = 0;
 assert.match(formatBuildingCard(report(near)), /低 · 0%/);
 const nursery = report(city.at(4, 11)!);
 assert.match(formatBuildingCard(nursery), /最多 99%/);
 assert.doesNotMatch(formatBuildingCard(nursery), /受教育程度/);
 assert.doesNotThrow(() => inspectBuilding(city, sim, null, near));
});

test('school and nursery wishes point to underserved homes, fulfill locally and disappear when homes leave', () => {
 const { city, sim, near } = fixture();
 const candidates = wishCandidates(city, sim, analyze(city, sim));
 for (const kind of ['school', 'nursery'] as const) {
  const draft = candidates.find(w => w.kind === kind)!; assert.ok(draft);
  const w: Wish = { ...draft, id: 1, day: 0, accepted: true };
  assert.equal(w.ref, near.id);
  assert.equal(wishStatus(city, sim, analyze(city, sim), w), 'open');
  assert.ok(describeWish(city, sim, w).hint.includes(kind === 'school' ? '小学' : '保育园'));
  city.place(kind, kind === 'school' ? 8 : 4, 11);
  assert.equal(wishStatus(city, sim, analyze(city, sim), w), 'done');
  const back = decodeSaveFile(encodeSaveFile({ city: city.serialize(), sim: { ...sim, wishes: [w] }, savedAt: 1 }));
  assert.equal(back.sim.wishes[0].kind, kind);
  assert.equal(wishStatus(city, sim, analyze(city, sim), { ...w, ref: 9999 }), 'gone');
 }
 assert.deepEqual(wishCandidates(new City(16), newState(), analyze(new City(16), newState())).filter(w => w.kind === 'school' || w.kind === 'nursery'), []);
});
