// Edit confirmation between the main thread and the simulation worker.
// The main thread applies every edit to its mirror at once (prediction, for instant feedback) and sends it on. The worker applies
// the same command to the authoritative city and answers each one with an EditAck: whether it went through, why not, and — for
// undoable edits — the undo record computed on the authoritative city (so ids of buildings the worker grew meanwhile are right).
// The final status line and the undo history follow these acks, never the prediction.
import { zh } from './i18n';
import { UNDO_DEPTH, UNDOABLE, type Edit, type EditResult, type UndoRecord } from './edits';
export type EditAck = { type: 'ack'; seq: number; t: Edit['t']; result: EditResult; undo?: UndoRecord };
// order: the seq of the edit that made the record, so a record put back after a refused undo lands in its old place.
// refused: the reason the worker gave the last time this record was undone.
export type UndoEntry = { rec: UndoRecord; order: number; refused?: string };
type Pending = { edit: Edit; predicted: EditResult; undoing?: UndoEntry };
export type AckOutcome =
 | { kind: 'stale' }
 | { kind: 'confirmed'; edit: Edit; result: EditResult; predicted: EditResult; undoing?: UndoEntry }
 | { kind: 'rejected'; edit: Edit; result: EditResult; predicted: EditResult; undoing?: UndoEntry };
// What to do with a state snapshot: 'old-city' — from before the latest load, drop it entirely (events too);
// 'stale' — edits we sent are not in it yet, use only its events; 'current' — adopt it.
export type SnapshotUse = 'old-city' | 'stale' | 'current';
export class EditLedger {
 sentSeq = 0; loadSeq = 0;
 private pending = new Map<number, Pending>();
 private stack: UndoEntry[] = [];
 private redoStack: UndoEntry[] = [];
 private redoClearedAt = 0;
 private wantedRedos = 0;
 private wanted = 0;
 // A new city: everything still in flight belongs to the old one.
 load() { this.loadSeq = ++this.sentSeq; this.pending.clear(); this.stack.length = 0; this.wanted = 0; this.clearRedo(); return this.loadSeq; }
 send(edit: Edit, predicted: EditResult, undoing?: UndoEntry) {
  const seq = ++this.sentSeq;
  if (UNDOABLE.has(edit.t)) this.clearRedo();
  this.pending.set(seq, { edit, predicted, undoing }); return seq;
 }
 snapshot(seq: number): SnapshotUse { return seq < this.loadSeq ? 'old-city' : seq < this.sentSeq ? 'stale' : 'current'; }
 get depth() { return this.stack.length; }
 get inFlight() { return this.pending.size; }
 get top(): UndoEntry | undefined { return this.stack[this.stack.length-1]; }
 // Undoable edits sent but not yet acked: their records are still on the way.
 get recording() { let n = 0; for (const p of this.pending.values()) if (UNDOABLE.has(p.edit.t) || p.edit.t === 'redo') n++; return n; }
 // Ctrl+Z while an undoable edit's record is still on its way waits for it, so the newest edit is undone rather than the one
 // before it. An undo still awaiting its verdict does not hold the next press: if it is refused, its record goes back to its
 // old slot (ack) and the following press drops it, so two quick presses still undo two steps. requestUndo says whether to undo now; releaseUndos, after each ack, how many waited presses to run.
 requestUndo() { if (this.recording || this.wanted) { this.wanted++; return false; } return true; }
 releaseUndos() { if (this.recording || !this.wanted) return 0; const n = this.wanted; this.wanted = 0; return n; }
 records() { return this.stack.map(e => ({ ...e })); }
 // Ctrl+Z: take the newest record. A record whose undo the worker already refused is not retried: this press drops it (the
 // player was told so when it was refused) and undoes the one below it instead.
 takeUndo(): { entry: UndoEntry | null; dropped: UndoEntry | null } {
  const dropped = this.top?.refused ? this.stack.pop()! : null;
  return { entry: this.stack.pop() ?? null, dropped };
 }
 requestRedo() { if (this.historyPending || this.wanted || this.wantedRedos) { this.wantedRedos++; return false; } return true; }
 releaseRedos() { if (this.historyPending || this.wanted || !this.wantedRedos) return 0; const n = this.wantedRedos; this.wantedRedos = 0; return n; }
 takeRedo() { return this.redoStack.pop() ?? null; }
 private get historyPending() {
  for (const { edit } of this.pending.values()) if (edit.t === 'undo' || edit.t === 'redo') return true;
  return false;
 }
 private clearRedo() {
  this.redoStack.length = 0; this.wantedRedos = 0; this.redoClearedAt = this.sentSeq;
 }
 ack(a: EditAck): AckOutcome {
  if (a.seq <= this.loadSeq) return { kind: 'stale' };
  const p = this.pending.get(a.seq);
  if (!p) return { kind: 'stale' };
  this.pending.delete(a.seq);
  const r = a.result, base = { edit: p.edit, result: r, predicted: p.predicted, undoing: p.undoing };
  if (p.undoing && p.edit.t === 'undo') {
   if (r.ok) {
    if (a.seq > this.redoClearedAt) {
     this.redoStack.push(p.undoing);
     if (this.redoStack.length > UNDO_DEPTH) this.redoStack.shift();
    }
    return { kind: 'confirmed', ...base };
   }
   // Refused: the record goes back exactly where it was, above older and below newer records, and remembers why.
   p.undoing.refused = r.msg ?? zh('后台拒绝了这次撤销。');
   this.insert(p.undoing);
   return { kind: 'rejected', ...base };
  }
  if (r.ok && a.undo) { this.insert({ rec: a.undo, order: a.seq }); while (this.stack.length > UNDO_DEPTH) this.stack.shift(); }
  return { kind: r.ok ? 'confirmed' : 'rejected', ...base };
 }
 private insert(e: UndoEntry) {
  let i = this.stack.length;
  while (i > 0 && this.stack[i-1].order > e.order) i--;
  this.stack.splice(i, 0, e);
 }
}
