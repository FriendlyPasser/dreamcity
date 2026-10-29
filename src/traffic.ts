// Commute traffic on the road network. Pure and deterministic; the renderer samples vehicles from the result.
import { City, ZONE_OF, housesPeople, offersJobs, type Building } from './core';
export const LANE_CAPACITY = 80; // commuters per road tile before it starts to slow down
export const MINUTES_PER_TILE = .5, BASE_COMMUTE = 5, MAX_SLOWDOWN = 5;
export type Trip = { from: number; to: number; n: number };
export type Traffic = {
 flow: Float32Array;   // commuters crossing each road tile
 cost: Float32Array;   // congested travel cost per road tile (1 = free flow)
 commute: Map<number, number>; // residential (or mixed-use) building id -> minutes, Infinity when no job is reachable
 trips: Trip[];        // aggregated home→work road tiles, for sampling vehicles
 avgCommute: number; commuters: number; stranded: number;
};
// BPR volume-delay: free flow until near capacity, then steeply slower, capped at stop-and-go.
export const congestedCost = (flow: number) => Math.min(MAX_SLOWDOWN, 1+.15*(flow/LANE_CAPACITY)**4);
const neighbours = (i: number, n: number) => { const x = i%n, y = (i/n)|0; return [x>0?i-1:-1, x<n-1?i+1:-1, y>0?i-n:-1, y<n-1?i+n:-1]; };
// Minimal binary heap keyed by cost.
class Heap {
 private k: number[] = []; private v: number[] = [];
 get size() { return this.k.length; }
 push(key: number, val: number) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
  while (i > 0) { const p = (i-1)>>1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
 pop(): [number, number] { const k = this.k, v = this.v, top: [number, number] = [k[0], v[0]], lk = k.pop()!, lv = v.pop()!;
  if (k.length) { let i = 0; for (;;) { let c = 2*i+1; if (c >= k.length) break; if (c+1 < k.length && k[c+1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = lk; v[i] = lv; }
  return top; }
}
// Nearest road tile for every tile within reach (grid BFS), -1 otherwise.
export function roadAccess(city: City, reach: number) {
 const n = city.size, access = new Int32Array(n*n).fill(-1), dist = new Uint8Array(n*n).fill(255), q: number[] = [];
 for (let i = 0; i < n*n; i++) if (city.roads[i]) { access[i] = i; dist[i] = 0; q.push(i); }
 for (let h = 0; h < q.length; h++) { const i = q[h], d = dist[i]+1; if (d > reach) continue;
  for (const j of neighbours(i, n)) if (j>=0 && dist[j]===255) { dist[j] = d; access[j] = access[i]; q.push(j); } }
 return access;
}
// Best access road for a building: the nearest road tile reachable from any of its footprint tiles.
export function buildingAccess(city: City, b: Building, access: Int32Array) {
 for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) { const a = access[y*city.size+x]; if (a >= 0) return a; }
 return -1;
}
// A* between two road tiles over per-tile costs; returns the tile path or null when disconnected.
export function findPath(city: City, cost: Float32Array, from: number, to: number) {
 const n = city.size; if (!city.roads[from] || !city.roads[to]) return null;
 const g = new Float64Array(n*n).fill(Infinity), prev = new Int32Array(n*n).fill(-1), done = new Uint8Array(n*n), heap = new Heap();
 const tx = to%n, ty = (to/n)|0, h = (i: number) => Math.abs(i%n-tx)+Math.abs(((i/n)|0)-ty);
 g[from] = 0; heap.push(h(from), from);
 while (heap.size) {
  const [, i] = heap.pop(); if (done[i]) continue; done[i] = 1;
  if (i===to) { const path = [i]; for (let p = prev[i]; p >= 0; p = prev[p]) path.push(p); return path.reverse(); }
  for (const j of neighbours(i, n)) { if (j<0 || !city.roads[j] || done[j]) continue;
   const c = g[i]+(cost[j] || 1); if (c < g[j]) { g[j] = c; prev[j] = i; heap.push(c+h(j), j); } }
 }
 return null;
}
// Multi-source Dijkstra from every workplace: each road tile learns its cheapest way to the nearest job.
export function towardJobs(city: City, cost: Float32Array, sources: number[]) {
 const n = city.size, dist = new Float64Array(n*n).fill(Infinity), next = new Int32Array(n*n).fill(-1), heap = new Heap();
 for (const s of sources) if (dist[s] > 0) { dist[s] = 0; heap.push(0, s); }
 while (heap.size) {
  const [d, i] = heap.pop(); if (d > dist[i]) continue;
  for (const j of neighbours(i, n)) { if (j<0 || !city.roads[j]) continue;
   const c = d+cost[i]; if (c < dist[j]) { dist[j] = c; next[j] = i; heap.push(c, j); } }
 }
 return { dist, next };
}
// Residents per building and workplace access are passed in so the sim's occupancy drives the volumes.
export function computeTraffic(city: City, access: Int32Array, residents: (b: Building) => number, rounds = 3): Traffic {
 const n = city.size, N = n*n, homes: { id: number; a: number; workers: number }[] = [], jobs: number[] = [];
 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind]; if (!z) continue;
  const a = buildingAccess(city, b, access); if (a < 0) continue;
  if (housesPeople(z)) { const w = Math.round(residents(b)*.55); if (w > 0) homes.push({ id: b.id, a, workers: w }); }
  if (offersJobs(z)) jobs.push(a);
 }
 const cost = new Float32Array(N), flow = new Float32Array(N);
 for (let i = 0; i < N; i++) if (city.roads[i]) cost[i] = 1;
 let route = towardJobs(city, cost, jobs);
 // Method of successive averages: reassign on congested costs and blend, so traffic spreads over parallel routes.
 for (let r = 1; r <= rounds; r++) {
  const round = new Float32Array(N);
  for (const h of homes) { if (!isFinite(route.dist[h.a])) continue; for (let t = h.a; t >= 0; t = route.next[t]) round[t] += h.workers; }
  for (let i = 0; i < N; i++) { flow[i] += (round[i]-flow[i])/r; if (city.roads[i]) cost[i] = congestedCost(flow[i]); }
  if (r < rounds) route = towardJobs(city, cost, jobs);
 }
 route = towardJobs(city, cost, jobs);
 const commute = new Map<number, number>(), trips = new Map<string, Trip>();
 let total = 0, people = 0, stranded = 0;
 for (const h of homes) {
  const d = route.dist[h.a];
  if (!isFinite(d)) { commute.set(h.id, Infinity); stranded += h.workers; continue; }
  const minutes = BASE_COMMUTE+d*MINUTES_PER_TILE; commute.set(h.id, minutes); total += minutes*h.workers; people += h.workers;
  let end = h.a; while (route.next[end] >= 0) end = route.next[end];
  const key = `${h.a}>${end}`, t = trips.get(key); if (t) t.n += h.workers; else trips.set(key, { from: h.a, to: end, n: h.workers });
 }
 return { flow, cost, commute, trips: [...trips.values()], avgCommute: people ? total/people : 0, commuters: people, stranded };
}
