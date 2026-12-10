// Commodity chains (#103). One balancing framework, parameterized per commodity: raw material grows on one zone (or, for
// parts, only comes from outside), a processing zone turns it into goods, shops sell the goods, residents use them.
// Pure and deterministic. Balanced per road network. In the simulation, processors use only their delivered stock; the
// raw material ordered today goes onto trucks in rawfreight.ts. A network that reaches a city gate can import goods it is short
// of (while the city can pay) and exports what it cannot use. Step 2 runs three chains (chains.ts): food, daily goods and
// appliances. Workshops process two of them and split their capacity between them (see economy).
import { City, ZONE_OF, uses, type Building } from './core';
import { dotAge, readAge } from './age';
import { buildingAccess } from './traffic';
import { retailRoutes, type RetailRoutes } from './shopping';
import { applianceWealthScale, wealthTierOf } from './wealth';

// The numbers that make one chain. perPerson: units a resident wants a day. homes: the zones whose residents want it (demand
// tiers). raw: the zone that grows the raw material and how much a fully staffed tile grows a day; null when it can only be
// imported. proc: the zone that processes it and how much one of its jobs turns into goods a day. retailPerJob: goods a shop
// job sells a day. price: money per unit for goods and raw material bought from (In) and sold to (Out) the outside, and
// (#103 step 3) inside the city: shelf, what residents pay for goods made in town; gate, what shops pay a local processor;
// farm, what a processor pays a local raw site. Shops and processors pay for what they buy, imports included (wages.ts).
// short: mood a home loses when it gets none at all. gap / floor: demand weights (see chainGaps).
// keys: its blocker keys (residents short, shops short of stock, processors short of raw material, goods bought from outside).
// words: how the chain is named on cards, tips and hints, so every chain reads the same way.
export type Commodity = {
 id: string;
 perPerson: number;
 ageWeights?: readonly [number, number, number];
 homes: readonly number[];
 raw: { zone: number; perTile: number } | null;
 proc: { zone: number; perJob: number };
 retailPerJob: number;
 price: { goodIn: number; rawIn: number; goodOut: number; rawOut: number; shelf: number; gate: number; farm: number };
 short: number; gap: number; floor: number;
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
// heldIn / heldOut (#103 step 4): goods and raw material the network's freight cap kept out (imports that could not come in,
// exports that could not leave). ship: the network's freight discount, 0..1 (a depot or a dock, see freight.ts).
export type ChainGroup = {
 comp: number; outside: boolean; want: number; need: number; raw: number; proc: number; rawOrder: number; retail: number;
 local: number; rawIn: number; imported: number; exported: number; rawOut: number; sold: number; heldIn: number; heldOut: number; ship: number;
 ordered?: number;
};
// City totals of the same, plus fed: the share of want that was met (1 with nobody to supply).
export type ChainStats = Omit<ChainGroup, 'comp' | 'outside' | 'ship' | 'rawOrder' | 'ordered'> & { fed: number };
export const FLOW_KEYS = ['want', 'need', 'raw', 'proc', 'retail', 'local', 'rawIn', 'imported', 'exported', 'rawOut', 'sold', 'heldIn', 'heldOut'] as const;
export const noChain = (): ChainStats => ({ want: 0, need: 0, raw: 0, proc: 0, retail: 0, local: 0, rawIn: 0, imported: 0, exported: 0, rawOut: 0, sold: 0, heldIn: 0, heldOut: 0, fed: 1 });
export type ChainRole = { need: number; raw: number; proc: number; retail: number };
type RoleBuilding = Pick<Building, 'w' | 'd' | 'floors' | 'kind' | 'occ' | 'age' | 'wealth'>;
// What each building puts into or takes from the chain at its current occupancy. proc is the building's full capacity; a
// workshop shared with another chain gives this one only its split (ChainBalance.role holds the split values).
export function chainRole(k: Commodity, b: RoleBuilding): ChainRole {
 return chainRoleOf(k, b, ZONE_OF[b.kind], uses(b), b.occ ?? 1, readAge(b));
}
function chainRoleOf(k: Commodity, b: RoleBuilding, z: number, u: ReturnType<typeof uses>, o: number, age: ReturnType<typeof readAge> | undefined, staffing = o): ChainRole {
 const ageScale = k.ageWeights && age ? dotAge(age, k.ageWeights) : 1;
 const homeScale = k.homes.includes(z) ? (k.id === 'appl' ? applianceWealthScale(z, wealthTierOf(b)) : 1) : 0;
 return {
  need: homeScale*u.r*o*k.perPerson*ageScale,
  raw: k.raw && z===k.raw.zone ? b.w*b.d*k.raw.perTile*staffing : 0,
  proc: z===k.proc.zone ? u.i*staffing*k.proc.perJob : 0,
  retail: u.c*staffing*k.retailPerJob,
 };
}
export type ChainBalance = {
 groups: ChainGroup[]; stats: ChainStats;
 // per building id: its network's index in groups, how well its stage is supplied (0..1): homes how well supplied they
 // are, shops how stocked, processors how much of their capacity has raw material, raw sites how much of their harvest is
 // used; and its role in this chain (proc after the split).
 group: Map<number, number>; share: Map<number, number>; role: Map<number, ChainRole>;
 made: Map<number, number>; orders: Map<number, number>; spend?: Map<number, number>;
 sales: Map<number, number>; customers: Map<number, number>; purchases: Map<number, number>;
};
const blank = (comp: number, outside: boolean, ship: number): ChainGroup => ({ comp, outside, want: 0, need: 0, raw: 0, proc: 0, rawOrder: 0, retail: 0, local: 0, rawIn: 0, imported: 0, exported: 0, rawOut: 0, sold: 0, heldIn: 0, heldOut: 0, ship });
// A road network's freight (#103 step 4, freight.ts): cap, the goods and raw material a day that may come in through its way out
// and, separately, go out; ship, its freight discount (0..1).
export type Materials = Partial<Record<ChainId, number>>;
export type ExtraRaw = ReadonlyMap<number, Materials>;
export type NetFreight = { cap: number; ship: number };
// comp: road component per tile (roadComponents); access: nearest road per tile; gate: road tile → reaches a gate.
// canImport: the city can pay for imports (money above zero).
// afford (#103 step 3): per home, the share of its want of each chain (in chains order) its income pays for; homes not listed
// pay for all of it. A home's share is then what it got of its whole want.
// Every chain is balanced on the same networks. Chains that process in the same zone (workshops: food and daily goods) split
// each network's capacity by how much of each raw material the network grows; with none grown at all, by how much of each
// its residents want. Recycled raw supplements those weights where imports can fill gaps. A chain whose raw material only
// comes from outside (parts) makes nothing on a network without a gate.
// freight (#103 step 4): per road component, its freight cap and discount; a network not listed trades without a cap. Every
// chain on a network shares its cap: when the day's imports (goods and raw material) are more than the cap, each is cut by the
// same share, and the same for exports.
// staffing: per-workplace share of production capacity after assigning workers. Without a reading, use occupancy.
export type LocalRoads = { comp: Int32Array; access: Int32Array };
type RetailAllocation = {
 routes: RetailRoutes; groups: Int32Array; need: Float64Array; stock: Float64Array; sells: Uint8Array; ordered: number[];
 remaining: Float64Array; sold: number[];
};
const allocations = new WeakMap<ChainBalance, RetailAllocation>();
function sameValues(a: ArrayLike<number>, b: ArrayLike<number>) {
 if (a.length !== b.length) return false;
 for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
 return true;
}
export function economy(chains: readonly Commodity[], city: City, comp: Int32Array, access: Int32Array, gate: (road: number) => boolean, canImport: boolean, afford?: Map<number, number[]>, freight?: Map<number, NetFreight>, extraRaw?: ExtraRaw, localRoads?: LocalRoads, delivered?: ExtraRaw, staffing?: ReadonlyMap<number, number>, routes: RetailRoutes = retailRoutes(city, localRoads?.access ?? access, access), reuseRetail?: readonly ChainBalance[], cash?: ReadonlyMap<number, number>): ChainBalance[] {
 const index = new Map<number, number>(), nets: { comp: number; outside: boolean }[] = [];
 const supplement: number[][] = [], stock: number[][] = [];
 const out: ChainBalance[] = chains.map(() => ({ groups: [], stats: noChain(), group: new Map(), share: new Map(), role: new Map(), made: new Map(), orders: new Map(), sales: new Map(), customers: new Map(), purchases: new Map() }));
 const frontageCount = routes.fronts.length;
 const retailGroups = new Int32Array(frontageCount).fill(-1), retailRoles = chains.map(() => ({
  need: new Float64Array(frontageCount), stock: new Float64Array(frontageCount), sells: new Uint8Array(frontageCount),
 }));
 const processors = chains.map(() => [] as { id: number; role: ChainRole; group: number; available: number; capacity: number }[]);
 const roles: (ChainRole | undefined)[] = new Array(chains.length);
 const ids = [...city.buildings.keys()].sort((a, b) => a-b);
 for (const id of ids) {
  const b = city.buildings.get(id)!, z = ZONE_OF[b.kind], extra = extraRaw?.size ? extraRaw.get(id) : undefined;
  if (!z && !extra) continue;
  const u = uses(b), age = u.r > 0 ? readAge(b) : undefined, o = b.occ ?? 1, activity = staffing?.get(id);
  let active = false;
  for (let k = 0; k < chains.length; k++) {
   const chain = chains[k], supplement = extra?.[chain.id as ChainId] ?? 0;
   if (!u.c && !(u.r && chain.homes.includes(z)) && chain.raw?.zone !== z && chain.proc.zone !== z && !supplement) {
    roles[k] = undefined;
    continue;
   }
   const r = chainRoleOf(chain, b, z, u, o, age, activity);
   r.raw += supplement;
   const used = !!(r.need || r.raw || r.proc || r.retail) || (activity !== undefined && (chain.raw?.zone === z || chain.proc.zone === z || u.c > 0));
   roles[k] = used ? r : undefined; active ||= used;
  }
  if (!active) continue;
  const road = buildingAccess(city, b, access);
  let c = road >= 0 ? comp[road] : -1;
  if (road < 0 && localRoads) {
   const walk = buildingAccess(city, b, localRoads.access);
   if (walk >= 0) c = -2-localRoads.comp[walk];
  }
  let g = index.get(c);
  if (g === undefined) { g = nets.length; index.set(c, g); nets.push({ comp: c, outside: road >= 0 && gate(road) }); supplement.push(chains.map(() => 0)); stock.push(chains.map(() => 0)); for (const o of out) o.groups.push(blank(c, nets[g].outside, freight?.get(c)?.ship ?? 0)); }
  const homeFunds = afford?.get(id), materials = delivered?.get(id);
  const frontage = routes.index.get(id);
  if (frontage !== undefined) retailGroups[frontage] = g;
  for (let k = 0; k < roles.length; k++) {
   const r = roles[k]; if (!r) continue;
   const result = out[k], G = result.groups[g];
   const need = r.need*(homeFunds?.[k] ?? 1);
   G.want += r.need; G.need += need; G.raw += r.raw; G.proc += r.proc; G.retail += r.retail;
   if (frontage !== undefined) {
    retailRoles[k].need[frontage] = need;
    retailRoles[k].stock[frontage] = r.retail;
    retailRoles[k].sells[frontage] = Number(!!r.retail || !!r.need);
   }
   supplement[g][k] += extra?.[chains[k].id as ChainId] ?? 0;
   if (r.proc) {
    const available = materials?.[chains[k].id as ChainId] ?? 0;
    stock[g][k] += available;
    processors[k].push({ id, role: r, group: g, available, capacity: r.proc });
   }
   result.group.set(id, g); result.role.set(id, r);
  }
 }
 const reachableNeed = localRoads && out.map(o => o.groups.map(g => g.need));
 if (reachableNeed) {
  const { buyers, sellers } = routes;
  for (let ci = 0; ci < chains.length; ci++) {
   const { need, stock } = retailRoles[ci], seen = new Map<number, Set<number>>();
   for (let i = 0; i < buyers.length; i++) {
    const buyer = buyers[i], seller = sellers[i], to = retailGroups[seller];
    if (!need[buyer] || !stock[seller] || retailGroups[buyer] === to) continue;
    let groups = seen.get(buyer);
    if (!groups) seen.set(buyer, groups = new Set());
    if (groups.has(to)) continue;
    groups.add(to);
    reachableNeed[ci][to] += need[buyer];
   }
  }
 }
 const shopDemand = localRoads && out.map(o => o.groups.map(() => 0));
 const shopSupply = localRoads && out.map((o, ci) => o.groups.map((g, gi) => g.outside && canImport ? Infinity :
  Math.min(g.proc, delivered ? stock[gi][ci] : g.raw)));
 const forecastShops = (capped?: boolean[]) => {
  if (!shopDemand || !shopSupply) return;
  const { buyers, sellers, walks } = routes;
  out.forEach((o, ci) => {
   const homes = retailRoles[ci].need.slice(), shelves = retailRoles[ci].stock.slice();
   const supply = shopSupply[ci].slice();
   const cappedHomes = capped && homes.slice(), cappedShelves = capped && shelves.slice();
   const cappedSupply = capped && supply.map((s, gi) => capped[gi] ? o.groups[gi].ordered! : s);
   const missed = capped && new Uint8Array(homes.length);
   for (let i = 0; i < buyers.length; i++) {
    const buyer = buyers[i], seller = sellers[i], gi = retailGroups[seller];
    const across = retailGroups[buyer] !== gi;
    if (gi < 0 || (across && !walks[i])) continue;
    const units = homes[buyer] && shelves[seller] ? Math.min(homes[buyer], shelves[seller], supply[gi]) : 0;
    if (units) {
     homes[buyer] -= units;
     shelves[seller] -= units;
     supply[gi] -= units;
     if (!capped) shopDemand[ci][gi] += units;
    }
    if (!cappedSupply || !cappedHomes || !cappedShelves || !missed) continue;
    const want = Math.min(cappedHomes[buyer], cappedShelves[seller]);
    const stocked = Math.min(want, cappedSupply[gi]);
    if (stocked) {
     cappedHomes[buyer] -= stocked;
     cappedShelves[seller] -= stocked;
     cappedSupply[gi] -= stocked;
    }
    if (capped?.[gi] && stocked < units && stocked < want) missed[buyer] |= across ? 2 : 1;
    if (stocked > units && (missed[buyer] & (across ? 3 : 2))) shopDemand[ci][gi] += stocked-units;
   }
  });
 };
 forecastShops();
 // Split shared processing capacity, network by network.
 const split = nets.map(() => chains.map(() => 1));
 const zones = new Set(chains.map(k => k.proc.zone));
 const splitProcessing = () => {
  for (const z of zones) {
   const ks = chains.map((k, i) => k.proc.zone === z ? i : -1).filter(i => i >= 0); if (ks.length < 2) continue;
   nets.forEach((_, g) => {
    const raw = ks.map(i => out[i].groups[g].raw), need = ks.map(i => shopDemand ? shopDemand[i][g] : out[i].groups[g].need);
    const extra = ks.map(i => supplement[g][i]), primary = raw.map((v, j) => Math.max(0, v-extra[j]));
    const base = primary.some(v => v > 0) ? primary : need.some(v => v > 0) ? need : ks.map(() => 1);
    const forecast = nets[g].outside && canImport ? base.map((v, j) => v+extra[j]) : raw.some(v => v > 0) ? raw : base;
    const w = forecast.map((v, j) => v || stock[g][ks[j]]), sum = w.reduce((a, v) => a+v, 0);
    ks.forEach((i, j) => { split[g][i] = w[j]/sum; out[i].groups[g].proc *= w[j]/sum; });
   });
  }
 };
 const share = (total: number[]) => nets.map((n, gi) => { const cap = freight?.get(n.comp)?.cap; return cap === undefined || total[gi] <= cap ? 1 : cap/total[gi]; });
 const applyWholesale = () => {
  splitProcessing();
  const inTotal = nets.map(() => 0);
  chains.forEach((_, ci) => {
   const o = out[ci];
   for (const { id, role: r, group: gi, available } of processors[ci]) {
    const g = o.groups[gi];
    r.proc *= split[gi][ci];
    const made = Math.min(r.proc, available);
    if (delivered) { o.made.set(id, made); g.local += made; }
    const order = delivered && g.comp < 0 ? 0 : Math.max(0, r.proc-(available-made));
    if (order > 0) { o.orders.set(id, order); g.rawOrder += order; }
   }
   o.groups.forEach((g, gi) => {
    // A network with a way out keeps its processors busy on bought raw material, then buys whatever goods its shops still lack.
    const trade = g.outside && canImport;
    g.rawIn = trade ? Math.max(0, g.rawOrder-g.raw) : 0;
    const local = delivered ? g.local : Math.min(g.raw+g.rawIn, g.proc);
    g.imported = trade ? Math.max(0, Math.min(reachableNeed ? reachableNeed[ci][gi] : g.need, g.retail)-local) : 0;
    inTotal[gi] += g.rawIn+g.imported;
   });
  });
  // The freight cap (#103 step 4): imports above it stay outside, every chain cut by the same share; then exports the same way.
  let fin = share(inTotal);
  const setOrder = (g: ChainGroup, ci: number, gi: number) => {
   if (!delivered) g.local = Math.min(g.raw+g.rawIn, g.proc);
   g.ordered = Math.min(Math.min(reachableNeed ? reachableNeed[ci][gi] : g.need, g.retail), g.local+g.imported);
 };
 const limited = fin.map(f => f < 1);
 if (limited.some(Boolean)) {
  const remainingCash = cash && Float64Array.from(routes.fronts, f => cash.get(f.id) ?? Infinity);
  const { buyers, sellers, runs, walks } = routes;
  const retailDemand = (ci: number) => {
   const o = out[ci], { need, stock } = retailRoles[ci];
   if (!remainingCash && !o.groups.some((g, gi) => limited[gi] && g.imported > 0)) return;
   o.groups.forEach((g, gi) => setOrder(g, ci, gi));
   const homes = need.slice(), shops = stock.slice(), sold = o.groups.map(() => 0);
   const prices = remainingCash && o.groups.map(g => shelfPrice(chains[ci], g));
   const target = !remainingCash && o.groups.length === 1 ? o.groups[0].ordered! : Infinity;
   for (let r = 1; r < runs.length && sold[0] < target; r++) {
    const start = runs[r-1], buyer = buyers[start], buyerGroup = retailGroups[buyer];
    let want = homes[buyer];
    for (let i = start; i < runs[r] && want; i++) {
     const seller = sellers[i], gi = retailGroups[seller];
     if (!shops[seller] || (gi !== buyerGroup && !(localRoads && walks[i]))) continue;
     const price = prices ? prices[gi] : 0;
     const payable = prices && remainingCash ? remainingCash[buyer]/price : Infinity;
     const units = Math.min(want, shops[seller], Math.max(0, o.groups[gi].ordered!-sold[gi]), payable);
     if (!units) continue;
     sold[gi] += units; shops[seller] -= units; want -= units;
     if (remainingCash) remainingCash[buyer] = Math.max(0, remainingCash[buyer]-units*price);
    }
    homes[buyer] = want;
   }
   o.groups.forEach((g, gi) => {
    if (limited[gi]) {
     const imported = Math.max(0, sold[gi]-g.local);
     inTotal[gi] -= g.imported-imported;
     g.imported = imported;
    }
   });
  };
  out.forEach((_, ci) => retailDemand(ci));
  fin = share(inTotal);
 }
 chains.forEach((_, ci) => out[ci].groups.forEach((g, gi) => {
  const f = fin[gi]; g.heldIn = f < 1 ? (g.rawIn+g.imported)*(1-f) : 0;
  if (f < 1) { g.rawIn *= f; g.imported *= f; }
  setOrder(g, ci, gi);
 }));
 return limited;
 };
 let limited = applyWholesale();
 const hasHeldImports = shopDemand && limited.map((cap, gi) => cap && out.some(o => o.groups[gi].heldIn > 0));
 if (hasHeldImports && hasHeldImports.some(Boolean) && routes.buyers.some((buyer, i) => {
  const seller = routes.sellers[i], group = retailGroups[seller];
  return routes.walks[i] && retailGroups[buyer] !== group;
 })) {
  const originalDemand = shopDemand.map(d => d.slice());
  forecastShops(hasHeldImports);
  if (shopDemand.some((d, ci) => !sameValues(d, originalDemand[ci]))) {
   out.forEach((o, ci) => {
    o.made.clear(); o.orders.clear();
    o.groups.forEach(g => { g.proc = 0; g.local = 0; g.rawOrder = 0; });
    for (const p of processors[ci]) {
     p.role.proc = p.capacity;
     o.groups[p.group].proc += p.capacity;
    }
   });
   limited = applyWholesale();
  }
 }
 let remainingCash: Float64Array | undefined;
 if (cash) remainingCash = Float64Array.from(routes.fronts, f => cash.get(f.id) ?? Infinity);
 chains.forEach((chain, ci) => {
  const o = out[ci];
  const { need, stock, sells } = retailRoles[ci];
  const stocked = o.groups.map((g, gi) => {
   const order = Math.min(reachableNeed ? reachableNeed[ci][gi] : g.need, g.retail);
   return order ? Math.min(1, (g.local+g.imported)/order) : 0;
  });
  for (let i = 0; i < frontageCount; i++) {
   if (stock[i] && !limited[retailGroups[i]]) stock[i] *= stocked[retailGroups[i]];
  }
  const ordered = reuseRetail && !cash && !localRoads ? o.groups.map(g => g.ordered!) : undefined;
  const previous = reuseRetail?.[ci], saved = previous && allocations.get(previous);
  const reused = ordered && saved && saved.routes === routes && sameValues(saved.ordered, ordered) &&
   sameValues(saved.groups, retailGroups) && sameValues(saved.need, need) && sameValues(saved.stock, stock) && sameValues(saved.sells, sells);
  const remainingHome = reused ? saved.remaining : ordered ? need.slice() : need;
  if (reused) {
   o.purchases = previous!.purchases; o.sales = previous!.sales; o.customers = previous!.customers;
   o.groups.forEach((g, gi) => { g.sold = saved.sold[gi]; });
  } else {
   const prices = (remainingCash || localRoads) && o.groups.map(g => shelfPrice(chain, g));
   const remainingShop = ordered ? stock.slice() : stock;
   const customers = new Float64Array(frontageCount), sales = new Float64Array(frontageCount);
   const { buyers, sellers, runs } = routes;
   const runEnd = o.groups.some(g => g.need) ? runs.length : 0;
   for (let r = 1; r < runEnd; r++) {
    const start = runs[r-1], buyer = buyers[start];
    let want = remainingHome[buyer];
    if (!want) continue;
    const buyerGroup = retailGroups[buyer], end = runs[r];
    for (let i = start; i < end && want; i++) {
     const seller = sellers[i];
     const gi = retailGroups[seller];
     if (!sells[seller] || (gi !== buyerGroup && !(localRoads && routes.walks[i]))) continue;
     const g = o.groups[gi];
     customers[seller] += want;
     const stock = remainingShop[seller], available = g.ordered!-g.sold;
     if (!stock || available <= 0) continue;
     const price = prices?.[gi] ?? 0;
     const payable = price > 0 && remainingCash ? remainingCash[buyer]/price : Infinity;
     const units = Math.min(stock, want, available, payable);
     if (!units) continue;
     want -= units; remainingShop[seller] = stock-units;
     if (price > 0 && remainingCash) remainingCash[buyer] = Math.max(0, remainingCash[buyer]-units*price);
     if (localRoads) {
      const id = routes.fronts[buyer].id, spend = o.spend ??= new Map();
      spend.set(id, (spend.get(id) ?? 0)+units*price);
     }
     sales[seller] += units;
     o.purchases.set(i, units);
     g.sold += units;
    }
    remainingHome[buyer] = want;
   }
   for (let i = 0; i < frontageCount; i++) {
    if (customers[i]) o.customers.set(routes.fronts[i].id, customers[i]);
    if (sales[i]) o.sales.set(routes.fronts[i].id, sales[i]);
   }
  }
  if (ordered) allocations.set(o, reused ? saved : { routes, groups: retailGroups, need, stock, sells, ordered,
   remaining: remainingHome, sold: o.groups.map(g => g.sold) });
  for (const [id, r] of o.role) {
   const ix = routes.index.get(id)!;
   // A mixed-use building is judged as a home (its residents' supply); its shops show up in the network's figures.
   let s: number;
   if (r.need) s = (r.need*(afford?.get(id)?.[ci] ?? 1)-remainingHome[ix])/r.need;
   else {
    const gi = o.group.get(id)!, g = o.groups[gi];
    s = r.retail ? stocked[gi] || (g.need ? 0 : 1)
     : r.proc ? delivered ? o.made.get(id)!/r.proc : Math.min(1, (g.raw+g.rawIn)/g.proc)
     : r.raw ? (g.outside ? 1 : g.raw ? Math.min(1, g.rawOrder/g.raw) : 1)
     : 1; // a workshop whose whole capacity went to the other chain
   }
   if (r.proc && !delivered) {
    const g = o.groups[o.group.get(id)!];
    o.made.set(id, g.local*r.proc/g.proc);
   }
   o.share.set(id, s);
  }
 });
 const outTotal = nets.map(() => 0);
 for (const o of out) o.groups.forEach((g, gi) => {
  const imported = g.sold*importShare(g);
  g.imported = imported;
  if (!g.outside) return;
  g.exported = Math.max(0, g.local-(g.sold-imported));
  g.rawOut = Math.max(0, g.raw-g.rawOrder);
  outTotal[gi] += g.exported+g.rawOut;
 });
 const fout = share(outTotal);
 for (const o of out) {
  o.groups.forEach((g, gi) => {
   const f = fout[gi]; g.heldOut = f < 1 ? (g.exported+g.rawOut)*(1-f) : 0;
   if (f < 1) { g.exported *= f; g.rawOut *= f; }
   for (const key of FLOW_KEYS) o.stats[key] += g[key];
  });
  o.stats.fed = o.stats.want > 0 ? o.stats.sold/o.stats.want : 1;
 }
 return out;
}
// One chain on its own (no other chain shares its processors).
export const chainBalance = (k: Commodity, city: City, comp: Int32Array, access: Int32Array, gate: (road: number) => boolean, canImport: boolean) => economy([k], city, comp, access, gate, canImport)[0];
// The network's shelf price (#103 step 3): goods made in town sell at shelf; imported goods cost shops goodIn instead of gate,
// and PASS_ON of that difference reaches the shelf, so residents of an importing network pay a little more and its shops keep less.
export const PASS_ON = .5;
// Freight (#103 step 4): FREIGHT_SHARE of every price paid to or by the outside is freight. A network's discount (ship, from a
// depot or a dock) takes that share times ship off what it pays for imports and adds it to what it earns for exports.
export const FREIGHT_SHARE = .25;
export function tradePrice(k: Commodity, g?: { ship?: number }) {
 const d = (g?.ship ?? 0)*FREIGHT_SHARE, P = k.price;
 return { goodIn: P.goodIn*(1-d), rawIn: P.rawIn*(1-d), goodOut: P.goodOut*(1+d), rawOut: P.rawOut*(1+d) };
}
export const stockOrders = (g: Pick<ChainGroup, 'sold' | 'ordered'>) => g.ordered ?? g.sold;
export const importShare = (g: Pick<ChainGroup, 'sold' | 'local' | 'ordered'>) => {
 const orders = stockOrders(g);
 return orders > 0 ? Math.max(0, orders-g.local)/orders : 0;
};
export const shelfPrice = (k: Commodity, g: Pick<ChainGroup, 'sold' | 'local' | 'ordered' | 'ship'> | undefined) => k.price.shelf+(g ? importShare(g) : 0)*Math.max(0, tradePrice(k, g).goodIn-k.price.gate)*PASS_ON;
// Whether a network's shops are short of stock (as opposed to short of shops): they cannot sell all residents want.
export const supplyGap = (g: Pick<ChainGroup, 'local' | 'imported' | 'need' | 'retail' | 'ordered'>) => Math.max(0, Math.min(g.need, g.retail)-(g.ordered ?? g.local+g.imported));
export const supplyShort = (g: Parameters<typeof supplyGap>[0]) => supplyGap(g) > 1e-6;
// Daily trade money: imports cost (goods more than raw material), exports earn (goods more than raw material).
// With a network's discount (ship) when given one (#103 step 4).
export const chainTrade = (k: Commodity, s: Pick<ChainStats, 'rawIn' | 'imported' | 'exported' | 'rawOut'> & { ship?: number }) => {
 const P = tradePrice(k, s);
 return { imports: s.imported*P.goodIn+s.rawIn*P.rawIn, exports: s.exported*P.goodOut+s.rawOut*P.rawOut };
};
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
