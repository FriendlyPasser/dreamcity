// Save orchestration for 存档 (manual), the month-end auto-save and the 应急档 written before the city is replaced.
// The state saved comes from the worker (a dump), not from the main thread's mirror: the worker handles messages in order, so a
// dump requested after some edits holds every one of them applied or refused — confirmed progress, never a prediction — and
// its money, buildings, zones and date are one consistent moment of the simulation.
import { AUTO_SLOT, MANUAL_SLOT, SAFETY_SLOT, saveErrorText, type SaveGame, type SaveStore } from './save';
import { readSave, toStored } from './savefile';
export type SaveKind = 'manual' | 'auto' | 'safety';
export const SLOT_OF: Record<SaveKind, string> = { manual: MANUAL_SLOT, auto: AUTO_SLOT, safety: SAFETY_SLOT };
export const KIND_LABEL: Record<SaveKind, string> = { manual: '手动存档', auto: '自动存档', safety: '应急档' };
// gen: the load seq of the city the dump belongs to (see EditLedger.loadSeq).
export type Dump = { gen: number; game: SaveGame };
export type SaveReport =
 | { ok: true; kind: SaveKind; at: number; day: number; recovered: boolean }
 | { ok: false; kind: SaveKind; reason: string; notify: boolean; skipped?: false }
 | { ok: false; kind: SaveKind; skipped: true };
export class SaveManager {
 last: { kind: SaveKind; at: number; day: number } | null = null;
 private autoFailing = false; private autoDue = false; private autoRunning: Promise<void> | null = null;
 constructor(private store: Pick<SaveStore, 'put'>, private dump: () => Promise<Dump>, private gen: () => number, private onAuto: (r: SaveReport) => void = () => {}) {}
 async save(kind: SaveKind): Promise<SaveReport> {
  let d: Dump;
  try { d = await this.dump(); }
  catch { return this.failed(kind, '没能从模拟线程取得城市状态'); }
  // Check what is about to be written with the same rules as a load: a state that could not be loaded back must never
  // overwrite the last good save in its slot.
  try { d = { ...d, game: readSave(toStored(d.game)) }; }
  catch (e) { return this.failed(kind, saveErrorText(e)); }
  // An auto-save whose city was replaced before its turn to write is dropped; a manual or safety save writes what was asked.
  const live = () => kind !== 'auto' || d.gen === this.gen();
  try { if (!(await this.store.put(SLOT_OF[kind], d.game, live))) return { ok: false, kind, skipped: true }; }
  catch (e) { return this.failed(kind, saveErrorText(e)); }
  const recovered = kind === 'auto' && this.autoFailing;
  if (kind === 'auto') this.autoFailing = false;
  this.last = { kind, at: d.game.savedAt, day: d.game.sim.day };
  return { ok: true, kind, at: d.game.savedAt, day: d.game.sim.day, recovered };
 }
 // Auto-save failures are announced once until an auto-save succeeds again; manual and safety failures always are.
 private failed(kind: SaveKind, reason: string): SaveReport {
  const notify = kind !== 'auto' || !this.autoFailing;
  if (kind === 'auto') this.autoFailing = true;
  return { ok: false, kind, reason, notify };
 }
 // A month ended (seen in any snapshot of the current city, stale or not). One auto-save runs at a time; month ends arriving
 // meanwhile make it run once more afterwards, from the then-latest state, so steady editing can never skip a due save.
 monthEnd() {
  this.autoDue = true;
  this.autoRunning ??= (async () => {
   try { while (this.autoDue) { this.autoDue = false; this.onAuto(await this.save('auto')); } }
   finally { this.autoRunning = null; }
  })();
  return this.autoRunning;
 }
}
// The status line for a save, or null when it should stay quiet (auto-save success, skipped writes, safety — its dialog speaks).
export function saveText(r: SaveReport, date: (day: number) => string): string | null {
 if (r.ok) return r.kind === 'manual' ? `已存档：${date(r.day)}（${clock(r.at)}）。` : r.recovered ? `自动存档恢复正常：${date(r.day)}。` : null;
 if (r.skipped) return null;
 if (r.kind === 'manual') return `存档失败：${r.reason}。当前城市没有受影响，可以稍后再试。`;
 if (r.kind === 'auto') return r.notify ? `自动存档失败：${r.reason}。下个月末会再试，恢复前不再重复提醒。` : null;
 return null;
}
const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (at: number) => { const t = new Date(at); return `${t.getMonth()+1} 月 ${t.getDate()} 日 ${pad(t.getHours())}:${pad(t.getMinutes())}`; };
// One line per slot for the settings drawer, read back from storage.
export function slotLine(kind: SaveKind, g: SaveGame | undefined, date: (day: number) => string) {
 return g ? `${KIND_LABEL[kind]}：${date(g.sim.day)} · 存于 ${clock(g.savedAt)}` : `${KIND_LABEL[kind]}：暂无`;
}
export type Ask = (title: string, body: string, choices: [string, string, boolean?][]) => Promise<string>;
// Back the current city up to the 应急档, then ask whether to replace it. Only a committed write counts as a backup: if it fails
// the current city stays, and the player can retry, cancel (the default), or — asked a second time, spelled out — replace it
// without a backup. Resolves true when the city may be replaced.
export async function backupThenConfirm(saves: Pick<SaveManager, 'save'>, ask: Ask, title: string, body: string): Promise<boolean> {
 for (;;) {
  const r = await saves.save('safety');
  if (r.ok) return await ask(title, `${body}（已自动存一份到应急档。）`, [['ok', '确定', true], ['cancel', '取消']]) === 'ok';
  const why = r.skipped ? '' : `：${r.reason}`;
  const c = await ask('应急备份失败', `没能把当前城市存进应急档${why}。当前城市还在，没有被替换。`, [['retry', '重试备份', true], ['skip', '不备份，继续…'], ['cancel', '取消，保留当前城市']]);
  if (c === 'retry') continue;
  if (c !== 'skip') return false;
  return await ask(title, `${body}当前城市没有任何备份，替换后无法找回。确定不备份就替换吗？`, [['cancel', '取消', true], ['ok', '不备份，直接替换']]) === 'ok';
 }
}
// The settings drawer's slot list: what each slot holds, whether it can be loaded, and which loadable save is the newest
// (by real save time), so a newer auto-save next to an older manual save is visible and either can be picked.
export type SlotRead = SaveGame | undefined | { error: unknown };
export type SlotRow = { kind: SaveKind; text: string; loadable: boolean; newest: boolean; game?: SaveGame };
export function slotRows(reads: [SaveKind, SlotRead][], date: (day: number) => string): SlotRow[] {
 const rows: SlotRow[] = reads.map(([kind, r]) => {
  if (r && 'error' in r) return { kind, text: `${KIND_LABEL[kind]}：无法读取 · ${saveErrorText(r.error)}`, loadable: false, newest: false };
  return { kind, text: slotLine(kind, r, date), loadable: !!r, newest: false, game: r };
 });
 let best: SlotRow | null = null;
 for (const row of rows) if (row.game && (!best || row.game.savedAt > best.game!.savedAt)) best = row;
 if (best && rows.filter(r => r.loadable).length > 1) best.newest = true;
 return rows;
}
