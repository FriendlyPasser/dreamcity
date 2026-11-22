import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER, specs } from '../src/core';
import { applyEdit, beginUndo, finishUndo, serviceSpot } from '../src/edits';
import { EDUCATION, settleEducation } from '../src/education';
import { LIBRARY, libraryCoverage, libraryLayer } from '../src/neighborhood';
import { analyze, census, FREE_MONEY, newState, openDemo, serviceBudget, step } from '../src/sim';
import { canUse } from '../src/progress';
import { decodeSaveFile, encodeSaveFile, readSave, SAVE_VERSION, toStored } from '../src/savefile';
import { facilityHint, formatBuildingCard, inspectBuilding, serviceCostTag, servicePreview } from '../src/inspect';
import { analysisBuffers } from '../src/simhost';
import { describeWish, wishCandidates, wishStatus, type Wish } from '../src/wishes';
import { serviceRows } from '../src/services';

function fixture() {
 const city = new City(32), sim = newState(); sim.milestone = 2;
 city.roads.fill(1, 10*32, 11*32);
 const near = city.place('home', 6, 11)!, far = city.place('home', 24, 11)!;
 return { city, sim, near, far, at: { x: 4, y: 11 } };
}

test('library coverage is local, street-fronting, budget-scaled and never stacks', () => {
 const { city, near, far, at } = fixture(), idx = near.y*32+near.x;
 assert.equal(libraryCoverage(city).size, 0);
 city.place('library', at.x, at.y);
 const normal = libraryCoverage(city).get(idx)!;
 assert.ok(normal > 0 && normal < 1);
 assert.equal(libraryCoverage(city).get(far.y*32+far.x), undefined);
 assert.ok(libraryCoverage(city, .5).get(idx)! < normal);
 assert.ok(libraryCoverage(city, 1.5).get(idx)! > normal);
 assert.equal(libraryCoverage(city, 0).size, 0);
 city.place('library', 4, 8);
 assert.equal(libraryCoverage(city).get(idx), normal);
 assert.ok([...libraryCoverage(city, 2).values()].every(v => v <= 1));
 city.roads.fill(0);
 assert.equal(libraryCoverage(city).size, 0);
});

test('library accelerates education rise only: same target, no school means no education, fall unchanged', () => {
 const { city, near, far, at } = fixture(); city.place('library', at.x, at.y);
 const primary = new Float32Array(32*32).fill(1), secondary = primary.slice(), cover = libraryCoverage(city);
 const boost = (b: typeof near) => 1+(cover.get(b.y*32+b.x) ?? 0);
 settleEducation(city, primary, secondary, boost);
 assert.ok(Math.abs(near.edu!-EDUCATION.rise*boost(near)) < 1e-9);
 assert.ok(near.edu! > far.edu!);
 for (let d = 0; d < 300; d++) settleEducation(city, primary, secondary, boost);
 assert.ok(near.edu! <= 1 && near.edu! > .999);
 near.edu = far.edu = 0; primary.fill(0); secondary.fill(1);
 settleEducation(city, primary, secondary, boost);
 assert.equal(near.edu, 0); assert.equal(far.edu, 0);
 near.edu = far.edu = .8;
 settleEducation(city, primary, secondary, boost);
 assert.equal(near.edu, far.edu);
 assert.ok(Math.abs(near.edu-.8*(1-EDUCATION.fall)) < 1e-9);
});

test('daily step uses library coverage for education and grants only the covered residence a small satisfaction bonus', () => {
 assert.equal(LIBRARY.bonus, .02);
 const { city, sim, near, far, at } = fixture(); city.place('school', 10, 11);
 const before = analyze(city, sim, false);
 city.place('library', at.x, at.y);
 const a = analyze(city, sim, false), idx = near.y*32+near.x, strength = a.library.get(idx)!;
 assert.ok(Math.abs(a.happiness[idx]-before.happiness[idx]-LIBRARY.bonus*strength) < 1e-6);
 assert.equal(a.happiness[far.y*32+far.x], before.happiness[far.y*32+far.x]);
 const target = .5*a.coverage.school[idx]+.5*Math.min(a.coverage.school[idx], a.coverage.highschool[idx]);
 step(city, sim, false);
 assert.ok(Math.abs(near.edu!-target*EDUCATION.rise*(1+strength)) < 1e-9);
 const clone = structuredClone(a, { transfer: analysisBuffers(a) });
 assert.equal(clone.library.get(idx), strength);
});

test('library town unlock, cost, frontage, school-budget census/upkeep, undo and free build', () => {
 const { city, sim, at } = fixture(), edit = { t: 'service', kind: 'library', p: at } as const;
 sim.milestone = 1;
 assert.equal(canUse(sim, 'library'), false); assert.equal(applyEdit(city, sim, edit).ok, false);
 sim.milestone = 2;
 assert.equal(canUse(sim, 'library'), true);
 assert.equal(applyEdit(city, sim, { ...edit, p: { x: 4, y: 20 } }).ok, false);
 sim.money = 0; assert.equal(applyEdit(city, sim, edit).ok, false);
 sim.money = 5000;
 const pre = beginUndo(city, sim, edit)!;
 assert.ok(applyEdit(city, sim, edit).ok);
 const rec = finishUndo(city, sim, pre);
 assert.equal(sim.money, 5000-LIBRARY.cost);
 assert.deepEqual([city.at(at.x, at.y)!.w, city.at(at.x, at.y)!.d], [2, 2]);
 assert.equal(census(city).services.school, 1);
 assert.equal(census(city).upkeepByService.school, LIBRARY.upkeep);
 assert.equal(serviceRows(city, sim, analyze(city, sim)).find(r => r.kind === 'school')!.count, 1);
 sim.budgets.school = 1.5; sim.day = 29; step(city, sim);
 assert.equal(sim.ledger.services, LIBRARY.upkeep*1.5);
 assert.ok(applyEdit(city, sim, { t: 'undo', rec }).ok);
 assert.equal(city.at(at.x, at.y), undefined);
 const free = fixture(); free.sim.free = 1; free.sim.milestone = 0; free.sim.money = FREE_MONEY;
 assert.ok(applyEdit(free.city, free.sim, edit).ok);
 assert.equal(free.sim.money, FREE_MONEY);
 assert.match(serviceCostTag(free.city, free.sim, 'library', { x: 18, y: 11 }).text, /免费/);
 assert.match(facilityHint('library', 1, true), /2×2.*2×.*免费/);
});

test('library kind round-trips at save version 40, invalid footprint fails, cards and preview explain its own coverage', () => {
 const { city, sim, near, at } = fixture(), idx = near.y*32+near.x;
 assert.equal(SAVE_VERSION, 41);
 const dist = new Uint8Array(32*32), primary = analyze(city, sim).coverage.school.slice();
 const preview = servicePreview(city, 'library', 1, dist, at);
 assert.equal(preview.kind, 'library'); assert.ok(preview.gain.includes(idx));
 assert.deepEqual(analyze(city, sim).coverage.school, primary);
 assert.equal(servicePreview(city, 'library', 0, dist, at).gain.length, 0);
 assert.equal(servicePreview(city, 'library', 1, dist, { x: 4, y: 20 }).gain.length, 0);
 city.place('library', at.x, at.y);
 assert.deepEqual(preview.cov, libraryLayer(city));
 const stored = toStored({ city: city.serialize(), sim, savedAt: 1 });
 const back = decodeSaveFile(encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 }));
 assert.equal(back.city.buildings.find(b => b.kind === 'library')!.w, 2);
 stored.city.buildings.find(b => b.kind === 'library')!.d = 3;
 assert.throws(() => readSave(stored), /占地无效/);
 const card = (b: typeof near) => formatBuildingCard(inspectBuilding(city, sim, analyze(city, sim), b));
 assert.match(card(near), /图书馆助学.*覆盖.*教育增长.*差距.*满意度/s);
 assert.match(card(city.at(at.x, at.y)!), /没有学校不会提高教育程度/);
 assert.doesNotMatch(card(city.at(at.x, at.y)!), /受教育程度/);
 assert.doesNotThrow(() => inspectBuilding(city, sim, null, near));
 assert.equal(specs.library.label, '图书馆');
 assert.equal(serviceBudget(sim, 'school'), 1);
});

test('library wishes target schooled underserved homes and fulfill, persist or disappear correctly', () => {
 const { city, sim, at } = fixture();
 const candidates = () => wishCandidates(city, sim, analyze(city, sim));
 assert.equal(candidates().filter(w => w.kind === 'library').length, 0);
 city.place('school', 10, 11);
 const draft = candidates().find(w => w.kind === 'library'); assert.ok(draft);
 const w: Wish = { ...draft, id: 1, day: 0, accepted: true };
 assert.match(describeWish(city, sim, w).hint, /图书馆/);
 assert.equal(wishStatus(city, sim, analyze(city, sim), w), 'open');
 city.place('library', at.x, at.y);
 assert.equal(wishStatus(city, sim, analyze(city, sim), w), 'done');
 assert.equal(wishStatus(city, sim, analyze(city, sim), { ...w, ref: 99999 }), 'gone');
 const back = decodeSaveFile(encodeSaveFile({ city: city.serialize(), sim: { ...sim, wishes: [w] }, savedAt: 1 }));
 assert.equal(back.sim.wishes[0].kind, 'library');
});

test('demo library wish skips a home after a nursery blocks every qualifying plot', () => {
 const city = openDemo(), sim = newState(); sim.milestone = 2; sim.money = 100000;
 const candidates = () => wishCandidates(city, sim, analyze(city, sim)).filter(w => w.kind === 'library');
 const request = candidates()[0]; assert.ok(request);
 const home = city.buildings.get(request.ref)!;
 const sites = () => {
  const found: { x: number; y: number }[] = [];
  for (let y = home.y-8; y <= home.y+8; y++) for (let x = home.x-8; x <= home.x+8; x++) {
   if (serviceSpot(city, sim, 'library', { x, y }).ok && city.openRect(x, y, x+1, y+1) && (libraryCoverage(city, 1, { x, y, ...specs.library }).get(request.at) ?? 0) >= .3) found.push({ x, y });
  }
  return found;
 };
 const available = sites(); assert.ok(available.length > 0);
 const blocking = available.find(q => available.every(p => p.x < q.x+2 && q.x < p.x+2 && p.y < q.y+2 && q.y < p.y+2));
 assert.ok(blocking);
 const placed = applyEdit(city, sim, { t: 'service', kind: 'nursery', p: blocking }); assert.ok(placed.ok);
 assert.deepEqual(sites(), []);
 const next = candidates();
 assert.ok(next.length > 0, 'other homes with available plots can still ask');
 assert.ok(next.every(w => w.ref !== request.ref));
 city.remove(city.at(blocking.x, blocking.y)!.id);
 assert.equal(candidates()[0].ref, request.ref, 'freeing the plot restores the request');
});

test('library wish requires an open street-fronting plot that reaches fulfillment at the education budget', () => {
 const city = new City(64), sim = newState(); sim.milestone = 2;
 city.terrain.fill(WATER); city.roads.fill(1, 30*64, 31*64);
 for (const x of [30, 32, 34]) for (let y = 31; y <= 32; y++) for (let dx = 0; dx < 2; dx++) city.terrain[y*64+x+dx] = 0;
 const home = city.place('home', 32, 31)!; city.place('school', 34, 31);
 const requests = () => {
  const a = analyze(city, sim);
  assert.ok(a.coverage.school[home.y*64+home.x] > .1);
  return wishCandidates(city, sim, a).filter(w => w.kind === 'library');
 };
 assert.equal(requests()[0].ref, home.id);
 sim.budgets.school = .2; assert.deepEqual(requests(), []);
 sim.budgets.school = 1; assert.equal(requests().length, 1);
 city.open[0] = 0; assert.deepEqual(requests(), []);
 city.open[0] = 1; assert.equal(requests().length, 1);
 city.roads[30*64+30] = city.roads[30*64+31] = 0;
 assert.deepEqual(requests(), []);
 city.roads[30*64+30] = 1; assert.equal(requests().length, 1);
});
