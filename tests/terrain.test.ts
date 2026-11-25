import test from 'node:test';
import assert from 'node:assert/strict';
import { City, BLOCK, WATER, createDemo, avenueStart, iso, type Preset } from '../src/core';
import { newState, step, analyze, type SimState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo } from '../src/edits';
import { generateTerrain, createBareCity, createNew, startView, wildGround, canExpand, expandPrice, expandLeft, startBlocks, blockInfo, nearWater, BRIDGE_EXTRA, EXPAND } from '../src/terrain';
import { advanceMilestone, claimsAt, levelFor, MILESTONES } from '../src/progress';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { roadCostTag, zoneCostTag, treeCostTag, serviceCostTag } from '../src/inspect';
import { gateRoutes, roadComponents } from '../src/traffic';
import { ROAD_LEVELS } from '../src/roads';

// Terrain and map expansion (#58).
const S = 256, rich = (milestone = 0, money = 1e6): SimState => ({ ...newState(), money, milestone });
const water = (t: Uint8Array) => t.reduce((a, v) => a+v, 0);

test('terrain: the same preset and seed give the same map; other seeds give other maps; plain is flat', () => {
 for (const preset of ['valley', 'bay'] as Preset[]) {
  const a = generateTerrain(S, { preset, seed: 7 }), b = generateTerrain(S, { preset, seed: 7 }), c = generateTerrain(S, { preset, seed: 8 });
  assert.deepEqual(a, b, `${preset} is deterministic`);
  assert.notDeepEqual(a, c, `${preset} depends on the seed`);
  assert.ok(water(a) > S*3, `${preset} has water`);
 }
 assert.equal(water(generateTerrain(S, { preset: 'plain', seed: 7 })), 0);
});

test('terrain: the 河谷 river runs edge to edge, 3–6 tiles wide; the start blocks stay dry', () => {
 for (let seed = 1; seed <= 20; seed++) {
  const t = generateTerrain(S, { preset: 'valley', seed });
  for (let y = 0; y < S; y++) {
   // The river is the run of water east of the start area (the lake is in the west).
   let w = 0; for (let x = S/2+BLOCK; x < S; x++) w += t[y*S+x];
   assert.ok(w >= 3 && w <= 6, `seed ${seed} row ${y}: river ${w} wide`);
  }
  for (const preset of ['valley', 'bay'] as Preset[]) { const c = createBareCity(S, { preset, seed });
   for (const k of startBlocks(S)) assert.equal(blockInfo(c, k).water, 0, `${preset} seed ${seed}: start block ${k} is dry`); }
 }
});

test('terrain: a new city can always reach the outside — the avenue bridges the river and touches the map edge', () => {
 for (let seed = 1; seed <= 20; seed++) for (const preset of ['plain', 'valley', 'bay'] as Preset[]) {
  const c = createNew(S, { preset, seed }), n = S, mid = S/2;
  const comp = roadComponents(c), a = comp[mid*n+avenueStart(S)], e = comp[mid*n+S-1];
  assert.ok(a >= 0 && a === e, `${preset} ${seed}: the avenue is one road from the start area to the east edge`);
  assert.ok(gateRoutes(c).gates > 0, `${preset} ${seed}: there is a city gate`);
  // Land route too: the start area connects over dry land to some map edge, so the city can grow outward.
  const seen = new Uint8Array(n*n), q = [mid*n+mid]; seen[q[0]] = 1; let edge = false;
  for (let h = 0; h < q.length && !edge; h++) { const i = q[h], x = i%n, y = (i-x)/n;
   if (x===0 || y===0 || x===n-1 || y===n-1) edge = true;
   for (const j of [x>0?i-1:-1, x<n-1?i+1:-1, y>0?i-n:-1, y<n-1?i+n:-1]) if (j>=0 && !seen[j] && !c.terrain[j]) { seen[j] = 1; q.push(j); } }
  assert.ok(edge, `${preset} ${seed}: dry land reaches an edge`);
 }
});

// A valley city with every block open, and the river's first wet tile on the avenue row above it.
function valley() {
 const c = createBareCity(S, { preset: 'valley', seed: 3 }); c.open.fill(1);
 const y = S/2-6; let x = S/2+BLOCK; while (!c.water(x, y)) x++;
 return { c, x, y };
}
test('water: no zoning, building or trees on water — and the reason says 水面', () => {
 const { c, x, y } = valley(), s = rich(2);
 const z = applyEdit(c, s, { t: 'zone', a: { x: x-2, y }, b: { x: x+1, y }, z: 1 });
 assert.ok(z.ok && /跳过 2 格水面/.test(z.msg!), z.msg);
 assert.equal(c.zones[y*S+x], 0); assert.equal(c.zones[y*S+x-1], 1);
 assert.match(zoneCostTag(c, { x, y }, { x: x+1, y }, 1).text, /水面不能划区/);
 const tree = applyEdit(c, s, { t: 'tree', p: { x, y } }); assert.ok(!tree.ok); assert.match(tree.msg!, /水面/);
 assert.match(treeCostTag(c, 1e6, { x, y }).text, /水面/);
 assert.ok(!c.canPlace(x, y, 1, 1) && !c.place('home', x-1, y));
 const svc = applyEdit(c, s, { t: 'service', kind: 'utility', p: { x: x-1, y } }); assert.ok(!svc.ok); assert.match(svc.msg!, /水面/);
 assert.match(serviceCostTag(c, s, 'utility', { x: x-1, y }).text, /水面/);
 const stop = applyEdit(c, s, { t: 'stop', p: { x, y } }); assert.ok(!stop.ok); assert.match(stop.msg!, /水面/);
});
test('zoning that places nothing: water or closed blocks get the error cue; roads or already-zoned land stay silent', () => {
 const { c, x, y } = valley(), s = rich(2);
 let w = 0; while (c.water(x+w, y)) w++;
 const wet = applyEdit(c, s, { t: 'zone', a: { x, y }, b: { x: x+w-1, y }, z: 1 });
 assert.ok(!wet.ok); assert.equal(wet.sound, 'error'); assert.match(wet.msg!, /水面/);
 const fresh = createNew(S), outside = { x: S/2-BLOCK-5, y: S/2-10 };
 const shut = applyEdit(fresh, s, { t: 'zone', a: outside, b: { x: outside.x+1, y: outside.y }, z: 1 });
 assert.ok(!shut.ok); assert.equal(shut.sound, 'error');
 const p = { x: S/2-10, y: S/2-10 };
 assert.ok(applyEdit(fresh, s, { t: 'zone', a: p, b: { x: p.x+1, y: p.y }, z: 1 }).ok);
 const again = applyEdit(fresh, s, { t: 'zone', a: p, b: { x: p.x+1, y: p.y }, z: 1 });
 assert.ok(!again.ok); assert.equal(again.sound, undefined, 'a drag over land already zoned is a quiet no-op');
});
test('water: a road over water is a bridge, costs more, and carries traffic like any road', () => {
 const { c, x, y } = valley(), s = rich();
 let w = 0; while (c.water(x+w, y)) w++;
 const tag = roadCostTag(c, s.money, { x: x-2, y }, { x: x+w+1, y }, 1);
 assert.match(tag.text, new RegExp(`含 ${w} 格桥`)); assert.match(tag.text, new RegExp(`¥${((w+4)*ROAD_LEVELS[1].cost+w*BRIDGE_EXTRA).toLocaleString('zh-CN')}`));
 const before = s.money, r = applyEdit(c, s, { t: 'road', a: { x: x-2, y }, b: { x: x+w+1, y } });
 assert.ok(r.ok && /其中 \d+ 格是桥/.test(r.msg!), r.msg);
 assert.equal(before-s.money, (w+4)*ROAD_LEVELS[1].cost+w*BRIDGE_EXTRA);
 const comp = roadComponents(c); assert.equal(comp[y*S+x-2], comp[y*S+x+w+1], 'one road across the river');
 // Bridges take every road level.
 assert.ok(applyEdit(c, s, { t: 'road', a: { x: x-2, y }, b: { x: x+w+1, y }, level: 3 }).ok);
 assert.equal(c.roads[y*S+x], 3);
});

test('expansion: a new city builds only in the middle 2×2 blocks', () => {
 const c = createBareCity(S), s = rich(), B = c.blocks;
 assert.equal(B, 8); assert.deepEqual(startBlocks(S), [27, 28, 35, 36]);
 assert.equal([...c.open].filter(Boolean).length, 4);
 const inside = { x: S/2-10, y: S/2-10 }, outside = { x: S/2-BLOCK-5, y: S/2-10 };
 assert.ok(applyEdit(c, s, { t: 'tree', p: inside }).ok);
 const t = applyEdit(c, s, { t: 'tree', p: outside }); assert.ok(!t.ok); assert.match(t.msg!, /还没开放/);
 const r = applyEdit(c, s, { t: 'road', a: { x: S/2-BLOCK+2, y: S/2-10 }, b: { x: S/2-BLOCK-3, y: S/2-10 } }); assert.ok(!r.ok); assert.match(r.msg!, /还没开放/);
 assert.match(roadCostTag(c, s.money, outside, { x: outside.x, y: outside.y+3 }).text, /未开放/);
 const z = applyEdit(c, s, { t: 'zone', a: outside, b: { x: outside.x+1, y: outside.y } , z: 1 }); assert.ok(!z.ok); assert.match(z.msg!, /未开放/);
 // The avenue already runs through the closed blocks to the edge, so the city has its gate.
 assert.ok(gateRoutes(c).gates > 0);
});
test('expansion: milestones grant claims; buy adjacent blocks only, at a rising price', () => {
 const c = createBareCity(S), s = rich(0), west = 26, far = 0;
 assert.equal(claimsAt(0), 0); assert.ok(claimsAt(1) >= 1 && claimsAt(MILESTONES.length-1) > claimsAt(5));
 assert.ok(canExpand(c, west) && !canExpand(c, far) && !canExpand(c, 27));
 let r = applyEdit(c, s, { t: 'expand', block: west }); assert.ok(!r.ok); assert.match(r.msg!, /名额/);
 s.milestone = 1; assert.equal(expandLeft(c, 1), claimsAt(1));
 r = applyEdit(c, s, { t: 'expand', block: far }); assert.ok(!r.ok); assert.match(r.msg!, /相邻/);
 const money = s.money, price = expandPrice(c); assert.equal(price, EXPAND.base);
 r = applyEdit(c, s, { t: 'expand', block: west }); assert.ok(r.ok, r.msg); assert.equal(money-s.money, price); assert.equal(c.open[west], 1);
 assert.equal(expandPrice(c), EXPAND.base+EXPAND.step, 'the next block costs more');
 assert.ok(canExpand(c, 25), 'the block beyond is now adjacent');
 r = applyEdit(c, s, { t: 'expand', block: 25 }); assert.ok(!r.ok); assert.match(r.msg!, /名额用完/);
 assert.ok(applyEdit(c, s, { t: 'tree', p: { x: S/2-BLOCK-5, y: S/2-10 } }).ok, 'the bought block can be built on');
 s.milestone = 2; s.money = 10;
 r = applyEdit(c, s, { t: 'expand', block: 25 }); assert.ok(!r.ok); assert.match(r.msg!, /资金不够/);
});

test('expansion: the endgame milestones let a standard city buy all 64 blocks at capped prices', () => {
 const c = createBareCity(S), s = rich(levelFor(7999), 3e6);
 const nextBlock = () => c.open.findIndex((_, k) => canExpand(c, k));
 for (const { pop, reward, claims, total } of [
  { pop: 8000, reward: 32000, claims: 18, total: 22 },
  { pop: 15000, reward: 45000, claims: 12, total: 34 },
  { pop: 28000, reward: 68000, claims: 30, total: 64 },
 ]) {
  const money = s.money;
  s.pop = pop-1; assert.deepEqual(advanceMilestone(s), []);
  s.pop = pop;
  assert.deepEqual(advanceMilestone(s).map(m => m.pop), [pop]);
  assert.equal(s.money-money, reward);
  assert.equal(expandLeft(c, s.milestone), claims);
  for (let i = 0; i < claims; i++) {
   const block = nextBlock(), before = s.money, bought = total-claims-4+i;
   assert.ok(block >= 0, 'an unopened block is still adjacent');
   const r = applyEdit(c, s, { t: 'expand', block }); assert.ok(r.ok, r.msg);
   assert.equal(before-s.money, Math.min(36000, 4000+2000*bought));
  }
  assert.equal(c.open.filter(Boolean).length, total);
  assert.equal(expandLeft(c, s.milestone), 0);
  if (total < 64) assert.match(applyEdit(c, s, { t: 'expand', block: nextBlock() }).msg!, /名额用完/);
 }
 assert.equal(nextBlock(), -1);
 const back = readSave(decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim: s, savedAt: 1 })));
 assert.equal(back.sim.milestone, levelFor(28000));
 assert.ok(City.from(back.city).open.every(Boolean));
});

test('saves: v9 keeps terrain, open blocks and the preset; older saves load flat and fully open', () => {
 assert.ok(SAVE_VERSION >= 9);
 const c = createNew(S, { preset: 'bay', seed: 11 }), sim = newState();
 const back = readSave(decodeSaveFile(encodeSaveFile({ city: c.serialize(), sim, savedAt: 1 })));
 const d = City.from(back.city);
 assert.ok(Buffer.from(d.terrain).equals(Buffer.from(c.terrain)), 'terrain kept'); assert.deepEqual([...d.open], [...c.open]); assert.deepEqual(d.land, { preset: 'bay', seed: 11, nature: 1 });
 assert.deepEqual(d.serialize().buildings, c.serialize().buildings, 'wild trees and placement survive the save');
 // A v8 save (no terrain/open/land).
 const old = createDemo(true, S).serialize(); assert.equal(old.terrain, undefined); assert.equal(old.open, undefined);
 const v8 = readSave({ ...toStored({ city: old, sim, savedAt: 1 }), version: 8 }), e = City.from(v8.city);
 assert.equal(water(e.terrain), 0); assert.ok(e.open.every(v => v === 1)); assert.equal(e.land, null);
 // A building on water is a broken save.
 const bad = c.serialize(); const i = bad.terrain!.indexOf(WATER), x = i%S, y = (i-x)/S;
 bad.buildings.push({ id: bad.nextId++, x, y, w: 1, d: 1, floors: 0, color: 0, kind: 'tree', variant: 0 });
 assert.throws(() => readSave(toStored({ city: bad, sim, savedAt: 1 })), /水面/);
 assert.throws(() => readSave(toStored({ city: { ...c.serialize(), open: new Uint8Array(3) }, sim, savedAt: 1 })), /地块/);
});
test('demo: a small river with a bridge on the road out of town, away from every lot', () => {
 const d = createDemo(false, S); let bridges = 0;
 for (let i = 0; i < S*S; i++) if (d.terrain[i]) { assert.equal(d.cells[i], 0); assert.equal(d.zones[i], 0); if (d.roads[i]) bridges++; }
 assert.ok(bridges >= 8, `${bridges} bridge tiles`); assert.ok(gateRoutes(d).gates > 0);
});
test('saves: an older city runs day by day exactly as on a flat map', () => {
 const a = createDemo(false, S), b = City.from(readSave(toStored({ city: a.serialize(), sim: newState(), savedAt: 1 })).city);
 const sa = { ...newState(), money: 1e5 }, sb = structuredClone(sa);
 for (let d = 0; d < 20; d++) { step(a, sa); step(b, sb); }
 assert.deepEqual(sb, sa); assert.deepEqual(b.serialize(), a.serialize());
});

test('wild nature: every preset seeds forests, scatter, flower patches and grass deterministically', () => {
 for (const preset of ['plain', 'valley', 'bay'] as const) {
  const a = createNew(S, { preset, seed: 3 }), b = createNew(S, { preset, seed: 3 }), other = createNew(S, { preset, seed: 4 });
  assert.deepEqual(a.serialize(), b.serialize(), preset);
  assert.notDeepEqual(a.serialize().buildings, other.serialize().buildings);
  const cover = wildGround(S, a.land)!;
  assert.deepEqual(cover, wildGround(S, b.land));
  assert.notDeepEqual(cover, wildGround(S, other.land));
  assert.ok(cover.includes(1) && cover.includes(2));
  assert.ok([...a.buildings.values()].some(t => t.wild && a.isOpen(t.x, t.y)));
  for (const t of a.buildings.values()) {
   assert.equal(t.wild, true);
   assert.ok(!a.road(t.x, t.y) && !a.water(t.x, t.y) && Math.abs(t.y+.5-S/2)>=5);
  }
 }
});

test('wild nature: first camera frames water, woodland and the avenue in all three presets', () => {
 for (const preset of ['plain', 'valley', 'bay'] as const) for (const seed of [1, 2, 7, 117, 4567]) {
  const a = createNew(S, { preset, seed }), focus = startView(S, a.land), center = iso(focus.x, focus.y);
  const visible = (x: number, y: number) => { const p = iso(x+.5, y+.5); return Math.abs(p.x-center.x)<660 && Math.abs(p.y-center.y)<380; };
  assert.ok([...a.buildings.values()].filter(t => visible(t.x, t.y)).length>=8, `${preset} ${seed} woodland`);
  assert.ok(a.terrain.some((v, i) => v === WATER && visible(i%S, Math.floor(i/S))), `${preset} ${seed} water`);
  assert.ok(a.roads.some((v, i) => v && visible(i%S, Math.floor(i/S))), `${preset} ${seed} avenue`);
  if (preset === 'valley') assert.ok(a.water(S/2+BLOCK-1, S/2), 'the river reaches the starting blocks');
 }
});

test('wild nature: first month bills no tree upkeep, while planted trees still cost money', () => {
 const c = createNew(), s = newState();
 assert.ok(c.buildings.size > 0);
 for (let i = 0; i < 30; i++) step(c, s);
 assert.equal(s.history.length, 1);
 assert.equal(s.ledger.trees, 0);
 assert.equal(s.history[0].detail?.trees, 0);
 for (let x = 128; x < 138; x++) assert.ok(applyEdit(c, s, { t: 'tree', p: { x, y: 125 } }).ok);
 for (let i = 0; i < 30; i++) step(c, s);
 assert.equal(s.ledger.trees, 2, 'only the ten planted trees incur upkeep');
});

test('wild nature: roads, zones and facilities clear wild trees; failed placement does not', () => {
 const c = createNew(), s = rich();
 const [road, zone, tree] = [...c.buildings.values()].filter(b => c.isOpen(b.x, b.y));
 assert.ok(road && zone && tree);
 assert.ok(applyEdit(c, s, { t: 'road', a: road, b: road }).ok);
 assert.equal(c.at(road.x, road.y), undefined);
 assert.ok(c.road(road.x, road.y));
 assert.ok(applyEdit(c, s, { t: 'zone', z: 1, a: zone, b: zone }).ok);
 assert.equal(c.at(zone.x, zone.y), undefined);
 assert.equal(c.zones[zone.y*c.size+zone.x], 1);

 const edit = { t: 'service', kind: 'utility', p: { x: tree.x, y: tree.y } } as const;
 const access = { x: tree.x, y: tree.y+2 };
 assert.ok(applyEdit(c, s, { t: 'road', a: access, b: access }).ok);
 assert.equal(applyEdit(c, { ...s, money: 0 }, edit).ok, false);
 assert.equal(c.at(tree.x, tree.y), tree);
 const undo = beginUndo(c, s, edit)!;
 assert.ok(applyEdit(c, s, edit).ok);
 assert.equal(c.at(tree.x, tree.y)?.kind, 'utility');
 assert.ok(applyEdit(c, s, { t: 'undo', rec: finishUndo(c, s, undo) }).ok);
 assert.deepEqual(c.at(tree.x, tree.y), tree);
});

test('wild nature: a pre-nature save with a terrain seed is not regenerated and runs day by day unchanged', () => {
 const a = createBareCity(S, { preset: 'valley', seed: 7 }), sa = newState(13);
 assert.ok(applyEdit(a, sa, { t: 'tree', p: { x: 128, y: 124 } }).ok);
 const old = readSave({ ...toStored({ city: a.serialize(), sim: sa, savedAt: 1 }), version: 48 });
 const b = City.from(old.city), sb = old.sim;
 assert.equal(wildGround(S, b.land), undefined);
 assert.deepEqual(b.serialize(), a.serialize());
 for (let d = 0; d < 31; d++) {
  step(a, sa); step(b, sb);
  assert.deepEqual(sb, sa);
  assert.deepEqual(b.serialize(), a.serialize());
 }
});

test('waterside: lots near water are worth more; a dry map gets no bonus', () => {
 const dry = new City(64); assert.ok(nearWater(dry, 4).every(v => v === 0));
 const c = new City(64); for (let x = 0; x < 64; x++) for (let y = 30; y < 34; y++) c.terrain[y*64+x] = WATER;
 const near = nearWater(c, 4); assert.equal(near[29*64+10], 1); assert.ok(near[27*64+10] > 0 && near[27*64+10] < 1); assert.equal(near[20*64+10], 0);
 const lvWet = analyze(c).landValue, lvDry = analyze(dry).landValue;
 assert.ok(lvWet[29*64+10] > lvDry[29*64+10]); assert.equal(lvWet[10*64+10], lvDry[10*64+10]);
});
