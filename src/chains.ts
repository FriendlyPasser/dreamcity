// The three commodity chains (#103 step 2) and what the simulation reads from them together.
//   食物   作物 · 农田      → 工坊   → 食品      every home
//   日用品 木材 · 林场      → 工坊   → 家具杂货  medium density, mixed-use and high density
//   电器   零件 · 只能进口  → 科技园 → 电器      high density
// Workshops process crops and wood and split their capacity between the two (goods.ts economy). Tech parks only assemble
// imported parts, so a network without a city gate gets no appliances made. Shops sell all three (one shop job sells each
// chain's retailPerJob, ten resident-days of supply, so the same shops serve every tier).
import { zh } from './i18n';
import { economy, chainGaps, chainTrade, type ChainBalance, type ChainId, type ChainStats, type Commodity, type NetFreight, type ExtraRaw, type LocalRoads, type FleetMarket } from './goods';
import { FOOD_CHAIN } from './food';
import type { RetailRoutes } from './shopping';
import type { City } from './core';
import { UNIVERSITY, workingUniversity } from './university';
import { fullStaff } from './publicwork';
// Daily goods: perPerson .5 a day; a 2×2 林场 grows 15 a tile (60 a day, ~120 medium-density residents) with 8 jobs, fewer than
// a farm's 12. Workshops turn wood into goods at food's rate. Prices (#103 step 3): residents pay .26 a unit made in town,
// shops pay a workshop .14, a workshop pays .06 for wood; imported goods .19 and wood .09 (freight). short .06: a home with
// none at all loses .06 mood (under a third of food's .25, #103).
export const DAILY_CHAIN: Commodity = {
 id: 'daily', perPerson: .5, ageWeights: [0.45, 1.25, 0.65], homes: [1, 5, 6],
 raw: { zone: 9, perTile: 15 }, proc: { zone: 3, perJob: 10 }, retailPerJob: 5,
 price: { goodIn: .19, rawIn: .09, goodOut: .12, rawOut: .04, shelf: .26, gate: .14, farm: .06 },
 short: .06, gap: .5, floor: 40,
 keys: { short: 'noDaily', stock: 'noDailyStock', raw: 'noWood', imports: 'dailyImports' },
 words: { name: zh('日用品'), goods: zh('家具杂货'), raw: zh('木材'), rawSite: zh('林场'), rawZone: zh('林业区'), procSite: zh('工坊'), procZone: zh('工业区'), unit: zh('件'), out: zh('缺日用品'), short: zh('缺日用品') },
};
// Appliances: perPerson .2 a day for high-density homes. Parts only come from outside (raw null); a tech-park job assembles 2 a
// day, so a 2×2 one-floor park (16 jobs) makes 32, enough for ~160 residents, and its surplus is the best-paying export
// (since #103 step 3: .48 a unit against .1 of parts; shops pay .5 for one made in town, residents .65). short .04.
export const APPL_CHAIN: Commodity = {
 id: 'appl', perPerson: .2, ageWeights: [0.35, 1.30, 0.55], homes: [5],
 raw: null, proc: { zone: 7, perJob: 2 }, retailPerJob: 2,
 price: { goodIn: .6, rawIn: .1, goodOut: .48, rawOut: 0, shelf: .65, gate: .5, farm: 0 },
 short: .04, gap: .5, floor: 40,
 keys: { short: 'noAppl', stock: 'noApplStock', raw: 'noParts', imports: 'applImports' },
 words: { name: zh('电器'), goods: zh('电器'), raw: zh('零件'), rawSite: zh('城外'), rawZone: '', procSite: zh('科技园'), procZone: zh('科技园区'), unit: zh('台'), out: zh('缺电器'), short: zh('缺电器') },
};
export type Chain = Commodity & { id: ChainId };
export const CHAINS = [FOOD_CHAIN, DAILY_CHAIN, APPL_CHAIN] as readonly Chain[];
export type Chains<T> = Record<ChainId, T>;
export function balanceChains(city: City, comp: Int32Array, access: Int32Array, gate: (road: number) => boolean, canImport: boolean, afford?: Map<number, number[]>, freight?: Map<number, NetFreight>, extraRaw?: ExtraRaw, localRoads?: LocalRoads, delivered?: ExtraRaw, staffing?: ReadonlyMap<number, number>, routes?: RetailRoutes, reuseRetail?: Chains<ChainBalance>, cash?: ReadonlyMap<number, number>, staff = fullStaff, fleet?: FleetMarket): Chains<ChainBalance> {
 const campus = workingUniversity(city);
 const chains = campus ? [FOOD_CHAIN, DAILY_CHAIN, { ...APPL_CHAIN, proc: { ...APPL_CHAIN.proc, perJob: APPL_CHAIN.proc.perJob*(1+UNIVERSITY.output*staff(campus.id)) } }] : CHAINS;
 const [food, daily, appl] = economy(chains, city, comp, access, gate, canImport, afford, freight, extraRaw, localRoads, delivered, staffing, routes,
  routes && (reuseRetail ? CHAINS.map(k => reuseRetail[k.id]) : []), cash, fleet);
 return { food, daily, appl };
}
// The day's trade money, network by network at each network's freight discount (#103 step 4): what the city's shops and workshops paid.
export function tradeNets(bal: Chains<ChainBalance>) {
 let imports = 0, exports = 0;
 for (const k of CHAINS) for (const g of bal[k.id].groups) { const t = chainTrade(k, g); imports += t.imports; exports += t.exports; }
 return { imports, exports };
}
// Demand pulls of all chains together. retail: the largest commercial gap (shops sell all three, so the worst-served chain
// decides); farm / forest: raw sites for food and wood; mill: workshops, the larger of the two chains' gaps (they share the
// buildings); lab: tech parks, for appliances.
export type ChainPulls = { retail: number; farm: number; forest: number; mill: number; lab: number };
export function chainPulls(s: Partial<Chains<Pick<ChainStats, 'need' | 'raw' | 'proc' | 'retail'>>>): ChainPulls {
 const z = { retail: 0, raw: 0, proc: 0 }, g = (k: Commodity) => { const v = s[k.id as ChainId]; return v ? chainGaps(k, v) : z; };
 const f = g(FOOD_CHAIN), d = g(DAILY_CHAIN), a = g(APPL_CHAIN);
 return { retail: Math.max(f.retail, d.retail, a.retail), farm: f.raw, forest: d.raw, mill: Math.max(f.proc, d.proc), lab: a.proc };
}
// A home short of daily goods or appliances does not add floors until supply returns (it still fills and empties by mood).
export const GROW_SUPPLY = .9;
