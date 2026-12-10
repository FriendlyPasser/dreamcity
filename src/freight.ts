// Freight (#103 step 4): how much a city can trade through its ways out, and the trucks that carry it.
//   A way out is a road tile on the map edge (a lane, as for newcomers' MIGRATION.gateFlow) or a dock on the water's edge.
//   Each lane lets LANE_CARGO goods and raw material a day in and, separately, as much out; an avenue the most. A freight depot
//   on an avenue adds to the cap of its road network and takes some freight off its prices; a dock does more of both and is a
//   way out of its own (ships). Above the cap, imports stay outside and exports go unsold (goods.ts economy).
//   Finished goods and raw exports generate traffic from the day's balance. Incoming raw material travels in the simulation
//   (rawfreight.ts). All of that traffic counts toward road congestion.
import { zh } from './i18n';
import { City, WATER, roadConnected, type Building, type Kind } from './core';
import { buildingAccess, neighbours, type Trip } from './traffic';
import { isLevel, motorRoad, type RoadLevel } from './roads';
import { importShare, type ChainBalance, type ChainGroup, type NetFreight } from './goods';
import { fullStaff } from './publicwork';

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
// Per road component with a way out: lanes (map-edge road tiles), docks, cap and ship.
export type FreightNet = NetFreight & { lanes: number; docks: number; depots: number };
export function freightNets(city: City, comp: Int32Array, frontages = freightFrontages(city, comp)) {
 const n = city.size, nets = new Map<number, FreightNet>();
 const net = (c: number) => { let f = nets.get(c); if (!f) nets.set(c, f = { cap: 0, ship: 0, lanes: 0, docks: 0, depots: 0 }); return f; };
 for (let i = 0; i < n*n; i++) if (motorRoad(city.roads[i]) && edge(n, i)) { const f = net(comp[i]); f.lanes++; f.cap += LANE_CARGO[isLevel(city.roads[i]) ? city.roads[i] as RoadLevel : 1]; }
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
export function staffedFreight(city: City, comp: Int32Array, network: ReturnType<typeof freightNetwork>, staff: typeof fullStaff) {
 let nets: typeof network.nets | undefined;
 for (const [id, road] of network.frontages) {
  const b = city.buildings.get(id), net = road >= 0 ? network.nets.get(comp[road]) : undefined;
  if (!net || !b || !isFreight(b.kind)) continue;
  const factor = staff(id);
  if (factor >= 1) continue;
  nets ??= new Map(network.nets);
  const c = comp[road], f = nets.get(c)!;
  nets.set(c, { ...f, cap: f.cap-FREIGHT_SITES[b.kind].cap*(1-factor) });
 }
 return nets ?? network.nets;
}
// The road tiles trucks leave from for the outside: lanes and dock fronts, ascending.
function portTiles(city: City, frontages: Map<number, number>) {
 const n = city.size, out: number[] = [];
 for (let i = 0; i < n*n; i++) if (motorRoad(city.roads[i]) && edge(n, i)) out.push(i);
 for (const [id, road] of frontages) if (road >= 0 && city.buildings.get(id)!.kind === 'dock') out.push(road);
 return [...new Set(out)].sort((a, b) => a-b);
}
// Where a footprint touches something along a side (corners do not count).
export function sideTouches(x0: number, y0: number, w: number, d: number, hit: (x: number, y: number) => boolean) {
 for (let y = y0-1; y <= y0+d; y++) for (let x = x0-1; x <= x0+w; x++) { const side = (x===x0-1||x===x0+w)!==(y===y0-1||y===y0+d); if (side && hit(x, y)) return true; }
 return false;
}
export function outsideWater(city: City) {
 const n = city.size, outside = new Uint8Array(n*n), q: number[] = [];
 const visit = (i: number) => {
  if (i >= 0 && !outside[i] && city.terrain[i] === WATER) { outside[i] = 1; q.push(i); }
 };
 for (let i = 0; i < n; i++) { visit(i); visit((n-1)*n+i); visit(i*n); visit(i*n+n-1); }
 for (let h = 0; h < q.length; h++) for (const j of neighbours(q[h], n)) visit(j);
 return outside;
}
export const outsideShore = (city: City, x: number, y: number, w: number, d: number, water: Uint8Array = outsideWater(city)) =>
 sideTouches(x, y, w, d, (rx, ry) => city.inside(rx, ry) && !!water[ry*city.size+rx] && !city.road(rx, ry));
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
 let water: Uint8Array | undefined;
 for (const { id, kind, x, y, w, d } of sites) if (kind === 'dock') {
  water ??= outsideWater(city);
  frontages.set(id, outsideShore(city, x, y, w, d, water) ? freightFrontage(city, kind, x, y, w, d, dockRank) : -1);
 }
 const trading = new Set(gates);
 for (const road of frontages.values()) if (road >= 0) trading.add(comp[road]);
 const depotRank = (road: number) => (trading.has(comp[road]) ? comp.length : 0)+(sizes.get(comp[road]) ?? 0);
 for (const { id, kind, x, y, w, d } of sites) if (kind === 'depot') frontages.set(id, freightFrontage(city, kind, x, y, w, d, depotRank));
 return frontages;
}
export const hasWater = (city: City) => city.terrain.includes(WATER);
// Unweighted road BFS from sources: parent (toward the nearest source), root (that source) and visit order.
function tree(city: City, sources: number[]) {
 const n = city.size, N = n*n, parent = new Int32Array(N).fill(-1), root = new Int32Array(N).fill(-1), order: number[] = [];
 for (const s of sources) if (root[s] < 0 && motorRoad(city.roads[s])) { root[s] = s; order.push(s); }
 for (let h = 0; h < order.length; h++) {
  const i = order[h], x = i%n;
  for (let k = 0; k < 4; k++) {
   const j = k===0 ? (x>0 ? i-1 : -1) : k===1 ? (x<n-1 ? i+1 : -1) : k===2 ? i-n : i+n;
   if (j<0 || j>=N || !motorRoad(city.roads[j]) || root[j] >= 0 || !roadConnected(city, i, j)) continue;
   root[j] = root[i]; parent[j] = i; order.push(j);
  }
 }
 return { parent, root, order };
}
export const freightPortRoutes = (city: City, frontages: Map<number, number>) => tree(city, portTiles(city, frontages));
export function freightNetwork(city: City, comp: Int32Array) {
 const frontages = freightFrontages(city, comp);
 return { frontages, nets: freightNets(city, comp, frontages), ports: freightPortRoutes(city, frontages) };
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
export const localRetailFreight = (sold: number,g: ChainGroup) => sold-sold*importShare(g);
export const factoryExportFreight = (made: number,g: ChainGroup) => g.local>0 ? g.exported*made/g.local : 0;

export function finishedFreightOrders(city: City, access: Int32Array, ports: ReturnType<typeof freightPortRoutes>, balance: ChainBalance) {
 const moves: {factory: number; target: number; road: number; amount: number; cargo: 'goods' | 'export'}[]=[];
 const producers=balance.groups.map(()=>[] as {id: number; road: number; remaining: number}[]);
 for (const [id,made] of balance.made) {
  if (made<=0) continue;
  const road=buildingAccess(city,city.buildings.get(id)!,access), group=balance.group.get(id)!;
  if (road<0) continue;
  const exported=factoryExportFreight(made,balance.groups[group]), gate=ports.root[road];
  if (gate>=0 && exported>1e-6) moves.push({factory:id,target:0,road:gate,amount:exported,cargo:'export'});
  producers[group].push({id,road,remaining:made-exported});
 }
 const distance=(a:number,b:number)=>Math.abs(a%city.size-b%city.size)+Math.abs(Math.floor(a/city.size)-Math.floor(b/city.size));
 for (const [target,sold] of balance.sales) {
  const road=buildingAccess(city,city.buildings.get(target)!,access), group=balance.group.get(target)!;
  if (road<0) continue;
  let want=localRetailFreight(sold,balance.groups[group]);
  while (want>1e-6) {
   let source: typeof producers[number][number] | undefined, nearest=Infinity;
   for (const p of producers[group]) if (p.remaining>1e-6) {
    const cost=distance(p.road,road);
    if (cost<nearest || cost===nearest && p.id<source!.id) { source=p; nearest=cost; }
   }
   if (!source) break;
   const amount=Math.min(want,source.remaining);
   moves.push({factory:source.id,target,road,amount,cargo:'goods'});
   source.remaining-=amount; want-=amount;
  }
 }
 return moves;
}
// The day's cap and goods in and out over every network (trucks 0: freightFlow counts them).
export function freightStats(bal: ChainBalance[], nets: Map<number, FreightNet>): FreightStats {
 const st = noFreight();
 for (const f of nets.values()) st.cap += f.cap;
 for (const B of bal) for (const g of B.groups) { st.cargoIn += g.rawIn+g.imported; st.cargoOut += g.exported+g.rawOut; st.heldIn += g.heldIn; st.heldOut += g.heldOut; }
 return st;
}
// Finished goods and raw exports are accounted for by road, alongside the raw trucks that are actually on it.
export function freightFlow(city: City, bal: ChainBalance[], access: Int32Array, comp: Int32Array, nets: Map<number, FreightNet>, frontages: Map<number, number>, toPorts: ReturnType<typeof freightPortRoutes>, raw: { flow: Float32Array; trucks: number }): FreightInfo {
 const N = city.roads.length, gate = new Float64Array(N), inbound = new Float64Array(N), stats = freightStats(bal, nets);
 const procs = new Set<number>(), gateTiles = new Set<number>(), localTiles = new Set<number>();
 let local: Float64Array | undefined;
 stats.trucks = raw.trucks;
 const at = (b: Building) => buildingAccess(city, b, access);
 for (const B of bal) {
  for (const [id, r] of B.role) {
   if (!r.retail && !r.raw && !r.proc) continue;
   const g = B.groups[B.group.get(id)!], b = city.buildings.get(id)!, a = at(b); if (a < 0) continue;
   const made = B.made.get(id) ?? 0;
   if (made > 0 && !B.hauled) { procs.add(a); gate[a] += factoryExportFreight(made,g); }
   if (r.retail) {
    const sold = B.sales.get(id) ?? 0, imported = sold*importShare(g);
    gate[a] += imported; inbound[a] += imported;
    if (!B.hauled && sold > imported) { (local ??= new Float64Array(N))[a] += sold-imported; localTiles.add(a); }
   }
   const unpicked = g.raw-(g.rawPicked ?? 0);
   if (r.raw && unpicked > 0) gate[a] += g.rawOut*Math.max(0,r.raw-(B.hauled?.supplied.get(id) ?? 0))/unpicked;
   if (gate[a]) gateTiles.add(a);
  }
 }
 const flow = raw.flow, trips = new Map<string, Trip>();
 const addTrip = (from: number, to: number, n: number) => {
  if (n <= 0) return;
  const key = `${from}>${to}`, o = trips.get(key);
  if (o) o.n += n; else trips.set(key, { from, to, n });
 };
 const track = (load: Float64Array, t: ReturnType<typeof tree>, tiles: Set<number>) => {
  carry(t, load, flow);
  for (const i of [...tiles].sort((a,b)=>a-b)) {
   const root=t.root[i];
   if (root<0) continue;
   const trucks=load[i]/TRUCK.load; stats.trucks+=trucks;
   if (root===i) continue;
   if (load===gate) {
    addTrip(root,i,inbound[i]/TRUCK.load);
    addTrip(i,root,(load[i]-inbound[i])/TRUCK.load);
   } else addTrip(root,i,trucks);
  }
 };
 if (gateTiles.size) track(gate,toPorts,gateTiles);
 if (local && procs.size) {
  track(local,tree(city,[...procs].sort((a,b)=>a-b)),localTiles);
 }
 const list = [...trips.values()].sort((p, q) => q.n-p.n || p.from-q.from || p.to-q.to).slice(0, MAX_FREIGHT_TRIPS);
 const sites = new Map<number, number>();
 for (const [id, road] of frontages) sites.set(id, road >= 0 ? comp[road] : -1);
 return { flow, trips: list, stats, nets, cargo: netCargo(bal), sites };
}
