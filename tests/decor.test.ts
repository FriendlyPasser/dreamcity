import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmpty, createDemo, City, WATER, MAP_SIZE, type Building } from '../src/core';
import { newState, analyze, step } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { SimHost, BuildingMirror, type FromHost, type Snapshot } from '../src/simhost';
import { readSave, encodeSaveFile, decodeSaveFile, toStored, migrate, SAVE_VERSION, SaveContentError } from '../src/savefile';
import { DECORS, decorOf } from '../src/decor';
import { treeCostTag, inspectBuilding, formatBuildingCard } from '../src/inspect';
import { GREENS } from '../src/tools';

// #78 part one: street decorations (花坛 / 小广场 / 喷泉) placed with the 树木 tool.
const place = (c: City, s = newState(1), e: Edit) => { const pre = beginUndo(c, s, e)!; const r = applyEdit(c, s, e); return { r, rec: r.ok ? finishUndo(c, s, pre) : null, s }; };

test('each decoration costs its price, needs no street and lands as a 1×1 decor building', () => {
 DECORS.forEach((d, i) => {
  const c = createEmpty(64), s = newState(1); s.money = 1000;
  const { r } = place(c, s, { t: 'tree', p: { x: 3, y: 3 }, decor: i });
  assert.equal(r.ok, true, d.label);
  const b = c.at(3, 3)!;
  assert.deepEqual([b.kind, b.variant, b.w, b.d], ['decor', i, 1, 1]);
  assert.equal(decorOf(b), d); assert.equal(s.money, 1000-d.cost);
  assert.match(r.msg!, new RegExp(`^${d.label}摆好了`));
 });
 assert.ok(DECORS[0].cost < DECORS[1].cost && DECORS[1].cost < DECORS[2].cost, 'bed < plaza < fountain');
});

test('a decoration is refused without the money, on water, on a taken tile, and for an unknown kind', () => {
 const c = createEmpty(64), s = newState(1);
 s.money = DECORS[2].cost-1;
 let r = place(c, s, { t: 'tree', p: { x: 3, y: 3 }, decor: 2 }).r;
 assert.equal(r.ok, false); assert.match(r.msg!, /资金不够：喷泉需要 ¥200/);
 assert.equal(treeCostTag(c, s.money, { x: 3, y: 3 }, 2).bad, true);
 s.money = 5000; c.terrain[5*64+5] = WATER;
 assert.equal(place(c, s, { t: 'tree', p: { x: 5, y: 5 }, decor: 0 }).r.ok, false);
 assert.equal(place(c, s, { t: 'tree', p: { x: 7, y: 7 }, decor: 0 }).r.ok, true);
 r = place(c, s, { t: 'tree', p: { x: 7, y: 7 }, decor: 1 }).r;
 assert.equal(r.ok, false); assert.match(r.msg!, /放不下小广场/);
 assert.equal(place(c, s, { t: 'tree', p: { x: 9, y: 9 }, decor: 3 }).r.ok, false);
 assert.equal(place(c, s, { t: 'tree', p: { x: 9, y: 9 }, decor: .5 }).r.ok, false);
 assert.equal(c.at(9, 9), undefined);
 assert.deepEqual(treeCostTag(c, s.money, { x: 9, y: 9 }, 1), { text: '小广场 · ¥80', bad: false });
});

test('decorations lift nearby land value a little: bed < plaza < fountain, and only the tree cleans the air', () => {
 const lift = (kind: 'tree' | 'decor', v: number) => {
  const c = createEmpty(64), s = newState(1), base = analyze(c, s);
  c.place(kind, 20, 20, kind === 'tree' ? 3 : 0, v);
  const a = analyze(c, s), i = 20*64+21;
  return { lv: a.landValue[i]-base.landValue[i], far: a.landValue[20*64+26]-base.landValue[20*64+26] };
 };
 const [bed, plaza, fountain] = [0, 1, 2].map(v => lift('decor', v));
 assert.ok(bed.lv > 0 && bed.lv < plaza.lv && plaza.lv < fountain.lv, `${bed.lv} ${plaza.lv} ${fountain.lv}`);
 assert.ok(fountain.lv < .1, 'a light touch');
 for (const d of [bed, plaza, fountain]) assert.equal(d.far, 0, 'nothing beyond its reach');
});

test('undo takes the decoration back and refunds it; the label says 摆装饰', () => {
 const h = new SimHost(() => {}), c = createEmpty(64), s = newState(1); s.money = 1000;
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 const e: Edit = { t: 'tree', p: { x: 4, y: 4 }, decor: 2 }, pre = beginUndo(h.city, h.sim, e)!;
 h.handle({ type: 'edit', seq: 2, edit: e });
 const rec = finishUndo(h.city, h.sim, pre);
 assert.equal(rec.label, '摆装饰'); assert.equal(rec.spent, 200); assert.equal(h.sim.money, 800);
 h.handle({ type: 'edit', seq: 3, edit: { t: 'undo', rec } });
 assert.equal(h.city.at(4, 4), undefined); assert.equal(h.sim.money, 1000);
});

test('decorations survive save, export / import and the worker snapshot, and clone cleanly', () => {
 const posted: FromHost[] = [], h = new SimHost(x => posted.push(x), () => 0, m => posted.push(m));
 const c = createEmpty(64), s = newState(2); s.money = 2000;
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 DECORS.forEach((_, i) => h.handle({ type: 'edit', seq: 2+i, edit: { t: 'tree', p: { x: 10+i, y: 10 }, decor: i } }));
 h.advance();
 const mirror = new BuildingMirror(), snaps = posted.filter((m): m is Snapshot => m.type === 'state');
 for (const x of snaps) mirror.apply(x.buildings);
 const list = mirror.list(snaps.at(-1)!.buildings), decor = (l: Building[]) => l.filter(b => b.kind === 'decor').map(b => [b.x, b.y, b.variant]);
 assert.deepEqual(decor(list), [[10, 10, 0], [11, 10, 1], [12, 10, 2]]);
 for (const m of posted) assert.doesNotThrow(() => structuredClone(m));
 const g = { city: h.city.serialize(), sim: structuredClone(h.sim), savedAt: 1 };
 assert.deepEqual(decor(readSave(structuredClone(toStored(g))).city.buildings), decor(list));
 assert.deepEqual(decor(decodeSaveFile(encodeSaveFile(g)).city.buildings), decor(list));
});

test('save 13 → 14: an older save carries over unchanged; a bad decoration is reported as damaged', () => {
 assert.ok(SAVE_VERSION >= 14);
 const c = createDemo(), s = newState(5); for (let i = 0; i < 3; i++) step(c, s);
 const old = { ...toStored({ city: c.serialize(), sim: s, savedAt: 9 }), version: 13 };
 const up = migrate(structuredClone(old));
 assert.equal(up.version, SAVE_VERSION);
 // Up to 17 nothing changes; 18 (#103) adds the new chains, checked in chains.test.ts.
 assert.deepEqual({ ...migrate(structuredClone(old), 17), version: 13 }, structuredClone(old));
 const g = readSave(structuredClone(old));
 assert.equal(g.city.buildings.length, c.buildings.size);
 const bad = (b: Partial<Building>) => { const r = structuredClone(toStored({ city: createEmpty(32).serialize(), sim: newState(1), savedAt: 0 })) as any;
  r.city.buildings = [{ id: 1, x: 2, y: 2, w: 1, d: 1, floors: 0, color: 0, kind: 'decor', variant: 0, ...b }]; r.city.nextId = 2; return () => readSave(r); };
 assert.doesNotThrow(bad({}));
 for (const b of [{ variant: 3 }, { w: 2 }]) assert.throws(bad(b), (e: unknown) => e instanceof SaveContentError && e.kind === 'corrupt' && /装饰类型无效/.test(e.message));
});

test('the 树木 tool lists the tree first, then the three decorations; the card names the decoration and says its line', () => {
 assert.deepEqual(GREENS.map(g => g[1]), ['银杏树', '花坛', '小广场', '喷泉']);
 const c = createEmpty(64), s = newState(1); c.place('decor', 5, 5, 0, 1);
 const r = inspectBuilding(c, s, null, c.at(5, 5)!);
 assert.equal(r.label, '小广场'); assert.equal(r.decor, DECORS[1].line);
 const html = formatBuildingCard(r);
 assert.match(html, /小广场<small>地景<\/small>/); assert.ok(html.includes(DECORS[1].line));
 assert.match(html, /地价/); assert.ok(!html.includes('服务覆盖'), 'no service meters on a decoration');
});

test('the demo district and its golden days are untouched: no decorations, same map size', () => {
 const c = createDemo(); assert.equal(c.size, MAP_SIZE);
 assert.equal([...c.buildings.values()].filter(b => b.kind === 'decor').length, 0);
});
