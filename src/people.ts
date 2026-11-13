// Happiness need breakdown (5 categories) and monthly population inflow/outflow analysis (#111). Pure, no DOM.
import { City, ZONE_OF, housesPeople, uses, type Building, type ServiceKind } from './core';
import { cityNames } from './names';
import type { Spot } from './blockers';
import type { Why } from './inspect';
import type { Traffic } from './traffic';
import type { Analysis, SimState } from './sim';

export type NeedKind = 'living' | 'goods' | 'work' | 'safety' | 'joy';
export const NEED_KINDS: readonly NeedKind[] = ['living', 'goods', 'work', 'safety', 'joy'];
export const NEED_LABEL: Record<NeedKind, string> = {
 living: '住',
 goods: '食与物',
 work: '工作',
 safety: '安心',
 joy: '乐',
};
export const NEED_DESC: Record<NeedKind, string> = {
 living: '水电、地价、空气与安静',
 goods: '食物、日用品与家电供应',
 work: '就业岗位、通勤与税率',
 safety: '治安、消防与社区医疗',
 joy: '公园、教育与街区氛围',
};

export type NeedScores = Record<NeedKind, Float32Array>;
export type PopFlow = { movedIn: number; movedOut: number; reasons: Record<NeedKind, number> };

export const noPopFlow = (): PopFlow => ({
 movedIn: 0,
 movedOut: 0,
 reasons: { living: 0, goods: 0, work: 0, safety: 0, joy: 0 },
});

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
 taxesR: number;
 moodBoost: number;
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
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const BASE_TAX = 9;
const occOf = (b: Building) => b.occ ?? 1;

/** Pure display computation breaking residential satisfaction into 5 need categories without altering simulation values. */
export function computeNeeds(city: City, inp: NeedInput): NeedScores {
 const n = city.size, N = n * n;
 const living = new Float32Array(N);
 const goods = new Float32Array(N);
 const work = new Float32Array(N);
 const safety = new Float32Array(N);
 const joy = new Float32Array(N);

 const taxScore = clamp01(1 - Math.max(0, inp.taxesR - BASE_TAX) * 0.06);
 const baseGoods = clamp01(inp.foodFed > 0 ? inp.foodFed * 0.7 + inp.dailyFed * 0.15 + inp.applFed * 0.15 : 1);
 const totalEmp = inp.traffic.employment;
 const cityEmpShare = totalEmp.workers > 0 ? clamp01(totalEmp.employed / totalEmp.workers) : 1;
 const cityCom = clamp01(1 - Math.max(0, inp.traffic.avgCommute - 15) / 35);
 const defaultWork = clamp01(taxScore * (0.15 + 0.85 * cityEmpShare * (0.65 + 0.35 * cityCom)));

 for (let i = 0; i < N; i++) {
  const u = inp.coverage.utility[i];
  living[i] = u <= 0 ? 0 : clamp01((0.45 + 0.35 * inp.landValue[i] - 0.55 * inp.pollution[i] - 0.25 * inp.noise[i]) * (0.15 + 0.85 * u));
  safety[i] = clamp01(0.15 + 0.35 * inp.coverage.police[i] + 0.25 * inp.coverage.fire[i] + 0.25 * inp.coverage.clinic[i]);
  joy[i] = clamp01(0.15 + 0.4 * inp.coverage.park[i] + 0.25 * inp.coverage.school[i] + Math.min(0.25, inp.cheer[i] * 2) + inp.moodBoost);
  goods[i] = baseGoods;
  work[i] = defaultWork;
 }

 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind];
  if (!housesPeople(z)) continue;
  const i0 = b.y * n + b.x;
  const f = inp.supply[i0] >= 0 ? inp.supply[i0] : baseGoods;
  const d = inp.supplyDaily[i0] >= 0 ? inp.supplyDaily[i0] : 1;
  const ap = inp.supplyAppl[i0] >= 0 ? inp.supplyAppl[i0] : 1;
  let gScore = f;
  if (f <= 0) gScore = 0;
  else if (z === 5) gScore = clamp01(f * 0.65 + d * 0.2 + ap * 0.15);
  else if (z === 4 || z === 6) gScore = clamp01(f * 0.75 + d * 0.25);

  const job = inp.traffic.employment.homes.get(b.id);
  const empShare = job && job.workers > 0 ? clamp01((job.workers - job.jobless) / job.workers) : 1;
  const cMin = inp.traffic.commute.get(b.id) ?? 0;
  const comScore = !Number.isFinite(cMin) ? 0 : clamp01(1 - Math.max(0, cMin - 15) / 35);
  const wScore = empShare <= 0 ? 0.15 * taxScore : clamp01(taxScore * (0.15 + 0.85 * empShare * (0.65 + 0.35 * comScore)));

  for (let y = b.y; y < b.y + b.d; y++) {
   for (let x = b.x; x < b.x + b.w; x++) {
    const i = y * n + x;
    goods[i] = gScore;
    work[i] = wScore;
   }
  }
 }

 return { living, goods, work, safety, joy };
}

/** Return the need category with the lowest score at tile index `idx`. */
export function worstNeed(needs: NeedScores, idx: number): NeedKind {
 let best: NeedKind = NEED_KINDS[0];
 let min = needs[best][idx];
 for (let i = 1; i < NEED_KINDS.length; i++) {
  const k = NEED_KINDS[i];
  const v = needs[k][idx];
  if (v < min) { min = v; best = k; }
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
 reasons: PopReasonRow[];
 needs: NeedRow[];
};

const spotOf = (b: Building): Spot => ({ x: b.x, y: b.y, w: b.w, d: b.d, tx: b.x, ty: b.y, id: b.id, tiles: b.w * b.d });

/** Build the population summary, 5-need city averages, worst districts, and monthly move-out breakdown. */
export function peopleReport(city: City, sim: SimState, a: Analysis | null): PeopleReport {
 const n = city.size;
 const names = cityNames(city, sim.streets);
 const homes: { b: Building; pop: number; dist: string; idx: number }[] = [];
 let totalPop = 0;

 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const pop = Math.round(uses(b).r * occOf(b));
  if (pop <= 0) continue;
  totalPop += pop;
  const ad = names.addr.get(b.id);
  const dist = ad ? ad.text.replace(/\s+\d+\s*号$/, '') : `(${b.x},${b.y})`;
  homes.push({ b, pop, dist, idx: b.y * n + b.x });
 }

 const needs: NeedRow[] = NEED_KINDS.map(kind => {
  let sum = 0;
  const byDist = new Map<string, { wSum: number; pop: number; lowest: number; spot: Spot }>();
  if (a) {
   const arr = a.needs[kind];
   for (const h of homes) {
    const v = clamp01(arr[h.idx]);
    sum += v * h.pop;
    const prev = byDist.get(h.dist);
    if (!prev) byDist.set(h.dist, { wSum: v * h.pop, pop: h.pop, lowest: v, spot: spotOf(h.b) });
    else {
     prev.wSum += v * h.pop;
     prev.pop += h.pop;
     if (v < prev.lowest) { prev.lowest = v; prev.spot = spotOf(h.b); }
    }
   }
  }
  let worst: NeedDistrict | null = null;
  for (const [name, d] of byDist) {
   const avg = d.wSum / d.pop;
   if (avg >= 0.75) continue;
   if (!worst || avg < worst.score || (avg === worst.score && d.pop > worst.pop)) {
    worst = { name, score: avg, pop: d.pop, spot: d.spot };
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
  reasons,
  needs,
 };
}
