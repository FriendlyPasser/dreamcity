// Commodity chains (#103). One balancing framework, parameterized per commodity: raw material grows on one zone (or, for
// parts, only comes from outside), a processing zone turns it into goods, shops sell the goods, residents use them.
// Pure and deterministic. Balanced per road network, the way service load is pooled per catchment (#27): within one network
// every stage feeds the next, with no trucks or stock. A network that reaches a city gate trades: it imports goods it is short
// of (while the city can pay) and exports what it cannot use. Step 2 runs three chains (chains.ts): food, daily goods and
// appliances. Workshops process two of them and split their capacity between them (see economy).
import { City, ZONE_OF, uses, type Building } from './core';
import { buildingAccess } from './traffic';

// The numbers that make one chain. perPerson: units a resident wants a day. homes: the zones whose residents want it (demand
// tiers). raw: the zone that grows the raw material and how much a fully staffed tile grows a day; null when it can only be
// imported. proc: the zone that processes it and how much one of its jobs turns into goods a day. retailPerJob: goods a shop
// job sells a day. price: money per unit for goods and raw material bought from (In) and sold to (Out) the outside, and
// (#103 step 3) inside the city: shelf, what residents pay for goods made in town; gate, what shops pay a local processor;
// farm, what a processor pays a local raw site. Shops and processors pay for what they buy, imports included (wages.ts).
// short: mood a home loses when it gets none at all. gap / floor: demand weights (see chainGaps). fresh: a need added in
// #103 step 2, whose penalty ramps in over NEED_RAMP days for a city saved before it (see needRamp).
// keys: its blocker keys (residents short, shops short of stock, processors short of raw material, goods bought from outside).
// words: how the chain is named on cards, tips and hints, so every chain reads the same way.
export type Commodity = {
 id: string;
 perPerson: number;
 homes: readonly number[];
 raw: { zone: number; perTile: number } | null;
 proc: { zone: number; perJob: number };
 retailPerJob: number;
 price: { goodIn: number; rawIn: number; goodOut: number; rawOut: number; shelf: number; gate: number; farm: number };
 short: number; gap: number; floor: number; fresh: boolean;
 keys: { short: string; stock: string; raw: string; imports: string };
 words: ChainWords;
};
export type ChainId = 'food' | 'daily' | 'appl';
// name: what residents want (食物). goods: what shops sell (食品). raw: the raw material (作物). rawSite / procSite: the buildings
// that grow and process it (农田 / 工坊); rawZone / procZone: the zones to paint for more of them. unit: the counting word (份).
// out: a home that gets none (断粮). short: residents who get too little (吃不饱).
export type ChainWords = {
 name: string; goods: string; raw: string; rawSite: string; rawZone: string; procSite: string; procZone: string;
 unit: string; out: string; short: string;
};

// One road network's day for one chain. comp: its road component (-1: buildings with no road at all). outside: it reaches a
// gate. need: goods residents want; raw / proc / retail: raw material grown, processing capacity given to this chain, what
// shops can sell. local: goods made here; rawIn: raw material bought for spare processing capacity; imported / exported:
// goods bought from and sold to the outside; rawOut: unprocessed raw material sold as it is; sold: goods residents got.
// want (#103 step 3): what residents would take with money enough; need is what they can pay for (the same when nobody is
// short of money). Shops and imports follow need.
export type ChainGroup = {
 comp: number; outside: boolean; want: number; need: number; raw: number; proc: number; retail: number;
 local: number; rawIn: number; imported: number; exported: number; rawOut: number; sold: number;
};
// City totals of the same, plus fed: the share of want that was met (1 with nobody to supply).
export type ChainStats = Omit<ChainGroup, 'comp' | 'outside'> & { fed: number };
export const FLOW_KEYS = ['want', 'need', 'raw', 'proc', 'retail', 'local', 'rawIn', 'imported', 'exported', 'rawOut', 'sold'] as const;
export const noChain = (): ChainStats => ({ want: 0, need: 0, raw: 0, proc: 0, retail: 0, local: 0, rawIn: 0, imported: 0, exported: 0, rawOut: 0, sold: 0, fed: 1 });
export type ChainRole = { need: number; raw: number; proc: number; retail: number };
// What each building puts into or takes from the chain at its current occupancy. proc is the building's full capacity; a
// workshop shared with another chain gives this one only its split (ChainBalance.role holds the split values).
export function chainRole(k: Commodity, b: Pick<Building, 'w' | 'd' | 'floors' | 'kind' | 'occ'>): ChainRole {
 const z = ZONE_OF[b.kind], u = uses(b), o = b.occ ?? 1;
 return {
  need: k.homes.includes(z) ? u.r*o*k.perPerson : 0,
  raw: k.raw && z===k.raw.zone ? b.w*b.d*k.raw.perTile*o : 0,
  proc: z===k.proc.zone ? u.i*o*k.proc.perJob : 0,
  retail: u.c*o*k.retailPerJob,
 };
}
export type ChainBalance = {
 groups: ChainGroup[]; stats: ChainStats;
 // per building id: its network's index in groups, how well its stage is supplied (0..1): homes how well supplied they
 // are, shops how stocked, processors how much of their capacity has raw material, raw sites how much of their harvest is
 // used; and its role in this chain (proc after the split).
 group: Map<number, number>; share: Map<number, number>; role: Map<number, ChainRole>;
};
const blank = (comp: number, outside: boolean): ChainGroup => ({ comp, outside, want: 0, need: 0, raw: 0, proc: 0, retail: 0, local: 0, rawIn: 0, imported: 0, exported: 0, rawOut: 0, sold: 0 });
// comp: road component per tile (roadComponents); access: nearest road per tile; gate: road tile → reaches a gate.
// canImport: the city can pay for imports (money above zero).
// afford (#103 step 3): per home, the share of its want of each chain (in chains order) its income pays for; homes not listed
// pay for all of it. A home's share is then what it got of its whole want.
// Every chain is balanced on the same networks. Chains that process in the same zone (workshops: food and daily goods) split
// each network's capacity by how much of each raw material the network grows; with none grown at all, by how much of each
// its residents want. A chain whose raw material only comes from outside (parts) makes nothing on a network without a gate.
export function economy(chains: readonly Commodity[], city: City, comp: Int32Array, access: Int32Array, gate: (road: number) => boolean, canImport: boolean, afford?: Map<number, number[]>): ChainBalance[] {
 const index = new Map<number, number>(), nets: { comp: number; outside: boolean }[] = [];
 const out: ChainBalance[] = chains.map(() => ({ groups: [], stats: noChain(), group: new Map(), share: new Map(), role: new Map() }));
 const ids = [...city.buildings.keys()].sort((a, b) => a-b);
 for (const id of ids) {
  const b = city.buildings.get(id)!; if (!ZONE_OF[b.kind]) continue;
  const roles = chains.map(k => chainRole(k, b));
  if (roles.every(r => !r.need && !r.raw && !r.proc && !r.retail)) continue;
  const road = buildingAccess(city, b, access), c = road >= 0 ? comp[road] : -1;
  let g = index.get(c);
  if (g === undefined) { g = nets.length; index.set(c, g); nets.push({ comp: c, outside: road >= 0 && gate(road) }); for (const o of out) o.groups.push(blank(c, nets[g].outside)); }
  roles.forEach((r, k) => {
   if (!r.need && !r.raw && !r.proc && !r.retail) return;
   const G = out[k].groups[g!]; G.want += r.need; G.need += r.need*(afford?.get(id)?.[k] ?? 1); G.raw += r.raw; G.proc += r.proc; G.retail += r.retail;
   out[k].group.set(id, g!); out[k].role.set(id, r);
  });
 }
 // Split shared processing capacity, network by network.
 const split = nets.map(() => chains.map(() => 1));
 for (const z of new Set(chains.map(k => k.proc.zone))) {
  const ks = chains.map((k, i) => k.proc.zone === z ? i : -1).filter(i => i >= 0); if (ks.length < 2) continue;
  nets.forEach((_, g) => {
   const raw = ks.map(i => out[i].groups[g].raw), need = ks.map(i => out[i].groups[g].need);
   const w = raw.some(v => v > 0) ? raw : need.some(v => v > 0) ? need : ks.map(() => 1), sum = w.reduce((a, v) => a+v, 0);
   ks.forEach((i, j) => { split[g][i] = w[j]/sum; out[i].groups[g].proc *= w[j]/sum; });
  });
 }
 chains.forEach((k, ci) => {
  const o = out[ci];
  for (const [id, r] of o.role) if (r.proc) o.role.set(id, { ...r, proc: r.proc*split[o.group.get(id)!][ci] });
  for (const g of o.groups) {
   // A network with a way out keeps its processors busy on bought raw material, then buys whatever goods its shops still lack.
   const trade = g.outside && canImport;
   g.rawIn = trade ? Math.max(0, g.proc-g.raw) : 0;
   g.local = Math.min(g.raw+g.rawIn, g.proc);
   const want = Math.min(g.need, g.retail);
   g.imported = trade ? Math.max(0, want-g.local) : 0;
   g.sold = Math.min(want, g.local+g.imported);
   if (g.outside) { g.exported = Math.max(0, g.local-g.sold); g.rawOut = Math.max(0, g.raw-g.proc); }
   for (const f of FLOW_KEYS) o.stats[f] += g[f];
  }
  o.stats.fed = o.stats.want > 0 ? o.stats.sold/o.stats.want : 1;
  for (const [id, r] of o.role) {
   const g = o.groups[o.group.get(id)!], want = Math.min(g.need, g.retail), supplied = g.local+g.imported;
   // A mixed-use building is judged as a home (its residents' supply); its shops show up in the network's figures.
   const f = r.need ? afford?.get(id)?.[ci] ?? 1 : 1;
   const s = r.need ? (g.need > 0 ? f*g.sold/g.need : (f ? 1 : 0))
    : r.retail ? (want ? Math.min(1, supplied/want) : 1)
    : r.proc ? Math.min(1, (g.raw+g.rawIn)/g.proc)
    : r.raw ? (g.outside ? 1 : g.raw ? Math.min(1, g.proc/g.raw) : 1)
    : 1; // a workshop whose whole capacity went to the other chain
   o.share.set(id, s);
  }
 });
 return out;
}
// One chain on its own (no other chain shares its processors).
export const chainBalance = (k: Commodity, city: City, comp: Int32Array, access: Int32Array, gate: (road: number) => boolean, canImport: boolean) => economy([k], city, comp, access, gate, canImport)[0];
// The network's shelf price (#103 step 3): goods made in town sell at shelf; imported goods cost shops goodIn instead of gate,
// and PASS_ON of that difference reaches the shelf, so residents of an importing network pay a little more and its shops keep less.
export const PASS_ON = .5;
export const importShare = (g: Pick<ChainGroup, 'sold' | 'local'>) => g.sold > 0 ? Math.max(0, g.sold-Math.min(g.sold, g.local))/g.sold : 0;
export const shelfPrice = (k: Commodity, g: Pick<ChainGroup, 'sold' | 'local'> | undefined) => k.price.shelf+(g ? importShare(g) : 0)*Math.max(0, k.price.goodIn-k.price.gate)*PASS_ON;
// Whether a network's shops are short of stock (as opposed to short of shops): they cannot sell all residents want.
export const supplyShort = (g: Pick<ChainGroup, 'local' | 'imported' | 'need' | 'retail'>) => g.local+g.imported < Math.min(g.need, g.retail)-1e-6;
// Daily trade money: imports cost (goods more than raw material), exports earn (goods more than raw material).
export const chainTrade = (k: Commodity, s: Pick<ChainStats, 'rawIn' | 'imported' | 'exported' | 'rawOut'>) => ({
 imports: s.imported*k.price.goodIn+s.rawIn*k.price.rawIn, exports: s.exported*k.price.goodOut+s.rawOut*k.price.rawOut,
});
// Demand pulls from the chain (shared by computeDemand and the demand tooltip): retail short of need lifts commercial demand;
// raw material short of need favours raw sites; raw material beyond processing capacity favours processors. Each is a gap over
// need, weighted by gap. Gaps only lift: a city without raw sites keeps its processors (they run on bought raw material), it
// just gets no push toward more. A chain whose raw material only comes from outside pulls processors by need alone.
export function chainGaps(k: Commodity, s: Pick<ChainStats, 'need' | 'raw' | 'proc' | 'retail'>) {
 const per = Math.max(k.floor, s.need), cl = (v: number) => Math.max(-1, Math.min(1, v));
 return {
  retail: cl(Math.max(0, s.need-s.retail)/per)*k.gap,
  raw: k.raw ? cl(Math.max(0, s.need-s.raw)/per)*k.gap : 0,
  proc: cl(Math.max(0, (k.raw ? Math.min(s.need, s.raw) : s.need)-s.proc)/per)*k.gap,
 };
}
