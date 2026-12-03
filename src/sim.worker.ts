/// <reference lib="webworker" />
// Simulation worker: owns the authoritative city and steps it on a fixed tick, off the render thread.
import { SimHost, type Snapshot, type ToHost } from './simhost';
const scope = self as unknown as DedicatedWorkerGlobalScope;
const host = new SimHost((s: Snapshot, transfer) => scope.postMessage(s, transfer), undefined, (a, transfer) => scope.postMessage(a, transfer ?? []));
host.maxUnseen = 8;
scope.onmessage = (e: MessageEvent<ToHost>) => host.handle(e.data);
const TICK_MS = 10;
let last = performance.now();
setInterval(() => { const now = performance.now(); host.tick(now-last); last = now; }, TICK_MS);
