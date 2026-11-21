import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, createEmpty, emptyRoads, MAP_SIZE, CHUNK } from '../src/core';
import { newState, step, analyze, clearAnalysisCache, DAY_MS, type Analysis } from '../src/sim';
import { applyEdit, type Edit } from '../src/edits';
import { SimHost, BuildingMirror, type Snapshot } from '../src/simhost';
import { counts, TUTORIAL } from '../src/progress';
test('new maps are 256×256 and split evenly into 32×32 chunks', () => {
 const c = createEmpty();
 assert.equal(MAP_SIZE, 256); assert.equal(c.size, 256); assert.equal(c.roads.length, 256*256); assert.equal(c.size%CHUNK, 0);
 assert.equal(counts(c).roads, emptyRoads(256));
 assert.equal(emptyRoads(128), 196, 'the 128 map keeps its original avenue');
 assert.equal(TUTORIAL[1].done(counts(c), { pop: 0, milestone: 0 }), false);
});
test('the 256 demo is the 128 demo moved to the centre', () => {
 const small = createDemo(false, 128), big = createDemo();
 assert.equal(big.buildings.size, small.buildings.size);
 for (const b of small.buildings.values()) { const m = big.buildings.get(b.id)!; assert.deepEqual({ ...m, x: m.x-64, y: m.y-64 }, b); }
 for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) assert.equal(big.roads[(y+64)*256+x+64], small.roads[y*128+x]);
 assert.ok(createDemo(true).buildings.size > 8000, 'the stress city fills the larger map');
});
test('a 128×128 save opens centred in a 256×256 map; new saves keep their size', () => {
 const old = createDemo(false, 128), data = old.serialize(); delete data.size;
 const c = City.from(structuredClone(data), 256);
 assert.equal(c.size, 256); assert.equal(c.buildings.size, old.buildings.size);
 for (const b of old.buildings.values()) assert.equal(c.at(b.x+64, b.y+64)?.id, b.id);
 assert.equal(c.roads[(60+64)*256+(58+64)], old.roads[60*128+58]);
 const again = City.from(structuredClone(c.serialize()));
 assert.equal(again.size, 256); assert.deepEqual([...again.buildings.values()], [...c.buildings.values()]);
});
function hostWith(city: City, seed = 3) {
 const snaps: Snapshot[] = []; let clock = 0;
 const host = new SimHost(s => snaps.push(s), () => clock++);
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim: newState(seed) });
 return { host, snaps };
}
function zoned() {
 const c = createEmpty(128);
 for (let x = 40; x < 100; x++) { for (const y of [60, 61, 62]) c.zones[y*128+x] = 1; for (const y of [65, 66, 67]) c.zones[y*128+x] = x < 70 ? 3 : 2; }
 c.place('utility', 34, 61); return c;
}
test('the worker host steps on a fixed tick: one day per DAY_MS, never more than one per tick, none when paused', () => {
 const { host, snaps } = hostWith(zoned());
 host.tick(0); assert.equal(snaps.length, 1, 'publishes an analysis after loading'); assert.ok(snaps[0].analysis);
 for (let i = 0; i < 49; i++) host.tick(10); assert.equal(host.sim.day, 0);
 host.tick(10); assert.equal(host.sim.day, 1); assert.equal(snaps.at(-1)!.events.days, 1);
 host.tick(5000); assert.equal(host.sim.day, 2, 'a long stall does not burst through many days');
 host.handle({ type: 'speed', speed: 0 }); for (let i = 0; i < 100; i++) host.tick(100); assert.equal(host.sim.day, 2, 'pausing drops banked time');
 host.handle({ type: 'speed', speed: 3 }); host.tick(DAY_MS[3]); assert.equal(host.sim.day, 3);
});
test('worker days replay exactly like stepping on the main thread', () => {
 const direct = zoned(), s = newState(3); for (let i = 0; i < 200; i++) step(direct, s);
 const { host, snaps } = hostWith(zoned()); for (let i = 0; i < 200; i++) host.tick(DAY_MS[1]);
 const last = snaps.at(-1)!;
 assert.equal(last.sim.day, 200); assert.equal(last.sim.rng, s.rng); assert.equal(last.sim.pop, s.pop); assert.equal(last.sim.money, s.money);
 const mirror = new BuildingMirror(); for (const s of snaps) mirror.apply(s.buildings);
 assert.deepEqual(mirror.list(last.buildings), [...direct.buildings.values()]);
});
// #59: snapshots carry only the buildings added or changed since the previous one, plus the id order; merged in order they
// rebuild the host's list exactly, day after day, through loads, removals and an undo that puts a building back.
test('incremental snapshots merge into exactly the host buildings, in the host order', () => {
 const { host, snaps } = hostWith(zoned());
 const mirror = new BuildingMirror();
 const check = (why: string) => { const s = snaps.at(-1)!; for (const x of snaps.splice(0)) mirror.apply(x.buildings); assert.deepEqual(mirror.list(s.buildings), [...host.city.buildings.values()], why); };
 host.tick(0); assert.equal(snaps[0].buildings.full, true, 'the first snapshot after a load is whole'); check('load');
 let sent = 0, total = 0;
 for (let d = 0; d < 120; d++) { host.tick(DAY_MS[1]); sent += snaps.at(-1)!.buildings.set.length; total += host.city.buildings.size; assert.equal(snaps.at(-1)!.buildings.full, false); check(`day ${d}`); }
 // #103 step 4: trucks on the commute roads nudge a few more buildings each day (1247 → 1274 of 3792 sent); still about a third.
 // #111 step 3: age-differentiated 5-need happiness keeps occ settling slightly longer in zoned() (1451 of 3460 sent: 58 new + 1393 occ updates, >55% skipped).
 assert.ok(host.city.buildings.size > 20 && sent < total*.45, `only changes are sent (${sent} of ${total})`);
 // Nothing changed: an edit that does not touch buildings sends none.
 host.handle({ type: 'edit', seq: 2, edit: { t: 'rename', name: '增量' } }); assert.equal(snaps.at(-1)!.buildings.set.length, 0); check('rename');
 // Clearing removes buildings; undoing it restores them under the same ids, at the end of the host's map.
 const ack: { undo?: unknown }[] = [];
 const h2 = new SimHost(s => snaps.push(s), () => 0, a => ack.push(a as never));
 h2.handle({ type: 'load', seq: 1, city: host.city.serialize(), sim: structuredClone(host.sim) });
 const m2 = new BuildingMirror(), check2 = (why: string) => { const s = snaps.at(-1)!; for (const x of snaps.splice(0)) m2.apply(x.buildings); assert.deepEqual(m2.list(s.buildings), [...h2.city.buildings.values()], why); };
 h2.tick(0); check2('second load');
 const first = [...h2.city.buildings.values()][0];
 h2.handle({ type: 'edit', seq: 2, edit: { t: 'clear', a: { x: first.x, y: first.y }, b: { x: first.x, y: first.y } } }); h2.tick(0);
 assert.ok(!h2.city.buildings.has(first.id)); check2('cleared');
 h2.handle({ type: 'edit', seq: 3, edit: { t: 'undo', rec: ack.at(-1)!.undo as never } }); h2.tick(0);
 assert.ok(h2.city.buildings.has(first.id)); assert.equal([...h2.city.buildings.keys()].at(-1), first.id, 'restored at the end');
 check2('restored');
 // A new load starts over with a whole snapshot.
 h2.handle({ type: 'load', seq: 4, city: zoned().serialize(), sim: newState(3) }); h2.tick(0);
 assert.equal(snaps.at(-1)!.buildings.full, true); check2('reload');
});
test('edits predicted on the main thread match the worker once acknowledged', () => {
 const mirror = zoned(), sim = newState(3), { host, snaps } = hostWith(mirror);
 host.tick(0);
 const edits: Edit[] = [
  { t: 'road', a: { x: 50, y: 63 }, b: { x: 50, y: 50 } }, { t: 'zone', a: { x: 51, y: 50 }, b: { x: 53, y: 58 }, z: 1 },
  { t: 'service', kind: 'park', p: { x: 47, y: 55 } }, { t: 'tree', p: { x: 47, y: 52 } }, { t: 'clear', a: { x: 90, y: 60 }, b: { x: 95, y: 62 } },
  { t: 'taxes', taxes: { r: 12, c: 9, i: 7 } }, { t: 'road', a: { x: 0, y: 0 }, b: { x: 127, y: 127 } },
  // Road levels (#57): a 大道 over the new street, then part of it back down to a 小路.
  { t: 'road', a: { x: 50, y: 63 }, b: { x: 50, y: 50 }, level: 3 }, { t: 'road', a: { x: 50, y: 52 }, b: { x: 50, y: 50 }, level: 2 },
 ];
 let seq = 1;
 for (const e of edits) { applyEdit(mirror, sim, e); host.handle({ type: 'edit', seq: ++seq, edit: e }); }
 host.tick(0);
 const ack = snaps.at(-1)!;
 assert.equal(ack.seq, seq);
 assert.deepEqual(ack.roads, mirror.roads); assert.deepEqual(ack.zones, mirror.zones);
 const bm = new BuildingMirror(); for (const x of snaps) bm.apply(x.buildings);
 assert.deepEqual(bm.list(ack.buildings), [...mirror.buildings.values()]); assert.equal(ack.sim.money, sim.money); assert.deepEqual(ack.sim.taxes, sim.taxes);
 assert.ok(sim.money < newState().money, 'edits were charged');
 assert.equal(ack.roads[55*128+50], 3); assert.equal(ack.roads[51*128+50], 2);
});
test('snapshots carry transferable analysis buffers and are detached from the host state', () => {
 const transfers: ArrayBuffer[][] = []; let clock = 0;
 const host = new SimHost((_, t) => transfers.push(t), () => clock++);
 host.handle({ type: 'load', seq: 1, city: zoned().serialize(), sim: newState(3) }); host.tick(0);
 assert.equal(transfers[0].length, 3+14+7+5, 'roads, zones, building ids, fourteen analysis maps (gate entry, supply layers #103 step 5, trucks #103 step 4, age #111 step 2 and wealth #111 step 4 included), seven coverage maps (secondary education #109) and five need maps (#111)');
 assert.equal(new Set(transfers[0]).size, transfers[0].length, 'no buffer listed twice');
});
function sameBuf(a: ArrayBufferView, b: ArrayBufferView, why: string) {
 assert.equal(Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)), 0, why);
}
function sameAnalysis(a: Analysis, b: Analysis, msg: string) {
 for (const k of ['dist', 'entry', 'pollution', 'noise', 'landValue', 'happiness', 'supply', 'supplyDaily', 'supplyAppl', 'age', 'wealth'] as const) {
  sameBuf(a[k], b[k], `${msg}: ${k}`);
 }
 for (const k of Object.keys(a.coverage) as (keyof typeof a.coverage)[]) {
  sameBuf(a.coverage[k], b.coverage[k], `${msg}: coverage.${k}`);
 }
 sameBuf(a.traffic.flow, b.traffic.flow, `${msg}: traffic.flow`);
 sameBuf(a.traffic.cost, b.traffic.cost, `${msg}: traffic.cost`);
 sameBuf(a.freight.flow, b.freight.flow, `${msg}: freight.flow`);
 sameBuf(a.transit.cover, b.transit.cover, `${msg}: transit.cover`);
 assert.equal(a.gates, b.gates, `${msg}: gates`);
 assert.deepEqual(a.utility, b.utility, `${msg}: utility`);
 assert.deepEqual(a.trade, b.trade, `${msg}: trade`);
 assert.deepEqual(a.serviceLoad, b.serviceLoad, `${msg}: serviceLoad`);
 assert.deepEqual(a.transit.riders, b.transit.riders, `${msg}: transit.riders`);
 assert.deepEqual(a.transit.plan.lanes, b.transit.plan.lanes, `${msg}: transit.lanes`);
 assert.deepEqual(a.transit.plan.tracks, b.transit.plan.tracks, `${msg}: transit.tracks`);
 assert.deepEqual(a.freight.stats, b.freight.stats, `${msg}: freight.stats`);
 assert.deepEqual(a.freight.cargo, b.freight.cargo, `${msg}: freight.cargo`);
}
test('cached analyze stays bit-identical to uncached across 120 days of edits, undos and host reloads', () => {
 const aCity = createDemo(false), bCity = City.from(structuredClone(aCity.serialize()));
 const aSim = newState(17), bSim = structuredClone(aSim);
 aSim.milestone = bSim.milestone = 3;
 clearAnalysisCache(aCity);
 const script = new Map<number, Edit[]>();
 const pushAt = (day: number, ...edits: Edit[]) => script.set(day, [...(script.get(day) ?? []), ...edits]);
 pushAt(3, { t: 'road', a: { x: 112, y: 120 }, b: { x: 112, y: 110 }, level: 3 });
 pushAt(6, { t: 'service', kind: 'park', p: { x: 110, y: 115 } }, { t: 'budget', budget: .85 });
 pushAt(12, { t: 'taxes', taxes: { r: 10, c: 9, i: 8 } });
 pushAt(18, { t: 'lane', a: { x: 112, y: 120 }, b: { x: 112, y: 110 } }, { t: 'track', a: { x: 112, y: 120 }, b: { x: 112, y: 110 } });
 pushAt(24, { t: 'clear', a: { x: 110, y: 115 }, b: { x: 111, y: 116 } });
 pushAt(30, { t: 'stop', p: { x: 111, y: 119 } }, { t: 'stop', p: { x: 111, y: 112 } });
 for (let d = 0; d < 120; d++) {
  for (const e of script.get(d) ?? []) { applyEdit(aCity, aSim, e); applyEdit(bCity, bSim, e); }
  if (d === 31) {
   const s1 = aCity.at(111, 119)?.id, s2 = aCity.at(111, 112)?.id;
   if (s1 && s2) {
    const e: Edit = { t: 'line', line: { id: 0, name: '', color: 0, stops: [s1, s2] } };
    applyEdit(aCity, aSim, e); applyEdit(bCity, bSim, e);
   }
  }
  const ra = step(aCity, aSim, true), rb = step(bCity, bSim, false);
  assert.deepEqual(aSim, bSim, `sim mismatch on day ${d}`);
  assert.deepEqual([...aCity.buildings.values()], [...bCity.buildings.values()], `buildings mismatch on day ${d}`);
  sameAnalysis(ra.analysis, rb.analysis, `analysis mismatch on day ${d}`);
 }
 // Verify cached SimHost + BuildingMirror replay matches direct uncached run after reload too.
 const snaps: Snapshot[] = [], ack: { undo?: unknown }[] = []; let clock = 0;
 const host = new SimHost(s => snaps.push(s), () => clock++, a => ack.push(a as never));
 const mirror = new BuildingMirror();
 host.handle({ type: 'load', seq: 1, city: aCity.serialize(), sim: structuredClone(aSim) });
 const reloadSim = structuredClone(aSim), reloadCity = City.from(structuredClone(aCity.serialize()));
 for (let d = 0; d < 20; d++) {
  if (d === 5) {
   host.handle({ type: 'edit', seq: 2, edit: { t: 'road', a: { x: 108, y: 120 }, b: { x: 108, y: 114 }, level: 2 } });
   const undoRec = ack.at(-1)?.undo;
   assert.ok(undoRec, 'road edit produced undo record');
   host.handle({ type: 'edit', seq: 3, edit: { t: 'undo', rec: undoRec as never } });
  }
  host.tick(DAY_MS[1]);
  step(reloadCity, reloadSim, false);
  const last = snaps.at(-1)!;
  for (const x of snaps.splice(0)) mirror.apply(x.buildings);
  assert.deepEqual(mirror.list(last.buildings), [...reloadCity.buildings.values()], `host mirror buildings day ${d}`);
  assert.deepEqual(last.sim, reloadSim, `host reload sim day ${d}`);
  sameAnalysis(analyze(host.city, host.sim, true), analyze(reloadCity, reloadSim, false), `host cached vs uncached analysis day ${d}`);
 }
});
