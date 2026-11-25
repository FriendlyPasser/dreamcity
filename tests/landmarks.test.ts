import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmpty, createDemo, type Building, type City } from '../src/core';
import { newState, analyze, step, census } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { SimHost, BuildingMirror, type FromHost, type Snapshot } from '../src/simhost';
import { readSave, decodeSaveFile, encodeSaveFile, toStored, migrate, SAVE_VERSION, SaveContentError } from '../src/savefile';
import { LANDMARKS, LANDMARK_KINDS, landmarkIn, type LandmarkKind } from '../src/landmarks';
import { MILESTONES, isUnlocked } from '../src/progress';
import { GOALS } from '../src/goals';
import { serviceCostTag, inspectBuilding, formatBuildingCard } from '../src/inspect';

// #78: landmarks. A 64×64 map with a street along y = 20; lots north of it front the street.
function town(level = 8, money = 100000) {
 const c = createEmpty(64), s = newState(1); s.milestone = level; s.money = money;
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 return { c, s };
}
const build = (c: City, s: ReturnType<typeof newState>, kind: LandmarkKind, x: number, y = 17) => applyEdit(c, s, { t: 'service', kind, p: { x, y } });

test('河港, 新城 and 都会 each unlock one landmark; before that it is refused with the condition', () => {
 assert.deepEqual(MILESTONES.map(m => m.unlocks.filter(u => (LANDMARK_KINDS as string[]).includes(u))), [[], [], [], [], [], [], ['lighthouse'], ['gallery'], ['tvtower'], [], []]);
 const { c, s } = town(5);
 const r = build(c, s, 'lighthouse', 4);
 assert.equal(r.ok, false); assert.match(r.msg!, /河港灯塔在居民达到 3000 人时解锁/);
 assert.equal(serviceCostTag(c, s, 'lighthouse', { x: 4, y: 17 }).text, '河港灯塔 · 居民 3000 人解锁');
 assert.equal(isUnlocked(6, 'lighthouse') && !isUnlocked(6, 'gallery') && isUnlocked(8, 'tvtower'), true);
});

test('a landmark takes a 3×3 lot on a street, costs its price, clears the zoning under it and says its line', () => {
 const { c, s } = town();
 for (let y = 17; y < 20; y++) for (let x = 4; x < 7; x++) c.zones[y*64+x] = 1;
 assert.deepEqual(serviceCostTag(c, s, 'gallery', { x: 4, y: 17 }), { text: '梦城美术馆 · ¥20,000', bad: false });
 const r = build(c, s, 'gallery', 4);
 assert.equal(r.ok, true); assert.match(r.msg!, /^梦城美术馆落成了。周末的美术馆/);
 const b = c.at(6, 19)!;
 assert.deepEqual([b.kind, b.x, b.y, b.w, b.d], ['gallery', 4, 17, 3, 3]);
 assert.equal(s.money, 80000);
 for (let y = 17; y < 20; y++) for (let x = 4; x < 7; x++) assert.equal(c.zones[y*64+x], 0);
 // Off the street, or on a lot smaller than 3×3: refused.
 let t = build(c, s, 'tvtower', 30, 10); assert.equal(t.ok, false); assert.match(t.msg!, /电视塔需要临街/);
 c.place('tree', 31, 18);
 t = build(c, s, 'tvtower', 30); assert.equal(t.ok, false); assert.match(t.msg!, /需要 3×3 的空地/);
 const poor = town(8, 100); t = build(poor.c, poor.s, 'lighthouse', 4); assert.match(t.msg!, /资金不够：需要 ¥12,000/);
});

test('one of each per city: the second is refused with where the first stands; after demolishing it can be built again', () => {
 const { c, s } = town();
 assert.equal(build(c, s, 'lighthouse', 4).ok, true);
 const money = s.money, r = build(c, s, 'lighthouse', 12);
 assert.equal(r.ok, false); assert.match(r.msg!, /河港灯塔每座城市只能有一座，已经建在 \(4, 17\)/);
 assert.equal(s.money, money); assert.equal(c.at(12, 17), undefined);
 assert.equal(serviceCostTag(c, s, 'lighthouse', { x: 12, y: 17 }).text, '河港灯塔 · 每城一座，已建成');
 assert.equal(build(c, s, 'gallery', 12).ok, true, 'another kind is fine');
 assert.equal(applyEdit(c, s, { t: 'erase', id: landmarkIn(c, 'lighthouse')!.id }).ok, true);
 assert.equal(build(c, s, 'lighthouse', 30).ok, true);
 assert.equal(landmarkIn(c, 'lighthouse')!.x, 30);
});

test('a landmark lifts land value and mood around it, more for the later ones, nothing beyond its reach, and costs no upkeep', () => {
 const lift = (kind: LandmarkKind) => {
  const { c, s } = town(); const base = analyze(c, s); build(c, s, kind, 20);
  const a = analyze(c, s), at = (x: number, y: number) => y*64+x, i = at(21, 22), far = at(21, 22+LANDMARKS[kind].reach+3);
  return { lv: a.landValue[i]-base.landValue[i], happy: a.happiness[i]-base.happiness[i], farLv: a.landValue[far]-base.landValue[far], c };
 };
 const [l, g, t] = LANDMARK_KINDS.map(lift);
 assert.ok(l.lv > 0 && l.lv < g.lv && g.lv < t.lv, `${l.lv} ${g.lv} ${t.lv}`);
 assert.ok(l.happy > 0 && l.happy < g.happy && g.happy < t.happy, `${l.happy} ${g.happy} ${t.happy}`);
 for (const v of [l, g, t]) { assert.equal(v.farLv, 0); assert.equal(census(v.c).trees, 0, 'not counted as trees (no upkeep)'); }
});

test('undo takes a landmark back and refunds it (label 建地标); the goal needs all three', () => {
 const { c, s } = town(); const goal = GOALS.find(x => x.id === 'landmarks')!;
 assert.equal(goal.need, 8);
 const e: Edit = { t: 'service', kind: 'tvtower', p: { x: 4, y: 17 } }, pre = beginUndo(c, s, e)!;
 applyEdit(c, s, e); const rec = finishUndo(c, s, pre);
 assert.equal(rec.label, '建地标'); assert.equal(rec.spent, 30000);
 applyEdit(c, s, { t: 'undo', rec }); assert.equal(landmarkIn(c, 'tvtower'), undefined); assert.equal(s.money, 100000);
 build(c, s, 'lighthouse', 4); build(c, s, 'gallery', 10); assert.equal(goal.ready(c, s), false);
 build(c, s, 'tvtower', 16); assert.equal(goal.ready(c, s), true);
});

test('the card names the landmark, says 地标, its line and its reach', () => {
 const { c, s } = town(); build(c, s, 'lighthouse', 4);
 const html = formatBuildingCard(inspectBuilding(c, s, analyze(c, s), c.at(5, 18)!));
 assert.match(html, /河港灯塔<small>地标<\/small>/); assert.ok(html.includes(LANDMARKS.lighthouse.line)); assert.match(html, /周边 8 格的地价与满意度/);
 assert.ok(!html.includes('服务覆盖'));
});

test('landmarks survive the worker snapshot, save, export / import; save 14 → 15 carries an older save over unchanged', () => {
 const posted: FromHost[] = [], h = new SimHost(x => posted.push(x), () => 0, m => posted.push(m));
 const { c, s } = town();
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 LANDMARK_KINDS.forEach((kind, k) => h.handle({ type: 'edit', seq: 2+k, edit: { t: 'service', kind, p: { x: 4+k*6, y: 17 } } }));
 h.advance();
 const mirror = new BuildingMirror(), snaps = posted.filter((m): m is Snapshot => m.type === 'state');
 for (const x of snaps) mirror.apply(x.buildings);
 const marks = (l: Building[]) => l.filter(b => (LANDMARK_KINDS as string[]).includes(b.kind)).map(b => `${b.kind}@${b.x},${b.y}`);
 assert.deepEqual(marks(mirror.list(snaps.at(-1)!.buildings)), ['lighthouse@4,17', 'gallery@10,17', 'tvtower@16,17']);
 for (const m of posted) assert.doesNotThrow(() => structuredClone(m));
 const g = { city: h.city.serialize(), sim: structuredClone(h.sim), savedAt: 1 };
 assert.deepEqual(marks(readSave(structuredClone(toStored(g))).city.buildings), marks([...h.city.buildings.values()]));
 assert.deepEqual(marks(decodeSaveFile(encodeSaveFile(g)).city.buildings), marks([...h.city.buildings.values()]));
 assert.ok(SAVE_VERSION >= 15);
 const d = createDemo(), ds = newState(3); for (let i = 0; i < 3; i++) step(d, ds);
 const old = { ...toStored({ city: d.serialize(), sim: ds, savedAt: 2 }), version: 14 }, up = migrate(structuredClone(old));
 assert.equal(up.version, SAVE_VERSION); assert.deepEqual({ ...migrate(structuredClone(old), 17), version: 14 }, structuredClone(old), 'unchanged up to 17 (18 is #103)');
 const bad = structuredClone(toStored(g)) as any; bad.city.buildings.find((b: Building) => b.kind === 'gallery').w = 2;
 assert.throws(() => readSave(bad), (e: unknown) => e instanceof SaveContentError && /地标占地无效/.test(e.message));
});
