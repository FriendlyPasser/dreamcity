// The main thread's end of the simulation worker (#59 item 2, moved out of main.ts). It numbers every message with the
// EditLedger (confirm.ts), merges the incremental building snapshots (BuildingMirror), answers dumps, and hands the rest to
// main.ts: acks, and snapshots marked current (apply them) or stale (only their events count). Snapshots and acks from before
// the latest load belong to the previous city and are dropped here. No DOM or Pixi, so tests drive it against a real SimHost.
import type { City, Building } from './core';
import type { LayerMaps, SimState } from './sim';
import type { Edit, EditResult } from './edits';
import { EditLedger, type EditAck, type UndoEntry } from './confirm';
import { BuildingMirror, type DumpReply, type FromHost, type LayerData, type Snapshot, type ToHost } from './simhost';
export type Port = { postMessage(m: ToHost): void; onmessage: ((e: MessageEvent<FromHost>) => void) | null };
export type LinkEvents = {
 ack(a: EditAck): void;
 layer?(data: LayerData): void;
 // buildings: the worker's full list, in its order, when use is 'current'; null for a stale snapshot.
 snapshot(s: Snapshot, use: 'stale' | 'current', buildings: Building[] | null): void;
};
export class SimLink {
 private buildingMonth: SimState['buildingMonth'] = null;
 private layer: keyof LayerMaps | null = null;
 private layerRevision = 0;
 private selectedMap?: LayerData;
 get layerData() { return this.selectedMap; }
 readonly ledger = new EditLedger();
 private mirror = new BuildingMirror(); private dumps = new Map<number, (d: DumpReply) => void>(); private dumpId = 0;
 constructor(private port: Port, private on: LinkEvents, private timers: { set(f: () => void, ms: number): number; clear(id: number): void } =
  { set: (f, ms) => setTimeout(f, ms) as unknown as number, clear: id => clearTimeout(id) }) {
  port.onmessage = e => this.receive(e.data);
 }
 // An edit already applied to the mirror (the prediction, r), sent for the worker to confirm.
 send(e: Edit, r: EditResult, undoing?: UndoEntry) { this.port.postMessage({ type: 'edit', seq: this.ledger.send(e, r, undoing), edit: e }); }
 load(city: City, sim: SimState) { this.selectedMap = undefined; this.port.postMessage({ type: 'load', seq: this.ledger.load(), city: city.serialize(), sim: structuredClone(sim) }); }
 speed(speed: number) { this.port.postMessage({ type: 'speed', speed }); }
 setDayMs(dayMs: readonly number[]) { this.port.postMessage({ type: 'dayMs', dayMs }); }
 selectLayer(layer: keyof LayerMaps | null) {
  if (layer === this.layer) return;
  this.layer = layer;
  this.selectedMap = undefined;
  this.port.postMessage({ type: 'layer', layer, revision: ++this.layerRevision });
 }
 private wants(data: LayerData) { return data.revision === this.layerRevision && data.layer === this.layer; }
 // The worker's authoritative city and state, after every message sent before this one.
 dump(timeoutMs = 8000): Promise<DumpReply> {
  const id = ++this.dumpId;
  return new Promise((resolve, reject) => {
   const timer = this.timers.set(() => { this.dumps.delete(id); reject(new Error('dump timeout')); }, timeoutMs);
   this.dumps.set(id, d => { this.timers.clear(timer); resolve(d); });
   this.port.postMessage({ type: 'dump', id });
  });
 }
 receive(m: FromHost) {
  if (m.type === 'ack') { this.on.ack(m); return; }
  if (m.type === 'dump') { this.dumps.get(m.id)?.(m); this.dumps.delete(m.id); return; }
  if (m.type === 'layer') {
   if (m.seq >= this.ledger.loadSeq && this.wants(m.data)) {
    this.selectedMap = m.data;
    this.on.layer?.(m.data);
   }
   return;
  }
  const use = this.ledger.snapshot(m.seq);
  if (use === 'old-city') { this.port.postMessage({ type: 'seen' }); return; }
  const layer = m.layer && this.wants(m.layer) ? m.layer : undefined;
  if (use === 'stale' || !layer) delete m.layer;
  if (m.buildingMonth !== undefined) this.buildingMonth = m.buildingMonth;
  m.sim.buildingMonth = this.buildingMonth;
  // Every delta of this city is merged, stale ones included: later ones build on it.
  this.mirror.apply(m.buildings);
  try {
   if (layer) {
    this.selectedMap = layer;
    if (use === 'stale') this.on.layer?.(layer);
   }
   this.on.snapshot(m, use, use === 'current' ? this.mirror.list(m.buildings) : null);
  }
  finally { this.port.postMessage({ type: 'seen' }); }
 }
}
