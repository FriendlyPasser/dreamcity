import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo, createEmpty, specs, type Building, type City } from '../src/core';
import { newState, analyze, step, census, serviceCoverage, utilitySupply, roadDistance, SERVICES, SERVICE_LOAD, UTILITY_CAPACITY } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Facility } from '../src/edits';
import { SimHost, BuildingMirror, type FromHost, type Snapshot } from '../src/simhost';
import { readSave, decodeSaveFile, encodeSaveFile, toStored, migrate, SAVE_VERSION, SaveContentError } from '../src/savefile';
import { LARGE, LARGE_KINDS, serviceOf, largeOf, type LargeKind } from '../src/large';
import { MILESTONES, isUnlocked } from '../src/progress';
import { serviceCostTag, inspectBuilding, formatBuildingCard, servicePreview, facilityHint } from '../src/inspect';

// #78 part 2: large facilities. A 64×64 map with a street along y = 20; lots north of it front the street.
function town(level = 8, money = 100000) {
 const c = createEmpty(64), s = newState(1); s.milestone = level; s.money = money;
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 return { c, s };
}
const build = (c: City, s: ReturnType<typeof newState>, kind: Facility, x: number, y = 20-specs[kind].d) => applyEdit(c, s, { t: 'service', kind, p: { x, y } });

test('every milestone from 城区 to 都会 unlocks something; the large facilities follow the issue table', () => {
 for (const m of MILESTONES.slice(4)) assert.ok(m.unlocks.length > 0, m.name);
 const at = (k: LargeKind) => MILESTONES.find(m => m.unlocks.includes(k))!.name;
 assert.deepEqual(LARGE_KINDS.map(at), ['城区', '城区', '梦城', '梦城', '河港', '新城']);
 const { c, s } = town(3);
 const r = build(c, s, 'highschool', 4);
 assert.equal(r.ok, false); assert.match(r.msg!, /中学在居民达到 1000 人时解锁/);
 assert.equal(serviceCostTag(c, s, 'highschool', { x: 4, y: 17 }).text, '中学 · 居民 1000 人解锁');
 assert.ok(isUnlocked(4, 'hospital') && !isUnlocked(4, 'policehq') && isUnlocked(5, 'firehq') && !isUnlocked(6, 'powerplant'));
});

test('each large facility serves its small kind\'s need: more capacity and reach for less upkeep per resident, more up front', () => {
 for (const k of LARGE_KINDS) {
  const l = LARGE[k], base = serviceOf(k)!, small = SERVICES[base];
  assert.equal(largeOf(base), k); assert.ok(l.cost > 2*small.cost, `${k} costs more up front`);
  if (base === 'utility') { assert.ok(l.capacity/l.upkeep > UTILITY_CAPACITY/small.upkeep, k); continue; }
  assert.ok(l.radius > small.radius, `${k} reaches further`);
  const per = SERVICE_LOAD[base]; if (per) { assert.ok(l.capacity > per); assert.ok(l.upkeep/l.capacity < small.upkeep/per, `${k} cheaper per resident`); }
 }
});

test('a 中学 is placed on a 3×3 lot on a street, reaches further along the road than a 小学 and holds 2400', () => {
 const { c, s } = town();
 assert.deepEqual(serviceCostTag(c, s, 'highschool', { x: 4, y: 17 }), { text: '中学 · ¥6,500 · 月 ¥260', bad: false });
 const r = build(c, s, 'highschool', 4); assert.equal(r.ok, true); assert.match(r.msg!, /^中学建好了。.*月维护 ¥260/);
 const b = c.at(6, 19)!; assert.deepEqual([b.kind, b.w, b.d], ['highschool', 3, 3]); assert.equal(s.money, 93500);
 const t = town(); build(t.c, t.s, 'school', 4);
 const far = 20*64+28, big = analyze(c, s), small = analyze(t.c, t.s);
 assert.ok(big.coverage.school[far] > 0 && small.coverage.school[far] === 0, 'a tile 23 road steps away');
 assert.equal(big.serviceLoad.school!.capacity, 2400); assert.equal(small.serviceLoad.school!.capacity, 800);
 // Off the street or without 3×3 room: refused, as for every facility.
 assert.match(build(c, s, 'hospital', 30, 10).msg!, /综合医院需要临街/);
 c.place('tree', 31, 18); assert.match(build(c, s, 'hospital', 30).msg!, /需要 3×3 的空地/);
 assert.equal(build(c, s, 'highschool', 40).ok, true, 'no one-per-city rule');
});

test('small and large of one kind combine: coverage is the max of each, capacity adds up in a shared catchment', () => {
 const { c, s } = town(); build(c, s, 'school', 4); build(c, s, 'highschool', 10);
 const a = analyze(c, s), r = Math.round(SERVICES.school.radius), R = LARGE.highschool.radius;
 const one = serviceCoverage(c, 'school', r, [], true, R);
 const onlySmall = serviceCoverage(c, 'school', r, [{ x: 4, y: 18, w: 2, d: 2 }], false);
 const onlyBig = serviceCoverage(c, 'school', r, [{ x: 10, y: 17, w: 3, d: 3, big: true }], false, R);
 for (let i = 0; i < one.length; i++) assert.equal(one[i], Math.max(onlySmall[i], onlyBig[i]));
 assert.equal(a.serviceLoad.school!.capacity, 3200);
 // The placement preview of a large one uses its reach and capacity too.
 const p = servicePreview(c, 'hospital', s.budget, roadDistance(c), { x: 30, y: 17 });
 assert.equal(p.load!.capacity, 2400); assert.ok(p.cov[20*64+52] > 0);
});

test('a 大型水电站 supplies 6500; a 城市公园 lifts land value further than a 街心公园; upkeep reaches the month-end ledger', () => {
 const { c, s } = town(); build(c, s, 'powerplant', 4); build(c, s, 'utility', 10);
 assert.equal(utilitySupply(c).capacity, LARGE.powerplant.capacity+UTILITY_CAPACITY);
 assert.equal(census(c).serviceUpkeep, 500+200);
 for (let d = 0; d < 30; d++) step(c, s);
 assert.equal(s.ledger.services, 700);
 const lv = (k: Facility) => { const t = town(); build(t.c, t.s, k, 20); return analyze(t.c, t.s).landValue[12*64+21]; };
 assert.ok(lv('citypark') > lv('park'), 'five tiles north of it');
});

test('undo takes a large facility back and refunds it; demolishing and rebuilding works', () => {
 const { c, s } = town(); const e = { t: 'service', kind: 'firehq', p: { x: 4, y: 17 } } as const, pre = beginUndo(c, s, e)!;
 applyEdit(c, s, e); const rec = finishUndo(c, s, pre); assert.equal(rec.spent, 5500);
 applyEdit(c, s, { t: 'undo', rec }); assert.equal(c.at(5, 18), undefined); assert.equal(s.money, 100000);
 build(c, s, 'firehq', 4); assert.equal(applyEdit(c, s, { t: 'erase', id: c.at(5, 18)!.id }).ok, true);
 assert.equal(build(c, s, 'firehq', 30).ok, true);
});

test('the card says 大型公共设施, its reach, its own capacity and its catchment; the tool hint says 3×3 and the capacity', () => {
 const { c, s } = town(); build(c, s, 'highschool', 4);
 const html = formatBuildingCard(inspectBuilding(c, s, analyze(c, s), c.at(5, 18)!));
 assert.match(html, /中学<small>大型公共设施 · 3×3<\/small>/); assert.ok(html.includes(LARGE.highschool.line));
 assert.match(html, /沿道路 26 格/); assert.match(html, /本座容量<\/span><b>2400 人/); assert.match(html, /片区服务 \/ 容量<\/span><b>0 \/ 2400 人/);
 build(c, s, 'school', 30); const small = formatBuildingCard(inspectBuilding(c, s, analyze(c, s), c.at(30, 18)!));
 assert.match(small, /小学<small>公共设施<\/small>/); assert.match(small, /本座容量<\/span><b>800 人/);
 assert.equal(facilityHint('highschool', 1), '一所中学顶三所小学，操场上总有人在跑步 · 3×3 · 覆盖沿道路 26 格 · 容量 2400 人 · ¥6,500 · 月维护 ¥260');
 assert.match(facilityHint('powerplant', 1), / · 3×3 · 供给 6500 · /);
});

test('an overloaded 小学 suggests a 中学 once it is unlocked', () => {
 const reasons = (level: number) => {
  const { c, s } = town(level); build(c, s, 'school', 4); build(c, s, 'utility', 40);
  for (let k = 0; k < 6; k++) c.place('highrise', 8+k*2, 21, 0, 0, { w: 2, d: 2, floors: 10 });
  return inspectBuilding(c, s, analyze(c, s), c.at(9, 22)!).reasons.join('|');
 };
 assert.match(reasons(3), /小学超负荷.*再建一座小学(?!，或)/); assert.match(reasons(4), /再建一座小学，或换成一座中学/);
});

test('large facilities survive the worker snapshot, save, export / import; save 15 → 16 carries an older save over unchanged', () => {
 const posted: FromHost[] = [], h = new SimHost(x => posted.push(x), () => 0, m => posted.push(m));
 const { c, s } = town();
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 LARGE_KINDS.forEach((kind, k) => h.handle({ type: 'edit', seq: 2+k, edit: { t: 'service', kind, p: { x: 2+k*5, y: 17 } } }));
 h.advance();
 const mirror = new BuildingMirror(), snaps = posted.filter((m): m is Snapshot => m.type === 'state');
 for (const x of snaps) mirror.apply(x.buildings);
 const bigs = (l: Building[]) => l.filter(b => (LARGE_KINDS as string[]).includes(b.kind)).map(b => `${b.kind}@${b.x},${b.y}`).sort();
 assert.equal(bigs(mirror.list(snaps.at(-1)!.buildings)).length, 6);
 for (const m of posted) assert.doesNotThrow(() => structuredClone(m));
 const g = { city: h.city.serialize(), sim: structuredClone(h.sim), savedAt: 1 };
 assert.deepEqual(bigs(readSave(structuredClone(toStored(g))).city.buildings), bigs([...h.city.buildings.values()]));
 assert.deepEqual(bigs(decodeSaveFile(encodeSaveFile(g)).city.buildings), bigs([...h.city.buildings.values()]));
 assert.ok(SAVE_VERSION >= 16);
 const d = createDemo(), ds = newState(3); for (let i = 0; i < 3; i++) step(d, ds);
 const old = { ...toStored({ city: d.serialize(), sim: ds, savedAt: 2 }), version: 15 }, up = migrate(structuredClone(old));
 assert.equal(up.version, SAVE_VERSION); assert.deepEqual({ ...migrate(structuredClone(old), 17), version: 15 }, structuredClone(old), 'unchanged up to 17 (18 is #103)');
 const bad = structuredClone(toStored(g)) as any; bad.city.buildings.find((b: Building) => b.kind === 'hospital').w = 2;
 assert.throws(() => readSave(bad), (e: unknown) => e instanceof SaveContentError && /大型设施占地无效/.test(e.message));
});

test('balance: in an 8000-resident district large facilities save upkeep and space for more up front; in a 2600 one small ones are cheaper', async () => {
 const { facilityScenario } = await import('../src/balance');
 const [s8, l8] = (['small', 'large'] as const).map(p => facilityScenario(7, p, 0));
 const [s2, l2] = (['small', 'large'] as const).map(p => facilityScenario(4, p, 0));
 assert.ok(s8.pop > 8000 && s8.pop < 9000);
 assert.ok(l8.upkeep < s8.upkeep && l8.tiles < s8.tiles && l8.cost > s8.cost, JSON.stringify([s8.upkeep, l8.upkeep, s8.cost, l8.cost]));
 assert.ok(s2.upkeep < l2.upkeep && s2.cost < l2.cost, JSON.stringify([s2.upkeep, l2.upkeep]));
 for (const r of [s8, l8, s2, l2]) { assert.equal(r.overloaded, 0); assert.ok(r.happiness > .6, `${r.plan} ${r.happiness}`); }
});
