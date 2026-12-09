import type { City } from './core';
import { roadSpec } from './roads';
import { carCapacity, congestedCost, neighbours } from './traffic';
import { type TransitPlan } from './transit';

export const ROAD_NOISE_BASE = .4;
const NOISE_LOAD_CAP = 1.25;
const EXHAUST_PER_CAR = .00065;
const STOP_GO_CAP = 3;
const TRUCK_EXHAUST = 1.5;
export const ROAD_EXHAUST = 1, ROAD_TRAFFIC_NOISE = 2;

type TransitRoadFlow = { lanes: Set<number>; trams: Map<number, number>; busLanes: Map<number, number> };
const transitRoadFlows = new WeakMap<TransitPlan, TransitRoadFlow>();
function transitRoadFlow(plan: TransitPlan) {
 const prior = transitRoadFlows.get(plan);
 if (prior) return prior;
 const lanes = new Set(plan.lanes), trams = new Map<number, number>(), busLanes = new Map<number, number>();
 for (const l of plan.lines) if (l.ok && (l.kind === 'tram' || l.kind === 'bus')) {
  const target = l.kind === 'tram' ? trams : busLanes, pce = l.runs*l.mode.pcu;
  for (const i of l.path) if (l.kind === 'tram' || lanes.has(i)) target.set(i, (target.get(i) ?? 0)+pce);
 }
 const result = { lanes, trams, busLanes };
 transitRoadFlows.set(plan, result);
 return result;
}

export function stampRoadTraffic(city: City, flow: Float32Array, trucks: Float32Array, plan: TransitPlan,
 pollution: Float32Array, noise: Float32Array, sources: Uint8Array) {
 const { lanes, trams, busLanes } = transitRoadFlow(plan), n = city.size, roads = city.roads;
 const exhaustAt = (i: number, amount: number) => { pollution[i] += amount; sources[i] |= ROAD_EXHAUST; };
 for (let i = 0; i < roads.length; i++) {
  const level = roads[i];
  if (!level || level === 4) continue;
  const bus = busLanes.get(i) ?? 0, volume = flow[i]+bus;
  if (volume <= 0) continue;
  const r = roadSpec(level), lane = lanes.has(i);
  const share = (1-ROAD_NOISE_BASE)*Math.min(NOISE_LOAD_CAP, volume/carCapacity(level, lane));
  noise[i] += r.noise*share;
  sources[i] |= ROAD_TRAFFIC_NOISE;
  for (const j of neighbours(i, n)) if (j >= 0 && !roads[j]) {
   noise[j] += r.side*share;
   sources[j] |= ROAD_TRAFFIC_NOISE;
  }
  // Trams occupy the street but have no tailpipe; bus-lane service is not in the priced car-lane flow.
  const motor = Math.max(0, volume-(trams.get(i) ?? 0));
  if (motor <= 1e-6) continue;
  const slowdown = Math.min(STOP_GO_CAP, congestedCost(flow[i], level, lane)/r.time);
  const exhaust = EXHAUST_PER_CAR*(motor+Math.min(motor, trucks[i])*(TRUCK_EXHAUST-1))*slowdown;
  const x = i%n, y = (i/n)|0;
  for (let dy = Math.max(-2, -y); dy <= Math.min(2, n-1-y); dy++) {
   const reach = 2-Math.abs(dy);
   for (let dx = Math.max(-reach, -x); dx <= Math.min(reach, n-1-x); dx++) {
    const distance = Math.abs(dx)+Math.abs(dy);
    exhaustAt(i+dy*n+dx, exhaust*(distance === 0 ? 1 : distance === 1 ? .55 : .18));
   }
  }
 }
}
