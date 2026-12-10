// The authoritative simulation, driven by a fixed tick. Runs inside the Web Worker (sim.worker.ts) but has no worker globals,
// so tests can drive it directly. The main thread keeps a mirror and replays its own edits on it until the host acknowledges them.
import { City, cloneBuilding, type Building, type CityData } from './core';
import { analyze, step, serializeSimulationCity, upgradeState, forThisLanguage, stationArrivalsOf, DAY_MS, type Analysis, type AnalysisView, type LayerMaps, type SimState } from './sim';
import { streetTripsOf } from './traffic';
import { applyEdit, affectsAnalysis, beginUndo, finishUndo, type Edit } from './edits';
import type { EditAck } from './confirm';
import type { Milestone } from './progress';
import { goalNote, type GoalNote } from './goals';
import type { FestivalNote } from './festivals';
import type { Incident } from './incidents';
export type ToHost =
 | { type: 'edit'; seq: number; edit: Edit }
 | { type: 'load'; seq: number; city: CityData; sim: SimState }
 | { type: 'speed'; speed: number }
 | { type: 'dayMs'; dayMs: readonly number[] }
 | { type: 'layer'; layer: keyof LayerMaps | null; revision: number }
 // Ask for the authoritative city and state, e.g. to save it: answered with a DumpReply after every message sent before it.
 | { type: 'dump'; id: number }
 // The main thread has handled one more snapshot (see maxUnseen).
 | { type: 'seen' };
export type DumpReply = { type: 'dump'; id: number; seq: number; city: CityData; sim: SimState };
export type LayerData = { layer: keyof LayerMaps; revision: number; map: Float32Array };
export type LayerReply = { type: 'layer'; seq: number; data: LayerData };
// Everything here is posted from the worker, so it must survive structuredClone: no functions, no class instances (#43 review).
export type StepEvents = { days: number; grown: number; upgraded: number; removed: number; milestones: Milestone[]; goals: GoalNote[]; monthEnd: boolean; festival: FestivalNote | null;
 // A challenge stamped in these days (#84): its id.
 challenge: string | null; burned?: Incident[] };
export type FromHost = Snapshot | EditAck | DumpReply | LayerReply;
// seq: the last edit/load applied. A snapshot with seq below what the main thread has sent is stale; only its events matter.
export type Snapshot = {
 // Exact month-end state, including fields omitted from the render snapshot.
 monthEnd?: { city: CityData; sim: SimState };
 // SimLink restores the cached month; in-progress sums stay worker-side until a dump.
 buildingMonth?: SimState['buildingMonth'];
 type: 'state'; seq: number; at: number; dayMs: number; stepMs: number;
 size: number; buildings: BuildingDelta; nextId: number; roads: Uint8Array; zones: Uint8Array; sim: SimState;
 // Open map blocks (#58): tiny, so sent whole; terrain never changes after a load and is not sent.
 open: Uint8Array;
 analysis: AnalysisView | null; layer?: LayerData; events: StepEvents;
};
// Buildings go out as a change list (#59): the ones added or changed since the last snapshot, plus the id order of all of
// them (an Int32Array, transferred). full: the first snapshot after a load, which carries every building; the receiver
// starts over. Ids no longer in the order were removed. Merge with BuildingMirror.
export type BuildingDelta = { full: boolean; set: Building[]; ids: Int32Array; numeric?: Float64Array };
// Numeric rows: id, two presence bits per optional field, occupancy, age[0..2], education, health, thriving days.
const NUMERIC_STRIDE = 9, NUMERIC_BATCH = 32;
const presence = (b: Building, key: 'occ' | 'age' | 'edu' | 'health' | 'thrivingDays') => Object.hasOwn(b, key) ? b[key] === undefined ? 1 : 2 : 0;
const sameShape = (a: Building, b: Building) => a.id===b.id && a.x===b.x && a.y===b.y && a.w===b.w && a.d===b.d && a.floors===b.floors && a.color===b.color && a.kind===b.kind && a.variant===b.variant && a.wealth===b.wealth && Object.hasOwn(a, 'wealth')===Object.hasOwn(b, 'wealth') && a.trash===b.trash && a.store===b.store && a.recyclable===b.recyclable && a.fill===b.fill && a.wild===b.wild && a.damagedDays===b.damagedDays;
// Every field of Building: when one is added the type check below fails. Add it here and to sameBuilding.
const FIELDS = ['id', 'x', 'y', 'w', 'd', 'floors', 'color', 'kind', 'variant', 'wild', 'occ', 'age', 'wealth', 'edu', 'health', 'trash', 'store', 'recyclable', 'fill', 'thrivingDays', 'damagedDays'] as const satisfies readonly (keyof Building)[];
type Missing = Exclude<keyof Building, typeof FIELDS[number]>;
const allFields: Missing extends never ? true : Missing = true; void allFields;
const sameAge = (a?: Building['age'], b?: Building['age']) =>
 a === b || (!!a && !!b && a[0]===b[0] && a[1]===b[1] && a[2]===b[2]);
// Spelled out: a loop over FIELDS is several times slower on 12 000 buildings (keyed property access).
const sameBuilding = (a: Building, b: Building) =>
 a.x===b.x && a.y===b.y && a.floors===b.floors && a.occ===b.occ && a.kind===b.kind && a.color===b.color && a.variant===b.variant && a.w===b.w && a.d===b.d && a.id===b.id && sameAge(a.age, b.age) && a.wealth===b.wealth && a.edu===b.edu && a.health===b.health && a.trash===b.trash && a.store===b.store && a.recyclable===b.recyclable && a.fill===b.fill && a.wild===b.wild && a.thrivingDays===b.thrivingDays && a.damagedDays===b.damagedDays;
// The receiving side: apply every snapshot's delta in order, stale ones included (later deltas build on them), then read the
// list when the snapshot is used. Building objects are shared with whatever list() returned, so they must not be mutated in
// place (the main thread never does: edits place, remove or restore copies).
export class BuildingMirror {
 private byId = new Map<number, Building>();
 apply(d: BuildingDelta) {
  if (d.full) this.byId.clear();
  for (const b of d.set) this.byId.set(b.id, b);
  const data = d.numeric;
  if (data) {
   if (data.length%NUMERIC_STRIDE) throw new Error('invalid numeric building delta');
   for (let i = 0; i < data.length; i += NUMERIC_STRIDE) {
    const old = this.byId.get(data[i]);
    if (!old) throw new Error('numeric building delta without base');
    const b = { ...old }, flags = data[i+1];
    if ((flags&3) === 0) delete b.occ; else b.occ = (flags&3) === 1 ? undefined : data[i+2];
    if ((flags&12) === 0) delete b.age; else b.age = (flags&12) === 4 ? undefined : [data[i+3], data[i+4], data[i+5]];
    if ((flags&48) === 0) delete b.edu; else b.edu = (flags&48) === 16 ? undefined : data[i+6];
    if ((flags&192) === 0) delete b.health; else b.health = (flags&192) === 64 ? undefined : data[i+7];
    if ((flags&768) === 0) delete b.thrivingDays; else b.thrivingDays = (flags&768) === 256 ? undefined : data[i+8];
    this.byId.set(b.id, b);
   }
  }
 }
 // The host's buildings in the host's order. Drops any removed ones from the mirror only when counts diverge.
 list(d: BuildingDelta): Building[] {
  const out: Building[] = new Array(d.ids.length);
  for (let i = 0; i < d.ids.length; i++) out[i] = this.byId.get(d.ids[i])!;
  if (this.byId.size > d.ids.length) {
   const keep = new Set(d.ids);
   for (const id of this.byId.keys()) if (!keep.has(id)) this.byId.delete(id);
  }
  return out;
 }
}
const noEvents = (): StepEvents => ({ days: 0, grown: 0, upgraded: 0, removed: 0, milestones: [], goals: [], monthEnd: false, festival: null, challenge: null });
// Every typed array in an analysis is freshly allocated, so it can be transferred instead of copied.
export function analysisBuffers(a: AnalysisView): ArrayBuffer[] {
 const buffers = [a.supply, a.entry, a.dist, a.utilityComponent, a.pollution, a.noise, a.trafficEnvironment, a.landValue, a.happiness, a.traffic.flow, a.traffic.cost, ...Object.values(a.coverage), ...Object.values(a.needs)].map(v => v.buffer as ArrayBuffer);
 if (a.traffic.transit.segments.length) {
  const seen = new Set(buffers);
  for (const v of a.traffic.transit.segments) if (!seen.has(v.buffer as ArrayBuffer)) { seen.add(v.buffer as ArrayBuffer); buffers.push(v.buffer as ArrayBuffer); }
 }
 return buffers;
}
export class SimHost {
 private sentMonth: SimState['buildingMonth'] = null;
 private maps: LayerMaps | null = null;
 private layer: keyof LayerMaps | null = null;
 private layerRevision = 0;
 city = new City(); sim = upgradeState({});
 seq = 0; speed = 1;
 private dayMs: readonly number[] = DAY_MS;
 private acc = 0; private dirty = true; private sent = new Map<number, Building>(); private full = true; private pending = noEvents(); private stepMs = 0;
 // Snapshots posted but not yet handled by the main thread. At maxUnseen the calendar waits: a main thread slower than the sim
 // would otherwise queue snapshots (and their buffers) without limit until Chrome's renderer runs out of memory (#228).
 maxUnseen = Infinity; private unseen = 0;
 // reply receives the authoritative result of every edit, in order, right after it is applied (see confirm.ts), and dumps.
 constructor(private post: (s: Snapshot, transfer: ArrayBuffer[]) => void, private now: () => number = () => performance.now(), private reply: (m: EditAck | DumpReply | LayerReply, transfer?: ArrayBuffer[]) => void = () => {}) {}
 handle(m: ToHost) {
  if (m.type==='seen') { this.unseen = Math.max(0, this.unseen-1); return; }
  if (m.type==='speed') { this.speed = m.speed; return; }
  if (m.type==='dayMs') { this.dayMs = m.dayMs; return; }
  if (m.type==='layer') {
   this.layer = m.layer; this.layerRevision = m.revision;
   if (this.layer && this.dirty && this.unseen < this.maxUnseen) this.refresh();
   else if (this.layer && !this.dirty) {
    const data = this.layerData();
    if (data) this.reply({ type: 'layer', seq: this.seq, data }, [data.map.buffer as ArrayBuffer]);
   }
   return;
  }
  if (m.type==='dump') { this.reply({ type: 'dump', id: m.id, seq: this.seq, city: serializeSimulationCity(this.city, this.sim), sim: structuredClone(this.sim) }); return; }
  this.seq = m.seq;
  if (m.type==='load') { this.city = City.from(m.city); this.sim = forThisLanguage(upgradeState(m.sim)); this.acc = 0; this.dirty = true; this.maps = null; this.full = true; return; }
  const pre = beginUndo(this.city, this.sim, m.edit), result = applyEdit(this.city, this.sim, m.edit);
  this.reply({ type: 'ack', seq: m.seq, t: m.edit.t, result, undo: result.ok && pre ? finishUndo(this.city, this.sim, pre) : undefined });
  if (affectsAnalysis(m.edit)) this.dirty = true;
  else this.publish(null);
 }
 // Called on a fixed tick with the real milliseconds since the last call. At most one day per tick, so a slow day on a big map
 // stretches the calendar instead of piling up work. When nothing steps, a stale analysis is refreshed instead.
 tick(elapsed: number) {
  if (this.unseen >= this.maxUnseen) return false;
  const dayMs = this.dayMs[this.speed];
  if (!isFinite(dayMs)) this.acc = 0;
  else this.acc = Math.min(this.acc+elapsed, dayMs*2);
  if (this.acc >= dayMs) { this.acc -= dayMs; this.advance(); return true; }
  if (this.dirty) { this.refresh(); return true; }
  return false;
 }
 private refresh() { this.dirty = false; this.publish(analyze(this.city, this.sim)); }
 private layerData(): LayerData | undefined {
  const layer = this.layer;
  if (layer && this.maps) return { layer, revision: this.layerRevision, map: this.maps[layer].slice() };
 }
 // One simulated day.
 advance() {
  const t0 = this.now(), r = step(this.city, this.sim), e = this.pending;
  if (r.burned.length) (e.burned ??= []).push(...r.burned);
  e.days++; e.grown += r.grown.length; e.upgraded += r.upgraded.length; e.removed += r.removed.length; e.milestones.push(...r.milestones); e.goals.push(...r.goals.map(goalNote)); e.monthEnd ||= r.monthEnd; e.festival ??= r.festival && { ...r.festival }; e.challenge ??= r.challenge ?? null;
  this.stepMs = this.now()-t0; this.dirty = false;
  this.publish(r.analysis);
  return r;
 }
 private publish(analysis: Analysis | null) {
  let view: AnalysisView | null = null;
  if (analysis) {
   const { supplyDaily, supplyAppl, age, wealth, health, response: _response, transit: { cover, ...transit }, garbage: { flow: _garbageFlow, ...garbage }, freight: { flow: _freightFlow, ...freight }, ...daily } = analysis;
   this.maps = { supplyDaily, supplyAppl, age, wealth, health, transit: cover };
   view = { ...daily, transit, garbage, freight, street: streetTripsOf(analysis.traffic), stationArrivals: stationArrivalsOf(analysis) };
  }
  const layer = view ? this.layerData() : undefined;
  const sendMonth = this.full || this.sentMonth !== this.sim.buildingMonth;
  this.sentMonth = this.sim.buildingMonth;
  const { buildingMonth, buildingSums: _sums, ...dailySim } = this.sim;
  const c = this.city, buildings = this.delta(), snap: Snapshot = {
   type: 'state', seq: this.seq, at: this.now(), dayMs: this.dayMs[this.speed], stepMs: this.stepMs,
   size: c.size, buildings, nextId: c.nextId, roads: c.roads.slice(), zones: c.zones.slice(), open: c.open.slice(),
   sim: { ...structuredClone(dailySim), buildingMonth: null, buildingSums: {} }, analysis: view, events: this.pending,
   ...(layer ? { layer } : {}),
   ...(sendMonth ? { buildingMonth: structuredClone(buildingMonth) } : {}),
   ...(this.pending.monthEnd ? { monthEnd: { city: serializeSimulationCity(c, this.sim), sim: structuredClone(this.sim) } } : {}),
  };
  this.pending = noEvents(); this.unseen++;
  this.post(snap, [snap.roads.buffer as ArrayBuffer, snap.zones.buffer as ArrayBuffer, buildings.ids.buffer as ArrayBuffer, ...(view ? analysisBuffers(view) : []), ...(layer ? [layer.map.buffer as ArrayBuffer] : []), ...(buildings.numeric ? [buildings.numeric.buffer as ArrayBuffer] : [])]);
 }
 // What changed since the last snapshot, by comparing every building with the copy sent then (cheap next to cloning them all).
 private delta(): BuildingDelta {
  const full = this.full, set: Building[] = [], changed: Building[] = [], numeric: number[] = [], all = this.city.buildings, ids = new Int32Array(all.size), sent = this.sent;
  if (full) sent.clear();
  let i = 0;
  for (const b of all.values()) {
   ids[i++] = b.id;
   const old = sent.get(b.id);
   if (old && sameBuilding(old, b)) continue;
   changed.push(b);
  }
  for (const b of changed) {
   const old = sent.get(b.id);
   if (changed.length >= NUMERIC_BATCH && old && sameShape(old, b)) {
    numeric.push(b.id, presence(b, 'occ') | presence(b, 'age')<<2 | presence(b, 'edu')<<4 | presence(b, 'health')<<6 | presence(b, 'thrivingDays')<<8,
     b.occ ?? 0, b.age?.[0] ?? 0, b.age?.[1] ?? 0, b.age?.[2] ?? 0, b.edu ?? 0, b.health ?? 0, b.thrivingDays ?? 0);
    old.occ = b.occ; old.edu = b.edu; old.health = b.health; old.thrivingDays = b.thrivingDays;
    if (!sameAge(old.age, b.age)) old.age = b.age ? [...b.age] : undefined;
   } else { set.push(cloneBuilding(b)); sent.set(b.id, cloneBuilding(b)); }
  }
  // More sent than there are now: some were removed. Forget them, so one put back later (an undo) is sent again.
  if (sent.size > all.size) for (const id of sent.keys()) if (!all.has(id)) sent.delete(id);
  this.full = false;
  return numeric.length ? { full, set, ids, numeric: new Float64Array(numeric) } : { full, set, ids };
 }
}
