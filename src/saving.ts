// Save orchestration. Every city has its own save (save.ts, putCity) and is saved by itself: shortly after each edit, at month
// end, when the page is hidden or closed, after a rename, and right before another city replaces it. There is no manual 存档 button.
// The state saved comes from the worker (a dump), not from the main thread's mirror: the worker handles messages in order, so a
// dump requested after some edits holds every one of them applied or refused — confirmed progress, never a prediction — and
// its money, buildings, zones and date are one consistent moment of the simulation.
import { zh, LOCALE } from './i18n';
import { challengeById } from './challenges';
import { AUTO_SLOT, MANUAL_SLOT, saveErrorText, type CityMeta, type SaveGame, type SaveStore } from './save';
import { readSave, toStored } from './savefile';
// auto: month end, page hidden, rename — quiet on success, a failure is announced once. switch: right before the city is
// replaced; saveBeforeSwitch asks what to do if it fails.
export type SaveKind = 'auto' | 'switch';
// gen: the load seq of the city the dump belongs to (see EditLedger.loadSeq); city: its id, null for a city that is not kept
// (the stress-test city).
export type Dump = { gen: number; city: string | null; game: SaveGame };
export type SaveReport =
 | { ok: true; kind: SaveKind; at: number; day: number; recovered: boolean }
 | { ok: false; kind: SaveKind; reason: string; notify: boolean; skipped?: false }
 | { ok: false; kind: SaveKind; skipped: true };
export class SaveManager {
 last: { kind: SaveKind; at: number; day: number } | null = null;
 private autoFailing = false; private autoDue = false; private autoRunning: Promise<void> | null = null;
 private soonTimer: ReturnType<typeof setTimeout> | null = null;
 private monthEnds = new Set<Promise<SaveReport>>();
 constructor(private store: Pick<SaveStore, 'putCity'>, private dump: () => Promise<Dump>, private gen: () => number, private onAuto: (r: SaveReport) => void = () => {}) {}
 async save(kind: SaveKind, monthEnd?: Dump): Promise<SaveReport> {
  let d: Dump;
  try { d = await this.dump(); }
  catch { return this.failed(kind, zh('没能从模拟线程取得城市状态')); }
  const city = d.city;
  if (!city || (monthEnd && (monthEnd.city !== city || monthEnd.gen !== d.gen))) return { ok: false, kind, skipped: true };
  // Check what is about to be written with the same rules as a load: a state that could not be loaded back must never
  // overwrite the city's last good save.
  try { d = { ...d, game: readSave(toStored(d.game)) }; }
  catch (e) { return this.failed(kind, saveErrorText(e)); }
  // An auto-save whose city was replaced before its turn to write is dropped (its switch save already wrote it).
  const live = () => kind !== 'auto' || d.gen === this.gen();
  try { if (!(await this.store.putCity(city, d.game, live, monthEnd?.game))) return { ok: false, kind, skipped: true }; }
  catch (e) { return this.failed(kind, saveErrorText(e)); }
  const recovered = this.autoFailing;
  this.autoFailing = false;
  this.last = { kind, at: d.game.savedAt, day: d.game.sim.day };
  if (kind === 'switch') while (this.monthEnds.size) await Promise.all(this.monthEnds);
  return { ok: true, kind, at: d.game.savedAt, day: d.game.sim.day, recovered };
 }
 // Auto-save failures are announced once until a save succeeds again; switch failures always reach saveBeforeSwitch's dialog.
 private failed(kind: SaveKind, reason: string): SaveReport {
  const notify = kind !== 'auto' || !this.autoFailing;
  if (kind === 'auto') this.autoFailing = true;
  return { ok: false, kind, reason, notify };
 }
 async saveMonthEnd(d: Dump) {
  const pending = this.save('auto', d);
  this.monthEnds.add(pending);
  try { this.onAuto(await pending); }
  finally { this.monthEnds.delete(pending); }
 }
 // A save is due (page hidden, rename). One auto-save runs at a time; requests arriving meanwhile make it run once
 // more afterwards, from the then-latest state, so steady editing can never skip a due save.
 autoSave() {
  this.autoDue = true;
  this.autoRunning ??= (async () => {
   try { while (this.autoDue) { this.autoDue = false; this.onAuto(await this.save('auto')); } }
   finally { this.autoRunning = null; }
  })();
  return this.autoRunning;
 }
 // An edit was made: auto-save once editing pauses for ms. A refresh or close can't finish a save it starts (the worker's
 // dump and the IndexedDB write are both async and the page is gone first), and a paused city has no month ends, so edits
 // must not wait for either.
 saveSoon(ms = 1000) {
  if (this.soonTimer !== null) clearTimeout(this.soonTimer);
  this.soonTimer = setTimeout(() => { this.soonTimer = null; void this.autoSave(); }, ms);
 }
}
// The status line for a save, or null when it should stay quiet (success, skipped writes, switch — its dialog speaks).
export function saveText(r: SaveReport, date: (day: number) => string): string | null {
 if (r.ok) return r.recovered ? zh`自动保存恢复正常：${date(r.day)}。` : null;
 if (r.skipped || r.kind !== 'auto') return null;
 return r.notify ? zh`自动保存失败：${r.reason}。之后会再试，恢复前不再重复提醒。` : null;
}
const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (at: number) => { const t = new Date(at); return zh`${t.getMonth()+1} 月 ${t.getDate()} 日 ${pad(t.getHours())}:${pad(t.getMinutes())}`; };
// One line per city in the city list.
// A challenge city (#84) names its map, and its months: so far, or (stamped) the months it took.
const challengeTag = (m: CityMeta) => { const ch = m.challenge ? challengeById(m.challenge) : undefined; if (!ch) return '';
 return zh`挑战「${ch.name}」 · ${m.chDone ? zh`已完成 · 用了 ${m.chMonths ?? 0} 个月` : zh`第 ${m.chMonths ?? 0} 个月`} · `; };
export const cityLine = (m: CityMeta, date: (day: number) => string) => zh`${m.free ? zh('自由建造 · ') : ''}${challengeTag(m)}${date(m.day)} · ${m.pop.toLocaleString(LOCALE)} 人 · 存于 ${clock(m.savedAt)}`;
export type Ask = (title: string, body: string, choices: [string, string, boolean?][]) => Promise<string>;
// Save the current city, then let another replace it. Only a committed write counts: if it fails the current city stays, and
// the player can retry (the default), cancel, or — asked a second time, spelled out — switch without saving. Resolves true
// when the city may be replaced.
export async function saveBeforeSwitch(saves: Pick<SaveManager, 'save'>, ask: Ask): Promise<boolean> {
 for (;;) {
  const r = await saves.save('switch');
  if (r.ok || r.skipped) return true;
  const c = await ask(zh('保存失败'), zh`没能保存当前城市：${r.reason}。当前城市还在，没有被替换。`, [['retry', zh('重试'), true], ['skip', zh('不保存，继续…')], ['cancel', zh('取消，留在当前城市')]]);
  if (c === 'retry') continue;
  if (c !== 'skip') return false;
  return await ask(zh('不保存就离开？'), zh('当前城市最近的进度没有保存，离开后无法找回。确定吗？'), [['cancel', zh('取消'), true], ['ok', zh('不保存，继续')]]) === 'ok';
 }
}
// Once, on the first start with per-city saves: the newest of the old 手动存档 / 自动存档 slots becomes the first city in the
// list. Damaged old slots are skipped. The index is written either way, so this never runs again. The old slots stay as they
// were. Resolves with the city list.
export async function migrateLegacy(store: Pick<SaveStore, 'get' | 'putCity' | 'listCities' | 'initIndex'>, newId: () => string): Promise<CityMeta[]> {
 const have = await store.listCities();
 if (have) return have;
 const old = await Promise.all([MANUAL_SLOT, AUTO_SLOT].map(s => store.get(s).catch(() => undefined)));
 const g = old.filter((x): x is SaveGame => !!x).sort((a, b) => b.savedAt - a.savedAt)[0];
 if (g) await store.putCity(newId(), g); else await store.initIndex();
 return (await store.listCities()) ?? [];
}
