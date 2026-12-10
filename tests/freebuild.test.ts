import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo } from '../src/core';
import { newState, step, FREE_MONEY, START_MONEY, type SimState } from '../src/sim';
import { applyEdit, UNDOABLE, type Edit, type EditResult } from '../src/edits';
import { createNew, openCount } from '../src/terrain';
import { MILESTONES, floorCap, canUse } from '../src/progress';
import { readSave, toStored, migrate, loadCity, SAVE_VERSION, SaveContentError } from '../src/savefile';
import { SimHost, type FromHost } from '../src/simhost';
import { cityLine } from '../src/saving';
import { FESTIVAL } from '../src/festivals';

// Free build (#84): money no limit, everything unlocked, the whole map open; the sim itself runs as usual.
const size = 128, c = size/2;
const fresh = () => { const city = createNew(size, { preset: 'plain', seed: 3 }), s = newState(7); return { city, s }; };
// A worker in miniature: the authoritative SimHost, edits sent as messages, acks read back. Nothing of main.ts runs, so what
// passes here is what the worker itself allows (a patched front end cannot do more).
function worker(city: City, s: SimState) {
 const out: FromHost[] = [], host = new SimHost(() => {}, () => 0, a => out.push(a));
 let seq = 0; host.handle({ type: 'load', seq: ++seq, city: city.serialize(), sim: structuredClone(s) });
 const send = (edit: Edit): EditResult => { host.handle({ type: 'edit', seq: ++seq, edit }); const a = out.pop()!; assert.equal(a.type, 'ack'); return (a as { result: EditResult }).result; };
 return { host, send };
}
// A 3×3 lot north of the avenue (rows c-4..c-2, the avenue runs on c-1 and c), in the east of the map.
const big = { x: size-12, y: c-4 };

test('free build: a usual city may not build a locked facility, even when a patched front end sends the edit', () => {
 const { city, s } = fresh(), w = worker(city, s);
 const r = w.send({ t: 'service', kind: 'tvtower', p: big });
 assert.equal(r.ok, false); assert.match(r.msg!, /8000 人时解锁/);
 assert.equal(w.send({ t: 'stop', p: { x: big.x, y: c+1 } }).ok, false, 'buses are locked at first');
 assert.equal(w.host.sim.money, START_MONEY);
});

test('free build: the worker lets a free city build anything anywhere, and its money never runs out', () => {
 const { city, s } = fresh(); assert.ok(applyEdit(city, s, { t: 'freeBuild' }).ok);
 assert.equal(s.free, 1); assert.equal(s.money, FREE_MONEY); assert.equal(openCount(city), city.blocks**2, 'whole map open');
 const w = worker(city, s);
 for (const kind of ['tvtower', 'gallery', 'powerplant', 'hospital'] as const) {
  const p = { x: big.x-(['tvtower', 'gallery', 'powerplant', 'hospital'].indexOf(kind))*4, y: big.y };
  const r = w.send({ t: 'service', kind, p }); assert.ok(r.ok, `${kind}: ${r.msg}`);
  assert.equal(w.host.sim.money, FREE_MONEY, 'nothing spent');
 }
 // A road across the far corner of the map: no block there was bought.
 assert.ok(w.send({ t: 'road', a: { x: 2, y: 2 }, b: { x: 40, y: 2 }, level: 3 }).ok);
 assert.ok(w.send({ t: 'stop', p: { x: big.x-20, y: c+1 } }).ok, 'buses from day one');
 assert.equal(w.host.sim.money, FREE_MONEY);
 // Undo refunds nothing: the money was never spent.
 assert.equal(w.send({ t: 'freeBuild' }).ok, false, 'already free');
 assert.ok(!UNDOABLE.has('freeBuild'), 'one way: not undoable');
});

test('free build: everything unlocked and no floor cap, from the first day', () => {
 for (const m of MILESTONES) for (const u of m.unlocks) assert.ok(canUse({ milestone: 0, free: 1 }, u), u);
 assert.equal(canUse({ milestone: 0 }, 'tower'), false);
 assert.equal(floorCap(0, 1), Infinity); assert.equal(floorCap(0), 3);
});

test('free build: milestones are passed and announced, with no reward; month ends keep the money at no limit', () => {
 const city = createDemo(), s = newState(7); applyEdit(city, s, { t: 'freeBuild' }); s.milestone = 0;
 const passed = [] as string[];
 for (let d = 0; d < 60; d++) { const r = step(city, s); passed.push(...r.milestones.map(m => m.name)); assert.equal(s.money, FREE_MONEY); }
 assert.ok(passed.length >= 3, `milestones still come: ${passed.join(' ')}`);
 assert.ok(s.history.every(p => p.money === FREE_MONEY), 'month points say no limit too');
});

test('free build: residents, commuting and food run exactly as in a usual city (only the money differs)', () => {
 // The demo never runs short of money, so the same 90 days must come out tile for tile, rng for rng.
 FESTIVAL.effects = false;
 try {
  const run = (free: boolean) => {
   const city = createDemo(), s = newState(7); if (free) { s.free = 1; s.money = FREE_MONEY; }
   const days: string[] = [];
   for (let d = 0; d < 90; d++) { step(city, s); days.push(`${s.pop}|${s.jobs}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${s.food.fed.toFixed(6)}|${city.buildings.size}`); }
   return days;
  };
  assert.deepEqual(run(true), run(false));
 } finally { FESTIVAL.effects = true; }
});

test('free build: the save flag (version 17) migrates older saves to usual cities and is checked', () => {
 assert.ok(SAVE_VERSION >= 17);
 const city = createDemo(), s = newState(7); for (let d = 0; d < 10; d++) step(city, s);
 const now = toStored({ city: city.serialize(), sim: structuredClone(s), savedAt: 1 });
 const { free: _f, ...oldSim } = now.sim, old = { ...now, version: 16, sim: oldSim };
 const up = migrate(structuredClone(old), 17);
 assert.equal(up.version, 17); assert.equal((up.sim as SimState).free, 0);
 assert.deepEqual({ ...up, version: 16, sim: { ...(up.sim as SimState), free: undefined } }, { ...structuredClone(old), sim: { ...oldSim, free: undefined } }, 'nothing else changes');
 const g = readSave(old); assert.equal(g.sim.free, 0); assert.equal(g.sim.money, s.money);
 // A free save round-trips; a bad flag is refused.
 applyEdit(city, s, { t: 'freeBuild' });
 assert.equal(readSave(toStored({ city: city.serialize(), sim: s, savedAt: 1 })).sim.free, 1);
 assert.throws(() => readSave({ ...now, sim: { ...now.sim, free: 2 } }), (e: unknown) => e instanceof SaveContentError && /free/.test(e.message));
});

test('free build: the city list marks free-build cities', () => {
 const date = (d: number) => `第 ${d} 天`;
 assert.match(cityLine({ id: 'a', name: '风铃町', day: 3, pop: 10, savedAt: 0, free: true }, date), /^自由建造 · /);
 assert.doesNotMatch(cityLine({ id: 'b', name: '老城', day: 3, pop: 10, savedAt: 0 }, date), /自由建造/);
});

test('free build: an old (version 16) save loads as a usual city and runs day by day exactly as before', () => {
 const city = createDemo(), s = newState(7); for (let d = 0; d < 20; d++) step(city, s);
 const now = toStored({ city: city.serialize(), sim: structuredClone(s), savedAt: 1 });
 const { free: _f, rawFreight: _freight, workshopFleet: _fleet, ...oldSim } = now.sim, old = { ...now, version: 16, sim: oldSim };
 const g = readSave(structuredClone(old)), c2 = loadCity(g, city.size).city, s2 = g.sim;
 s.rawFreight = newState().rawFreight;
 s.workshopFleet = newState().workshopFleet;
 const a: string[] = [], b: string[] = [], control = City.from(city.serialize());
 for (let d = 0; d < 60; d++) { step(control, s); step(c2, s2); a.push(`${s.pop}|${s.money}|${s.rng}|${s.milestone}|${control.buildings.size}`); b.push(`${s2.pop}|${s2.money}|${s2.rng}|${s2.milestone}|${c2.buildings.size}`); }
 assert.equal(s2.free, 0); assert.deepEqual(b, a);
});
