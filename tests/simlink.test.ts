import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo, createEmpty, type Building } from '../src/core';
import { newState, DAY_MS } from '../src/sim';
import { applyEdit, type Edit } from '../src/edits';
import { SimHost, type FromHost, type LayerData, type Snapshot, type ToHost } from '../src/simhost';
import { SimLink, type Port } from '../src/simlink';

// main.ts's worker link (#59 item 2) against a real SimHost, with both directions queued so the test decides delivery.
function rig() {
 const toHost: ToHost[] = [], toMain: FromHost[] = [];
 const post = (m: FromHost, transfer?: ArrayBuffer[]) => toMain.push(structuredClone(m, { transfer }));
 const host = new SimHost(post, () => 0, post);
 const port: Port = { postMessage: m => toHost.push(structuredClone(m)), onmessage: null };
 const got: { use: string; list: Building[] | null; day: number; layer?: LayerData; analysis: Snapshot['analysis'] }[] = [], acks: number[] = [], layers: LayerData[] = [];
 const link = new SimLink(port, { ack: a => acks.push(a.seq), layer: data => layers.push(data),
  snapshot: (s, use, list) => got.push({ use, list, day: s.sim.day, layer: s.layer, analysis: s.analysis }) });
 const deliver = () => { while (toHost.length) host.handle(toHost.shift()!); };
 const receive = () => { while (toMain.length) port.onmessage!({ data: structuredClone(toMain.shift()!) } as MessageEvent<FromHost>); };
 return { host, link, got, acks, layers, deliver, receive };
}

test('paused cities get only the selected map immediately and with each subsequent day', () => {
 const r = rig(), city = createDemo(), sim = newState(7);
 r.link.load(city, sim); r.link.speed(0); r.deliver(); r.host.tick(0); r.receive();
 const initial = r.got.at(-1)!;
 assert.equal(initial.layer, undefined);
 assert.ok(initial.analysis);
 for (const name of ['age', 'wealth', 'health', 'supplyDaily', 'supplyAppl']) assert.equal(Object.hasOwn(initial.analysis, name), false, name);
 assert.equal('cover' in initial.analysis.transit, false);
 assert.equal('flow' in initial.analysis.garbage, false);
 assert.equal('flow' in initial.analysis.freight, false);
 assert.ok(Array.isArray(initial.analysis.garbage.trips) && Array.isArray(initial.analysis.freight.trips));

 r.link.selectLayer('health'); r.deliver(); r.receive();
 const health = r.layers.at(-1)!;
 assert.equal(health.layer, 'health');
 assert.equal(health.map.length, city.size ** 2);
 assert.equal(r.got.length, 1, 'request replies without sending a full snapshot or stepping');
 const result = r.host.advance(); r.receive();
 const daily = r.got.at(-1)!;
 assert.equal(daily.layer?.layer, 'health');
 assert.equal(daily.layer?.map.length, city.size ** 2);
 assert.equal(daily.day, initial.day + 1);
 assert.deepEqual(daily.layer?.map, result.analysis.health, 'daily snapshot contains that day’s health values');
 r.link.selectLayer(null); r.deliver(); r.host.advance(); r.receive();
 assert.equal(r.got.at(-1)!.layer, undefined);
 const home = [...city.buildings.values()].find(b => b.kind === 'home')!;
 const point = { x: home.x, y: home.y };
 const edit: Edit = { t: 'clear', a: point, b: point };
 r.link.send(edit, applyEdit(city, sim, edit));
 r.link.selectLayer('health'); r.deliver(); r.receive();
 const refreshed = r.got.at(-1)!;
 assert.equal(refreshed.layer?.layer, 'health', 'opening after an edit refreshes without waiting for a tick');
 assert.equal(refreshed.day, daily.day + 1, 'refresh did not step the city');
 assert.ok(!refreshed.list?.some(b => b.id === home.id), 'the refresh includes the edit');
});

test('old layer revisions and old cities cannot publish an on-demand map after switching', () => {
 const r = rig(), city = createDemo(), sim = newState(7);
 r.link.load(city, sim); r.link.speed(0); r.deliver(); r.host.tick(0); r.receive();
 r.link.selectLayer('age'); r.deliver(); r.host.advance();
 r.link.selectLayer('transit'); r.deliver();
 r.link.selectLayer('age');
 r.receive();
 assert.equal(r.got.at(-1)!.layer, undefined, 'age snapshot from the previous opening must not be reused');
 assert.equal(r.layers.length, 0, 'queued replies for both previous selections were dropped');
 r.deliver();
 r.link.load(createEmpty(32), newState(5)); r.receive();
 assert.equal(r.layers.length, 0, 'old city reply for the current layer was also dropped');
 r.deliver(); r.host.tick(0); r.receive();
 assert.equal(r.got.at(-1)!.layer?.map.length, 32 ** 2, 'active layer is refreshed for the new city');
 r.link.selectLayer('transit'); r.deliver(); r.receive();
 assert.equal(r.layers.at(-1)?.layer, 'transit');
 assert.equal(r.layers.at(-1)?.map.length, 32 ** 2);
});

test('a rename after requesting a dirty city overlay does not discard the fresh map', () => {
 const r = rig(), city = createDemo(), sim = newState(7);
 r.link.load(city, sim); r.link.speed(0); r.link.selectLayer('health'); r.deliver();
 const rename: Edit = { t: 'rename', name: '回声' };
 r.link.send(rename, applyEdit(city, sim, rename)); r.deliver(); r.receive();
 assert.equal(r.got[0].use, 'stale');
 assert.equal(r.got[1].analysis, null, 'rename did not publish another analysis');
 assert.equal(r.layers.at(-1)?.layer, 'health');
});
test('the worker link merges snapshots into the host list, flags stale ones and drops the previous city', () => {
 const r = rig(), city = createDemo(), sim = newState(4);
 r.link.load(city, sim); r.deliver(); r.host.tick(0); r.receive();
 assert.equal(r.got.at(-1)!.use, 'current');
 assert.deepEqual(r.got.at(-1)!.list, [...r.host.city.buildings.values()]);
 for (let d = 0; d < 5; d++) r.host.tick(DAY_MS[1]);
 r.receive(); assert.deepEqual(r.got.at(-1)!.list, [...r.host.city.buildings.values()], 'after five days');
 // An edit sent but not yet answered: the snapshots in flight are stale, and carry no list.
 const e: Edit = { t: 'clear', a: { x: 0, y: 0 }, b: { x: 255, y: 255 } };
 r.link.send(e, applyEdit(city, sim, e));
 r.host.tick(DAY_MS[1]); r.receive();
 assert.equal(r.got.at(-1)!.use, 'stale'); assert.equal(r.got.at(-1)!.list, null);
 r.deliver(); r.host.tick(0); r.receive();
 assert.equal(r.acks.length, 1); assert.equal(r.got.at(-1)!.use, 'current');
 assert.deepEqual(r.got.at(-1)!.list, [...r.host.city.buildings.values()], 'the stale delta was merged too');
 // A new city: whatever the old one still had in flight is dropped.
 r.host.tick(DAY_MS[1]); const n = r.got.length;
 r.link.load(createEmpty(), newState(5)); r.receive();
 assert.equal(r.got.length, n, 'old-city snapshot dropped');
 r.deliver(); r.host.tick(0); r.receive();
 assert.deepEqual(r.got.at(-1)!.list, [...r.host.city.buildings.values()]);
});
test('dumps resolve with the host state after earlier edits, and time out when unanswered', async () => {
 const r = rig(), city = createDemo(), sim = newState(4);
 r.link.load(city, sim);
 const e: Edit = { t: 'rename', name: '回声' }; r.link.send(e, applyEdit(city, sim, e));
 const p = r.link.dump(); r.deliver(); r.receive();
 const d = await p; assert.equal(d.sim.cityName, '回声'); assert.equal(d.city.buildings.length, city.buildings.size);
 await assert.rejects(r.link.dump(5), /dump timeout/);
});

test('with maxUnseen the worker calendar waits for the main thread to handle its snapshots (#228)', () => {
 const posted: unknown[] = [], host = new SimHost(s => posted.push(s), () => 0);
 host.maxUnseen = 2;
 host.handle({ type: 'load', seq: 1, city: createDemo().serialize(), sim: newState(4) });
 for (let i = 0; i < 10; i++) host.tick(DAY_MS[1]);
 assert.equal(posted.length, 2, 'stops after two unhandled snapshots');
 const day = host.sim.day;
 host.handle({ type: 'seen' });
 host.tick(DAY_MS[1]); host.tick(DAY_MS[1]);
 assert.equal(posted.length, 3);
 assert.equal(host.sim.day, day + 1, 'one more day per handled snapshot');
});

test('the worker link reports every snapshot it handles, so a throttled host keeps running', () => {
 const r = rig(), city = createDemo(), sim = newState(4);
 r.host.maxUnseen = 2;
 r.link.load(city, sim); r.deliver();
 for (let d = 0; d < 6; d++) { r.host.tick(DAY_MS[1]); r.receive(); r.deliver(); }
 assert.equal(r.got.length, 6);
 r.link.load(city, sim);
 r.host.tick(DAY_MS[1]); r.receive(); r.deliver();
 r.host.tick(DAY_MS[1]); r.receive(); r.deliver();
 assert.equal(r.got.at(-1)!.use, 'current', 'snapshots of the previous city are reported too');
});

test('snapshots of the previous city still count against maxUnseen until the main thread reports them', () => {
 const posted: unknown[] = [], host = new SimHost(s => posted.push(s), () => 0), city = createDemo().serialize();
 host.maxUnseen = 2;
 host.handle({ type: 'load', seq: 1, city, sim: newState(4) });
 host.tick(DAY_MS[1]); host.tick(DAY_MS[1]);
 host.handle({ type: 'load', seq: 2, city, sim: newState(4) });
 for (let i = 0; i < 5; i++) host.tick(DAY_MS[1]);
 assert.equal(posted.length, 2, 'the two in flight still hold their slots');
 host.handle({ type: 'seen' }); host.tick(DAY_MS[1]); host.tick(DAY_MS[1]);
 assert.equal(posted.length, 3);
});
