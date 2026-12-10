import type { City } from './core';
import { roadSpec } from './roads';
import { congestedCost } from './traffic';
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

function exhaustAt(pollution: Float32Array, sources: Uint8Array, i: number, amount: number) {
 pollution[i] += amount;
 sources[i] |= ROAD_EXHAUST;
}

function roadsideNoise(roads: Uint8Array, noise: Float32Array, sources: Uint8Array, i: number, amount: number) {
 if (roads[i]) return;
 noise[i] += amount;
 sources[i] |= ROAD_TRAFFIC_NOISE;
}

export function stampRoadTraffic(city: City, flow: Float32Array, trucks: Float32Array, plan: TransitPlan,
 pollution: Float32Array, noise: Float32Array, sources: Uint8Array) {
 const { lanes, trams, busLanes } = transitRoadFlow(plan), n = city.size, roads = city.roads;
 const hasLanes = lanes.size > 0, hasTrams = trams.size > 0, hasBusLanes = busLanes.size > 0;
 for (let i = 0; i < roads.length; i++) {
  const level = roads[i];
  if (!level || level === 4) continue;
  const bus = hasBusLanes ? (busLanes.get(i) ?? 0) : 0, volume = flow[i]+bus;
  if (volume <= 0) continue;
  const r = roadSpec(level), lane = hasLanes && lanes.has(i);
  const share = (1-ROAD_NOISE_BASE)*Math.min(NOISE_LOAD_CAP, volume/(r.capacity*(lane ? .5 : 1)));
  noise[i] += r.noise*share;
  sources[i] |= ROAD_TRAFFIC_NOISE;
  const x = i%n, side = r.side*share, above = i-n, below = i+n;
  if (x > 0) roadsideNoise(roads, noise, sources, i-1, side);
  if (x+1 < n) roadsideNoise(roads, noise, sources, i+1, side);
  if (above >= 0) roadsideNoise(roads, noise, sources, above, side);
  if (below < roads.length) roadsideNoise(roads, noise, sources, below, side);
  // Trams occupy the street but have no tailpipe; bus-lane service is not in the priced car-lane flow.
  const motor = Math.max(0, flow[i]-(hasTrams ? (trams.get(i) ?? 0) : 0));
  if (motor <= 1e-6 && !bus) continue;
  // Dedicated-lane buses contribute exhaust at free flow, independent of congestion in the car lane.
  let exhaust = EXHAUST_PER_CAR*bus;
  if (motor > 1e-6) {
   const slowdown = Math.min(STOP_GO_CAP, congestedCost(flow[i], level, lane)/r.time);
   exhaust += EXHAUST_PER_CAR*(motor+Math.min(motor, trucks[i])*(TRUCK_EXHAUST-1))*slowdown;
  }
  const near = exhaust*.55, far = exhaust*.18;
  exhaustAt(pollution, sources, i, exhaust);
  if (x > 0) exhaustAt(pollution, sources, i-1, near);
  if (x+1 < n) exhaustAt(pollution, sources, i+1, near);
  if (x > 1) exhaustAt(pollution, sources, i-2, far);
  if (x+2 < n) exhaustAt(pollution, sources, i+2, far);
  if (above >= 0) {
   exhaustAt(pollution, sources, above, near);
   if (x > 0) exhaustAt(pollution, sources, above-1, far);
   if (x+1 < n) exhaustAt(pollution, sources, above+1, far);
   if (above >= n) exhaustAt(pollution, sources, above-n, far);
  }
  if (below < roads.length) {
   exhaustAt(pollution, sources, below, near);
   if (x > 0) exhaustAt(pollution, sources, below-1, far);
   if (x+1 < n) exhaustAt(pollution, sources, below+1, far);
   if (below+n < roads.length) exhaustAt(pollution, sources, below+n, far);
  }
 }
}
