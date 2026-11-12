// Commodity chains (#103 step 1): one balancing framework, parameterized per commodity. Raw material grows on one zone
// (farms for food), a processing zone turns it into goods (workshops), shops sell the goods, residents use them.
// Pure and deterministic. Balanced per road network, the way service load is pooled per catchment (#27): within one network
// every stage feeds the next, with no trucks or stock. A network that reaches a city gate trades: it imports goods it is short
// of (while the city can pay) and exports what it cannot use. Food (food.ts) is the first instance; step 2 adds more.
import { City, ZONE_OF, uses, type Building } from './core';
import { buildingAccess } from './traffic';

// The numbers that make one chain. perPerson: units a resident wants a day. raw: the zone that grows the raw material and how
// much a fully staffed tile grows a day. proc: the zone that processes it and how much one of its jobs turns into goods a day.
// retailPerJob: goods a shop job sells a day. price: money per unit for goods and raw material bought from (In) and sold to
// (Out) the outside. short: mood a home loses when it gets none at all. gap / floor: demand weights (see chainGaps).
// words: how the chain is named on cards, tips and hints, so every chain reads the same way.
export type Commodity = {
 id: string;
 perPerson: number;
 raw: { zone: number; perTile: number };
 proc: { zone: number; perJob: number };
 retailPerJob: number;
 price: { goodIn: number; rawIn: number; goodOut: number; rawOut: number };
 short: number; gap: number; floor: number;
 words: ChainWords;
};
// name: what residents want (食物). goods: what shops sell (食品). raw: the raw material (作物). rawSite / procSite: the buildings
// that grow and process it (农田 / 工坊); rawZone / procZone: the zones to paint for more of them. unit: the counting word (份).
// out: a home that gets none (断粮). short: residents who get too little (吃不饱).
export type ChainWords = {
 name: string; goods: string; raw: string; rawSite: string; rawZone: string; procSite: string; procZone: string;
 unit: string; out: string; short: string;
};

// One road network's day for one chain. comp: its road component (-1: buildings with no road at all). outside: it reaches a
// gate. need: goods residents want; crops / mill / retail: raw material grown, processing capacity, what shops can sell (the
// names are food's, kept for every chain so saves and cards read one shape). local: goods made here; cropsIn: raw material
// bought for spare processing capacity; imported / exported: goods bought from and sold to the outside; cropsOut: unprocessed
// raw material sold as it is; sold: goods residents got.
export type ChainGroup = {
 comp: number; outside: boolean; need: number; crops: number; mill: number; retail: number;
 local: number; cropsIn: number; imported: number; exported: number; cropsOut: number; sold: number;
};
// City totals of the same, plus fed: the share of need that was met (1 with nobody to supply).
export type ChainStats = Omit<ChainGroup, 'comp' | 'outside'> & { fed: number };
export const FLOW_KEYS = ['need', 'crops', 'mill', 'retail', 'local', 'cropsIn', 'imported', 'exported', 'cropsOut', 'sold'] as const;
export const noChain = (): ChainStats => ({ need: 0, crops: 0, mill: 0, retail: 0, local: 0, cropsIn: 0, imported: 0, exported: 0, cropsOut: 0, sold: 0, fed: 1 });
export type ChainRole = { need: number; crops: number; mill: number; retail: number };
// What each building puts into or takes from the chain at its current occupancy.
export function chainRole(k: Commodity, b: Pick<Building, 'w' | 'd' | 'floors' | 'kind' | 'occ'>): ChainRole {
 const z = ZONE_OF[b.kind], u = uses(b), o = b.occ ?? 1;
 return {
  need: u.r*o*k.perPerson,
  crops: z===k.raw.zone ? b.w*b.d*k.raw.perTile*o : 0,
  mill: z===k.proc.zone ? u.i*o*k.proc.perJob : 0,
  retail: u.c*o*k.retailPerJob,
 };
}
export type ChainBalance = {
 groups: ChainGroup[]; stats: ChainStats;
 // per building id: its network's index in groups, and how well its stage is supplied (0..1): homes how well supplied they
 // are, shops how stocked, processors how much of their capacity has raw material, raw sites how much of their harvest is used.
 group: Map<number, number>; share: Map<number, number>;
};
// comp: road component per tile (roadComponents); access: nearest road per tile; gate: road tile → reaches a gate.
// canImport: the city can pay for imports (money above zero).
export function chainBalance(k: Commodity, city: City, comp: Int32Array, access: Int32Array, gate: (road: number) => boolean, canImport: boolean): ChainBalance {
 const index = new Map<number, number>(), groups: ChainGroup[] = [], group = new Map<number, number>(), share = new Map<number, number>();
 const ids = [...city.buildings.keys()].sort((a, b) => a-b), roles = new Map<number, ChainRole>();
 for (const id of ids) {
  const b = city.buildings.get(id)!; if (!ZONE_OF[b.kind]) continue;
  const r = chainRole(k, b); if (!r.need && !r.crops && !r.mill && !r.retail) continue;
  const road = buildingAccess(city, b, access), c = road >= 0 ? comp[road] : -1;
  let g = index.get(c);
  if (g === undefined) { g = groups.length; index.set(c, g); groups.push({ comp: c, outside: road >= 0 && gate(road), need: 0, crops: 0, mill: 0, retail: 0, local: 0, cropsIn: 0, imported: 0, exported: 0, cropsOut: 0, sold: 0 }); }
  const G = groups[g]; G.need += r.need; G.crops += r.crops; G.mill += r.mill; G.retail += r.retail;
  group.set(id, g); roles.set(id, r);
 }
 const stats = noChain();
 for (const g of groups) {
  // A network with a way out keeps its processors busy on bought raw material, then buys whatever goods its shops still lack.
  const trade = g.outside && canImport;
  g.cropsIn = trade ? Math.max(0, g.mill-g.crops) : 0;
  g.local = Math.min(g.crops+g.cropsIn, g.mill);
  const want = Math.min(g.need, g.retail);
  g.imported = trade ? Math.max(0, want-g.local) : 0;
  g.sold = Math.min(want, g.local+g.imported);
  if (g.outside) { g.exported = Math.max(0, g.local-g.sold); g.cropsOut = Math.max(0, g.crops-g.mill); }
  for (const f of FLOW_KEYS) stats[f] += g[f];
 }
 stats.fed = stats.need > 0 ? stats.sold/stats.need : 1;
 for (const [id, r] of roles) {
  const g = groups[group.get(id)!], want = Math.min(g.need, g.retail), supplied = g.local+g.imported;
  // A mixed-use building is judged as a home (its residents' supply); its shops show up in the network's figures.
  const s = r.need ? g.sold/g.need
   : r.retail ? (want ? Math.min(1, supplied/want) : 1)
   : r.mill ? Math.min(1, (g.crops+g.cropsIn)/g.mill)
   : g.outside ? 1 : g.crops ? Math.min(1, g.mill/g.crops) : 1;
  share.set(id, s);
 }
 return { groups, stats, group, share };
}
// Whether a network's shops are short of stock (as opposed to short of shops): they cannot sell all residents want.
export const supplyShort = (g: Pick<ChainGroup, 'local' | 'imported' | 'need' | 'retail'>) => g.local+g.imported < Math.min(g.need, g.retail)-1e-6;
// Daily trade money: imports cost (goods more than raw material), exports earn (goods more than raw material).
export const chainTrade = (k: Commodity, s: Pick<ChainStats, 'cropsIn' | 'imported' | 'exported' | 'cropsOut'>) => ({
 imports: s.imported*k.price.goodIn+s.cropsIn*k.price.rawIn, exports: s.exported*k.price.goodOut+s.cropsOut*k.price.rawOut,
});
// Demand pulls from the chain (shared by computeDemand and the demand tooltip): retail short of need lifts commercial demand;
// raw material short of need favours raw sites; raw material beyond processing capacity favours processors. Each is a gap over
// need, weighted by gap. Gaps only lift: a city without raw sites keeps its processors (they run on bought raw material), it
// just gets no push toward more.
export function chainGaps(k: Commodity, s: Pick<ChainStats, 'need' | 'crops' | 'mill' | 'retail'>) {
 const per = Math.max(k.floor, s.need), cl = (v: number) => Math.max(-1, Math.min(1, v));
 return {
  retail: cl(Math.max(0, s.need-s.retail)/per)*k.gap,
  farm: cl(Math.max(0, s.need-s.crops)/per)*k.gap,
  mill: cl(Math.max(0, Math.min(s.need, s.crops)-s.mill)/per)*k.gap,
 };
}
