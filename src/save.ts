// IndexedDB save slots. Typed arrays go through structured clone as-is, no base64 step.
import type { CityData } from './core';
import type { SimState } from './sim';
export type SaveGame = { city: CityData; sim: SimState; savedAt: number };
// auto: written at every month end. safety: written only right before the city is replaced (新城市 / 示例街区 / 读档).
export const AUTO_SLOT = 'auto', SAFETY_SLOT = 'safety';
const DB = 'dreamcity', STORE = 'saves';
function open(): Promise<IDBDatabase> {
 return new Promise((resolve, reject) => {
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
 });
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
 const db = await open();
 try {
  return await new Promise<T>((resolve, reject) => { const r = run(db.transaction(STORE, mode).objectStore(STORE)); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
 } finally { db.close(); }
}
export const saveGame = (slot: string, data: SaveGame) => tx('readwrite', s => s.put(data, slot));
export const loadGame = (slot: string) => tx<SaveGame | undefined>('readonly', s => s.get(slot));
