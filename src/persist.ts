// Ask the browser to keep this site's storage (#76): without it IndexedDB is "best effort" and can be cleared when the disk is
// tight, taking every city with it. Asked once per page load, after the first save that actually committed, so there is
// something worth keeping. A refusal is never announced; 我的城市 just carries one line suggesting an exported backup.
// Where navigator.storage.persist is missing (older browsers, some desktop webviews) nothing is asked and nothing is shown.
import { zh } from './i18n';
export type PersistState = 'granted' | 'denied' | 'unsupported';
export const PERSIST_NOTE = zh('浏览器可能清除存档，建议导出备份');
type StorageLike = { persist?: () => Promise<boolean>; persisted?: () => Promise<boolean> };
export async function askPersist(storage: StorageLike | undefined = globalThis.navigator?.storage): Promise<PersistState> {
 if (!storage || typeof storage.persist !== 'function') return 'unsupported';
 try {
  // Already granted: no need to ask again (Firefox would show its prompt).
  if (typeof storage.persisted === 'function' && await storage.persisted()) return 'granted';
  return (await storage.persist()) ? 'granted' : 'denied';
 } catch { return 'denied'; }
}
// The first call asks; later calls return the same answer without asking again.
export function persistOnce(ask: () => Promise<PersistState> = askPersist) {
 let p: Promise<PersistState> | null = null;
 return () => (p ??= ask());
}
