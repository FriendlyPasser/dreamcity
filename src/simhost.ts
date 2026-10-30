// The authoritative simulation, driven by a fixed tick. Runs inside the Web Worker (sim.worker.ts) but has no worker globals,
// so tests can drive it directly. The main thread keeps a mirror and replays its own edits on it until the host acknowledges them.
import { City, type Building, type CityData } from './core';
import { analyze, step, upgradeState, DAY_MS, type Analysis, type SimState } from './sim';
import { applyEdit, affectsAnalysis, beginUndo, finishUndo, type Edit } from './edits';
import type { EditAck } from './confirm';
import type { Milestone } from './progress';
import { goalNote, type GoalNote } from './goals';
export type ToHost =
 | { type: 'edit'; seq: number; edit: Edit }
 | { type: 'load'; seq: number; city: CityData; sim: SimState }
 | { type: 'speed'; speed: number }
 // Ask for the authoritative city and state, e.g. to save it: answered with a DumpReply after every message sent before it.
 | { type: 'dump'; id: number };
export type DumpReply = { type: 'dump'; id: number; seq: number; city: CityData; sim: SimState };
// Everything here is posted from the worker, so it must survive structuredClone: no functions, no class instances (#43 review).
export type StepEvents = { days: number; grown: number; upgraded: number; removed: number; milestones: Milestone[]; goals: GoalNote[]; softEvent: string | null; monthEnd: boolean };
export type FromHost = Snapshot | EditAck | DumpReply;
// seq: the last edit/load applied. A snapshot with seq below what the main thread has sent is stale; only its events matter.
export type Snapshot = {
 type: 'state'; seq: number; at: number; dayMs: number; stepMs: number;
 size: number; buildings: Building[]; nextId: number; roads: Uint8Array; zones: Uint8Array; sim: SimState;
 // Open map blocks (#58): tiny, so sent whole; terrain never changes after a load and is not sent.
 open: Uint8Array;
 analysis: Analysis | null; events: StepEvents;
};
const noEvents = (): StepEvents => ({ days: 0, grown: 0, upgraded: 0, removed: 0, milestones: [], goals: [], softEvent: null, monthEnd: false });
// Every typed array in an analysis is freshly allocated, so it can be transferred instead of copied.
export function analysisBuffers(a: Analysis): ArrayBuffer[] {
 return [a.supply, a.entry, a.dist, a.pollution, a.noise, a.landValue, a.happiness, a.traffic.flow, a.traffic.cost, ...Object.values(a.coverage)].map(v => v.buffer as ArrayBuffer);
}
export class SimHost {
 city = new City(); sim = upgradeState({});
 seq = 0; speed = 1;
 private acc = 0; private dirty = true; private pending = noEvents(); private stepMs = 0;
 // reply receives the authoritative result of every edit, in order, right after it is applied (see confirm.ts), and dumps.
 constructor(private post: (s: Snapshot, transfer: ArrayBuffer[]) => void, private now: () => number = () => performance.now(), private reply: (m: EditAck | DumpReply) => void = () => {}) {}
 handle(m: ToHost) {
  if (m.type==='speed') { this.speed = m.speed; return; }
  if (m.type==='dump') { this.reply({ type: 'dump', id: m.id, seq: this.seq, city: this.city.serialize(), sim: structuredClone(this.sim) }); return; }
  this.seq = m.seq;
  if (m.type==='load') { this.city = City.from(m.city); this.sim = upgradeState(m.sim); this.acc = 0; this.dirty = true; return; }
  const pre = beginUndo(this.city, this.sim, m.edit), result = applyEdit(this.city, this.sim, m.edit);
  this.reply({ type: 'ack', seq: m.seq, t: m.edit.t, result, undo: result.ok && pre ? finishUndo(this.city, this.sim, pre) : undefined });
  if (affectsAnalysis(m.edit)) this.dirty = true;
  else this.publish(null);
 }
 // Called on a fixed tick with the real milliseconds since the last call. At most one day per tick, so a slow day on a big map
 // stretches the calendar instead of piling up work. When nothing steps, a stale analysis is refreshed instead.
 tick(elapsed: number) {
  const dayMs = DAY_MS[this.speed];
  if (!isFinite(dayMs)) this.acc = 0;
  else this.acc = Math.min(this.acc+elapsed, dayMs*2);
  if (this.acc >= dayMs) { this.acc -= dayMs; this.advance(); return true; }
  if (this.dirty) { this.dirty = false; this.publish(analyze(this.city, this.sim)); return true; }
  return false;
 }
 // One simulated day.
 advance() {
  const t0 = this.now(), r = step(this.city, this.sim), e = this.pending;
  e.days++; e.grown += r.grown.length; e.upgraded += r.upgraded.length; e.removed += r.removed.length; e.milestones.push(...r.milestones); e.goals.push(...r.goals.map(goalNote)); e.softEvent ??= r.softEvent; e.monthEnd ||= r.monthEnd;
  this.stepMs = this.now()-t0; this.dirty = false;
  this.publish(r.analysis);
  return r;
 }
 private publish(analysis: Analysis | null) {
  const c = this.city, snap: Snapshot = {
   type: 'state', seq: this.seq, at: this.now(), dayMs: DAY_MS[this.speed], stepMs: this.stepMs,
   size: c.size, buildings: [...c.buildings.values()].map(b => ({ ...b })), nextId: c.nextId, roads: c.roads.slice(), zones: c.zones.slice(), open: c.open.slice(),
   sim: structuredClone(this.sim), analysis, events: this.pending,
  };
  this.pending = noEvents();
  this.post(snap, [snap.roads.buffer as ArrayBuffer, snap.zones.buffer as ArrayBuffer, ...(analysis ? analysisBuffers(analysis) : [])]);
 }
}
