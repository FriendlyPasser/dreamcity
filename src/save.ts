// IndexedDB save slots. Typed arrays go through structured clone as-is, no base64 step.
// A save counts as done only when its transaction commits (complete); a failed request, an aborted transaction, a database
// that will not open or a browser without IndexedDB all reject with a SaveError, so the UI never reports a save that did not
// happen. Writes run one at a time in call order, so a later save always lands after an earlier one.
// Every slot holds a versioned container (savefile.ts); reads migrate and check it, so a damaged or newer save is reported as
// such (corrupt / version) instead of being loaded.
import { zh, paren } from './i18n';
import { readSave, toStored, SaveContentError, type SaveGame } from './savefile';
import { addPhoto, checkAlbum, type AlbumPhoto } from './album';
import { checkTimelapse, type TimelapseFrame } from './timelapse';
export type { SaveGame } from './savefile';
// Before per-city saves: slot1 (存档 button), auto (month end), safety (before the city was replaced). Only read now, once, to
// carry the newest of slot1 / auto over into the city list (see migrateLegacy in saving.ts).
export const MANUAL_SLOT = 'slot1', AUTO_SLOT = 'auto', SAFETY_SLOT = 'safety';
// Each city's save lives under CITY_PREFIX + its id; INDEX_KEY holds the list of cities.
export const CITY_PREFIX = 'city:', INDEX_KEY = 'cities';
// Each city's growth album (#83) sits beside its save under ALBUM_PREFIX + id: not part of the save, deleted with the city.
export const ALBUM_PREFIX = 'album:';
export const TIMELAPSE_PREFIX = 'timelapse:';
const BACKUP_SLOTS = 3;
const backupPrefix = (id: string) => `backup:${JSON.stringify(id)}:`;
const backupKeys = (id: string) => IDBKeyRange.bound(backupPrefix(id), backupPrefix(id) + '\uffff');
export type CitySave = SaveGame & { fromBackup?: true };
// free (#84): a free-build city, marked in the list. Missing on index entries written before it (and on usual cities).
// challenge / chMonths / chDone (#84): a challenge city's map, months on its clock, and whether it was stamped.
export type CityMeta = { id: string; name: string; day: number; pop: number; savedAt: number; free?: boolean; challenge?: string; chMonths?: number; chDone?: boolean };
const DB = 'dreamcity', STORE = 'saves';
export type SaveErrorKind = 'unavailable' | 'quota' | 'aborted' | 'failed' | 'corrupt' | 'version';
export class SaveError extends Error {
 constructor(readonly kind: SaveErrorKind, message: string, readonly detail = '') { super(message); this.name = 'SaveError'; }
}
const REASON: Record<SaveErrorKind, string> = { unavailable: zh('浏览器不允许使用本地存储'), quota: zh('本地存储空间不足'), aborted: zh('写入被中止'), failed: zh('写入本地存储出错'), corrupt: zh('存档内容已损坏'), version: zh('存档来自更新版本的游戏') };
// Storage problems, damaged content and a too-new version read differently, so the player knows whether to retry, give up on
// that save, or update the game.
export const saveErrorText = (e: unknown) => {
 if (e instanceof SaveContentError) e = fromContent(e);
 if (!(e instanceof SaveError)) return REASON.failed;
 if (e.kind === 'corrupt') return `${REASON.corrupt}${paren(e.detail)}`;
 if (e.kind === 'version') return zh`${REASON.version}（${e.detail}），请更新游戏后再读取`;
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
  return this.enqueue(async () => { if (!isCurrent()) return false; await this.run('readwrite', s => s.put(toStored(data), slot)); return true; });
 }
 // A slot's save, migrated and checked; undefined when empty. Rejects with kind corrupt / version for a bad save.
 get(slot: string): Promise<SaveGame | undefined> {
  return this.enqueue(() => this.readSlot(slot));
 }
 private async readSlot(slot: IDBValidKey): Promise<SaveGame | undefined> {
  const raw = await this.run<unknown>('readonly', s => s.get(slot));
  if (raw === undefined) return undefined;
  try { return readSave(raw); } catch (e) { throw asSaveError(e, 'corrupt'); }
 }
 // One save per city, keyed by its id, plus a small index (name, date, population) so the city list never reads whole saves.
 // The save and its index entry are written in one transaction: both land or neither does.
 putCity(id: string, data: SaveGame, isCurrent: () => boolean = () => true, monthEnd = false): Promise<boolean> {
  const meta: CityMeta = { id, name: data.sim.cityName, day: data.sim.day, pop: data.sim.pop, savedAt: data.savedAt, ...(data.sim.free ? { free: true } : {}), ...(data.sim.challenge ? { challenge: data.sim.challenge, chMonths: data.sim.chMonths, ...(data.sim.chDone ? { chDone: true } : {}) } : {}) };
  return this.enqueue(async () => {
   if (!isCurrent()) return false;
   const stored = toStored(data);
   await this.run('readwrite', s => { this.editIndex(s, l => [meta, ...l.filter(m => m.id !== id)]); return s.put(stored, CITY_PREFIX + id); });
   // Rotate separately so a failed backup (e.g. quota) cannot roll back the primary save or discard older backups.
   if (monthEnd) await this.run('readwrite', s => {
    const city = s.getKey(CITY_PREFIX + id);
    city.onsuccess = () => {
     if (city.result === undefined) return;
     s.put(stored, backupPrefix(id) + String(meta.day).padStart(10, '0'));
     const keys = s.getAllKeys(backupKeys(id));
     keys.onsuccess = () => { for (const key of keys.result.slice(0, -BACKUP_SLOTS)) s.delete(key); };
    };
    return s.count();
   }).catch(() => {});
   return true;
  });
 }
 getCity(id: string): Promise<CitySave | undefined> {
  return this.enqueue(async () => {
   let failure: SaveError | undefined;
   try {
    const primary = await this.readSlot(CITY_PREFIX + id);
    if (primary) return primary;
   } catch (e) {
    failure = asSaveError(e, 'failed');
    if (failure.kind === 'version') throw failure;
   }
   const keys = await this.run('readonly', s => s.getAllKeys(backupKeys(id))).catch(e => { throw failure ?? e; });
   for (const key of keys.reverse()) {
    try {
     const backup = await this.readSlot(key);
     if (backup) return { ...backup, fromBackup: true };
    } catch (e) { failure ??= asSaveError(e, 'failed'); }
   }
   if (failure) throw failure;
   return undefined;
  });
 }
 deleteCity(id: string): Promise<void> {
  return this.enqueue(() => this.run('readwrite', s => { this.editIndex(s, l => l.filter(m => m.id !== id)); s.delete(ALBUM_PREFIX + id); s.delete(TIMELAPSE_PREFIX + id); s.delete(backupKeys(id)); return s.delete(CITY_PREFIX + id); }).then(() => {}));
 }
 // A city's album in level order; [] when it has none. Damaged entries are skipped, never fatal.
 getAlbum(id: string): Promise<AlbumPhoto[]> {
  return this.enqueue(async () => checkAlbum(await this.run<unknown>('readonly', s => s.get(ALBUM_PREFIX + id))));
 }
 // Add one picture (read, add, write in one transaction); a level already in the album is kept as it was.
 addAlbumPhoto(id: string, p: AlbumPhoto): Promise<void> {
  return this.enqueue(() => this.run('readwrite', s => { const r = s.get(ALBUM_PREFIX + id); r.onsuccess = () => { s.put(addPhoto(checkAlbum(r.result), p), ALBUM_PREFIX + id); }; return s.count(); }).then(() => {}));
 }
 // Replace a city's whole album (an imported file that carried one).
 putAlbum(id: string, list: AlbumPhoto[]): Promise<void> {
  const ok = checkAlbum(list);
  return this.enqueue(() => this.run('readwrite', s => (ok.length ? s.put(ok, ALBUM_PREFIX + id) : s.delete(ALBUM_PREFIX + id)) as IDBRequest).then(() => {}));
 }
 getTimelapse(id: string): Promise<TimelapseFrame[]> {
  return this.enqueue(async () => checkTimelapse(await this.run<unknown>('readonly', s => s.get(TIMELAPSE_PREFIX + id))));
 }
 addTimelapseFrame(id: string, frame: TimelapseFrame): Promise<void> {
  return this.enqueue(() => this.run('readwrite', s => {
   const city = s.getKey(CITY_PREFIX + id), key = TIMELAPSE_PREFIX + id;
   city.onsuccess = () => {
    if (!city.result) return;
    const r = s.get(key);
    r.onsuccess = () => { s.put(checkTimelapse([...checkTimelapse(r.result), frame]), key); };
   };
   return s.count();
  }).then(() => {}));
 }
 // The city list, most recently saved first; undefined if no index was ever written (a save from before per-city saves).
 listCities(): Promise<CityMeta[] | undefined> {
  return this.enqueue(async () => {
   const raw = await this.run<unknown>('readonly', s => s.get(INDEX_KEY));
   return Array.isArray(raw) ? (raw as CityMeta[]).slice().sort((a, b) => b.savedAt - a.savedAt) : undefined;
  });
 }
 // Write an index without touching any save (marks the old-slot migration as done).
 initIndex(): Promise<void> { return this.enqueue(() => this.run('readwrite', s => { this.editIndex(s, l => l); return s.count(); }).then(() => {})); }
 private editIndex(s: IDBObjectStore, change: (l: CityMeta[]) => CityMeta[]) {
  const r = s.get(INDEX_KEY);
  r.onsuccess = () => { s.put(change(Array.isArray(r.result) ? r.result : []), INDEX_KEY); };
 }
 private enqueue<T>(f: () => Promise<T>): Promise<T> { const job = this.queue.then(f); this.queue = job.catch(() => {}); return job; }
}
export const store = new SaveStore();
