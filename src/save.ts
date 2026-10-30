// IndexedDB save slots. Typed arrays go through structured clone as-is, no base64 step.
// A save counts as done only when its transaction commits (complete); a failed request, an aborted transaction, a database
// that will not open or a browser without IndexedDB all reject with a SaveError, so the UI never reports a save that did not
// happen. Writes run one at a time in call order, so a later save always lands after an earlier one.
// Every slot holds a versioned container (savefile.ts); reads migrate and check it, so a damaged or newer save is reported as
// such (corrupt / version) instead of being loaded.
import { readSave, toStored, SaveContentError, type SaveGame } from './savefile';
export type { SaveGame } from './savefile';
// slot1: 存档 button. auto: written at month end. safety: written only right before the city is replaced (新城市 / 示例街区 / 读档).
export const MANUAL_SLOT = 'slot1', AUTO_SLOT = 'auto', SAFETY_SLOT = 'safety';
const DB = 'dreamcity', STORE = 'saves';
export type SaveErrorKind = 'unavailable' | 'quota' | 'aborted' | 'failed' | 'corrupt' | 'version';
export class SaveError extends Error {
 constructor(readonly kind: SaveErrorKind, message: string, readonly detail = '') { super(message); this.name = 'SaveError'; }
}
const REASON: Record<SaveErrorKind, string> = { unavailable: '浏览器不允许使用本地存储', quota: '本地存储空间不足', aborted: '写入被中止', failed: '写入本地存储出错', corrupt: '存档内容已损坏', version: '存档来自更新版本的游戏' };
// Storage problems, damaged content and a too-new version read differently, so the player knows whether to retry, give up on
// that save, or update the game.
export const saveErrorText = (e: unknown) => {
 if (e instanceof SaveContentError) e = fromContent(e);
 if (!(e instanceof SaveError)) return REASON.failed;
 if (e.kind === 'corrupt') return `${REASON.corrupt}（${e.detail}）`;
 if (e.kind === 'version') return `${REASON.version}（${e.detail}），请更新游戏后再读取`;
 return REASON[e.kind];
};
const fromContent = (e: SaveContentError) => new SaveError(e.kind, e.message, e.detail);
function asSaveError(e: unknown, fallback: SaveErrorKind): SaveError {
 if (e instanceof SaveError) return e;
 if (e instanceof SaveContentError) return fromContent(e);
 const name = (e as { name?: string } | null)?.name ?? '';
 const kind: SaveErrorKind = name === 'QuotaExceededError' ? 'quota' : name === 'AbortError' ? 'aborted' : name === 'SecurityError' || name === 'InvalidStateError' ? 'unavailable' : fallback;
 return new SaveError(kind, `${name || 'Error'}: ${(e as { message?: string } | null)?.message ?? String(e)}`);
}
export class SaveStore {
 private queue: Promise<unknown> = Promise.resolve();
 constructor(private factory: () => IDBFactory | undefined = () => globalThis.indexedDB) {}
 private open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
   let req: IDBOpenDBRequest;
   try { const f = this.factory(); if (!f) throw new SaveError('unavailable', 'indexedDB missing'); req = f.open(DB, 1); }
   catch (e) { reject(asSaveError(e, 'unavailable')); return; }
   req.onupgradeneeded = () => req.result.createObjectStore(STORE);
   req.onsuccess = () => resolve(req.result);
   req.onerror = () => reject(asSaveError(req.error, 'unavailable'));
  });
 }
 // Resolves with the request's result once the transaction has committed; rejects if the request fails or the transaction aborts.
 private async run<T>(mode: IDBTransactionMode, body: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await this.open();
  try {
   return await new Promise<T>((resolve, reject) => {
    let result: T, failure: unknown = null;
    try {
     const t = db.transaction(STORE, mode), r = body(t.objectStore(STORE));
     r.onsuccess = () => { result = r.result; };
     r.onerror = () => { failure = r.error; };
     t.oncomplete = () => resolve(result);
     t.onabort = () => reject(asSaveError(failure ?? t.error, failure ? 'failed' : 'aborted'));
     t.onerror = () => { failure ??= t.error; };
    } catch (e) { reject(asSaveError(e, 'failed')); }
   });
  } finally { db.close(); }
 }
 // isCurrent is checked when the write's turn comes; returning false skips it (resolves false), e.g. an auto-save of a city
 // that has since been replaced.
 put(slot: string, data: SaveGame, isCurrent: () => boolean = () => true): Promise<boolean> {
  const job = this.queue.then(async () => { if (!isCurrent()) return false; await this.run('readwrite', s => s.put(toStored(data), slot)); return true; });
  this.queue = job.catch(() => {});
  return job;
 }
 // A slot's save, migrated and checked; undefined when empty. Rejects with kind corrupt / version for a bad save.
 get(slot: string): Promise<SaveGame | undefined> {
  const job = this.queue.then(async () => {
   const raw = await this.run<unknown>('readonly', s => s.get(slot));
   if (raw === undefined) return undefined;
   try { return readSave(raw); } catch (e) { throw asSaveError(e, 'corrupt'); }
  });
  this.queue = job.catch(() => {});
  return job;
 }
}
export const store = new SaveStore();
export const saveGame = (slot: string, data: SaveGame) => store.put(slot, data);
export const loadGame = (slot: string) => store.get(slot);
