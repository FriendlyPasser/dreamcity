// Food and the supply chain (#53 part two): farms grow crops, workshops turn them into food, shops sell it, residents eat it.
// Pure and deterministic. Balanced per road network, the way service load is pooled per catchment (#27): within one network
// every stage feeds the next, with no trucks or stock. A network that reaches a city gate trades: it imports food it is short of
// (while the city can pay) and exports what it cannot use.
import { City, ZONE_OF, uses, type Building } from './core';
import { buildingAccess } from './traffic';
// perPerson: food a resident eats a day. farmPerTile: crops a fully staffed farm tile grows a day (a 2×2 farm feeds ~120).
// millPerJob: crops a workshop job turns into food a day (a 2×2 one-floor workshop ≈ 3.3 farms). shopPerJob: food a shop job
// sells a day (a 2×2 one-floor shop serves ~120). Calibrated against jobs, not the issue's first guess (a farm feeding 30–40):
// at that rate feeding 100 residents took ~78 farm and workshop jobs from their ~55 workers. Now it takes ~20, about three
// quarters of the industrial share the demand model expects (DEMAND.industry), so a fed city still has room for tech parks.
// Prices are money per unit; buying crops to export the food leaves workshops a thin margin (about their own tax), local
// farms make self-sufficiency pay, and imported food costs double what exported food earns. hunger: mood lost by a home that gets no food at all. gap / floor: demand weights.
export const FOOD = {
 perPerson: 1, farmPerTile: 30, millPerJob: 10, shopPerJob: 10,
 importPrice: .02, importCrop: .008, exportFood: .01, exportCrop: .004, hunger: .25, gap: .6, floor: 40,
} as const;
// One road network's day. comp: its road component (-1: buildings with no road at all). outside: it reaches a gate.
// need: food residents want; crops / mill / retail: what farms grow, workshops can process and shops can sell. local: food
// made here; cropsIn: crops bought for workshops with spare capacity; imported / exported: food bought from and sold to the
// outside; cropsOut: unprocessed crops sold raw; sold: food residents got.
export type FoodGroup = {
 comp: number; outside: boolean; need: number; crops: number; mill: number; retail: number;
 local: number; cropsIn: number; imported: number; exported: number; cropsOut: number; sold: number;
};
// City totals of the same, plus fed: the share of food need that was met (1 with nobody to feed).
export type FoodStats = Omit<FoodGroup, 'comp' | 'outside'> & { fed: number };
export const noFood = (): FoodStats => ({ need: 0, crops: 0, mill: 0, retail: 0, local: 0, cropsIn: 0, imported: 0, exported: 0, cropsOut: 0, sold: 0, fed: 1 });
// What each building puts into or takes from the chain at its current occupancy.
export function foodRole(b: Pick<Building, 'w' | 'd' | 'floors' | 'kind' | 'occ'>) {
 const z = ZONE_OF[b.kind], u = uses(b), o = b.occ ?? 1;
 return {
  need: u.r*o*FOOD.perPerson,
  crops: z===8 ? b.w*b.d*FOOD.farmPerTile*o : 0,
  mill: z===3 ? u.i*o*FOOD.millPerJob : 0,
  retail: u.c*o*FOOD.shopPerJob,
 };
}
export type FoodBalance = {
 groups: FoodGroup[]; stats: FoodStats;
 // per building id: its network's index in groups, and how well its stage is supplied (0..1): homes how fed they are, shops
 // how stocked, workshops how much of their capacity has crops, farms how much of their harvest finds a use.
 group: Map<number, number>; share: Map<number, number>;
};
// comp: road component per tile (roadComponents); access: nearest road per tile; gate: road tile → reaches a gate.
// canImport: the city can pay for imports (money above zero).
export function foodBalance(city: City, comp: Int32Array, access: Int32Array, gate: (road: number) => boolean, canImport: boolean): FoodBalance {
 const index = new Map<number, number>(), groups: FoodGroup[] = [], group = new Map<number, number>(), share = new Map<number, number>();
 const ids = [...city.buildings.keys()].sort((a, b) => a-b), roles = new Map<number, ReturnType<typeof foodRole>>();
 for (const id of ids) {
  const b = city.buildings.get(id)!; if (!ZONE_OF[b.kind]) continue;
  const r = foodRole(b); if (!r.need && !r.crops && !r.mill && !r.retail) continue;
  const road = buildingAccess(city, b, access), c = road >= 0 ? comp[road] : -1;
  let g = index.get(c);
  if (g === undefined) { g = groups.length; index.set(c, g); groups.push({ comp: c, outside: road >= 0 && gate(road), need: 0, crops: 0, mill: 0, retail: 0, local: 0, cropsIn: 0, imported: 0, exported: 0, cropsOut: 0, sold: 0 }); }
  const G = groups[g]; G.need += r.need; G.crops += r.crops; G.mill += r.mill; G.retail += r.retail;
  group.set(id, g); roles.set(id, r);
 }
 const stats = noFood();
 for (const g of groups) {
  // A network with a way out keeps its workshops busy on bought crops, then buys whatever food its shops still lack.
  const trade = g.outside && canImport;
  g.cropsIn = trade ? Math.max(0, g.mill-g.crops) : 0;
  g.local = Math.min(g.crops+g.cropsIn, g.mill);
  const want = Math.min(g.need, g.retail);
  g.imported = trade ? Math.max(0, want-g.local) : 0;
  g.sold = Math.min(want, g.local+g.imported);
  if (g.outside) { g.exported = Math.max(0, g.local-g.sold); g.cropsOut = Math.max(0, g.crops-g.mill); }
  for (const k of ['need', 'crops', 'mill', 'retail', 'local', 'cropsIn', 'imported', 'exported', 'cropsOut', 'sold'] as const) stats[k] += g[k];
 }
 stats.fed = stats.need > 0 ? stats.sold/stats.need : 1;
 for (const [id, r] of roles) {
  const g = groups[group.get(id)!], want = Math.min(g.need, g.retail), supplied = g.local+g.imported;
  // A mixed-use building is judged as a home (its residents' food); its shops show up in the network's figures.
  const s = r.need ? g.sold/g.need
   : r.retail ? (want ? Math.min(1, supplied/want) : 1)
   : r.mill ? Math.min(1, (g.crops+g.cropsIn)/g.mill)
   : g.outside ? 1 : g.crops ? Math.min(1, g.mill/g.crops) : 1;
  share.set(id, s);
 }
 return { groups, stats, group, share };
}
// Daily trade money: imports cost (food more than crops), exports earn (food more than raw crops).
export const tradeMoney = (s: Pick<FoodStats, 'cropsIn' | 'imported' | 'exported' | 'cropsOut'>) => ({
 imports: s.imported*FOOD.importPrice+s.cropsIn*FOOD.importCrop, exports: s.exported*FOOD.exportFood+s.cropsOut*FOOD.exportCrop,
});
// Demand pulls from the chain (shared by computeDemand and the demand tooltip): retail short of need lifts commercial demand;
// crops short of need favour farms; crops beyond processing capacity favour workshops. Each is a gap over need, weighted by gap.
// Gaps only lift: a city without farms keeps its workshops (they run on bought crops), it just gets no push toward more.
export function foodGaps(s: Pick<FoodStats, 'need' | 'crops' | 'mill' | 'retail'>) {
 const per = Math.max(FOOD.floor, s.need), cl = (v: number) => Math.max(-1, Math.min(1, v));
 return {
  retail: cl(Math.max(0, s.need-s.retail)/per)*FOOD.gap,
  farm: cl(Math.max(0, s.need-s.crops)/per)*FOOD.gap,
  mill: cl(Math.max(0, Math.min(s.need, s.crops)-s.mill)/per)*FOOD.gap,
 };
}
