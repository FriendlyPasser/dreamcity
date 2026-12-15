// Wages, spending and shop accounts (#103 step 3). Pure and deterministic, run inside analyze().
//   Residents earn: every resident a small base (savings, family, support) plus a wage per worker by the kind of job the commute
//   gave them (traffic.employment.homes[].by); a long commute pays less. Residential tax is a share of that income.
//   Residents buy: food first, then daily goods, then appliances, with what is left after tax and transit, at their network's
//   shelf price. What the shops cannot supply is 买不到; what the money does not cover is 买不起.
//   Businesses keep books: turnover (goods sold × price) against stock (goods and raw material bought, imports at their higher
//   price), wages and tax (a share of value added: turnover − stock). Profit over the wage bill (margin) moves where occupancy
//   settles (sim targetOcc): a good business fills up and may add floors, a losing one slowly empties down to PROFIT.floor and
//   no further (it never closes on its losses alone).
import { ZONE_OF, housesPeople, offersJobs, occOf, residentsOf, uses, type City } from './core';
import { CHAINS, type Chains } from './chains';
import { importShare, shelfPrice, tradePrice, type ChainBalance } from './goods';
import { buildingAccess, type Employment } from './traffic';
import { TRAM_SHOP_BONUS, tramShopRoads, type TransitPlan } from './transit';
import { dailyHouseholdBalance, resTaxRate, wealthTierOf } from './wealth';
import { attendanceOf } from './health';
import { INCIDENT } from './incidents';
import { airportAir } from './airport';
import { readAge } from './age';
import { universityCustom, workingUniversity } from './university';
import { PUBLIC_JOB, QUALIFIED_PUBLIC_JOB, fullStaff } from './publicwork';
import { BASE_TAX } from './sim';
import { pedestrianFrontage, PEDESTRIAN_SHOP_BOOST } from './roads';
import { childcarePay, INDUSTRY_GRANTS, industryGrantOf, industryPay, noFundingSpend, type Funding, type FundingSpend, type IndustryGrant } from './funding';

const INDUSTRY_GRANT_KEYS = Object.keys(INDUSTRY_GRANTS) as IndustryGrant[];

// Daily wage of one worker by job zone: 农田 / 林场 low, shops (and mixed-use's ground floor) and workshops in the middle,
// tech parks high.
export const WAGE: Readonly<Record<number, number>> = { 2: .5, 6: .5, 3: .6, 7: .7, 8: .35, 9: .35, [PUBLIC_JOB]: .6, [QUALIFIED_PUBLIC_JOB]: .7 };
// base: a resident's daily income besides wages, a little more than a day's food (a jobless home still eats).
// commute: past `from` minutes a worker earns `per` less a minute, down to 1 − max of the wage.
// resTax: tax per point of the residential slider on a home's income. A business pays, per point of its slider, bizTax on its
// value added (turnover − stock) and jobTax on each job at its occupancy, so one that buys local and sells well pays more.
// Calibrated so a city pays about the tax it paid by head and by job before #103 step 3 (docs/industry.md).
export const ECON = {
 base: .45, commute: { from: 30, per: .01, max: .3 }, resTax: .006, bizTax: .0016, jobTax: .0022,
} as const;
export const residentialTaxCoefficient = (pop = 0) => ECON.resTax + .0015 * Math.min(1, Math.max(0, (pop-800)/400));
export const residentialTaxRate = (taxes: Taxes, tier: ReturnType<typeof wealthTierOf>, pop = 0) => resTaxRate(taxes, tier, residentialTaxCoefficient(pop));
export function residentialTaxPopulation(city: City) {
 let pop = 0;
 for (const b of city.buildings.values()) if (!b.wild && housesPeople(ZONE_OF[b.kind])) pop += residentsOf(b);
 return pop;
}
// margin = profit / the business's wage bill at its occupancy. A margin of +1 lifts the occupancy target by gain, −1 lowers it
// by loss, never below floor because of losses (other causes may still pull it lower).
export const PROFIT = { gain: .15, loss: .5, floor: .25, step: .25 } as const;

export const commutePay = (minutes: number) => !isFinite(minutes) ? 1 : 1-Math.max(0, Math.min(ECON.commute.max, (minutes-ECON.commute.from)*ECON.commute.per));
// want / find / bought: units per chain (chains order); find is what the network's shops could supply, bought what was paid for.
export type HomeBook = { income: number; wages: number; attendance?: number; tax: number; spend: number; transitSpend: number; want: number[]; find: number[]; bought: number[]; savings: number; draw: number; net: number; pricePremium: number };
export type FirmBook = { turnover: number; stock: number; wages: number; tax: number; profit: number; margin: number; imported: number; grantMargin?: number };
// The day's city totals. noFind / noAfford: units residents wanted and could not find, or found and could not pay for.
// taxC / taxI: commercial (zones 2, 6) and industrial (zones 3, 7, 8, 9) shares of taxB (#112).
export type EconStats = { income: number; wages: number; spend: number; taxR: number; taxB: number; taxC?: number; taxI?: number; turnover: number; profit: number; noFind: number; noAfford: number };
export const noEcon = (): EconStats => ({ income: 0, wages: 0, spend: 0, taxR: 0, taxB: 0, taxC: 0, taxI: 0, turnover: 0, profit: 0, noFind: 0, noAfford: 0 });
export type Economy = { homes: Map<number, HomeBook>; firms: Map<number, FirmBook>; stats: EconStats; grants?: FundingSpend };
export type { Taxes } from './taxes';
import { bizRate, type Taxes } from './taxes';
const list = (bal: Chains<ChainBalance>) => CHAINS.map(k => bal[k.id]);

type Payroll = Pick<Employment, 'homes'> & { filled: Pick<ReadonlyMap<number, number>, 'get'>; closedJobs?: ReadonlySet<number> };
export function workingEmployment(city: City, reserved: Employment): Payroll {
 let closedJobs: Set<number> | undefined;
 let absent: Map<number, number> | undefined;
 for (const b of city.buildings.values()) if (b.damagedDays) {
  const z = ZONE_OF[b.kind];
  if (offersJobs(z) || reserved.filled.has(b.id)) (closedJobs ??= new Set()).add(b.id);
  if (housesPeople(z)) for (const p of reserved.homes.get(b.id)?.places ?? []) {
   absent ??= new Map();
   absent.set(p.id, (absent.get(p.id) ?? 0)+p.n);
  }
 }
 if (!closedJobs && !absent) return reserved;
 return { homes: reserved.homes, closedJobs, filled: { get: id => {
  if (closedJobs?.has(id)) return undefined;
  const reservedCount = reserved.filled.get(id);
  return reservedCount === undefined ? undefined : Math.max(0, reservedCount-(absent?.get(id) ?? 0));
 } } };
}

export function homeBudgets(city: City, employment: Payroll, taxes: Taxes, childcare: Funding['childcare'] = 'none', cityPop = 0) {
 const homes = new Map<number, HomeBook>(), cash = new Map<number, number>();
 let childSpend = 0;
 for (const [id, b] of city.buildings) {
  const z = ZONE_OF[b.kind]; if (b.damagedDays || !housesPeople(z)) continue;
  const h = employment.homes.get(id), pay = h ? commutePay(h.minutes) : 1;
  let by = h?.by;
  if (h && by && employment.closedJobs) for (const p of h.places ?? []) if (employment.closedJobs.has(p.id)) {
   if (by === h.by) by = by.slice();
   by[p.z] = Math.max(0, by[p.z]-p.n);
  }
  let wages = 0; if (by) for (let k = 0; k < by.length; k++) if (by[k]) wages += by[k]*(WAGE[k] ?? 0)*pay;
  const attendance = attendanceOf(b); wages *= attendance;
  const pop = uses(b).r*occOf(b);
  const earned = pop*ECON.base+wages;
  const childPay = childcare === 'none' ? 0 : childcarePay(pop*readAge(b)[0], childcare);
  childSpend += childPay;
  const income = earned+childPay;
  const tier = wealthTierOf(b);
  const tax = earned*residentialTaxRate(taxes, tier, cityPop);
  const savings = city.savingsOf(id);
  const transitSpend = (h?.transitFare ?? 0)/30;
  cash.set(id, Math.max(0, Math.max(0, income-tax)+savings*pop-transitSpend));
  homes.set(id, { income, wages, attendance, tax, spend: 0, transitSpend, want: [0, 0, 0], find: [0, 0, 0], bought: [0, 0, 0], savings, draw: 0, net: 0, pricePremium: 0 });
 }
 return { homes, cash, childSpend };
}
// A network's processors share what its shops sold of local goods and its exports by what each made today, so their books do
// not swing with their trucks' trips; on a day none of them made anything, by what each sent out.
function processorShares(B: ChainBalance) {
 const made = B.groups.map(() => 0), sent = B.groups.map(() => 0), shares = new Map<number, number>();
 const sentOf = (id: number) => (B.shipped.get(id)?.shops ?? 0)+(B.shipped.get(id)?.gate ?? 0);
 for (const [id, v] of B.made) made[B.group.get(id)!] += v;
 for (const id of B.shipped.keys()) sent[B.group.get(id)!] += sentOf(id);
 for (const id of new Set([...B.made.keys(), ...B.shipped.keys()])) {
  const gi = B.group.get(id)!, share = made[gi] > 0 ? (B.made.get(id) ?? 0)/made[gi] : sent[gi] > 0 ? sentOf(id)/sent[gi] : 0;
  if (share > 0) shares.set(id, share);
 }
 return shares;
}
export function airExportBooks(city: City, appl: ChainBalance, econ: Economy, taxes: Taxes, comp: Int32Array, staff = fullStaff) {
 const air = airportAir(city, appl, comp, staff);
 if (!air.amount) return air;
 for (const [id, share] of processorShares(appl)) {
  if (appl.groups[appl.group.get(id)!] !== air.group) continue;
  const f = econ.firms.get(id); if (!f) continue;
  const b = city.buildings.get(id)!, u = uses(b), bill = (u.c*WAGE[2]+u.i*(WAGE[ZONE_OF[b.kind]] ?? 0))*(b.occ ?? 1);
  const extra = air.premium*share, levy = extra*ECON.bizTax*bizRate(taxes, ZONE_OF[b.kind]);
  f.turnover += extra; f.tax += levy; f.profit += extra-levy;
  f.margin = bill > 1e-6 ? Math.max(-1, Math.min(1, f.profit/bill)) : 0;
  econ.stats.turnover += extra; econ.stats.taxB += levy; econ.stats.taxI = (econ.stats.taxI ?? 0)+levy; econ.stats.profit += extra-levy;
 }
 return air;
}
// Homes get what they found, bought and spent; businesses their turnover, stock, wages, tax and profit.
export function economyBooks(city: City, bal: Chains<ChainBalance>, homes: Map<number, HomeBook>, employment: Payroll, taxes: Taxes, childSpend = 0, transitPlan?: TransitPlan, access?: Int32Array, lineRiders?: readonly number[], staff = fullStaff, disturbances?: ReadonlySet<number>): Economy {
 const grants = noFundingSpend();
 grants.childcare = childSpend;
 const firms = new Map<number, FirmBook>(), bs = list(bal), st = noEcon();
 const localCost = new Map<number, number>();
 const homePop = (id: number) => { const b = city.buildings.get(id); return b ? uses(b).r*occOf(b) : 0; };
 const firm = (id: number) => { let f = firms.get(id); if (!f) firms.set(id, f = { turnover: 0, stock: 0, wages: 0, tax: 0, profit: 0, margin: 0, imported: 0 }); return f; };
 CHAINS.forEach((k, ci) => {
  const B = bs[ci], P = k.price;
  const prices = B.groups.map(g => {
   const imported = importShare(g);
   return { shelf: shelfPrice(k, g), trade: tradePrice(k, g), imported };
  });
  const shares = processorShares(B);
  for (const [id, r] of B.role) {
   const gi = B.group.get(id)!, g = B.groups[gi], rawLocal = Math.min(g.raw, g.rawOrder), rawBought = g.rawIn;
   // Outside prices at this network's freight discount (#103 step 4: a depot or a dock makes imports cheaper, exports dearer).
   const { shelf: price, trade: T, imported } = prices[gi];
   const h = r.need ? homes.get(id) : undefined;
   if (h) {
    const got = r.need*(B.share.get(id) ?? 1);
    h.want[ci] = r.need;
    h.find[ci] = B.found?.get(id) ?? got;
    h.bought[ci] = got;
    h.spend += B.spend?.get(id) ?? h.bought[ci]*price;
    localCost.set(id, (localCost.get(id) ?? 0)+h.bought[ci]*k.price.shelf);
   }
   if (r.retail && g.retail > 0) {
    const f = firm(id), units = B.sales.get(id) ?? 0;
    f.turnover += units*price; f.stock += units*((1-imported)*P.gate+imported*T.goodIn); f.imported += imported*units;
   }
   if (r.proc) {
    const f = firm(id), order = g.rawOrder ? (B.orders.get(id) ?? 0)/g.rawOrder : 0;
    f.turnover += (g.sold*(1-imported)*P.gate+g.exported*T.goodOut)*(shares.get(id) ?? 0);
    f.stock += (rawLocal*P.farm+rawBought*T.rawIn)*order; f.imported += rawBought*order;
   }
   if (r.raw && g.raw > 0 && ZONE_OF[city.buildings.get(id)!.kind]) { const f = firm(id), s = r.raw/g.raw; f.turnover += (rawLocal*P.farm+g.rawOut*T.rawOut)*s; }
  }
 });
 const campus = workingUniversity(city);
 const tramRoads = tramShopRoads(transitPlan, lineRiders);
 const promenades = city.roads.includes(4);
 for (const [id, b] of city.buildings) {
  const z = ZONE_OF[b.kind]; if (!offersJobs(z)) continue;
  if (b.damagedDays) { firm(id); continue; }
  const f = firm(id), wage = WAGE[z] ?? 0, u = uses(b), bill = u.c*(b.occ ?? 1)*(WAGE[2] ?? 0)+u.i*(b.occ ?? 1)*wage;
  if (z === 2 || z === 6) {
   let boost = campus ? universityCustom(campus, b)*staff(campus.id) : 0;
   if (promenades && pedestrianFrontage(city, b)) boost += PEDESTRIAN_SHOP_BOOST;
   if (tramRoads.size && access) {
    const a = buildingAccess(city, b, access);
    const scale = a >= 0 ? tramRoads.get(a) ?? 0 : 0;
    if (scale > 0) boost += TRAM_SHOP_BONUS*scale;
   }
   if (boost > 0) f.turnover *= 1+boost;
   if (disturbances?.has(id)) f.turnover *= INCIDENT.shopTurnover;
  }
  f.wages = (employment.filled.get(id) ?? 0)*wage;
  const jobs = (u.c+u.i)*(b.occ ?? 1), taxBase = Math.max(0, f.turnover-f.stock)*ECON.bizTax+jobs*ECON.jobTax;
  f.tax = taxBase*bizRate(taxes, z);
  f.profit = f.turnover-f.stock-f.wages-f.tax;
  f.margin = bill > 1e-6 ? Math.max(-1, Math.min(1, f.profit/bill)) : 0;
  st.turnover += f.turnover; st.profit += f.profit; st.taxB += f.tax;
  if (z === 2 || z === 6) st.taxC = (st.taxC ?? 0) + f.tax; else st.taxI = (st.taxI ?? 0) + f.tax;
 }
 for (const [id, h] of homes) {
  const pop = homePop(id);
  const disp = Math.max(0, h.income-h.tax);
  h.draw = Math.min(h.savings*pop, Math.max(0, h.spend+h.transitSpend-disp));
  h.net = pop > 1e-9 ? dailyHouseholdBalance(h)/pop : 0;
  const lc = localCost.get(id) ?? 0;
  h.pricePremium = lc > 1e-9 ? Math.max(0, (h.spend-lc)/lc) : 0;
  st.income += h.income; st.wages += h.wages; st.taxR += h.tax; st.spend += h.spend;
  for (let ci = 0; ci < h.want.length; ci++) {
   const missing = h.want[ci]-h.find[ci], unaffordable = h.find[ci]-h.bought[ci];
   if (missing > 1e-9) st.noFind += missing;
   if (unaffordable > 1e-9) st.noAfford += unaffordable;
  }
 }
 return { homes, firms, stats: st, grants };
}
export function applyIndustryGrants(city: City, econ: Economy, taxes: Taxes, funding: Funding) {
 if (!econ.grants || INDUSTRY_GRANT_KEYS.every(key => funding[key] === 'none')) return;
 for (const [id, f] of econ.firms) {
  const b = city.buildings.get(id)!, z = ZONE_OF[b.kind], key = industryGrantOf(z);
  if (!key || funding[key] === 'none') continue;
  const rate = bizRate(taxes, z);
  if (rate <= 0) continue;
  const u = uses(b), occ = b.occ ?? 1;
  const pay = industryPay((u.c+u.i)*occ, f.tax, f.tax*(BASE_TAX/rate), funding[key]);
  if (pay <= 0) continue;
  econ.grants[key] += pay;
  f.profit += pay;
  econ.stats.profit += pay;
  const bill = u.c*occ*(WAGE[2] ?? 0)+u.i*occ*(WAGE[z] ?? 0);
  if (bill > 1e-6) f.grantMargin = pay/bill;
 }
}
// Where profit moves a business's occupancy target t (see PROFIT). The margin counts in steps of PROFIT.step, so a business
// whose books wobble a little from day to day keeps a steady target (and its occupancy settles).
export function profitTarget(t: number, margin: number) {
 const m = Math.round(margin/PROFIT.step)*PROFIT.step;
 if (m >= 0) return Math.min(1, t+PROFIT.gain*m);
 return Math.max(Math.min(t, PROFIT.floor), t+PROFIT.loss*m);
}
