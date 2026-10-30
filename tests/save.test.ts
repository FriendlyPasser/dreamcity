import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { City, createDemo, seeded } from '../src/core';
import { newState } from '../src/sim';
import { SimHost, type DumpReply } from '../src/simhost';
import type { Edit } from '../src/edits';
import { SaveStore, SaveError, saveErrorText, AUTO_SLOT, MANUAL_SLOT, SAFETY_SLOT, type SaveGame } from '../src/save';
import { SaveManager, backupThenConfirm, saveText, slotLine, type Dump, type Ask } from '../src/saving';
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
     t.objectStore = () => ({ put: () => r, get: () => r });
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
  await assert.rejects(s.put(SAFETY_SLOT, game(1)), (e: unknown) => e instanceof SaveError && saveErrorText(e) === text, mode);
  // And through the manager the safety backup is reported as failed, never as 已备份.
  const m = new SaveManager(s, async () => ({ gen: 1, game: game(1) }), () => 1);
  const r = await m.save('safety');
  assert.equal(r.ok, false, mode);
  let asked = '';
  await backupThenConfirm(m, async (title, body) => { asked += title + body; return 'cancel'; }, '开始新城市？', '当前进度会被替换。');
  assert.doesNotMatch(asked, /已自动存/, mode); assert.match(asked, /应急备份失败/);
 }
});

test('writes land in call order, so an earlier save never overwrites a later one', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb);
 await Promise.all([s.put(MANUAL_SLOT, game(10)), s.put(MANUAL_SLOT, game(11)), s.put(MANUAL_SLOT, game(12))]);
 assert.equal((await s.get(MANUAL_SLOT))!.sim.day, 12);
});

test('failed backup: cancelling keeps the city and the old 应急档; retry can succeed; skipping needs a second, explicit yes', async () => {
 const idb = new IDBFactory(), real = new SaveStore(() => idb);
 await real.put(SAFETY_SLOT, game(5));
 let failures = 1;
 const flaky = { put: (slot: string, g: SaveGame, live?: () => boolean) => failures-- > 0 ? Promise.reject(new SaveError('quota', 'full')) : real.put(slot, g, live) };
 const m = new SaveManager(flaky, async () => ({ gen: 1, game: game(99) }), () => 1);
 const script = (answers: string[]) => { const seen: string[] = []; const ask: Ask = async (t, b, c) => { seen.push(`${t}|${b}|${c.map(x => x[0]).join(',')}`); return answers.shift()!; }; return { ask, seen }; };
 // Cancel: nothing replaced, old safety save intact.
 let s = script(['cancel']);
 assert.equal(await backupThenConfirm(m, s.ask, '载入示例街区？', '当前进度会被替换。'), false);
 assert.match(s.seen[0], /^应急备份失败\|.*本地存储空间不足.*当前城市还在.*\|retry,skip,cancel$/);
 assert.equal((await real.get(SAFETY_SLOT))!.sim.day, 5, 'the earlier valid backup is still there');
 // Retry: the second attempt commits, then the usual confirmation says so.
 failures = 1; s = script(['retry', 'ok']);
 assert.equal(await backupThenConfirm(m, s.ask, '载入示例街区？', '当前进度会被替换。'), true);
 assert.match(s.seen[1], /已自动存一份到应急档/);
 assert.equal((await real.get(SAFETY_SLOT))!.sim.day, 99);
 // Skip: a separate confirmation that names the missing backup; its default (first) choice is cancel.
 failures = 1; s = script(['skip', 'cancel']);
 assert.equal(await backupThenConfirm(m, s.ask, '开始新城市？', '当前进度会被替换。'), false);
 assert.match(s.seen[1], /没有任何备份.*\|cancel,ok$/);
 failures = 1; s = script(['skip', 'ok']);
 assert.equal(await backupThenConfirm(m, s.ask, '开始新城市？', '当前进度会被替换。'), true);
});

test('auto-save failures are announced once until it works again; manual failures every time', async () => {
 let fail = true;
 const store = { put: async () => { if (fail) throw new SaveError('unavailable', 'x'); return true; } };
 const m = new SaveManager(store, async () => ({ gen: 1, game: game(30) }), () => 1);
 const texts: (string | null)[] = [];
 for (let i = 0; i < 3; i++) texts.push(saveText(await m.save('auto'), dateLabel));
 assert.match(texts[0]!, /自动存档失败：浏览器不允许使用本地存储/); assert.equal(texts[1], null); assert.equal(texts[2], null);
 assert.match(saveText(await m.save('manual'), dateLabel)!, /^存档失败/);
 assert.match(saveText(await m.save('manual'), dateLabel)!, /^存档失败/);
 fail = false;
 assert.match(saveText(await m.save('auto'), dateLabel)!, /自动存档恢复正常/);
 assert.equal(saveText(await m.save('auto'), dateLabel), null, 'quiet when all is well');
 assert.match(saveText(await m.save('manual'), dateLabel)!, /^已存档：建城第 1 年/);
 assert.equal(m.last?.kind, 'manual');
 assert.match(slotLine('auto', undefined, dateLabel), /自动存档：暂无/);
});

test('month ends during a running auto-save run it once more afterwards; a replaced city’s auto-save is dropped', async () => {
 const idb = new IDBFactory(), s = new SaveStore(() => idb);
 let day = 30, gen = 1, dumps = 0;
 const reports: string[] = [];
 const m = new SaveManager(s, async () => { dumps++; return { gen, game: game(day) }; }, () => gen, r => reports.push(r.ok ? 'ok' : r.skipped ? 'skipped' : 'fail'));
 const run = m.monthEnd(); day = 60; m.monthEnd(); m.monthEnd();
 await run;
 assert.equal(dumps, 2, 'one follow-up save covers every month end that arrived meanwhile');
 assert.equal((await s.get(AUTO_SLOT))!.sim.day, 60, 'the latest state was written');
 // The city is replaced after the dump was taken but before the write: skipped, the slot keeps the last good save.
 const late = m.monthEnd(); gen = 2; await late;
 assert.deepEqual(reports, ['ok', 'ok', 'skipped']);
 assert.equal((await s.get(AUTO_SLOT))!.sim.day, 60);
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
 const m = new SaveManager(st, async (): Promise<Dump> => { const d = replies.shift()!; return { gen: 1, game: { city: d.city, sim: d.sim, savedAt: 1 } }; }, () => 1);
 assert.equal((await m.save('manual')).ok, true);
 const g = (await new SaveStore(() => idb).get(MANUAL_SLOT))!, c = City.from(g.city);
 assert.equal(g.sim.money, at.money); assert.equal(g.sim.day, at.day);
 assert.deepEqual(c.roads, at.roads); assert.deepEqual(c.zones, at.zones); assert.deepEqual([...c.buildings.values()], at.buildings);
 assert.equal(c.roads[2*n+2], 0, 'the road sent after the save request is not in it');
 assert.ok(host.sim.day > at.day);
});
