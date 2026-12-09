import { test } from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, ZONE_OF, housesPeople } from '../src/core';
import { analyze, newState, openDemo, step } from '../src/sim';
import { applyEdit } from '../src/edits';
import { formatBuildingCard, inspectBuilding, topProblem } from '../src/inspect';
import { cityNames } from '../src/names';
import { SAVE_VERSION, SaveContentError, decodeSaveFile, encodeSaveFile, migrate, readSave, toStored } from '../src/savefile';
import { NEED_KINDS, computeSatisfaction, currentWorkDiagnosis, peopleReport, worstNeed } from '../src/people';
import { LINE_COLORS } from '../src/transit';
import { AGE_RATES, ageOf, ageSummary, applyInMigration, applyOutMigration, computeAgeLayer, defaultAgeOf, isAnnualSettlementDay, settleAnnualAge } from '../src/age';
import { BuildingMirror, SimHost, type Snapshot } from '../src/simhost';

const stripRoad = (c: City, x0: number, y: number, x1: number) => {
 for (let x = x0; x <= x1; x++) c.roads[y * c.size + x] = 1;
};

test('current work diagnosis accounts for tier taxes, joblessness and commute in the actual score', () => {
 const c = new City(64), s = newState();
 stripRoad(c, 0, 32, 63);
 const home = c.place('home', 3, 30, 0, 0, { w: 2, d: 2, floors: 6 })!;
 home.occ = 1;
 home.age = [0, 1, 0];
 c.place('shop', 51, 30, 0, 0, { w: 2, d: 2, floors: 1 })!.occ = 1;
 s.taxes.res = { poor: 9, mid: 20, rich: 9 };
 const a = analyze(c, s, false), diagnosis = currentWorkDiagnosis(c, s, a);
 assert.ok(diagnosis);
 assert.equal(diagnosis.score, a.needs.work[30*c.size + 3]);
 assert.deepEqual(diagnosis.factors, [
  { key: 'tax', points: 66 },
  { key: 'joblessness', points: 25 },
  { key: 'commute', points: 3 },
 ]);
 home.age = [0, 0, 1];
 assert.equal(currentWorkDiagnosis(c, s, analyze(c, s, false)), null);
});

test('current work diagnosis does not average distinct streets with the same name', () => {
 const c = new City(64), s = newState();
 for (const y of [12, 32]) {
  stripRoad(c, 0, y, 63);
  assert.ok(applyEdit(c, s, { t: 'street', at: y*c.size, axis: 'x', name: '同名町' }).ok);
 }
 const low = c.place('home', 3, 10, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const high = c.place('home', 3, 30, 0, 0, { w: 2, d: 2, floors: 6 })!;
 for (const home of [low, high]) {
  home.occ = 1;
  home.age = [0, 1, 0];
 }
 c.place('factory', 7, 30, 0, 0, { w: 3, d: 2, floors: 5 })!.occ = 1;
 const a = analyze(c, s, false);
 assert.equal(a.needs.work[high.y*c.size + high.x], 1);
 const diagnosis = currentWorkDiagnosis(c, s, a);
 assert.ok(diagnosis);
 assert.equal(diagnosis.score, a.needs.work[low.y*c.size + low.x]);
 assert.deepEqual(diagnosis.factors, [{ key: 'joblessness', points: 85 }]);
});

test('current work diagnosis averages the whole street when the label has no block number', () => {
 const c = new City(64), s = newState();
 stripRoad(c, 0, 32, 63);
 assert.ok(applyEdit(c, s, { t: 'street', at: 32*c.size, axis: 'x', name: 'Coast Avenue' }).ok);
 const low = c.place('home', 3, 30, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const high = c.place('home', 45, 30, 0, 0, { w: 2, d: 2, floors: 1 })!;
 low.occ = high.occ = 1;
 low.age = [0, 1, 0];
 high.age = [0, 0, 1];
 const a = analyze(c, s, false);
 const diagnosis = currentWorkDiagnosis(c, s, a);
 assert.ok(diagnosis);
 assert.equal(diagnosis.name, 'Coast Avenue');
 assert.equal(diagnosis.score, (a.needs.work[low.y*c.size + low.x] + a.needs.work[high.y*c.size + high.x]) / 2);
 assert.deepEqual(diagnosis.factors, [{ key: 'joblessness', points: 43 }]);
});

test('population reports keep an alley and a staggered avenue with the same anchor separate', () => {
 const c = new City(64), s = newState();
 for (let x = 2; x <= 25; x++) {
  c.roads[20*c.size + x] = x < 6 ? 2 : 3;
  c.roads[21*c.size + x] = 3;
 }
 const alley = c.place('home', 2, 18, 0, 0, { w: 2, d: 2, floors: 1 })!;
 const avenue = c.place('home', 10, 22, 0, 0, { w: 2, d: 2, floors: 1 })!;
 alley.occ = avenue.occ = 1;
 alley.age = [0, 0, 1];
 avenue.age = [0, 1, 0];
 const { addr } = cityNames(c, s.streets), laneAddress = addr.get(alley.id)!, avenueAddress = addr.get(avenue.id)!;
 assert.equal(laneAddress.anchor, avenueAddress.anchor);
 assert.equal(laneAddress.axis, avenueAddress.axis);
 assert.notEqual(laneAddress.street, avenueAddress.street);
 const a = analyze(c, s, false), work = a.needs.work[avenue.y*c.size + avenue.x];
 const worst = peopleReport(c, s, a).needs.find(row => row.kind === 'work')!.worst!;
 assert.equal(worst.name, avenueAddress.district);
 assert.equal(worst.spot.id, avenue.id);
 assert.equal(worst.score, work);
 const diagnosis = currentWorkDiagnosis(c, s, a)!;
 assert.equal(diagnosis.name, avenueAddress.district);
 assert.equal(diagnosis.score, work);
});

test('default need tiles retain Float32 values, ignore powerless shore/green, and recalculate covered tiles', () => {
 const c = new City(16), a = analyze(c, newState());
 const input = { ...a, cheer: new Float32Array(256), taxesR: 9, moodBoost: .1, foodFed: 0, dailyFed: 0, applFed: 0 };
 const base = computeSatisfaction(c, input), ones = new Float32Array(256).fill(1);
 assert.deepEqual(computeSatisfaction(c, { ...input, shore: ones, green: ones }), base);
 assert.ok(base.needs.living.every(v => v === 0));
 assert.ok(base.needs.safety.every(v => v === Math.fround(.15)));
 assert.ok(base.needs.joy.every(v => v === Math.fround(.20+.1)));
 input.coverage.park[3] = 1;
 input.coverage.utility[7] = 1; input.landValue[7] = .5;
 const changed = computeSatisfaction(c, input);
 assert.ok(changed.needs.joy[3] > base.needs.joy[3]);
 assert.ok(changed.needs.living[7] > 0);
 assert.equal(changed.happiness[2], base.happiness[2]);
});

test('garbage happiness counts only the penalty not already applied through land value', () => {
 const city = new City(16), home = city.place('home', 4, 4)!;
 const a = analyze(city, newState()), tile = 4*city.size+4;
 a.coverage.utility.fill(1);
 for (const key of ['park', 'police', 'fire', 'clinic', 'school'] as const) a.coverage[key].fill(.5);
 a.landValue.fill(.4);
 const input = { ...a, cheer: new Float32Array(256), taxesR: 9, moodBoost: 0, foodFed: 1, dailyFed: 1, applFed: 1 };
 const garbageLand = new Float32Array(256);
 garbageLand[tile] = .7;
 const clean = computeSatisfaction(city, input).happiness[tile];
 assert.equal(computeSatisfaction(city, { ...input, garbageLand }).happiness[tile], clean);
 home.trash = 100;
 assert.ok(computeSatisfaction(city, input).happiness[tile] < clean);
 assert.equal(computeSatisfaction(city, { ...input, garbageLand }).happiness[tile], clean);
});

test('needs breakdown: identifies living when unpowered and goods when cut off from supply', () => {
 // Unpowered home -> living is 0 and worstNeed is 'living'.
 const c1 = new City(32);
 c1.open.fill(1);
 stripRoad(c1, 0, 16, 31);
 const shop1 = c1.place('shop', 12, 14, 0, 0)!;
 shop1.occ = 1;
 const h1 = c1.place('home', 10, 14, 0, 0)!;
 h1.occ = 1;
 const s1 = newState(1);
 const a1 = analyze(c1, s1, false);
 const r1 = inspectBuilding(c1, s1, a1, h1);
 assert.ok(r1.needs);
 assert.equal(r1.needs.living, 0);
 assert.equal(r1.worstNeed, 'living');
 assert.equal(r1.why[0], 'noPower');

 // Powered home with shop on an isolated road (cut off from map edge) -> goods is 0 and worstNeed is 'goods'.
 const c2 = new City(32);
 c2.open.fill(1);
 stripRoad(c2, 6, 16, 20);
 c2.place('utility', 8, 14, 0, 0);
 const shop = c2.place('shop', 12, 14, 0, 0)!;
 shop.occ = 1;
 const h2 = c2.place('home', 16, 14, 0, 0)!;
 h2.occ = 1;
 const a2 = analyze(c2, s1, false);
 const r2 = inspectBuilding(c2, s1, a2, h2);
 assert.equal(r2.worstNeed, 'goods');
 assert.equal(r2.why[0], 'noFood');
});

test('building card: residential shows 5 need cells before voice; non-residential omits needs bar', () => {
 const c = createDemo();
 const s = newState(1);
 const a = analyze(c, s, false);
 const home = [...c.buildings.values()].find(b => b.kind === 'home' || b.kind === 'tower')!;
 const shop = [...c.buildings.values()].find(b => b.kind === 'shop')!;

 const rHome = inspectBuilding(c, s, a, home);
 const htmlHome = formatBuildingCard(rHome);
 assert.ok(htmlHome.includes('class="needs-bar"'));
 assert.equal((htmlHome.match(/class="need-cell /g) ?? []).length, 5);
 assert.ok(htmlHome.indexOf('class="needs-bar"') < htmlHome.indexOf('<p class="voice">'));

 const rShop = inspectBuilding(c, s, a, shop);
 assert.equal(rShop.needs, undefined);
 assert.equal(formatBuildingCard(rShop).includes('needs-bar'), false);
});

test('building card: the top problem is glanceable and calculations stay collapsed', () => {
 const c = new City(32), s = newState(1);
 c.open.fill(1);
 stripRoad(c, 0, 16, 31);
 const home = c.place('home', 10, 14, 0, 0)!;
 home.occ = 1;
 home.age = [1, 0, 0];
 c.place('home', 20, 14);
 for (const [kind, x, y] of [['utility', 6, 14], ['police', 8, 14], ['fire', 12, 14], ['clinic', 14, 14], ['park', 16, 14], ['shop', 18, 14]] as const) {
  const b = c.place(kind, x, y, 0, 0)!;
  b.occ = 1;
 }
 const report = inspectBuilding(c, s, analyze(c, s, false), home);
 assert.equal(report.why[0], 'school');
 assert.deepEqual({ label: topProblem(report)?.label, value: topProblem(report)?.value }, { label: '缺少学校', value: '0%' });
 const html = formatBuildingCard(report);
 assert.match(html, /top-problem[\s\S]*缺少学校[\s\S]*<b>0%<\/b>/);
 assert.ok(html.indexOf('class="top-problem"') < html.indexOf('<p class="voice">'));
 const detailsAt = html.indexOf('<details class="card-more"');
 assert.ok(detailsAt >= 0);
 for (const text of ['健康因素', '计算说明', '入住率', '服务覆盖']) assert.ok(html.indexOf(text) > detailsAt, text);
 const clear = formatBuildingCard({ ...report, why: [] });
 assert.equal(topProblem({ ...report, why: [] }), null);
 assert.equal(clear.includes('top-problem'), false);
});

test('popFlow: tracks monthly inflows/outflows by worst need and resets on new month', () => {
 const c = createDemo();
 const s = newState(1);
 for (let d = 0; d < 5; d++) step(c, s);
 assert.ok(s.popFlow.movedIn >= 0);

 // Cut utility plants so homes lose residents for 'living' reason.
 for (const b of [...c.buildings.values()]) if (b.kind === 'utility' || b.kind === 'powerplant') c.remove(b.id);
 while (s.day < 30) step(c, s);
 assert.equal(s.day, 30);
 const m1Out = s.popFlow.movedOut;
 assert.ok(m1Out > 0, `expected outflows after cutting utilities, got ${m1Out}`);
 assert.ok(s.popFlow.reasons.living > 0, 'outflows should attribute to living when utilities are gone');

 const rep = peopleReport(c, s, analyze(c, s, false));
 assert.equal(rep.movedOut, Math.round(m1Out));
 assert.equal(rep.reasons[0].kind, 'living');
 const w = rep.needs.find(n => n.kind === 'living')!;
 assert.ok(w.worst, 'peopleReport should surface worst living district');

 // Stepping day 31 resets month 1 popFlow counters before day 31 accumulates.
 step(c, s);
 assert.equal(s.day, 31);
 assert.ok(s.popFlow.movedOut < m1Out, 'month 2 popFlow should reset from month 1 total');
});

test('save v26 without popFlow migrates cleanly and rejects invalid popFlow', () => {
 assert.ok(SAVE_VERSION >= 27);
 const c = createDemo(), s = newState(4);
 const stored = toStored({ city: c.serialize(), sim: s, savedAt: 1 });
 const { popFlow: _drop, ...sim26 } = stored.sim as Record<string, unknown>;
 const v26 = { ...stored, version: 26, sim: sim26 };
 const migrated = migrate(v26, SAVE_VERSION) as { version: number; sim: typeof s };
 assert.equal(migrated.version, SAVE_VERSION);
 assert.equal(migrated.sim.popFlow.movedIn, 0);
 assert.equal(migrated.sim.popFlow.movedOut, 0);
 for (const k of NEED_KINDS) assert.equal(migrated.sim.popFlow.reasons[k], 0);

 const checked = readSave(v26);
 assert.equal(checked.sim.popFlow.movedOut, 0);

 const bad = toStored({ city: c.serialize(), sim: { ...s, popFlow: { ...s.popFlow, movedOut: -5 } }, savedAt: 1 });
 assert.throws(() => readSave(bad));
 assert.equal(typeof worstNeed, 'function');
});

test('age share migration: different residential densities carry distinct newcomer shares and weight move-outs', () => {
 assert.ok(defaultAgeOf('cottage')[0] > defaultAgeOf('home')[0], 'low density cottage skews more child-heavy than medium home');
 assert.ok(defaultAgeOf('highrise')[1] > defaultAgeOf('home')[1], 'highrise skews more adult-heavy than medium home');
 assert.ok(defaultAgeOf('mixed')[1] > defaultAgeOf('cottage')[1], 'mixed-use skews more adult-heavy than cottage');

 const home = new City(32).place('home', 10, 10, 0, 0, { w: 2, d: 2, floors: 2 })!;
 home.occ = 0;
 applyInMigration(home, 20);
 assert.deepEqual(home.age, defaultAgeOf('home'));

 // Senior-heavy starting household diluted cleanly by incoming default home cohort.
 home.occ = 0.5;
 home.age = [0.05, 0.25, 0.70];
 applyInMigration(home, 20);
 const mixed = ageOf(home);
 assert.ok(Math.abs(mixed[0] + mixed[1] + mixed[2] - 1) < 1e-9);
 assert.ok(mixed[2] < 0.70 && mixed[2] > defaultAgeOf('home')[2]);

 // Move-outs shed adults faster than seniors so remaining senior share rises without negative components.
 const outHome = new City(32).place('home', 12, 12, 0, 0, { w: 2, d: 2, floors: 3 })!;
 outHome.occ = 1;
 outHome.age = [0.22, 0.60, 0.18];
 applyOutMigration(outHome, 24);
 const afterOut = ageOf(outHome);
 assert.ok(afterOut[2] > 0.18, 'senior share rises on move-outs');
 assert.ok(afterOut[1] < 0.60, 'adult share falls on move-outs');
 assert.ok(afterOut.every(v => v >= 0 && v <= 1));
 assert.ok(Math.abs(afterOut[0] + afterOut[1] + afterOut[2] - 1) < 1e-9);
});

test('annual March 1 settlement: isolated district without newcomers ages, and school + preschool boost births cleanly', () => {
 assert.equal(isAnnualSettlementDay(179), false);
 assert.equal(isAnnualSettlementDay(180), true);
 assert.equal(isAnnualSettlementDay(540), true);

 // Isolated district (no road to map edge => zero newcomers over multiple years).
 const iso = new City(64);
 for (let x = 28; x <= 36; x++) iso.roads[32 * iso.size + x] = 1;
 const h = iso.place('home', 30, 30, 0, 0, { w: 2, d: 2, floors: 2 })!;
 h.occ = 1; h.age = defaultAgeOf('home');
 iso.place('utility', 26, 30, 2, 0);
 iso.place('police', 34, 30, 2, 0);
 const sIso = newState(3); sIso.free = 1;
 const initAge = ageOf(h);
 for (let d = 0; d < 360 * 5; d++) step(iso, sIso);
 const laterAge = ageOf(h);
 assert.ok(laterAge[0] < initAge[0], `expected child share drop without newcomers (${laterAge[0]} < ${initAge[0]})`);
 assert.ok(laterAge[2] > initAge[2], `expected senior share rise without newcomers (${laterAge[2]} > ${initAge[2]})`);
 assert.ok(sIso.popYear.left >= 0 && sIso.popYear.day >= 180);
 // Senior departures never mix into migration popFlow.movedOut.
 const makeTownB = () => {
  const ct = new City(64);
  for (let i = 0; i < 6; i++) {
   const b = ct.place('home', 20 + i * 3, 30, 0, 0, { w: 2, d: 2, floors: 3 })!;
   b.occ = 0.85; b.age = [0.20, 0.50, 0.30];
  }
  return ct;
 };
 const b0 = makeTownB(), b1 = makeTownB(), b2 = makeTownB();
 const n = b0.size;
 const happyHigh = new Float32Array(n * n).fill(0.80);
 const noSchool = new Float32Array(n * n).fill(0);
 const withSchool = new Float32Array(n * n).fill(1);
 const withPreschool = new Float32Array(n * n).fill(1);

 const rNoSchool = settleAnnualAge(b0, { happiness: happyHigh, coverage: { garbage: noSchool, police: noSchool, fire: noSchool, school: noSchool, clinic: noSchool, park: noSchool, utility: noSchool } });
 const rSchool = settleAnnualAge(b1, { happiness: happyHigh, coverage: { garbage: noSchool, police: noSchool, fire: noSchool, school: withSchool, clinic: noSchool, park: noSchool, utility: noSchool } });
 const rPre = settleAnnualAge(b2, { happiness: happyHigh, coverage: { garbage: noSchool, police: noSchool, fire: noSchool, school: withSchool, clinic: noSchool, park: noSchool, utility: noSchool } }, withPreschool);

 assert.ok(rSchool.births > rNoSchool.births, 'school coverage raises births');
 assert.ok(rPre.births > rSchool.births, 'optional preschool coverage hook raises births further');
 assert.ok(AGE_RATES.birth > 0);
});

test('age replay determinism, popFlow isolation, free-build mode, computeAgeLayer, save v29 and SimHost cloning', () => {
 const makeTown = () => {
  const c = new City(64);
  for (let x = 20; x < 64; x++) c.roads[32 * c.size + x] = 1;
  c.place('utility', 22, 30, 2, 0);
  c.place('school', 26, 30, 2, 0);
  c.place('police', 28, 30, 2, 0);
  c.place('fire', 30, 30, 2, 0);
  c.place('clinic', 32, 30, 2, 0);
  c.place('park', 34, 30, 2, 0);
  c.place('shop', 36, 30, 0, 0, { w: 2, d: 2, floors: 2 })!.occ = 1;
  c.place('factory', 38, 30, 0, 0, { w: 2, d: 2, floors: 1 })!.occ = 1;
  for (const x of [24, 26, 28, 30, 32, 34]) {
   const b = c.place('home', x, 33, 0, 0, { w: 2, d: 2, floors: 2 })!;
   b.occ = 0.85; b.age = defaultAgeOf(b.kind);
  }
  return c;
 };
 const runCity = (freeBuild: boolean) => {
  const c = makeTown(), s = newState(12);
  if (freeBuild) s.free = 1;
  for (let d = 0; d < 185; d++) {
   step(c, s);
   if (d === 180) {
    assert.equal(s.popYear.day, 180);
    assert.ok(s.popYear.left > 0);
    // March 1 resets monthly popFlow (180 % 30 === 0), so movedOut tracks migration only, never popYear.left.
    assert.ok(s.popFlow.movedOut === 0 || s.popFlow.movedOut !== s.popYear.left);
   }
  }
  return { c, s };
 };

 const r1 = runCity(false), r2 = runCity(false), rFree = runCity(true);
 assert.deepEqual(ageSummary(r1.c, r1.s), ageSummary(r2.c, r2.s), 'deterministic replay across March 1');
 assert.equal(rFree.s.popYear.day, 180, 'free build runs March 1 settlement');
 const layer = computeAgeLayer(r1.c);
 const resHome = [...r1.c.buildings.values()].find(b => housesPeople(ZONE_OF[b.kind]))!;
 assert.ok(layer[resHome.y * r1.c.size + resHome.x] >= 0);
 assert.equal(layer[0], -1, 'non-residential cell is -1 in age layer');

 // Save v28 -> v29 migration & validation.
 assert.ok(SAVE_VERSION >= 29);
 const stored = toStored({ city: r1.c.serialize(), sim: r1.s, savedAt: 100 });
 const v28 = structuredClone(stored) as Record<string, any>;
 v28.version = 28;
 delete v28.sim.popYear;
 for (const b of v28.city.buildings) delete b.age;
 const mig = migrate(structuredClone(v28), SAVE_VERSION) as Record<string, any>;
 assert.equal(mig.version, SAVE_VERSION);
 assert.deepEqual(mig.sim.popYear, { day: -1, births: 0, grewUp: 0, left: 0 });
 const loaded = readSave(structuredClone(v28));
 const firstHome = loaded.city.buildings.find(b => housesPeople(ZONE_OF[b.kind]))!;
 assert.deepEqual(firstHome.age, defaultAgeOf(firstHome.kind));

 const decoded = decodeSaveFile(encodeSaveFile(stored));
 assert.deepEqual(decoded.sim.popYear, r1.s.popYear);

 for (const badAge of [[0.5, 0.5], [0.5, 0.5, 0.5], [-0.1, 0.6, 0.5], [Number.NaN, 0.5, 0.5]]) {
  const bad = structuredClone(stored) as Record<string, any>;
  bad.city.buildings.find((b: { kind: string }) => housesPeople(ZONE_OF[b.kind as keyof typeof ZONE_OF])).age = badAge;
  assert.throws(() => readSave(bad), (e: unknown) => e instanceof SaveContentError);
 }
 const badYear = structuredClone(stored) as Record<string, any>;
 badYear.sim.popYear = { day: 180, births: -1, grewUp: 0, left: 0 };
 assert.throws(() => readSave(badYear), (e: unknown) => e instanceof SaveContentError);

 // SimHost incremental delta + BuildingMirror cloning preserves age tuples independently.
 const snaps: Snapshot[] = [];
 const host = new SimHost(m => { if (m.type === 'state') snaps.push(structuredClone(m)); });
 const cHost = openDemo();
 host.handle({ type: 'load', seq: 1, city: cHost.serialize(), sim: newState(5) });
 host.tick(0);
 const bm = new BuildingMirror();
 for (const sn of snaps) bm.apply(sn.buildings);
 const synced = bm.list(snaps.at(-1)!.buildings).filter(b => housesPeople(ZONE_OF[b.kind]));
 assert.ok(synced.every(b => Array.isArray(b.age) && b.age.length === 3));
 assert.notEqual(synced[0].age, cHost.buildings.get(synced[0].id)?.age);
 assert.notEqual(synced[0].age, host.city.buildings.get(synced[0].id)?.age);
});

test('age-differentiated satisfaction: child-heavy homes react more to joy/schools, senior-heavy homes have work immunity and react more to safety, noise/pollution, and transit', () => {
 const baseTown = () => {
  const c = new City(64);
  c.open.fill(1);
  stripRoad(c, 0, 32, 63);
  c.place('utility', 10, 30, 0, 0);
  c.place('shop', 12, 30, 0, 0, { w: 2, d: 2, floors: 2 })!.occ = 1;
  const hA = c.place('home', 20, 30, 0, 0, { w: 2, d: 2, floors: 2 })!;
  const hB = c.place('home', 24, 30, 0, 0, { w: 2, d: 2, floors: 2 })!;
  hA.occ = 1;
  hB.occ = 1;
  return { c, hA, hB };
 };

 // 1. Child-heavy [0.6, 0.3, 0.1] gains more happiness from park + school than adult-only [0, 1, 0],
 //    and loses more when the school becomes overloaded.
 {
  const { c, hA: childHome, hB: adultHome } = baseTown();
  childHome.age = [0.6, 0.3, 0.1];
  adultHome.age = [0, 1, 0];
  const s = newState(1);
  const before = analyze(c, s, false);
  const ic = childHome.y * c.size + childHome.x;
  const ia = adultHome.y * c.size + adultHome.x;

  c.place('park', 22, 33, 0, 0);
  c.place('school', 26, 30, 0, 0);
  const withSchool = analyze(c, s, false);
  const childGain = withSchool.happiness[ic] - before.happiness[ic];
  const adultGain = withSchool.happiness[ia] - before.happiness[ia];
  assert.ok(childGain > adultGain, `child joy gain ${childGain.toFixed(4)} > adult ${adultGain.toFixed(4)}`);

  for (let x = 30; x <= 44; x += 2) {
   const hr = c.place('home', x, 33, 0, 0, { w: 2, d: 2, floors: 6 })!;
   hr.occ = 1;
   hr.age = [0.7, 0.3, 0];
  }
  const overloaded = analyze(c, s, false);
  const childDrop = withSchool.happiness[ic] - overloaded.happiness[ic];
  const adultDrop = withSchool.happiness[ia] - overloaded.happiness[ia];
  assert.ok(childDrop > adultDrop, `child school-overload drop ${childDrop.toFixed(4)} > adult ${adultDrop.toFixed(4)}`);
 }

 // 2. Senior-only [0, 0, 1] is immune to joblessness/commute (work === 1, worstNeed !== 'work'),
 //    benefits more from safety (clinic/police/fire), and loses more to pollution/noise.
 {
  const { c, hA: seniorHome, hB: adultHome } = baseTown();
  seniorHome.age = [0, 0, 1];
  adultHome.age = [0, 1, 0];
  // Fill the nearby shop's jobs with an adjacent adult home so adultHome experiences full joblessness.
  const drain = c.place('home', 14, 30, 0, 0, { w: 2, d: 2, floors: 6 })!;
  drain.occ = 1;
  drain.age = [0, 1, 0];
  const s = newState(1);
  const is = seniorHome.y * c.size + seniorHome.x;
  const ia = adultHome.y * c.size + adultHome.x;

  const noJobs = analyze(c, s, false);
  assert.equal(noJobs.needs.work[is], 1);
  assert.ok(noJobs.needs.work[ia] < 0.2, `adult work ${noJobs.needs.work[ia]} < 0.2 when jobless`);
  assert.notEqual(worstNeed(noJobs.needs, is, seniorHome.age), 'work');
  assert.ok(noJobs.happiness[is] > noJobs.happiness[ia], `senior ${noJobs.happiness[is]} > adult ${noJobs.happiness[ia]} under joblessness`);

  // inspectBuilding skips elementary school missing & overload warnings when children share < 0.02.
  const seniorCard = inspectBuilding(c, s, noJobs, seniorHome);
  assert.ok(!seniorCard.why.some(w => w === 'school' || w === 'care' || w === 'overload'), `senior card skips school warning: ${seniorCard.why.join(' | ')}`);
  const familyHome = c.place('home', 28, 30, 0, 0, { w: 2, d: 2, floors: 2 })!;
  familyHome.occ = 1;
  familyHome.age = [0.4, 0.5, 0.1];
  const familyCard = inspectBuilding(c, s, analyze(c, s, false), familyHome);
  assert.ok(familyCard.why.some(w => w === 'school' || w === 'care'), `family card shows school warning: ${familyCard.why.join(' | ')}`);

  const baseSaf = analyze(c, s, false);
  c.place('clinic', 18, 30, 0, 0);
  c.place('police', 16, 30, 0, 0);
  c.place('fire', 18, 33, 0, 0);
  const withSaf = analyze(c, s, false);
  const seniorSafGain = withSaf.happiness[is] - baseSaf.happiness[is];
  const adultSafGain = withSaf.happiness[ia] - baseSaf.happiness[ia];
  assert.ok(seniorSafGain > adultSafGain, `senior safety gain ${seniorSafGain.toFixed(4)} > adult ${adultSafGain.toFixed(4)}`);

  c.place('factory', 20, 33, 0, 0, { w: 2, d: 2, floors: 1 })!.occ = 1;
  c.place('factory', 24, 33, 0, 0, { w: 2, d: 2, floors: 1 })!.occ = 1;
  const polluted = analyze(c, s, false);
  assert.ok(polluted.needs.living[is] < polluted.needs.living[ia], `senior living ${polluted.needs.living[is]} < adult ${polluted.needs.living[ia]} under pollution/noise`);
  assert.ok(withSaf.happiness[is] - polluted.happiness[is] > withSaf.happiness[ia] - polluted.happiness[ia]);
 }

 // 3. Positive transit.cover lifts senior living & happiness strictly more than adults, and cover <= 0 adds no penalty.
 {
  const { c, hA: seniorHome, hB: adultHome } = baseTown();
  seniorHome.age = [0, 0, 1];
  adultHome.age = [0, 1, 0];
  const offRoadHome = c.place('home', 40, 20, 0, 0, { w: 2, d: 2, floors: 1 })!;
  offRoadHome.occ = 1;
  offRoadHome.age = [0, 0, 1];
  const sNoLine = newState(1);
  const aNoLine = analyze(c, sNoLine, false);
  const is = seniorHome.y * c.size + seniorHome.x;
  const ia = adultHome.y * c.size + adultHome.x;
  const io = offRoadHome.y * c.size + offRoadHome.x;

  const s1 = c.place('stop', 22, 33, 0, 0)!;
  const s2 = c.place('stop', 44, 33, 0, 0)!;
  const sWithLine = { ...newState(1), milestone: 3, lines: [{ id: 1, name: '1 路', color: LINE_COLORS[0], stops: [s1.id, s2.id] }] };
  const aWithLine = analyze(c, sWithLine, false);
  assert.ok(aWithLine.transit.cover[is] > 0, `senior home covered by transit: ${aWithLine.transit.cover[is]}`);
  assert.ok(aWithLine.transit.cover[io] <= 0, `off-road home has no transit cover: ${aWithLine.transit.cover[io]}`);
  const seniorLivLift = aWithLine.needs.living[is] - aNoLine.needs.living[is];
  const adultLivLift = aWithLine.needs.living[ia] - aNoLine.needs.living[ia];
  assert.ok(seniorLivLift > 0 && seniorLivLift > adultLivLift, `senior transit lift ${seniorLivLift.toFixed(4)} > adult ${adultLivLift.toFixed(4)}`);
  assert.ok(aWithLine.happiness[is] - aNoLine.happiness[is] > aWithLine.happiness[ia] - aNoLine.happiness[ia]);
  assert.equal(aWithLine.needs.living[io], aNoLine.needs.living[io], 'off-road cover <= 0 never penalizes living');
  assert.equal(aWithLine.happiness[io], aNoLine.happiness[io], 'off-road cover <= 0 never penalizes happiness');

  // 4. moodBoost updates HUD needs.joy without double-counting into analyze().happiness (step adds moodBoost once).
  const aBoost = analyze(c, { ...sNoLine, moodBoost: 0.1 }, false);
  assert.ok(aBoost.needs.joy[is] > aNoLine.needs.joy[is]);
  assert.equal(aBoost.happiness[is], aNoLine.happiness[is]);
 }
});
