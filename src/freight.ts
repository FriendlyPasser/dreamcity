// Freight (#103 step 4): how much a city can trade through its ways out, and the trucks that carry it.
//   A way out is a road tile on the map edge (a lane, as for newcomers' MIGRATION.gateFlow) or a dock on the water's edge.
//   Each lane lets LANE_CARGO goods and raw material a day in and, separately, as much out; an avenue the most. A freight depot
//   on an avenue adds to the cap of its road network and takes some freight off its prices; a dock does more of both and is a
//   way out of its own (ships). Above the cap, imports stay outside and exports go unsold (goods.ts economy).
//   Trucks are presentation and traffic: from the day's balance they carry imports and exports between the ways out and the
//   buildings, and local raw material and goods between raw sites, workshops and shops. Each is counted on the roads it takes
//   (TRUCK.pce passenger cars), so the commute sees the industrial streets and the exits fill up as freight grows.
// Pure and deterministic, run inside analyze(). Not saved apart from the day's totals (SimState.freight).
import { zh } from './i18n';
import { City, type Building, type Kind } from './core';
import { buildingAccess, type Trip } from './traffic';
import { isLevel, motorRoad, type RoadLevel } from './roads';
import type { ChainBalance, NetFreight } from './goods';

export type FreightKind = 'depot' | 'dock';
export const FREIGHT_KINDS: FreightKind[] = ['depot', 'dock'];
export const isFreight = (k: Kind): k is FreightKind => (FREIGHT_KINDS as string[]).includes(k);
// cap: goods a day added to its network's cap (each way); ship: its freight discount (goods.ts tradePrice), the best one on a
// network counts. need: where it must stand ('avenue': a 大道 along one side; 'water': water along one side, and a road).
export type FreightSite = { label: string; cost: number; upkeep: number; cap: number; ship: number; need: 'avenue' | 'water'; desc: string; line: string };
export const FREIGHT_SITES: Record<FreightKind, FreightSite> = {
 depot: { label: zh('货运站'), cost: 6000, upkeep: 200, cap: 4000, ship: .3, need: 'avenue', desc: zh('大道边的货场，货车在这里装卸、换车'),
  line: zh('天还没亮，货运站的叉车就开始轻轻地响了。') },
 dock: { label: zh('码头'), cost: 8000, upkeep: 240, cap: 6000, ship: .6, need: 'water', desc: zh('临水的码头，船运最便宜，适合大宗出口'),
  line: zh('货船靠岸的时候，码头上的海鸥也多了起来。') },
};
// Goods and raw material a day through one map-edge lane, each way, by road level.
export const LANE_CARGO: Record<RoadLevel, number> = { 2: 800, 1: 2000, 3: 4000, 4: 0 };
// load: goods a truck carries; pce: how many passenger cars a truck counts as on the road; peak: the share of the day's trucks
// on the road when commuters are (commute flow is one trip per worker at the rush hour; trucks run all day).
export const TRUCK = { load: 50, pce: 2, peak: .3 } as const;
const edge = (n: number, i: number) => { const x = i%n, y = (i/n)|0; return x===0 || y===0 || x===n-1 || y===n-1; };
function* edgeTiles(n: number) {
 for (let x = 0; x < n; x++) yield x;
 for (let y = 1; y < n-1; y++) { yield y*n; yield y*n+n-1; }
 if (n > 1) for (let x = 0; x < n; x++) yield (n-1)*n+x;
}
// Per road component with a way out: lanes (map-edge road tiles), docks, cap and ship.
export type FreightNet = NetFreight & { lanes: number; docks: number; depots: number };
export function freightNets(city: City, comp: Int32Array, frontages = freightFrontages(city, comp)) {
 const n = city.size, nets = new Map<number, FreightNet>();
 const net = (c: number) => { let f = nets.get(c); if (!f) nets.set(c, f = { cap: 0, ship: 0, lanes: 0, docks: 0, depots: 0 }); return f; };
 for (const i of edgeTiles(n)) if (motorRoad(city.roads[i])) { const f = net(comp[i]); f.lanes++; f.cap += LANE_CARGO[isLevel(city.roads[i]) ? city.roads[i] as RoadLevel : 1]; }
 for (const [id, road] of frontages) {
  if (road < 0) continue;
  const kind = city.buildings.get(id)!.kind;
  if (!isFreight(kind)) continue;
  const f = net(comp[road]), s = FREIGHT_SITES[kind];
  f.cap += s.cap; f.ship = Math.max(f.ship, s.ship); if (kind === 'dock') f.docks++; else f.depots++;
 }
 // A depot on a network with no way out has nothing to carry: no cap of its own (its network does not trade).
 for (const [c, f] of nets) if (!f.lanes && !f.docks) nets.delete(c);
 return nets;
}
// The road tiles trucks leave from for the outside: lanes and dock fronts, ascending.
function portTiles(city: City, frontages: Map<number, number>) {
 const n = city.size, out: number[] = [];
 for (const i of edgeTiles(n)) if (motorRoad(city.roads[i])) out.push(i);
 for (const [id, road] of frontages) if (road >= 0 && city.buildings.get(id)!.kind === 'dock') out.push(road);
 return [...new Set(out)].sort((a, b) => a-b);
}
// Where a footprint touches something along a side (corners do not count).
export function sideTouches(x0: number, y0: number, w: number, d: number, hit: (x: number, y: number) => boolean) {
 for (let y = y0-1; y <= y0+d; y++) for (let x = x0-1; x <= x0+w; x++) { const side = (x===x0-1||x===x0+w)!==(y===y0-1||y===y0+d); if (side && hit(x, y)) return true; }
 return false;
}
export function freightFrontage(city: City, kind: FreightKind, x: number, y: number, w: number, d: number, rank?: (road: number) => number) {
 let road = -1, best = -1;
 sideTouches(x, y, w, d, (rx, ry) => {
  const level = city.level(rx, ry);
  if (!(kind === 'depot' ? level === 3 : motorRoad(level))) return false;
  const tile = ry*city.size+rx, score = rank ? rank(tile) : 0;
  if (score > best) { road = tile; best = score; }
  return !rank;
 });
 return road;
}
export function freightFrontages(city: City, comp: Int32Array) {
 const sites = [...city.buildings.values()].filter(b => isFreight(b.kind)).sort((a, b) => a.id-b.id), frontages = new Map<number, number>();
 if (!sites.length) return frontages;
 const sizes = new Map<number, number>(), gates = new Set<number>();
 for (let i = 0; i < comp.length; i++) if (comp[i] >= 0 && motorRoad(city.roads[i])) {
  const c = comp[i];
  sizes.set(c, (sizes.get(c) ?? 0)+1);
  if (edge(city.size, i)) gates.add(c);
 }
 const dockRank = (road: number) => (gates.has(comp[road]) ? 0 : comp.length)+(sizes.get(comp[road]) ?? 0);
 for (const { id, kind, x, y, w, d } of sites) if (kind === 'dock') frontages.set(id, freightFrontage(city, kind, x, y, w, d, dockRank));
 const trading = new Set(gates);
 for (const road of frontages.values()) if (road >= 0) trading.add(comp[road]);
 const depotRank = (road: number) => (trading.has(comp[road]) ? comp.length : 0)+(sizes.get(comp[road]) ?? 0);
 for (const { id, kind, x, y, w, d } of sites) if (kind === 'depot') frontages.set(id, freightFrontage(city, kind, x, y, w, d, depotRank));
 return frontages;
}
export const hasWater = (city: City) => city.terrain.some(v => v !== 0);
// Unweighted road BFS from sources: parent (toward the nearest source), root (that source) and visit order.
function tree(city: City, sources: number[]) {
 const n = city.size, N = n*n, parent = new Int32Array(N).fill(-1), root = new Int32Array(N).fill(-1), order: number[] = [];
 for (const s of sources) if (root[s] < 0 && motorRoad(city.roads[s])) { root[s] = s; order.push(s); }
 for (let h = 0; h < order.length; h++) {
  const i = order[h], x = i%n;
  for (let k = 0; k < 4; k++) {
   const j = k===0 ? (x>0 ? i-1 : -1) : k===1 ? (x<n-1 ? i+1 : -1) : k===2 ? i-n : i+n;
   if (j<0 || j>=N || !motorRoad(city.roads[j]) || root[j] >= 0) continue;
   root[j] = root[i]; parent[j] = i; order.push(j);
  }
 }
 return { parent, root, order };
}
// Carry the goods loaded on each tile down the tree to its root, adding the trucks to every tile they cross (in PCE).
function carry(t: ReturnType<typeof tree>, load: Float64Array, flow: Float32Array) {
 const acc = Float64Array.from(load), k = TRUCK.pce*TRUCK.peak/TRUCK.load;
 for (let h = t.order.length-1; h >= 0; h--) { const i = t.order[h]; if (!acc[i]) continue; flow[i] += acc[i]*k; const p = t.parent[i]; if (p >= 0) acc[p] += acc[i]; }
}
export type FreightStats = { cap: number; cargoIn: number; cargoOut: number; heldIn: number; heldOut: number; trucks: number };
export const noFreight = (): FreightStats => ({ cap: 0, cargoIn: 0, cargoOut: 0, heldIn: 0, heldOut: 0, trucks: 0 });
// flow: truck PCE per road tile; trips: truck routes for the renderer (busiest MAX_FREIGHT_TRIPS), n in trucks a day;
// stats: the day's totals; nets: per road component (freightNets); cargo: per road component, goods in and out and what the
// cap kept out; sites: per depot and dock, its road component (-1: no road), for its card.
export type NetCargo = { in: number; out: number; heldIn: number; heldOut: number };
export type FreightInfo = { flow: Float32Array; trips: Trip[]; stats: FreightStats; nets: Map<number, FreightNet>; cargo: Map<number, NetCargo>; sites: Map<number, number> };
export function netCargo(bal: ChainBalance[]) {
 const out = new Map<number, NetCargo>();
 for (const B of bal) for (const g of B.groups) {
  if (!g.outside) continue;
  let c = out.get(g.comp); if (!c) out.set(g.comp, c = { in: 0, out: 0, heldIn: 0, heldOut: 0 });
  c.in += g.rawIn+g.imported; c.out += g.exported+g.rawOut; c.heldIn += g.heldIn; c.heldOut += g.heldOut;
 }
 return out;
}
export const MAX_FREIGHT_TRIPS = 60;
// The day's cap and goods in and out over every network (trucks 0: freightFlow counts them).
export function freightStats(bal: ChainBalance[], nets: Map<number, FreightNet>): FreightStats {
 const st = noFreight();
 for (const f of nets.values()) st.cap += f.cap;
 for (const B of bal) for (const g of B.groups) { st.cargoIn += g.rawIn+g.imported; st.cargoOut += g.exported+g.rawOut; st.heldIn += g.heldIn; st.heldOut += g.heldOut; }
 return st;
}
// From a balance (chains order): the goods each building sends to or gets from the outside go to the nearest way out; the
// local goods a shop sells and the raw material a raw site sells in town go to the nearest workshop or tech park.
export function freightFlow(city: City, bal: ChainBalance[], access: Int32Array, comp: Int32Array, nets: Map<number, FreightNet>, frontages: Map<number, number>): FreightInfo {
 const n = city.size, N = n*n, gate = new Float64Array(N), local = new Float64Array(N), stats = freightStats(bal, nets), procs = new Set<number>();
 const at = (b: Building) => buildingAccess(city, b, access);
 for (const B of bal) {
  for (const [id, r] of B.role) {
   if (!(r.proc || r.retail || r.raw)) continue;
   const g = B.groups[B.group.get(id)!], b = city.buildings.get(id)!, a = at(b); if (a < 0) continue;
   if (r.proc) procs.add(a);
   if (r.retail && g.retail > 0) { const s = r.retail/g.retail; gate[a] += g.imported*s; local[a] += Math.min(g.sold, g.local)*s; }
   if (r.proc && g.proc > 0) gate[a] += (g.rawIn+g.exported)*r.proc/g.proc;
   if (r.raw && g.raw > 0) { const s = r.raw/g.raw; gate[a] += g.rawOut*s; local[a] += Math.min(g.raw, g.local)*s; }
  }
 }
 const flow = new Float32Array(N), trips = new Map<string, Trip>(), toPorts = tree(city, portTiles(city, frontages)), toProcs = tree(city, [...procs].sort((a, b) => a-b));
 carry(toPorts, gate, flow); carry(toProcs, local, flow);
 for (const [load, t] of [[gate, toPorts], [local, toProcs]] as const) for (let i = 0; i < N; i++) {
  if (!load[i] || t.root[i] < 0) continue;
  const trucks = load[i]/TRUCK.load; stats.trucks += trucks;
  if (t.root[i] === i) continue;
  const key = `${t.root[i]}>${i}`, o = trips.get(key); if (o) o.n += trucks; else trips.set(key, { from: t.root[i], to: i, n: trucks });
 }
 const list = [...trips.values()].sort((p, q) => q.n-p.n || p.from-q.from || p.to-q.to).slice(0, MAX_FREIGHT_TRIPS);
 const sites = new Map<number, number>();
 for (const [id, road] of frontages) sites.set(id, road >= 0 ? comp[road] : -1);
 return { flow, trips: list, stats, nets, cargo: netCargo(bal), sites };
}
