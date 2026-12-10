import { zh } from './i18n';
import { ZONE_OF, housesPeople, type Building, type City } from './core';
import { buildingAccess, neighbours, type Trip } from './traffic';
import { TRUCK } from './freight';
import { motorRoad } from './roads';
import type { Analysis } from './sim';
import { fullStaff } from './publicwork';

export type WasteKind = 'garbage' | 'landfill' | 'incinerator' | 'recycler';
export const WASTE_KINDS: WasteKind[] = ['garbage', 'landfill', 'incinerator', 'recycler'];
export const isWaste = (k: string): k is WasteKind => (WASTE_KINDS as string[]).includes(k);
export const GARBAGE = { home: .06, shop: .025, industry: .035, trashCap: 100, storeCap: 600, collect: 120, radius: 20, landfillCap: 180000, wood: .6, parts: .3, power: 3, landPenalty: .01, happyPenalty: .04, sortingPenalty: .01, conversion: 1200 } as const;
export const WASTE: Record<WasteKind, { label: string; cost: number; upkeep: number; throughput: number; desc: string }> = {
 garbage: { label: zh('垃圾站'), cost: 1200, upkeep: 60, throughput: 0, desc: zh('沿街收集垃圾，暂存后送往处理设施') },
 landfill: { label: zh('填埋场'), cost: 1800, upkeep: 70, throughput: 180, desc: zh('处理便宜，填满后可以改造成公园') },
 incinerator: { label: zh('焚烧厂'), cost: 8500, upkeep: 280, throughput: 480, desc: zh('焚烧垃圾，余热供应一点水电') },
 recycler: { label: zh('回收中心'), cost: 4500, upkeep: 150, throughput: 100, desc: zh('把可回收垃圾变成木材和零件') },
};
export const trashSource = (b: Pick<Building, 'kind'>) => housesPeople(ZONE_OF[b.kind]) || ['shop', 'factory', 'lab'].includes(b.kind);
export const trashRatio = (b: Pick<Building, 'trash'>) => Math.max(0, Math.min(1, (b.trash ?? 0)/GARBAGE.trashCap));
export type GarbageTrip = Trip & { path: number[] };
export type GarbagePlan = {
 processed: Map<number, number>; consumed: Map<number, number>; collected: Map<number, number>; removed: Map<number, number>; recyclable: Map<number, number>;
 raw: Map<number, { daily: number; appl: number }>; power: number; flow: Float32Array; trips: GarbageTrip[];
};

export function garbagePower(city: City, budget: number, sorting: boolean, truckAccess: Int32Array, truckComp: Int32Array, staff = fullStaff) {
 const empty=new Float32Array(0);
 return planGarbage(city,budget,sorting,truckAccess,truckAccess,truckComp,empty,0,()=>empty,true,staff).power;
}

export function planGarbage(city: City, budget: number, sorting: boolean, access: Int32Array, truckAccess: Int32Array, truckComp: Int32Array, coverage: Float32Array, walkReach: number, reach: (b: Building, radius: number) => Float32Array, powerOnly=false, staff = fullStaff): GarbagePlan {
 const out: GarbagePlan = { processed: new Map(), consumed: new Map(), collected: new Map(), removed: new Map(), recyclable: new Map(), raw: new Map(), power: 0, flow: new Float32Array(powerOnly?0:city.size*city.size), trips: [] };
 const share = sorting ? .6 : .25;
 const stations = [...city.buildings.values()].filter(b => b.kind === 'garbage').sort((a, b) => a.id-b.id);
 if (!stations.length) return out;
 const buildings = [...city.buildings.values()].sort((a, b) => a.id-b.id);
 const net = (b: Building) => { const r = buildingAccess(city, b, truckAccess); return r < 0 ? -1 : truckComp[r]; };
 const processors = buildings.filter(b => isWaste(b.kind) && b.kind !== 'garbage' && net(b) >= 0);
 for (const station of stations) {
  const roots = new Set<number>();
  for (let y = station.y; y < station.y+station.d; y++) for (let x = station.x; x < station.x+station.w; x++) {
   for (const j of neighbours(y*city.size+x, city.size)) if (j >= 0 && city.roads[j]) roots.add(j);
  }
  if (!roots.size) continue;
  const networks = new Set([...roots].map(i=>truckComp[i]).filter(c=>c>=0));
  const stored = station.store ?? 0; let left = stored, recyclable = Math.min(stored, station.recyclable ?? stored*share);
  const send = (kind: 'recycler' | 'incinerator' | 'landfill', limit: number) => {
   let sent = 0;
   for (const b of processors) {
    if (b.kind !== kind || !networks.has(net(b))) continue;
    const before = out.processed.get(b.id) ?? 0;
    const capacity = Math.max(0, Math.min(WASTE[kind].throughput*budget*staff(b.id)-before, kind === 'landfill' ? GARBAGE.landfillCap-(b.fill ?? 0)-before : Infinity));
    const amount = Math.min(left, limit-sent, capacity); if (amount <= 0) continue;
    out.processed.set(b.id, before+amount);
    recyclable = kind === 'recycler' ? Math.max(0, recyclable-amount) : recyclable*(left-amount)/left;
    left -= amount; sent += amount;
    if (kind === 'recycler') out.raw.set(b.id, { daily: (before+amount)*GARBAGE.wood, appl: (before+amount)*GARBAGE.parts });
    if (kind === 'incinerator') out.power += amount*GARBAGE.power;
   }
  };
  send('recycler', recyclable); send('incinerator', left); send('landfill', left);
  out.consumed.set(station.id, stored-left);
  out.recyclable.set(station.id, recyclable);
  if(powerOnly)continue;
  let room = Math.min(GARBAGE.collect*budget*staff(station.id), GARBAGE.storeCap-left), collected = 0;
  if (room <= 0) continue;
  const cov = reach(station, Math.round(GARBAGE.radius*Math.sqrt(budget)));
  const parent = new Int32Array(city.size*city.size).fill(-1), queue = [...roots];
  for (const root of roots) parent[root] = root;
  for (let h = 0; h < queue.length; h++) if (motorRoad(city.roads[queue[h]])) for (const j of neighbours(queue[h], city.size)) if (j >= 0 && motorRoad(city.roads[j]) && cov[j] > 0 && parent[j] < 0) { parent[j] = queue[h]; queue.push(j); }
  // Collection can enter a promenade for the last few tiles, never cross it as a shortcut to another road.
  for (let distance = 0, head = 0; distance < 3 && head < queue.length; distance++) {
   const end = queue.length;
   for (; head < end; head++) for (const j of neighbours(queue[head], city.size)) if (j >= 0 && city.roads[j] === 4 && cov[j] > 0 && parent[j] < 0) { parent[j] = queue[head]; queue.push(j); }
  }
  for (const b of buildings) {
   const at = b.y*city.size+b.x, covered = cov[at] > 0;
   if (!trashSource(b) || !covered && coverage[at] <= 0) continue;
   let road = -1;
   if (covered) for (let y = b.y; y < b.y+b.d && road < 0; y++) for (let x = b.x; x < b.x+b.w; x++) {
    const r = access[y*city.size+x]; if (r >= 0 && parent[r] >= 0) { road = r; break; }
   }
   if (road < 0) {
    const nearby = [b.y*city.size+b.x], seen = new Set(nearby);
    for (let d = 0, head = 0; d <= walkReach && road < 0; d++) {
     const end = nearby.length;
     for (; head < end; head++) {
      const i = nearby[head];
      if (parent[i] >= 0) { road = i; break; }
      if (d === walkReach) continue;
      for (const j of neighbours(i, city.size)) if (j >= 0 && (cov[j] > 0 || coverage[j] > 0) && !seen.has(j) && (!city.roads[j] || parent[j] >= 0)) { seen.add(j); nearby.push(j); }
     }
    }
   }
   if (road < 0) continue;
   const amount = Math.min(room, Math.max(0, (b.trash ?? 0)-(out.removed.get(b.id) ?? 0))); if (amount <= 0) continue;
   out.removed.set(b.id, (out.removed.get(b.id) ?? 0)+amount); room -= amount; collected += amount;
   const path: number[] = [];
   for (let i = road;; i = parent[i]) { path.push(i); out.flow[i] += amount/TRUCK.load*TRUCK.pce*TRUCK.peak; if (parent[i] === i) break; }
   out.trips.push({from:path[path.length-1],to:road,n:amount/TRUCK.load,path:path.reverse()});
  }
  out.collected.set(station.id, collected);
  out.recyclable.set(station.id, recyclable+collected*share);
 }
 return out;
}

export function garbageGeneration(city: City, a: Pick<Analysis, 'econ' | 'food' | 'daily' | 'appl'>): Map<number, number> {
 const generated = new Map<number, number>();
 const add = (id: number, v: number) => generated.set(id, (generated.get(id) ?? 0)+v);
 for (const [id, h] of a.econ.homes) add(id, h.bought.reduce((s, n) => s+n, 0)*GARBAGE.home);
 for (const balance of [a.food, a.daily, a.appl]) for (const [id, r] of balance.role) {
  const b = city.buildings.get(id); if (!b || !trashSource(b)) continue;
  const g = balance.groups[balance.group.get(id)!];
  if (r.retail && g.retail > 0) add(id, g.sold*r.retail/g.retail*GARBAGE.shop);
  if (r.proc) add(id, (balance.made.get(id) ?? 0)*GARBAGE.industry);
 }
 return generated;
}

export function settleGarbage(city: City, a: Analysis, enabled: boolean) {
 const p = a.garbage;
 for (const [id, amount] of p.processed) { const b = city.buildings.get(id); if (b?.kind === 'landfill') b.fill = Math.min(GARBAGE.landfillCap, (b.fill ?? 0)+amount); }
 for (const b of city.buildings.values()) {
  if (b.kind === 'garbage') {
   b.store = Math.max(0, (b.store ?? 0)-(p.consumed.get(b.id) ?? 0)+(p.collected.get(b.id) ?? 0));
   if (p.recyclable.has(b.id)) b.recyclable = Math.min(b.store, p.recyclable.get(b.id)!);
  }
  if (trashSource(b)) b.trash = Math.max(0, (b.trash ?? 0)-(p.removed.get(b.id) ?? 0));
 }
 if (enabled) for (const [id, amount] of garbageGeneration(city, a)) {
  const b = city.buildings.get(id); if (b && amount > 0) b.trash = Math.min(GARBAGE.trashCap, (b.trash ?? 0)+amount);
 }
}
