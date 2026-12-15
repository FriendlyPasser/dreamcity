// Household wealth tiers, savings accumulation, hysteresis transitions, and diagnostics (#111 step 4). Pure, no DOM.
import { zh } from './i18n';
import { City, SAVINGS_CAP, ZONE_OF, clamp01, housesPeople, occOf, uses, type Building, type WealthTier } from './core';
import { workforceShareOf } from './age';
import { nurseryCoverage } from './neighborhood';
import { resRate, type Taxes } from './taxes';

/** Daily proportional attrition on savings (`1%/day`), giving interior steady state `S* = dailyNet / SAVINGS_DECAY`. */
export const SAVINGS_DECAY = 0.01;

/** Hysteresis thresholds (per-capita savings in yuan, plus daily net floor to enter `poor`). */
export const WEALTH_BANDS = {
 midToPoor: 7.0,
 poorToMid: 10.0,
 poorEnterNet: 0.08,
 midToRich: 22.0,
 richToMid: 18.0,
} as const;

export const WEALTH_LABEL: Readonly<Record<WealthTier, string>> = {
 poor: zh('拮据'),
 mid: zh('小康'),
 rich: zh('宽裕'),
};

export type WealthModifiers = {
 taxMult: number;
 noiseMult: number;
 parkBonus: number;
 greenBonus: number;
 shoreBonus: number;
 taxSens: number;
 priceSens: number;
 shortageMult: number;
 transitLift: number;
 busBiasMin: number;
 busMaxShareDelta: number;
 applMult: number;
};

export const WEALTH_EFFECTS = {
 poor: {
  taxMult: 1.00, noiseMult: 1.00, parkBonus: 0, greenBonus: 0, shoreBonus: 0,
  taxSens: 1.50, priceSens: 0.85, shortageMult: 1.35, transitLift: 0.10, busBiasMin: 3.0, busMaxShareDelta: 0.12,
  applMult: 1.00,
 },
 mid: {
  taxMult: 1.00, noiseMult: 1.00, parkBonus: 0, greenBonus: 0, shoreBonus: 0,
  taxSens: 1.00, priceSens: 0, shortageMult: 1.00, transitLift: 0, busBiasMin: 0, busMaxShareDelta: 0,
  applMult: 1.00,
 },
 rich: {
  taxMult: 1.15, noiseMult: 1.35, parkBonus: 0.08, greenBonus: 0.10, shoreBonus: 0.12,
  taxSens: 0.85, priceSens: 0, shortageMult: 1.00, transitLift: 0, busBiasMin: -2.5, busMaxShareDelta: -0.10,
  applMult: 1.35,
 },
} as const satisfies Readonly<Record<WealthTier, WealthModifiers>>;

const COMMUTE_LOW_MIN = 38;
const HIGH_WAGE_AVG = 0.58;
const PRICE_HIGH_PREMIUM = 0.04;
const HIGH_RES_TAX = 13;

export type WealthHomeLedger = {
 income: number;
 tax: number;
 spend: number;
 transitSpend?: number;
 net?: number;
};

export type WealthHomeInput = WealthHomeLedger & {
 wages: number;
 find: number[];
 bought: number[];
 savings?: number;
 draw?: number;
 pricePremium?: number;
};

export type WealthSummary = {
 poor: number;
 mid: number;
 rich: number;
 pop: number;
 avgSavings: number;
};

export type WealthCardInfo = {
 tier: WealthTier;
 label: string;
 savings: number;
 net: number;
 draw: number;
 reason: string;
};

export const wealthTierOf = (b: Pick<Building, 'wealth'>): WealthTier => b.wealth ?? 'mid';

export function setWealthTier(b: Building, tier: WealthTier): void {
 if (tier === 'mid') delete b.wealth;
 else b.wealth = tier;
}

/** Advance a residential building's wealth tier with hysteresis across `poor <-> mid <-> rich`. */
export function nextWealthTier(cur: WealthTier, savings: number, net: number, noPay: number): WealthTier {
 const enterPoor = savings <= WEALTH_BANDS.midToPoor && (net < WEALTH_BANDS.poorEnterNet || noPay > 1e-6);
 switch (cur) {
  case 'poor':
   return savings >= WEALTH_BANDS.midToRich ? 'rich' : savings >= WEALTH_BANDS.poorToMid ? 'mid' : 'poor';
  case 'rich':
   return enterPoor ? 'poor' : savings <= WEALTH_BANDS.richToMid ? 'mid' : 'rich';
  case 'mid':
   return savings >= WEALTH_BANDS.midToRich ? 'rich' : enterPoor ? 'poor' : 'mid';
  default: {
   const _exhaustive: never = cur;
   return _exhaustive;
  }
 }
}

export const resTaxRate = (taxes: Pick<Taxes, 'r' | 'res'>, tier: WealthTier, baseRate: number): number =>
 resRate(taxes, tier) * WEALTH_EFFECTS[tier].taxMult * baseRate;

export const applianceWealthScale = (zone: number, tier: WealthTier): number =>
 zone === 5 ? WEALTH_EFFECTS[tier].applMult : 0;

export const dailyHouseholdBalance = (h: WealthHomeLedger): number =>
 h.income - h.tax - h.spend - (h.transitSpend ?? 0);

const netPerCapita = (h: WealthHomeLedger, pop: number): number =>
 h.net ?? dailyHouseholdBalance(h) / pop;

const unpaidUnits = (h: { find: readonly number[]; bought: readonly number[] }): number => {
 let sum = 0;
 for (let i = 0; i < h.find.length; i++) sum += Math.max(0, h.find[i] - (h.bought[i] ?? 0));
 return sum;
};

/** Settle one simulated day's savings accumulation and decay for occupied homes. */
export function settleDailySavings(city: City, homes: ReadonlyMap<number, WealthHomeLedger>): void {
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const pop = uses(b).r * occOf(b);
  if (pop <= 1e-9) continue;
  const h = homes.get(b.id);
  if (!h) continue;
  const next = Math.max(0, Math.min(SAVINGS_CAP, city.savingsOf(b.id) * (1 - SAVINGS_DECAY) + netPerCapita(h, pop)));
  city.setSavings(b.id, next);
 }
}

/** Dilute per-capita savings when `arrivals` newcomers with zero initial savings move in. */
export function diluteSavingsOnArrival(city: City, b: Building, oldPop: number, arrivals: number): void {
 if (arrivals <= 0) return;
 if (oldPop <= 1e-9) {
  city.setSavings(b.id, 0);
  return;
 }
 city.setSavings(b.id, city.savingsOf(b.id) * (oldPop / (oldPop + arrivals)));
}

/** Synchronize every residential building's wealth tier (and clear empty lots) after a day settles. */
export function syncWealthTiers(
 city: City,
 homes: ReadonlyMap<number, WealthHomeLedger & { find: number[]; bought: number[] }>,
): void {
 for (const b of city.buildings.values()) {
  if (b.damagedDays || !housesPeople(ZONE_OF[b.kind])) continue;
  const pop = uses(b).r * occOf(b);
  if (pop <= 1e-9) {
   city.setSavings(b.id, 0);
   setWealthTier(b, 'mid');
   continue;
  }
  const h = homes.get(b.id);
  const net = h ? netPerCapita(h, pop) : 0;
  const noPay = h ? unpaidUnits(h) : 0;
  setWealthTier(b, nextWealthTier(wealthTierOf(b), city.savingsOf(b.id), net, noPay));
 }
}

/** Seed initial savings and wealth tiers at their analytical steady state (for `openDemo()`). */
export function seedSteadyWealth(city: City, homes: ReadonlyMap<number, WealthHomeLedger>): void {
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const pop = uses(b).r * occOf(b);
  if (pop <= 1e-9) continue;
  const h = homes.get(b.id);
  if (!h) continue;
  const net = netPerCapita(h, pop);
  const eq = Math.max(0, Math.min(SAVINGS_CAP, net / SAVINGS_DECAY));
  city.setSavings(b.id, eq);
  setWealthTier(b, nextWealthTier('mid', eq, net, 0));
 }
}

function layerValueFor(tier: WealthTier, sav: number): number {
 switch (tier) {
  case 'poor':
   return 0.04 + 0.24 * clamp01(sav / WEALTH_BANDS.poorToMid);
  case 'mid':
   return 0.42 + 0.20 * clamp01((sav - WEALTH_BANDS.midToPoor) / (WEALTH_BANDS.midToRich - WEALTH_BANDS.midToPoor));
  case 'rich':
   return 0.74 + 0.26 * clamp01((sav - WEALTH_BANDS.richToMid) / (SAVINGS_CAP - WEALTH_BANDS.richToMid));
  default: {
   const _exhaustive: never = tier;
   return _exhaustive;
  }
 }
}

/** Tile-level wealth overlay in `0..1` aligned with `poor / mid / rich` bands, or `-1` outside residential tiles. */
export function computeWealthLayer(city: City): Float32Array {
 const n = city.size;
 const out = new Float32Array(n * n).fill(-1);
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const v = layerValueFor(wealthTierOf(b), city.savingsOf(b.id));
  for (let y = b.y; y < b.y + b.d; y++) {
   for (let x = b.x; x < b.x + b.w; x++) out[y * n + x] = v;
  }
 }
 return out;
}

function roundTierPop(pPoor: number, pMid: number, pRich: number, pop: number): [number, number, number] {
 let poor = Math.floor(pPoor);
 let mid = Math.floor(pMid);
 let rich = Math.floor(pRich);
 let rem = pop - (poor + mid + rich);
 // Largest-remainder rounding; ties favor `mid` so small fractions stay predictable.
 const order = [
  { k: 1, r: pMid - mid },
  { k: 0, r: pPoor - poor },
  { k: 2, r: pRich - rich },
 ].sort((a, b) => b.r - a.r);
 for (let i = 0; i < rem && i < order.length; i++) {
  if (order[i].k === 0) poor++;
  else if (order[i].k === 1) mid++;
  else rich++;
 }
 return [poor, mid, rich];
}

/** Population-weighted citywide wealth breakdown and average per-capita savings. */
export function wealthSummary(city: City, homes?: ReadonlyMap<number, { savings?: number }>): WealthSummary {
 let pPoor = 0, pMid = 0, pRich = 0, totPop = 0, totSav = 0;
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const p = uses(b).r * occOf(b);
  if (p <= 1e-9) continue;
  const tier = wealthTierOf(b);
  const sav = homes?.get(b.id)?.savings ?? city.savingsOf(b.id);
  totPop += p;
  totSav += p * sav;
  if (tier === 'poor') pPoor += p;
  else if (tier === 'rich') pRich += p;
  else pMid += p;
 }
 const pop = Math.round(totPop);
 if (pop <= 0) return { poor: 0, mid: 0, rich: 0, pop: 0, avgSavings: 0 };
 const [poor, mid, rich] = roundTierPop(pPoor, pMid, pRich, pop);
 return { poor, mid, rich, pop, avgSavings: totSav / totPop };
}

function classifyReason(
 tier: WealthTier,
 noPay: number,
 draw: number,
 jobless: boolean,
 commuteLow: boolean,
 priceHigh: boolean,
 highTax: boolean,
 highWage: boolean,
): string {
 if (noPay > 1e-6) {
  if (jobless) return zh('待业人多，买不起东西');
  if (commuteLow) return zh('通勤远扣了工资，买不起东西');
  if (priceHigh) return zh('东西贵，收入不够花');
  if (highTax) return zh('住宅税偏高，开销吃紧');
  return zh('收入不够开销，正在拮据');
 }
 if (draw > 1e-6) {
  if (jobless) return zh('待业人多，正动用积蓄');
  if (commuteLow) return zh('通勤远扣了工资，正动用积蓄');
  if (priceHigh) return zh('东西贵，正动用积蓄');
  if (highTax) return zh('住宅税偏高，正动用积蓄');
  return zh('收支入不敷出，正动用积蓄');
 }
 if (tier === 'rich') {
  if (highWage && !commuteLow) return zh('工资高、通勤近，结余充裕');
  if (highWage) return zh('工资高，结余充裕');
  return zh('收支有余，积蓄充裕');
 }
 if (tier === 'poor') {
  if (jobless) return zh('待业人多，难攒下积蓄');
  if (commuteLow) return zh('通勤远扣了工资');
  if (priceHigh) return zh('东西贵，攒钱慢');
  if (highTax) return zh('住宅税偏高，攒钱慢');
  return zh('工资偏低，积蓄不多');
 }
 if (commuteLow) return zh('通勤远扣了工资，结余一般');
 if (priceHigh) return zh('东西贵，结余一般');
 if (highWage) return zh('工资高，积蓄正在增加');
 return zh('收支平稳');
}

/** Produce building-card wealth state and a plain-language driver explanation. */
export function explainWealth(
 b: Building,
 city: City,
 analysis: {
  econ?: { homes: ReadonlyMap<number, WealthHomeInput> };
  traffic?: { employment?: { homes: ReadonlyMap<number, { by: number[]; minutes: number }> } };
 } | null,
 sim: { taxes: Pick<Taxes, 'r' | 'res'> },
 nursery: ReadonlyMap<number, number> = nurseryCoverage(city),
): WealthCardInfo {
 const hb = analysis?.econ?.homes.get(b.id);
 const empMap = analysis?.traffic?.employment?.homes;
 const emp = empMap?.get(b.id);
 const pop = uses(b).r * occOf(b);
 const tier = wealthTierOf(b);
 const savings = hb?.savings ?? city.savingsOf(b.id);
 const draw = hb?.draw ?? 0;
 const net = hb ? (pop > 1e-9 ? netPerCapita(hb, pop) : (hb.net ?? 0)) : 0;
 const noPay = hb ? unpaidUnits(hb) : 0;

 let workers = 0;
 if (emp) for (let i = 0; i < emp.by.length; i++) workers += emp.by[i];
 const workforce = Math.round(pop * workforceShareOf(b, nursery.get(b.y*city.size+b.x)));
 const jobless = !!empMap && pop > 1e-9 && (workforce > 0 ? workers < workforce * 0.6 : false);
 const commuteLow = !!emp && Number.isFinite(emp.minutes) && emp.minutes >= COMMUTE_LOW_MIN;
 const avgWage = workers > 0 && hb ? hb.wages / workers : 0;
 const highWage = avgWage >= HIGH_WAGE_AVG;
 const priceHigh = (hb?.pricePremium ?? 0) >= PRICE_HIGH_PREMIUM;
 const highTax = resRate(sim.taxes, tier) >= HIGH_RES_TAX;

 return {
  tier,
  label: WEALTH_LABEL[tier],
  savings,
  net,
  draw,
  reason: classifyReason(tier, noPay, draw, jobless, commuteLow, priceHigh, highTax, highWage),
 };
}
