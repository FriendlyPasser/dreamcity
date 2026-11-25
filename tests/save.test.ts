import test from 'node:test';
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { City, createDemo, seeded } from '../src/core';
import { newState } from '../src/sim';
import { SimHost, type DumpReply, type Snapshot } from '../src/simhost';
import type { Edit } from '../src/edits';
import { SaveStore, SaveError, saveErrorText, AUTO_SLOT, MANUAL_SLOT, SAFETY_SLOT, CITY_PREFIX, type SaveGame } from '../src/save';
import { toStored } from '../src/savefile';
import { SaveManager, saveBeforeSwitch, migrateLegacy, saveText, cityLine, type Dump, type Ask } from '../src/saving';
import { dateLabel } from '../src/sim';

const game = (day: number, money = 1000): SaveGame => {
 const c = new City(16); c.roads[3] = 1; c.place('home', 5, 5);
 const s = newState(1); s.day = day; s.money = money;
 return { city: c.serialize(), sim: s, savedAt: 1_700_000_000_000 + day };
};
// A hand-made IndexedDB that fails in a chosen way, to reach the paths a real browser rarely takes.
type Mode = 'open-error' | 'open-throws' | 'request-error' | 'abort-after-success';
function broken(mode: Mode): () => IDBFactory {
 const later = (f: () => void) => setTimeout(f, 1);
 return () => ({
  open() {
   if (mode === 'open-throws') throw Object.assign(new Error('denied'), { name: 'SecurityError' });
   const req: any = {};
   later(() => {
    if (mode === 'open-error') { req.error = { name: 'UnknownError', message: 'disk' }; req.onerror?.(); return; }
    req.result = { close() {}, transaction() {
     const t: any = {}, r: any = {};
     t.objectStore = () => ({ put: () => r, get: () => r, delete: () => r, count: () => r });
     later(() => {
      if (mode === 'request-error') { r.error = { name: 'QuotaExceededError', message: 'full' }; r.onerror?.(); t.error = r.error; t.onerror?.(); t.onabort?.(); }
      else { r.result = undefined; r.onsuccess?.(); t.error = { name: 'AbortError', message: 'aborted' }; t.onabort?.(); }
     });
     return t;
    } };
    req.onsuccess?.();
   });
   return req;
  },
 }) as unknown as IDBFactory;
}

test('a save resolves only after its transaction commits, and reads back after a restart', async () => {
 const idb = new IDBFactory(), a = new SaveStore(() => idb);
 assert.equal(await a.put(MANUAL_SLOT, game(40)), true);
 await a.put(AUTO_SLOT, game(60)); await a.put(SAFETY_SLOT, game(20));
 const b = new SaveStore(() => idb); // a fresh page: new store, same database
 assert.equal((await b.get(MANUAL_SLOT))!.sim.day, 40);
 assert.equal((await b.get(AUTO_SLOT))!.sim.day, 60, 'slots do not overwrite each other');
 assert.equal((await b.get(SAFETY_SLOT))!.sim.day, 20);
 const back = City.from((await b.get(MANUAL_SLOT))!.city);
 assert.equal(back.roads[3], 1); assert.equal(back.buildings.size, 1);
});

test('request failure, transaction abort and missing storage all reject — none reports success', async () => {
 const cases: [Mode | 'none', string][] = [['request-error', '本地存储空间不足'], ['abort-after-success', '写入被中止'], ['open-error', '浏览器不允许使用本地存储'], ['open-throws', '浏览器不允许使用本地存储'], ['none', '浏览器不允许使用本地存储']];
 for (const [mode, text] of cases) {
  const s = new SaveStore(mode === 'none' ? () => undefined : broken(mode));
  await assert.rejects(s.putCity('a', game(1)), (e: unknown) => e instanceof SaveError && saveErrorText(e) === text, mode);
  // And through the manager the save before switching is reported as failed, and the player is asked.
  const m = new SaveManager(s, async () => ({ gen: 1, city: 'a', game: game(1) }), () => 1);
  const r = await m.save('switch');
  assert.equal(r.ok, false, mode);
  let asked = '';
  assert.equal(await saveBeforeSwitch(m, async (title, body) => { asked += title + body; return 'cancel'; }), false);
  assert.match(asked, /保存失败.*没能保存当前城市/, mode);
 }
});

test('writes land in call order, so an earlier save never overwrites a later one', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb);
 await Promise.all([s.put(MANUAL_SLOT, game(10)), s.put(MANUAL_SLOT, game(11)), s.put(MANUAL_SLOT, game(12))]);
 assert.equal((await s.get(MANUAL_SLOT))!.sim.day, 12);
});

async function overwrite(idb: IDBFactory, key: IDBValidKey, raw: unknown) {
 const db = await new Promise<IDBDatabase>((ok, fail) => {
  const r = idb.open('dreamcity', 1);
  r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
 });
 try {
  await new Promise<void>((ok, fail) => {
   const tx = db.transaction('saves', 'readwrite');
   tx.objectStore('saves').put(raw, key);
   tx.oncomplete = () => ok(); tx.onabort = () => fail(tx.error);
  });
 } finally { db.close(); }
}

test('the last three distinct month ends recover newest first; damaged slots and other cities are skipped', async () => {
 const idb = new IDBFactory(), store = new SaveStore(() => idb);
 const slot = (day: number) => `backup:"a":${String(day).padStart(10, '0')}`;
 for (const day of [30, 60, 90, 120, 120]) await store.putCity('a', game(day), undefined, game(day));
 await store.putCity('b', game(120), undefined, game(120));
 await store.putCity('a', game(133));
 const fresh = new SaveStore(() => idb);
 assert.equal((await fresh.getCity('a'))?.sim.day, 133);
 assert.equal((await fresh.getCity('a'))?.fromBackup, undefined);
 await overwrite(idb, CITY_PREFIX + 'a', { corrupt: true });
 for (const day of [120, 90, 60]) {
  const g = await fresh.getCity('a');
  assert.equal(g?.fromBackup, true);
  assert.equal(g?.sim.day, day);
  await overwrite(idb, slot(day), { corrupt: true });
 }
 await assert.rejects(fresh.getCity('a'), { kind: 'corrupt' });
 await overwrite(idb, slot(120), toStored(game(120)));
 await fresh.deleteCity('a');
 assert.equal(await fresh.getCity('a'), undefined);
 await overwrite(idb, CITY_PREFIX + 'b', null);
 assert.equal((await fresh.getCity('b'))?.fromBackup, true);
});

test('a newer-version primary still tells the player to update instead of rolling back', async () => {
 const idb = new IDBFactory(), store = new SaveStore(() => idb);
 await store.putCity('a', game(30), undefined, game(30));
 const raw = toStored(game(31));
 await overwrite(idb, CITY_PREFIX + 'a', { ...raw, version: raw.version + 1 });
 await assert.rejects(store.getCity('a'), { kind: 'version' });
});

test('a transient read failure does not recover over an intact primary', async t => {
 const idb = new IDBFactory(), store = new SaveStore(() => idb);
 await store.putCity('a', game(30), undefined, game(30));
 await store.putCity('a', game(31));
 const get = IDBObjectStore.prototype.get;
 let fail = true;
 t.mock.method(IDBObjectStore.prototype, 'get', function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
  if (key === CITY_PREFIX + 'a' && fail) {
   fail = false;
   throw new DOMException('temporary read failure', 'UnknownError');
  }
  return get.call(this, key);
 });
 await assert.rejects(store.getCity('a'), { kind: 'failed' });
 assert.equal((await store.getCity('a'))?.sim.day, 31);
});

test('month-end saves use the exact worker state and a refused backup cannot undo the primary', async t => {
 const idb = new IDBFactory(), store = new SaveStore(() => idb);
 const game30 = game(29);
 let snap: Snapshot | undefined;
 const host = new SimHost(s => { snap = s; }, () => 0);
 host.handle({ type: 'load', seq: 1, city: game30.city, sim: game30.sim });
 host.advance();
 const month = structuredClone(snap?.monthEnd);
 assert.equal(month?.sim.day, 30);
 assert.deepEqual(month?.sim, host.sim);
 host.advance();
 assert.equal(snap?.monthEnd, undefined);
 assert.equal(month?.sim.day, 30);
 const m = new SaveManager(store, async () => ({ gen: 1, city: 'a', game: { ...month!, savedAt: 1 } }), () => 1);
 await m.saveMonthEnd({ gen: 1, city: 'a', game: { ...month!, savedAt: 1 } });
 assert.equal((await store.getCity('a'))?.sim.day, 30);
 const put = IDBObjectStore.prototype.put;
 t.mock.method(IDBObjectStore.prototype, 'put', function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
  const r = put.call(this, value, key);
  if (typeof key === 'string' && key.startsWith('backup:')) r.onsuccess = () => this.transaction.abort();
  return r;
 });
 assert.equal(await store.putCity('a', game(60), undefined, game(60)), true);
 assert.equal((await store.getCity('a'))?.sim.day, 60);
 await overwrite(idb, CITY_PREFIX + 'a', null);
 assert.equal((await store.getCity('a'))?.sim.day, 30);
});

test('a month-end save includes a queued edit in the primary but not in the backup', async t => {
 const idb = new IDBFactory(), store = new SaveStore(() => idb);
 const month = game(30), edited = game(30, 2000);
 const m = new SaveManager(store, async () => ({ gen: 1, city: 'a', game: edited }), () => 1);
 t.mock.method(globalThis, 'setTimeout', () => 0);
 m.saveSoon();
 t.mock.restoreAll();
 await m.saveMonthEnd({ gen: 1, city: 'a', game: month });
 assert.equal((await store.getCity('a'))?.sim.money, edited.sim.money);
 await overwrite(idb, CITY_PREFIX + 'a', null);
 assert.equal((await store.getCity('a'))?.sim.money, month.sim.money);
});

test('switching away waits for a month end received after the switch dump', async () => {
 const idb = new IDBFactory(), store = new SaveStore(() => idb);
 let gen = 1, dumps = 0, checkpoint: Promise<void> | undefined;
 let resolveMonthDump!: (d: Dump) => void;
 const monthDump = new Promise<Dump>(resolve => { resolveMonthDump = resolve; });
 const outgoing = { gen, city: 'a', game: game(29) }, month = { ...outgoing, game: game(30) };
 const persister = { putCity(...args: Parameters<SaveStore['putCity']>) {
  const writing = store.putCity(...args);
  if (args[1].sim.day === 29) void writing.then(() => {
   checkpoint = m.saveMonthEnd(month);
   setImmediate(() => resolveMonthDump(month));
  });
  return writing;
 } };
 const m = new SaveManager(persister, async () => ++dumps === 1 ? outgoing : monthDump, () => gen);
 assert.equal(await saveBeforeSwitch(m, async () => 'cancel'), true);
 gen++;
 await checkpoint;
 assert.equal((await store.getCity('a'))?.sim.day, 30);
 await overwrite(idb, CITY_PREFIX + 'a', null);
 assert.equal((await store.getCity('a'))?.fromBackup, true);
});

test('failed save before switching: cancelling keeps the city and its last save; retry can succeed; skipping needs a second, explicit yes', async () => {
 const idb = new IDBFactory(), real = new SaveStore(() => idb);
 await real.putCity('a', game(5));
 let failures = 1;
 const flaky = { putCity: (id: string, g: SaveGame, live?: () => boolean) => failures-- > 0 ? Promise.reject(new SaveError('quota', 'full')) : real.putCity(id, g, live) };
 const m = new SaveManager(flaky, async () => ({ gen: 1, city: 'a', game: game(99) }), () => 1);
 const script = (answers: string[]) => { const seen: string[] = []; const ask: Ask = async (t, b, c) => { seen.push(`${t}|${b}|${c.map(x => x[0]).join(',')}`); return answers.shift()!; }; return { ask, seen }; };
 // Cancel: nothing replaced, the city's last save intact.
 let s = script(['cancel']);
 assert.equal(await saveBeforeSwitch(m, s.ask), false);
 assert.match(s.seen[0], /^保存失败\|.*本地存储空间不足.*当前城市还在.*\|retry,skip,cancel$/);
 assert.equal((await real.getCity('a'))!.sim.day, 5, 'the earlier valid save is still there');
 // Retry: the second attempt commits; no further question.
 failures = 1; s = script(['retry']);
 assert.equal(await saveBeforeSwitch(m, s.ask), true);
 assert.equal(s.seen.length, 1);
 assert.equal((await real.getCity('a'))!.sim.day, 99);
 // Skip: a separate confirmation; its default (first) choice is cancel.
 failures = 1; s = script(['skip', 'cancel']);
 assert.equal(await saveBeforeSwitch(m, s.ask), false);
 assert.match(s.seen[1], /无法找回.*\|cancel,ok$/);
 failures = 1; s = script(['skip', 'ok']);
 assert.equal(await saveBeforeSwitch(m, s.ask), true);
 // A save that works asks nothing; a city that is not kept (no id) switches without saving.
 s = script([]);
 assert.equal(await saveBeforeSwitch(m, s.ask), true);
 assert.equal(await saveBeforeSwitch(new SaveManager(flaky, async () => ({ gen: 1, city: null, game: game(1) }), () => 1), s.ask), true);
 assert.equal(s.seen.length, 0);
});

test('every city has its own save; the list holds name, date and population, newest first; deleting removes both', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb);
 const named = (day: number, name: string, at: number) => { const g = game(day); g.sim.cityName = name; g.sim.pop = day * 10; g.savedAt = at; return g; };
 await s.putCity('a', named(10, '东湖', 100));
 await s.putCity('b', named(20, '西岭', 200));
 await s.putCity('a', named(30, '东湖新城', 300)); // a later save of a: one entry, updated, now first
 const b = new SaveStore(() => idb);
 const list = (await b.listCities())!;
 assert.deepEqual(list.map(m => [m.id, m.name, m.day, m.pop]), [['a', '东湖新城', 30, 300], ['b', '西岭', 20, 200]]);
 assert.equal((await b.getCity('a'))!.sim.day, 30); assert.equal((await b.getCity('b'))!.sim.day, 20);
 assert.match(cityLine(list[0], dateLabel), /^建城第 1 年.* · 300 人 · 存于 /);
 await b.deleteCity('a');
 assert.deepEqual((await b.listCities())!.map(m => m.id), ['b']);
 assert.equal(await b.getCity('a'), undefined);
});

test('yearly photos are a local sidecar, isolated per city and removed with it', async () => {
 const idb = new IDBFactory(), store = new SaveStore(() => idb), otherTab = new SaveStore(() => idb);
 const frame = (day: number, text: string) => ({ day, image: new Blob([text], { type: 'image/webp' }) });
 await store.putCity('a', game(180));
 await store.putCity('b', game(540));
 const before = await otherTab.getCity('a');
 await store.addTimelapseFrame('a', frame(180, 'first'));
 await Promise.all([
  otherTab.addTimelapseFrame('a', frame(181, 'duplicate')),
  otherTab.addTimelapseFrame('a', frame(540, 'second')),
  store.addTimelapseFrame('b', frame(540, 'other'))
 ]);
 assert.deepEqual(await Promise.all((await otherTab.getTimelapse('a')).map(f => f.image.text())), ['first', 'second']);
 assert.deepEqual(await otherTab.getCity('a'), before);
 await store.deleteCity('a');
 await otherTab.addTimelapseFrame('a', frame(900, 'late encoder'));
 assert.deepEqual(await otherTab.getTimelapse('a'), []);
 assert.equal(await (await otherTab.getTimelapse('b'))[0].image.text(), 'other');
});

test('old saves: the newest of 手动存档 / 自动存档 becomes the first city, once; a damaged one is skipped', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb);
 assert.equal(await s.listCities(), undefined, 'no index yet');
 await s.put(MANUAL_SLOT, { ...game(40), savedAt: 1 }); await s.put(AUTO_SLOT, { ...game(60), savedAt: 2 }); await s.put(SAFETY_SLOT, { ...game(80), savedAt: 3 });
 let n = 0; const id = () => `c${++n}`;
 const list = await migrateLegacy(s, id);
 assert.deepEqual(list.map(m => [m.id, m.day]), [['c1', 60]], 'auto was newer; the 应急档 is not carried over');
 assert.equal((await s.getCity('c1'))!.sim.day, 60);
 assert.equal((await migrateLegacy(s, id)).length, 1, 'runs once');
 assert.equal((await s.get(MANUAL_SLOT))!.sim.day, 40, 'old slots stay');
 // Nothing to carry over: an empty list, and still only once.
 const idb2 = new IDBFactory(), empty = new SaveStore(() => idb2);
 assert.deepEqual(await migrateLegacy(empty, id), []);
 assert.deepEqual(await empty.listCities(), []);
});

test('auto-save failures are announced once until it works again; success stays quiet', async () => {
 let fail = true;
 const store = { putCity: async () => { if (fail) throw new SaveError('unavailable', 'x'); return true; } };
 const m = new SaveManager(store, async () => ({ gen: 1, city: 'a', game: game(30) }), () => 1);
 const texts: (string | null)[] = [];
 for (let i = 0; i < 3; i++) texts.push(saveText(await m.save('auto'), dateLabel));
 assert.match(texts[0]!, /自动保存失败：浏览器不允许使用本地存储/); assert.equal(texts[1], null); assert.equal(texts[2], null);
 assert.equal(saveText(await m.save('switch'), dateLabel), null, 'a switch failure is asked about in its dialog instead');
 fail = false;
 assert.match(saveText(await m.save('auto'), dateLabel)!, /自动保存恢复正常/);
 assert.equal(saveText(await m.save('auto'), dateLabel), null, 'quiet when all is well');
 assert.equal(saveText(await m.save('switch'), dateLabel), null);
 assert.equal(m.last?.kind, 'switch');
});

test('month ends during a running auto-save run it once more afterwards; a replaced city’s auto-save is dropped', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb);
 let day = 30, gen = 1, dumps = 0;
 const reports: string[] = [];
 const m = new SaveManager(s, async () => { dumps++; return { gen, city: 'a', game: game(day) }; }, () => gen, r => reports.push(r.ok ? 'ok' : r.skipped ? 'skipped' : 'fail'));
 const run = m.autoSave(); day = 60; m.autoSave(); m.autoSave();
 await run;
 assert.equal(dumps, 2, 'one follow-up save covers every month end that arrived meanwhile');
 assert.equal((await s.getCity('a'))!.sim.day, 60, 'the latest state was written');
 // The city is replaced after the dump was taken but before the write: skipped, the slot keeps the last good save.
 const late = m.autoSave(); gen = 2; await late;
 assert.deepEqual(reports, ['ok', 'ok', 'skipped']);
 assert.equal((await s.getCity('a'))!.sim.day, 60);
});

test('saving during fast play stores the worker’s consistent state, not edits still in flight', async () => {
 const replies: DumpReply[] = [], host = new SimHost(() => {}, () => 0, m => { if (m.type === 'dump') replies.push(m); });
 const s0 = newState(7); s0.money = 60000;
 host.handle({ type: 'load', seq: 1, city: createDemo().serialize(), sim: s0 });
 const rand = seeded(5); let seq = 1;
 const n = host.city.size;
 for (let i = 0; i < 60; i++) {
  const x = 20 + Math.floor(rand()*40), y = 20 + Math.floor(rand()*40);
  const e: Edit = rand() < .5 ? { t: 'road', a: { x, y }, b: { x: x+3, y } } : rand() < .5 ? { t: 'zone', a: { x, y }, b: { x: x+2, y: y+2 }, z: 1 } : { t: 'tree', p: { x, y } };
  host.handle({ type: 'edit', seq: ++seq, edit: e });
  if (rand() < .4) host.advance();
 }
 host.handle({ type: 'dump', id: 1 });
 const at = { money: host.sim.money, day: host.sim.day, roads: host.city.roads.slice(), zones: host.city.zones.slice(), buildings: [...host.city.buildings.values()].map(b => ({ ...b })) };
 // Edits and days after the request are not part of this save.
 host.handle({ type: 'edit', seq: ++seq, edit: { t: 'road', a: { x: 2, y: 2 }, b: { x: 9, y: 2 } } }); host.advance();
 const idb = new IDBFactory(), st = new SaveStore(() => idb);
 const m = new SaveManager(st, async (): Promise<Dump> => { const d = replies.shift()!; return { gen: 1, city: 'a', game: { city: d.city, sim: d.sim, savedAt: 1 } }; }, () => 1);
 assert.equal((await m.save('switch')).ok, true);
 const g = (await new SaveStore(() => idb).getCity('a'))!, c = City.from(g.city);
 assert.equal(g.sim.money, at.money); assert.equal(g.sim.day, at.day);
 assert.deepEqual(c.roads, at.roads); assert.deepEqual(c.zones, at.zones); assert.deepEqual([...c.buildings.values()], at.buildings);
 assert.equal(c.roads[2*n+2], 0, 'the road sent after the save request is not in it');
 assert.ok(host.sim.day > at.day);
});

test('edits save shortly after editing pauses, once for a burst, without waiting for a month end', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb);
 let day = 3, dumps = 0;
 const m = new SaveManager(s, async () => { dumps++; return { gen: 1, city: 'a', game: game(day) }; }, () => 1);
 for (let i = 0; i < 5; i++) { m.saveSoon(20); await new Promise(r => setTimeout(r, 5)); }
 day = 4;
 assert.equal(dumps, 0, 'nothing saved while edits keep coming');
 await new Promise(r => setTimeout(r, 60));
 assert.equal(dumps, 1, 'one save for the whole burst');
 assert.equal((await s.getCity('a'))!.sim.day, 4, 'the state after the last edit was written');
});
