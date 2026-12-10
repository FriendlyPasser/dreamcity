// Happiness need breakdown (5 categories) and monthly population inflow/outflow analysis (#111). Pure, no DOM.
import { zh } from './i18n';
import { City, ZONE_OF, housesPeople, uses, clamp01, occOf, type Building, type ServiceKind, type WealthTier } from './core';
import { DEFAULT_AGE_BY_ZONE, NEED_WEIGHTS_BY_AGE, SENIOR_ENV, readAge } from './age';
import { cityNames } from './names';
import type { Spot } from './blockers';
import type { Why } from './inspect';
import type { Traffic } from './traffic';
import type { AnalysisView, SimState } from './sim';
import { WEALTH_EFFECTS, wealthTierOf, type WealthHomeInput, type WealthModifiers } from './wealth';
import { LIBRARY } from './neighborhood';
import { GARBAGE, trashRatio } from './garbage';
import { healthBonus } from './health';

export type NeedKind = 'living' | 'goods' | 'work' | 'safety' | 'joy';
export const NEED_KINDS: readonly NeedKind[] = ['living', 'goods', 'work', 'safety', 'joy'];
export const NEED_LABEL: Record<NeedKind, string> = {
 living: zh('住'),
 goods: zh('食与物'),
 work: zh('工作'),
 safety: zh('安心'),
 joy: zh('乐'),
};
export const NEED_DESC: Record<NeedKind, string> = {
 living: zh('水电、地价、空气与安静'),
 goods: zh('食物、日用品与家电供应'),
 work: zh('就业岗位、通勤与税率'),
 safety: zh('治安、消防与社区医疗'),
 joy: zh('公园、教育与街区氛围'),
};

export type NeedScores = Record<NeedKind, Float32Array>;
export const LOW_NEED_SCORE = 0.6;
// movedWithin (#355): residents who moved to another home in the city; neither in nor out.
export type PopFlow = { movedIn: number; movedOut: number; movedWithin: number; reasons: Record<NeedKind, number> };

export const noPopFlow = (): PopFlow => ({
 movedIn: 0,
 movedOut: 0,
 movedWithin: 0,
 reasons: { living: 0, goods: 0, work: 0, safety: 0, joy: 0 },
});

/** Count residents who left the map (move-out, abandonment, or demolition) in the month and year tallies. */
export function recordMoveOut(s: { popFlow: PopFlow; yearFlow: { movedOut: number } }, lost: number, reason?: NeedKind) {
 if (lost <= 0) return;
 s.popFlow.movedOut += lost;
 s.yearFlow.movedOut += lost;
 if (reason) s.popFlow.reasons[reason] = (s.popFlow.reasons[reason] ?? 0) + lost;
}

export const WHY_NEED: Partial<Record<Why, NeedKind>> = {
 noPower: 'living',
 lowPower: 'living',
 cutoff: 'living',
 smog: 'living',
 noise: 'living',
 noFood: 'goods',
 noStock: 'goods',
 noCrops: 'goods',
 surplus: 'goods',
 noDaily: 'goods',
 noWood: 'goods',
 noAppl: 'goods',
 noParts: 'goods',
 stranded: 'work',
 noJob: 'work',
 commute: 'work',
 tax: 'work',
 poor: 'work',
 loss: 'work',
 safety: 'safety',
 police: 'safety',
 fire: 'safety',
 clinic: 'safety',
 overload: 'safety',
 park: 'joy',
 school: 'joy',
 care: 'joy',
 gloomy: 'joy',
 movingIn: 'joy',
 vacant: 'joy',
};

export type NeedInput = {
 garbageLand?: Float32Array; sorting?: boolean;
 incidentDip?: Float32Array;
 library?: ReadonlyMap<number, number>;
 taxesR: number;
 taxesRes?: Partial<Record<WealthTier, number>>; // #112 step 3: per-tier residential rates; absent = taxesR
 moodBoost: number;
 commutePressure?: number;
 coverage: Record<ServiceKind, Float32Array>;
 pollution: Float32Array;
 noise: Float32Array;
 landValue: Float32Array;
 cheer: Float32Array;
 supply: Float32Array;
 supplyDaily: Float32Array;
 supplyAppl: Float32Array;
 foodFed: number;
 dailyFed: number;
 applFed: number;
 traffic: Traffic;
 transitCover?: Float32Array;
 shore?: Float32Array;
 green?: Float32Array;
 homes?: ReadonlyMap<number, WealthHomeInput>;
};

export type SatisfactionResult = {
 needs: NeedScores;
 happiness: Float32Array;
};

const BASE_TAX = 9;
const SMOG_THRESHOLD = 0.35;
const clamp = clamp01, seniorEnv = SENIOR_ENV, wealthEffects = WEALTH_EFFECTS;

function tileLiving(u: number, lv: number, pol: number, noise: number, tr: number, sr: number, wEff: WealthModifiers = wealthEffects.mid, shore = 0): number {
 if (u <= 0) return 0;
 const raw = 0.36 + 0.50 * lv - (0.55 + seniorEnv.pollutionWeight * sr) * pol - (0.25 * wEff.noiseMult + seniorEnv.noiseWeight * sr) * noise + (seniorEnv.transitLift * sr + wEff.transitLift) * tr + wEff.shoreBonus * shore;
 return clamp(raw * (0.15 + 0.85 * u));
}

const tileJoyRaw = (park: number, school: number, cheer: number, wEff: WealthModifiers = wealthEffects.mid, green = 0): number =>
 clamp(0.20 + (0.22 + wEff.parkBonus) * park + wEff.greenBonus * green + 0.45 * school + Math.min(0.20, cheer * 2));

const tileSmogDrag = (pol: number, sr: number): number =>
 pol > SMOG_THRESHOLD ? (pol - SMOG_THRESHOLD) * (0.65 + 0.25 * sr) : 0;

function tileWork(taxScore: number, empShare: number, commuteMin: number): number {
 if (empShare <= 0) return 0.15 * taxScore;
 const comScore = !Number.isFinite(commuteMin) ? 0 : clamp(1 - Math.max(0, commuteMin - 20) / 12);
 return clamp(taxScore * (0.15 + 0.85 * empShare * (0.05 + 0.95 * comScore)));
}

function residentialTaxScore(rate: number, sensitivity = 1): number {
 return clamp01(1 - Math.max(0, rate - BASE_TAX) * 0.06 * sensitivity);
}

function homeEmploymentShare(traffic: Traffic, id: number): number {
 const job = traffic.employment.homes.get(id);
 return job && job.workers > 0 ? clamp01((job.workers - job.jobless) / job.workers) : 1;
}

export const commutePenalty = (minutes: number, anyJobs: boolean) =>
 Number.isFinite(minutes) ? Math.min(.24, Math.max(0, minutes-14)*.005) : (anyJobs ? .15 : 0);

function weightedHappiness(
 liv: number, gds: number, wrk: number, saf: number, joyRaw: number,
 wLiv: number, wGds: number, wWrk: number, wSaf: number, wJoy: number,
 drag: number,
): number {
 // Stretch non-goods needs around a baseline so bare cities start near historical equilibrium while keeping goods sensitivity = wGds (0.25).
 const nonGoods = wLiv * liv + wWrk * wrk + wSaf * saf + wJoy * joyRaw;
 return clamp(wGds * gds + 1.74 * nonGoods - 0.475 - drag);
}

/** Compute the 5 residential need scores and age-weighted unboosted happiness in two zero-alloc passes. */
export function computeSatisfaction(city: City, inp: NeedInput): SatisfactionResult {
 const n = city.size, N = n * n;
 const living = new Float32Array(N);
 const goods = new Float32Array(N);
 const work = new Float32Array(N);
 const safety = new Float32Array(N);
 const joy = new Float32Array(N);
 const happiness = new Float32Array(N);

 const taxScore = residentialTaxScore(inp.taxesR);
 const baseGoods = clamp01(inp.foodFed > 0 ? inp.foodFed * 0.7 + inp.dailyFed * 0.15 + inp.applFed * 0.15 : 1);
 const totalEmp = inp.traffic.employment;
 const cityEmpShare = totalEmp.workers > 0 ? clamp01(totalEmp.employed / totalEmp.workers) : 1;
 const pressure = inp.commutePressure ?? 0;
 const defaultWork = tileWork(taxScore, cityEmpShare, inp.traffic.avgCommute);
 const defaultDrag = commutePenalty(inp.traffic.avgCommute, false)*cityEmpShare*pressure;

 const [c0, a0, s0] = DEFAULT_AGE_BY_ZONE[1];
 const chW = NEED_WEIGHTS_BY_AGE.child, adW = NEED_WEIGHTS_BY_AGE.adult, srW = NEED_WEIGHTS_BY_AGE.senior;
 const wLiv0 = c0 * chW.living + a0 * adW.living + s0 * srW.living;
 const wGds0 = c0 * chW.goods + a0 * adW.goods + s0 * srW.goods;
 const wWrk0 = c0 * chW.work + a0 * adW.work + s0 * srW.work;
 const wSaf0 = c0 * chW.safety + a0 * adW.safety + s0 * srW.safety;
 const wJoy0 = c0 * chW.joy + a0 * adW.joy + s0 * srW.joy;
 const trCov = inp.transitCover;
 const mid = wealthEffects.mid;
 const defaultJoy = tileJoyRaw(0, 0, 0, mid, 0), defaultSafety = clamp(0.15);
 safety.fill(defaultSafety); joy.fill(clamp(defaultJoy+inp.moodBoost)); goods.fill(baseGoods); work.fill(defaultWork);
 happiness.fill(weightedHappiness(0, baseGoods, defaultWork, defaultSafety, defaultJoy, wLiv0, wGds0, wWrk0, wSaf0, wJoy0, defaultDrag));

 for (let i = 0; i < N; i++) {
  const dip = inp.incidentDip?.[i] ?? 0;
  if (!dip && inp.coverage.utility[i] === 0 && inp.coverage.police[i] === 0 && inp.coverage.fire[i] === 0 && inp.coverage.clinic[i] === 0 && inp.coverage.park[i] === 0 && inp.coverage.school[i] === 0 && inp.cheer[i] === 0 && inp.pollution[i] === 0) continue;
  const pol = inp.pollution[i];
  const tr = trCov && trCov[i] > 0 ? trCov[i] : 0;
  const sh = inp.shore ? inp.shore[i] : 0;
  const gr = inp.green ? inp.green[i] : 0;
  const liv = tileLiving(inp.coverage.utility[i], inp.landValue[i], pol, inp.noise[i], tr, s0, mid, sh);
  const saf = clamp(0.15 + 0.35 * inp.coverage.police[i] + 0.25 * inp.coverage.fire[i] + 0.25 * inp.coverage.clinic[i] - dip);
  const joyRaw = tileJoyRaw(inp.coverage.park[i], inp.coverage.school[i], inp.cheer[i], mid, gr);

  living[i] = liv;
  safety[i] = saf;
  joy[i] = clamp(joyRaw + inp.moodBoost);
  happiness[i] = weightedHappiness(liv, baseGoods, defaultWork, saf, joyRaw, wLiv0, wGds0, wWrk0, wSaf0, wJoy0, tileSmogDrag(pol, s0)+defaultDrag);
 }

 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind];
  if (!housesPeople(z)) continue;
  const [c, ad, sr] = readAge(b);
  const wLiv = c * chW.living + ad * adW.living + sr * srW.living;
  const wGds = c * chW.goods + ad * adW.goods + sr * srW.goods;
  const wWrk = c * chW.work + ad * adW.work + sr * srW.work;
  const wSaf = c * chW.safety + ad * adW.safety + sr * srW.safety;
  const wJoy = c * chW.joy + ad * adW.joy + sr * srW.joy;

  const tier: WealthTier = wealthTierOf(b);
  const wEff: WealthModifiers = wealthEffects[tier];
  const hb = inp.homes?.get(b.id);

  const i0 = b.y * n + b.x;
  const bonus = healthBonus(b)+LIBRARY.bonus*(inp.library?.get(i0) ?? 0);
  const penalty = GARBAGE.happyPenalty*trashRatio(b), sortingPenalty = inp.sorting ? GARBAGE.sortingPenalty : 0;
  const f = inp.supply[i0] >= 0 ? inp.supply[i0] : baseGoods;
  const d = inp.supplyDaily[i0] >= 0 ? inp.supplyDaily[i0] : 1;
  const ap = inp.supplyAppl[i0] >= 0 ? inp.supplyAppl[i0] : 1;
  let rawGoods = f;
  if (f <= 0) rawGoods = 0;
  else if (z === 5) rawGoods = clamp01(f * 0.65 + d * 0.20 + ap * 0.15);
  else if (z === 1 || z === 6) rawGoods = clamp01(f * 0.75 + d * 0.25);
  const gScore = clamp01(1 - (1 - rawGoods) * wEff.shortageMult - (hb?.pricePremium ?? 0) * wEff.priceSens);

  const taxScoreHome = residentialTaxScore(inp.taxesRes?.[tier] ?? inp.taxesR, wEff.taxSens);
  let wScore = 1, commute = 0;
  if (ad > 1e-6) {
   const empShare = homeEmploymentShare(inp.traffic, b.id);
   const minutes = inp.traffic.commute.get(b.id) ?? 0;
   wScore = tileWork(taxScoreHome, empShare, minutes);
   commute = commutePenalty(minutes, false)*empShare*pressure;
  }

  for (let y = b.y; y < b.y + b.d; y++) {
   for (let x = b.x; x < b.x + b.w; x++) {
    const i = y * n + x;
    const pol = inp.pollution[i];
    const tr = trCov && trCov[i] > 0 ? trCov[i] : 0;
    const sh = inp.shore ? inp.shore[i] : 0;
    const gr = inp.green ? inp.green[i] : 0;
    const liv = tileLiving(inp.coverage.utility[i], inp.landValue[i], pol, inp.noise[i], tr, sr, wEff, sh);
    const joyRaw = tileJoyRaw(inp.coverage.park[i], inp.coverage.school[i], inp.cheer[i], wEff, gr);

    living[i] = liv;
    goods[i] = gScore;
    work[i] = wScore;
    joy[i] = clamp01(joyRaw + inp.moodBoost);
    const drag = tileSmogDrag(pol, sr)+commute;
    const dirtyHappy = clamp(weightedHappiness(liv, gScore, wScore, safety[i], joyRaw, wLiv, wGds, wWrk, wSaf, wJoy, drag)+bonus);
    const baseValue = inp.garbageLand?.[i] || inp.landValue[i];
    let landDrag = 0;
    if (penalty > 0 && baseValue !== inp.landValue[i]) {
     const cleanLiving = tileLiving(inp.coverage.utility[i], baseValue, pol, inp.noise[i], tr, sr, wEff, sh);
     const cleanHappy = clamp(weightedHappiness(cleanLiving, gScore, wScore, safety[i], joyRaw, wLiv, wGds, wWrk, wSaf, wJoy, drag)+bonus);
     landDrag = Math.max(0, cleanHappy-dirtyHappy);
    }
    happiness[i] = clamp(dirtyHappy-Math.max(0, penalty-landDrag)-sortingPenalty);
   }
  }
 }

 return { needs: { living, goods, work, safety, joy }, happiness };
}

/** Return the need category with the lowest score, or highest age-weighted deficit when `age` is supplied, at tile `idx`. */
export function worstNeed(needs: NeedScores, idx: number, age?: readonly [number, number, number]): NeedKind {
 if (!age) {
  let best: NeedKind = NEED_KINDS[0];
  let min = needs[best][idx];
  for (let i = 1; i < NEED_KINDS.length; i++) {
   const k = NEED_KINDS[i];
   const v = needs[k][idx];
   if (v < min) { min = v; best = k; }
  }
  return best;
 }
 const [c, ad, sr] = age;
 const chW = NEED_WEIGHTS_BY_AGE.child, adW = NEED_WEIGHTS_BY_AGE.adult, srW = NEED_WEIGHTS_BY_AGE.senior;
 let best: NeedKind = NEED_KINDS[0];
 let maxDeficit = -1;
 for (let i = 0; i < NEED_KINDS.length; i++) {
  const k = NEED_KINDS[i];
  const w = c * chW[k] + ad * adW[k] + sr * srW[k];
  if (w <= 0) continue;
  const deficit = (1 - needs[k][idx]) * w;
  if (deficit > maxDeficit) { maxDeficit = deficit; best = k; }
 }
 return best;
}

export function needsAt(needs: NeedScores, idx: number): Record<NeedKind, number> {
 return {
  living: needs.living[idx],
  goods: needs.goods[idx],
  work: needs.work[idx],
  safety: needs.safety[idx],
  joy: needs.joy[idx],
 };
}

export type NeedDistrict = { name: string; score: number; pop: number; spot: Spot };
export type NeedRow = {
 kind: NeedKind;
 label: string;
 desc: string;
 score: number;
 hasPop: boolean;
 worst: NeedDistrict | null;
};
export type PopReasonRow = { kind: NeedKind; label: string; count: number };
export type PeopleReport = {
 pop: number;
 jobs: number;
 employed: number;
 jobless: number;
 happiness: number;
 commute: number;
 movedIn: number;
 movedOut: number;
 movedWithin?: number;
 reasons: PopReasonRow[];
 needs: NeedRow[];
};

const spotOf = (b: Building): Spot => ({ x: b.x, y: b.y, w: b.w, d: b.d, tx: b.x, ty: b.y, id: b.id, tiles: b.w * b.d });

function populatedHomes(city: City, streets: SimState['streets']) {
 const n = city.size;
 const names = cityNames(city, streets);
 const homes: { b: Building; pop: number; district: string; districtKey: string; idx: number }[] = [];

 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const pop = Math.round(uses(b).r * occOf(b));
  if (pop <= 0) continue;
  const ad = names.addr.get(b.id);
  const district = ad?.district ?? `(${b.x},${b.y})`;
  const districtKey = ad ? `${ad.streetId}:${ad.district === ad.street ? 0 : ad.chome}` : district;
  homes.push({ b, pop, district, districtKey, idx: b.y * n + b.x });
 }
 return homes;
}

const WORK_SCORE_FACTORS = ['tax', 'joblessness', 'commute'] as const;
type WorkScoreFactor = typeof WORK_SCORE_FACTORS[number];

/** Break the lowest current district's work-score deficit into the model's three inputs. */
export function currentWorkDiagnosis(city: City, sim: Pick<SimState, 'taxes' | 'streets'>, a: Pick<AnalysisView, 'needs' | 'traffic'>) {
 const districts = new Map<string, { name: string; pop: number; score: number; losses: Record<WorkScoreFactor, number> }>();
 for (const { b, district: name, districtKey, pop, idx } of populatedHomes(city, sim.streets)) {
  let district = districts.get(districtKey);
  if (!district) {
   district = { name, pop: 0, score: 0, losses: { tax: 0, joblessness: 0, commute: 0 } };
   districts.set(districtKey, district);
  }
  const score = a.needs.work[idx];
  district.pop += pop;
  district.score += score * pop;
  if (readAge(b)[1] <= 1e-6) continue;
  const tier = wealthTierOf(b), tax = residentialTaxScore(sim.taxes.res?.[tier] ?? sim.taxes.r, wealthEffects[tier].taxSens);
  const withoutCommute = tileWork(tax, homeEmploymentShare(a.traffic, b.id), 0);
  // From the ideal score: apply the tax multiplier, then employment, then the actual commute.
  district.losses.tax += (1 - tax) * pop;
  district.losses.joblessness += (tax - withoutCommute) * pop;
  district.losses.commute += Math.max(0, withoutCommute - score) * pop;
 }
 let worst: { name: string; score: number; pop: number; losses: Record<WorkScoreFactor, number> } | null = null;
 for (const district of districts.values()) {
  const score = district.score / district.pop;
  if (score >= LOW_NEED_SCORE) continue;
  if (!worst || score < worst.score || (score === worst.score && district.pop > worst.pop))
   worst = { ...district, score };
 }
 if (!worst) return null;
 const { name, score, losses, pop } = worst;
 const factors = WORK_SCORE_FACTORS.map(key => ({ key, points: Math.round(100 * losses[key] / pop) }))
  .filter(f => f.points > 0).sort((a, b) => b.points - a.points);
 return { name, score, factors };
}

/** Build the population summary, 5-need city averages, worst districts, and monthly move-out breakdown. */
export function peopleReport(city: City, sim: SimState, a: AnalysisView | null): PeopleReport {
 const homes = populatedHomes(city, sim.streets);
 const totalPop = homes.reduce((sum, h) => sum + h.pop, 0);

 const needs: NeedRow[] = NEED_KINDS.map(kind => {
  let sum = 0;
  const byDist = new Map<string, { name: string; wSum: number; pop: number; lowest: number; spot: Spot }>();
  if (a) {
   const arr = a.needs[kind];
   for (const h of homes) {
    const v = clamp01(arr[h.idx]);
    sum += v * h.pop;
    const prev = byDist.get(h.districtKey);
    if (!prev) byDist.set(h.districtKey, { name: h.district, wSum: v * h.pop, pop: h.pop, lowest: v, spot: spotOf(h.b) });
    else {
     prev.wSum += v * h.pop;
     prev.pop += h.pop;
     if (v < prev.lowest) { prev.lowest = v; prev.spot = spotOf(h.b); }
    }
   }
  }
  let worst: NeedDistrict | null = null;
  for (const d of byDist.values()) {
   const avg = d.wSum / d.pop;
   if (avg >= 0.75) continue;
   if (!worst || avg < worst.score || (avg === worst.score && d.pop > worst.pop)) {
    worst = { name: d.name, score: avg, pop: d.pop, spot: d.spot };
   }
  }
  return {
   kind,
   label: NEED_LABEL[kind],
   desc: NEED_DESC[kind],
   score: totalPop > 0 && a ? sum / totalPop : 0,
   hasPop: totalPop > 0 && !!a,
   worst,
  };
 });

 const flow = sim.popFlow ?? noPopFlow();
 const reasons: PopReasonRow[] = NEED_KINDS
  .map(kind => ({ kind, label: NEED_LABEL[kind], count: Math.round(flow.reasons[kind] ?? 0) }))
  .filter(r => r.count > 0)
  .sort((p, q) => q.count - p.count);

 return {
  pop: sim.pop,
  jobs: sim.jobs,
  employed: sim.employed,
  jobless: sim.jobless,
  happiness: sim.happiness,
  commute: sim.commute,
  movedIn: Math.round(flow.movedIn),
  movedOut: Math.round(flow.movedOut),
  movedWithin: Math.round(flow.movedWithin ?? 0),
  reasons,
  needs,
 };
}
