import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo, createEmpty, type Building } from '../src/core';
import { newState, DAY_MS } from '../src/sim';
import { applyEdit, type Edit } from '../src/edits';
import { SimHost, type FromHost, type ToHost } from '../src/simhost';
import { SimLink, type Port } from '../src/simlink';

// main.ts's worker link (#59 item 2) against a real SimHost, with both directions queued so the test decides delivery.
function rig() {
 const toHost: ToHost[] = [], toMain: FromHost[] = [];
 const host = new SimHost(s => toMain.push(s), () => 0, a => toMain.push(a));
 const port: Port = { postMessage: m => toHost.push(structuredClone(m)), onmessage: null };
 const got: { use: string; list: Building[] | null; day: number }[] = [], acks: number[] = [];
 const link = new SimLink(port, { ack: a => acks.push(a.seq), snapshot: (s, use, list) => got.push({ use, list, day: s.sim.day }) });
 const deliver = () => { while (toHost.length) host.handle(toHost.shift()!); };
 const receive = () => { while (toMain.length) port.onmessage!({ data: structuredClone(toMain.shift()!) } as MessageEvent<FromHost>); };
 return { host, link, got, acks, deliver, receive };
}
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
