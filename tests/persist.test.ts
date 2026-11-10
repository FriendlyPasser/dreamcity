import test from 'node:test';
import assert from 'node:assert/strict';
import { askPersist, persistOnce, PERSIST_NOTE } from '../src/persist';
import { readVolume, DEFAULT_VOLUME } from '../src/audio';

const storage = (persisted: boolean, grant: boolean | Error) => {
 const calls = { persist: 0, persisted: 0 };
 return { calls, s: {
  persisted: async () => { calls.persisted++; return persisted; },
  persist: async () => { calls.persist++; if (grant instanceof Error) throw grant; return grant; },
 } };
};

test('storage persistence: granted, denied and no API', async () => {
 const g = storage(false, true);
 assert.equal(await askPersist(g.s), 'granted');
 assert.equal(g.calls.persist, 1);
 const d = storage(false, false);
 assert.equal(await askPersist(d.s), 'denied');
 // No API at all (old browser, a webview without StorageManager), or a StorageManager without persist: nothing is asked.
 assert.equal(await askPersist(undefined), 'unsupported');
 assert.equal(await askPersist({}), 'unsupported');
 assert.equal(await askPersist({ persisted: async () => false }), 'unsupported');
});

test('storage persistence: already persisted is not asked again; a throwing persist counts as denied', async () => {
 const a = storage(true, false);
 assert.equal(await askPersist(a.s), 'granted');
 assert.equal(a.calls.persist, 0, 'no second prompt once granted');
 assert.equal(await askPersist(storage(false, new Error('SecurityError')).s), 'denied');
 // persisted() missing: still asks.
 assert.equal(await askPersist({ persist: async () => true }), 'granted');
});

test('storage persistence: asked once per page load, however many saves follow', async () => {
 let n = 0;
 const ask = persistOnce(async () => { n++; return 'denied'; });
 const all = await Promise.all([ask(), ask(), ask()]);
 assert.deepEqual(all, ['denied', 'denied', 'denied']);
 assert.equal(await ask(), 'denied');
 assert.equal(n, 1);
 assert.equal(PERSIST_NOTE, '浏览器可能清除存档，建议导出备份');
});

test('volume: stored value is clamped; missing or junk falls back to the old fixed level', () => {
 assert.equal(DEFAULT_VOLUME, .5);
 assert.equal(readVolume(null), .5);
 assert.equal(readVolume(''), .5);
 assert.equal(readVolume('abc'), .5);
 assert.equal(readVolume('0'), 0);
 assert.equal(readVolume('0.3'), .3);
 assert.equal(readVolume('2'), 1);
 assert.equal(readVolume('-1'), 0);
});
