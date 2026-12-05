import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, createEmpty, seeded } from '../src/core';
import { newState, type SimState } from '../src/sim';
import { SimHost, BuildingMirror, type FromHost, type ToHost } from '../src/simhost';
import { applyEdit, type Edit } from '../src/edits';
import { EditLedger, type AckOutcome, type SnapshotUse, type UndoEntry } from '../src/confirm';
import { unlockLevel } from '../src/progress';

// A main thread in miniature, wired like main.ts (mirror + EditLedger) to a real SimHost, with both message directions
// queued so the test decides when the worker receives edits and when the main thread receives acks and snapshots.
function rig(make: () => City = createDemo) {
 const inbox: FromHost[] = [], outbox: ToHost[] = [];
 const host = new SimHost(s => inbox.push(s), () => 0, a => inbox.push(a));
 const ledger = new EditLedger(), mirror = new BuildingMirror(), outcomes: AckOutcome[] = [], uses: SnapshotUse[] = [], days: number[] = [];
 const m = { city: make(), sim: newState(7) as SimState };
 const load = (c: City, s: SimState) => { m.city = c; m.sim = s; outbox.push({ type: 'load', seq: ledger.load(), city: c.serialize(), sim: structuredClone(s) }); };
 const edit = (e: Edit, undoing?: UndoEntry) => { const r = applyEdit(m.city, m.sim, e); outbox.push({ type: 'edit', seq: ledger.send(e, r, undoing), edit: e }); return r; };
 const undo = (): string => {
  if (!ledger.requestUndo()) return 'wait';
  const { entry, dropped } = ledger.takeUndo();
  if (!entry) return dropped ? 'dropped' : 'empty';
  edit({ t: 'undo', rec: entry.rec }, entry); return dropped ? 'dropped+sent' : 'sent';
 };
 const redo = (): string => {
  if (!ledger.requestRedo()) return 'wait';
  const entry = ledger.takeRedo();
  if (!entry) return 'empty';
  edit({ t: 'redo', rec: entry.rec }, entry);
  return 'sent';
 };
 const toWorker = () => { while (outbox.length) host.handle(outbox.shift()!); };
 const toMain = () => {
  while (inbox.length) {
   const msg = inbox.shift()!;
   if (msg.type === 'ack') {
    const o = ledger.ack(msg); outcomes.push(o);
    for (let n = ledger.releaseUndos(); n > 0; n--) undo();
    for (let n = ledger.releaseRedos(); n > 0; n--) redo();
    continue;
   }
   if (msg.type !== 'state') continue;
   const use = ledger.snapshot(msg.seq); uses.push(use);
   // Like main.ts: every delta of this city is merged, stale ones included; only a current snapshot is applied.
   if (use !== 'old-city') mirror.apply(msg.buildings);
   if (use !== 'current') continue;
   m.city.setBuildings(mirror.list(msg.buildings), msg.nextId); m.city.roads.set(msg.roads); m.city.zones.set(msg.zones); m.sim = msg.sim; days.push(msg.sim.day);
  }
 };
 const sync = () => { toWorker(); host.tick(0); toMain(); };
 const s0 = newState(7); s0.money = 80000; load(m.city, s0); sync();
 return { host, ledger, m, edit, undo, redo, load, toWorker, toMain, sync, outcomes, uses, days };
}
const done = (o: AckOutcome) => { assert.notEqual(o.kind, 'stale'); return o as Exclude<AckOutcome, { kind: 'stale' }>; };
const ids = (c: City) => [...c.buildings.values()].map(b => JSON.stringify(b)).sort();

test('redo waits for undo acks, restores exact building IDs in order and records fresh undo', () => {
 const r = rig(), { host, ledger, m } = r, p = freeRun(m.city, 3), money = host.sim.money;
 r.edit({ t: 'tree', p }); r.sync();
 const tree = { ...host.city.at(p.x, p.y)! }, plantedMoney = host.sim.money;
 r.edit({ t: 'erase', id: tree.id }); r.sync();
 assert.equal(r.undo(), 'sent'); assert.equal(r.undo(), 'sent');
 assert.equal(r.redo(), 'wait'); assert.equal(r.redo(), 'wait');
 assert.equal(host.city.at(p.x, p.y), undefined);
 r.sync(); // Sends first redo after both undo acks.
 assert.equal(host.sim.money, money);
 r.sync(); // First redo creates the same tree, second redo can erase that ID.
 assert.deepEqual(host.city.at(p.x, p.y), tree);
 assert.equal(host.sim.money, plantedMoney);
 r.sync();
 assert.equal(host.city.at(p.x, p.y), undefined);
 assert.equal(ledger.depth, 2);
 assert.equal(r.undo(), 'sent'); r.sync();
 assert.deepEqual(host.city.at(p.x, p.y), tree);
 assertSame(r);
});

test('redo refuses worker-only growth on restored zoning and repairs the mirror', () => {
 const r = rig(), { host, m } = r, p = freeRun(m.city, 3);
 r.edit({ t: 'zone', a: p, b: p, z: 1 }); r.sync();
 r.edit({ t: 'clear', a: p, b: p }); r.sync();
 assert.equal(r.undo(), 'sent'); r.sync();
 const grown = host.city.place('home', p.x, p.y)!; assert.ok(grown);
 assert.equal(r.redo(), 'sent'); r.sync();
 const last = done(r.outcomes.at(-1)!);
 assert.equal(last.kind, 'rejected'); assert.ok(last.predicted.ok);
 assert.match(last.result.msg ?? '', /无法重做/);
 assert.equal(host.city.at(p.x, p.y)?.id, grown.id);
 assert.equal(r.redo(), 'empty');
 assertSame(r);
});

for (const [editType, field] of [['lane', 'lanes'], ['track', 'tracks']] as const) {
 test(`redo refuses a ${editType} without charging when redoing its road failed`, () => {
  const r = rig(), { host, m } = r, p = freeRun(m.city, 3), cell = p.y*m.city.size+p.x;
  r.edit({ t: 'milestone', level: unlockLevel('tram') });
  assert.ok(r.edit({ t: 'zone', a: p, b: p, z: 1 }).ok);
  assert.ok(r.edit({ t: 'road', a: p, b: p, level: 3 }).ok);
  assert.ok(r.edit({ t: editType, a: p, b: p }).ok); r.sync();
  assert.ok(host.sim[field].includes(cell));
  assert.equal(r.undo(), 'sent'); r.sync();
  assert.equal(r.undo(), 'sent'); r.sync();
  assert.equal(host.city.zones[cell], 1);
  assert.ok(host.city.place('home', p.x, p.y));
  const money = host.sim.money;
  assert.equal(r.redo(), 'sent'); r.sync();
  assert.equal(r.outcomes.at(-1)?.kind, 'rejected', 'road redo conflicts with the new house');
  assert.equal(host.city.roads[cell], 0);
  assert.equal(r.redo(), 'sent'); r.sync();
  assert.deepEqual({ money: host.sim.money, hasTile: host.sim[field].includes(cell), outcome: r.outcomes.at(-1)?.kind },
   { money, hasTile: false, outcome: 'rejected' });
  assertSame(r);
 });
}

test('a new undoable send or a load invalidates redo, including undo still awaiting an ack', () => {
 const r = rig(), { m } = r, p = freeRun(m.city, 3), q = { x: p.x+1, y: p.y };
 r.edit({ t: 'tree', p }); r.sync();
 r.undo();
 r.edit({ t: 'tree', p: q }); r.sync();
 assert.equal(r.redo(), 'empty');
 r.undo(); r.sync();
 r.load(m.city, m.sim); r.sync();
 assert.equal(r.redo(), 'empty');
});

test('redo after a queued undo still applies when the original edit has not been acknowledged', () => {
 const r = rig(), { host, m } = r, p = freeRun(m.city, 3);
 r.edit({ t: 'tree', p });
 assert.equal(r.undo(), 'wait');
 assert.equal(r.redo(), 'wait');
 r.sync();
 assert.equal(host.city.at(p.x, p.y)?.kind, 'tree');
 r.sync();
 assert.equal(host.city.at(p.x, p.y), undefined);
 r.sync();
 assert.equal(host.city.at(p.x, p.y)?.kind, 'tree');
 assertSame(r);
});
function assertSame(r: ReturnType<typeof rig>) {
 const { host, m } = r;
 assert.deepEqual(m.city.roads, host.city.roads, 'roads'); assert.deepEqual(m.city.zones, host.city.zones, 'zones');
 assert.deepEqual(ids(m.city), ids(host.city), 'buildings'); assert.equal(m.sim.money, host.sim.money, 'money'); assert.equal(m.sim.day, host.sim.day, 'day');
}
// An empty strip of `len` cells on row y with no road or building nearby.
function freeRun(c: City, len: number, from = 2) {
 const n = c.size;
 for (let y = from; y < n-2; y += 2) for (let x = 2; x + len < n-2; x++) {
  let ok = true;
  for (let k = -1; k <= len && ok; k++) for (let d = -1; d <= 1 && ok; d++) { const i = (y+d)*n+x+k; ok = !c.roads[i] && !c.cells[i] && !c.zones[i]; }
  if (ok) return { x, y };
 }
 throw new Error('no free run');
}

test('issue #10 scenario: undo refused by the worker after a late growth keeps the record and says why', () => {
 const r = rig(), { host, ledger, m } = r, p = freeRun(m.city, 3), n = m.city.size;
 r.edit({ t: 'zone', a: p, b: { x: p.x+2, y: p.y }, z: 1 }); r.sync();
 assert.equal(ledger.depth, 1, 'record came back with the ack');
 // A house grows in the worker; its snapshot has not reached the main thread yet.
 const grown = host.city.place('home', p.x, p.y)!; assert.ok(grown);
 assert.equal(r.undo(), 'sent');
 assert.equal(m.city.zones[p.y*n+p.x], 0, 'mirror predicted the undo');
 assert.equal(ledger.depth, 0);
 r.toWorker(); r.toMain();
 const o = done(r.outcomes.at(-1)!);
 assert.equal(o.kind, 'rejected');
 assert.ok(o.predicted.ok, 'the prediction said yes');
 assert.match(o.result.msg ?? '', /无法撤销划区/);
 assert.equal(ledger.depth, 1, 'record not silently lost');
 assert.match(ledger.top!.refused!, /无法撤销/);
 assert.equal(host.city.zones[p.y*n+p.x], 1, 'worker kept the zone'); assert.ok(host.city.buildings.has(grown.id));
 r.sync(); assertSame(r);
 assert.equal(m.city.zones[p.y*n+p.x], 1, 'next snapshot repaired the mirror');
 // The next Ctrl+Z gives the refused record up explicitly (there is nothing older here).
 assert.equal(r.undo(), 'dropped'); assert.equal(ledger.depth, 0);
});

test('undo records come from the worker, so ids taken by growth the mirror has not seen are right', () => {
 const r = rig(), { host, ledger, m } = r, far = freeRun(m.city, 2), p = freeRun(m.city, 2, far.y+6);
 const startMoney = host.sim.money;
 const grown = host.city.place('home', far.x, far.y)!; // takes the next id in the worker only
 r.edit({ t: 'tree', p });
 const predictedId = m.city.at(p.x, p.y)!.id;
 assert.equal(predictedId, grown.id, 'mirror gave the tree the id the worker already used');
 r.toWorker(); r.toMain();
 const rec = ledger.top!.rec, treeId = host.city.at(p.x, p.y)!.id;
 assert.notEqual(treeId, predictedId);
 assert.deepEqual(rec.after.ids, [treeId], 'record names the worker’s tree');
 r.sync();
 assert.equal(r.undo(), 'sent'); r.toWorker(); r.toMain();
 assert.equal(r.outcomes.at(-1)!.kind, 'confirmed');
 assert.equal(host.city.at(p.x, p.y), undefined, 'tree undone'); assert.ok(host.city.buildings.has(grown.id), 'grown house untouched');
 assert.equal(host.sim.money, startMoney, 'tree cost refunded');
 r.sync(); assertSame(r);
});

test('a worker refusal of an ordinary edit is reported and the prediction is rolled back', () => {
 const r = rig(), { host, ledger, m } = r, p = freeRun(m.city, 2);
 host.city.place('home', p.x, p.y); // worker already has a house where the mirror sees grass
 const pred = r.edit({ t: 'tree', p });
 assert.ok(pred.ok); assert.ok(m.city.at(p.x, p.y)?.kind === 'tree');
 r.toWorker(); r.toMain();
 const o = done(r.outcomes.at(-1)!);
 assert.equal(o.kind, 'rejected'); assert.match(o.result.msg ?? '', /放不下/);
 assert.equal(ledger.depth, 0, 'no record for an edit that did not happen');
 r.sync(); assertSame(r); assert.equal(m.city.at(p.x, p.y)?.kind, 'home');
});

test('Ctrl+Z pressed before the newest edit is acked waits for it and undoes that edit', () => {
 const r = rig(), { host, ledger, m } = r, a = freeRun(m.city, 6), n = m.city.size;
 r.edit({ t: 'road', a, b: { x: a.x+5, y: a.y } });
 r.edit({ t: 'tree', p: { x: a.x, y: a.y+1 } });
 r.edit({ t: 'tree', p: { x: a.x+2, y: a.y+1 } });
 assert.equal(r.undo(), 'wait', 'records are still on their way');
 assert.equal(r.undo(), 'wait');
 r.toWorker(); r.toMain(); // three acks, then both waiting presses run
 r.toWorker(); r.toMain();
 assert.equal(host.city.at(a.x+2, a.y+1), undefined, 'newest tree undone');
 assert.equal(host.city.at(a.x, a.y+1), undefined, 'then the one before');
 assert.equal(host.city.roads[a.y*n+a.x], 1, 'road stays');
 assert.equal(ledger.depth, 1); assert.equal(ledger.top!.rec.label, '铺路');
 r.sync(); assertSame(r);
});

test('a refused undo goes back under later records, and the next presses skip it in order', () => {
 const r = rig(), { host, ledger, m } = r, a = freeRun(m.city, 8);
 const t = (k: number) => ({ x: a.x+k, y: a.y });
 r.edit({ t: 'tree', p: t(0) }); r.edit({ t: 'tree', p: t(2) }); r.edit({ t: 'tree', p: t(4) }); r.sync();
 assert.equal(ledger.depth, 3);
 assert.equal(r.undo(), 'sent'); // undo tree 3 …
 r.edit({ t: 'tree', p: t(6) }); // … and plant tree 4 before the worker answers
 host.city.remove(host.city.at(t(4).x, t(4).y)!.id); // tree 3 vanished in the worker meanwhile → its undo is refused
 r.toWorker(); r.toMain();
 assert.deepEqual(r.outcomes.slice(-2).map(o => o.kind), ['rejected', 'confirmed']);
 assert.deepEqual(ledger.records().map(e => [e.rec.label, !!e.refused]), [['种树', false], ['种树', false], ['种树', true], ['种树', false]], 'refused record back in its own slot, tree 4 on top');
 r.sync();
 assert.equal(r.undo(), 'sent'); r.sync();
 assert.equal(host.city.at(t(6).x, t(6).y), undefined, 'tree 4 undone first');
 assert.equal(r.undo(), 'dropped+sent', 'refused tree 3 dropped explicitly, tree 2 undone'); r.sync();
 assert.equal(host.city.at(t(2).x, t(2).y), undefined);
 assert.ok(host.city.at(t(0).x, t(0).y), 'tree 1 untouched');
 assert.equal(ledger.depth, 1);
 assertSame(r);
});

test('acks and snapshots from the replaced city are dropped', () => {
 const r = rig(), { ledger, m } = r, p = freeRun(m.city, 2);
 r.edit({ t: 'tree', p }); r.edit({ t: 'rename', name: 'x' }); // bookkeeping edits publish a snapshot right away
 const next = createEmpty(), s = newState(9); s.money = 1234;
 r.load(next, s);
 r.toWorker(); r.toMain();
 assert.deepEqual(r.outcomes.map(o => o.kind).slice(-2), ['stale', 'stale']);
 assert.ok(r.uses.includes('old-city'));
 assert.equal(ledger.depth, 0, 'no record from the old city');
 assert.equal(m.city, next); assert.equal(m.sim.money, 1234, 'new city untouched by old messages');
 r.sync(); assertSame(r); assert.equal(m.sim.money, 1234);
});

test('fast play: building, demolishing and undoing between days keeps mirror and worker equal, and time never rolls back', () => {
 const r = rig(), { host, ledger, m } = r, rand = seeded(11), base = freeRun(m.city, 30);
 let refused = 0, confirmedUndos = 0;
 for (let step = 0; step < 160; step++) {
  const x = base.x + Math.floor(rand()*28), y = base.y + Math.floor(rand()*6) - 2, k = rand();
  if (k < .25) r.edit({ t: 'tree', p: { x, y } });
  else if (k < .4) r.edit({ t: 'road', a: { x, y }, b: { x: x+2, y } });
  else if (k < .55) r.edit({ t: 'zone', a: { x, y }, b: { x: x+1, y: y+1 }, z: 1 });
  else if (k < .65) r.edit({ t: 'clear', a: { x, y }, b: { x: x+1, y } });
  else if (k < .85) r.undo();
  // Three-speed play: the worker steps days while messages are still in flight in either direction.
  if (rand() < .6) r.toWorker();
  if (rand() < .5) host.advance();
  if (rand() < .5) r.toMain();
  for (const o of r.outcomes.splice(0)) if (o.kind !== 'stale' && o.edit.t === 'undo') o.kind === 'confirmed' ? confirmedUndos++ : refused++;
 }
 r.sync();
 for (const o of r.outcomes.splice(0)) if (o.kind !== 'stale' && o.edit.t === 'undo') o.kind === 'confirmed' ? confirmedUndos++ : refused++;
 assertSame(r);
 assert.ok(confirmedUndos > 5, `undos went through (${confirmedUndos})`);
 assert.equal(ledger.inFlight, 0);
 for (let i = 1; i < r.days.length; i++) assert.ok(r.days[i] >= r.days[i-1], 'mirror date never goes back');
 assert.ok(ledger.records().filter(e => e.refused).length <= refused);
});
