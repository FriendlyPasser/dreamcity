// Age structure ([children, adults, seniors]) and deterministic March 1 natural growth (#111 step 2).
import { CAL_START } from './seasons';
import { City, ZONE_OF, housesPeople, uses, clamp01, occOf, type AgeShare, type Building, type Kind, type ServiceKind } from './core';
import type { Analysis, SimState } from './sim';
import type { NeedKind } from './people';
import { birthFactor, type Funding } from './funding';

/** Age-specific weights across the 5 need categories; every row sums to 1.00 and keeps `goods` at 0.25. */
export const NEED_WEIGHTS_BY_AGE = {
 child:  { living: 0.22, goods: 0.25, work: 0.00, safety: 0.18, joy: 0.35 },
 adult:  { living: 0.20, goods: 0.25, work: 0.27, safety: 0.16, joy: 0.12 },
 senior: { living: 0.32, goods: 0.25, work: 0.00, safety: 0.30, joy: 0.13 },
} as const satisfies Record<'child' | 'adult' | 'senior', Record<NeedKind, number>>;

/** Extra senior environmental sensitivity (noise/pollution aversion) and public transit lift on `living`. */
export const SENIOR_ENV = {
 noiseWeight: 0.35,
 pollutionWeight: 0.30,
 transitLift: 0.18,
} as const;

/** Default newcomer age proportions [children, adults, seniors] by residential zone density. */
export const DEFAULT_AGE_BY_ZONE: Readonly<Record<1 | 4 | 5 | 6, AgeShare>> = {
 4: [0.34, 0.54, 0.12], // low-density cottage: families with children
 1: [0.22, 0.60, 0.18], // medium-density home/tower: balanced
 5: [0.12, 0.74, 0.14], // high-density highrise: skews toward single adults
 6: [0.14, 0.72, 0.14], // mixed-use: skews toward single adults
};

/** Relative departure weights on move-out so young adults leave fastest and seniors stay longest. */
export const MOVE_OUT_WEIGHT: readonly [number, number, number] = [0.95, 1.35, 0.45];

/** Deterministic annual settlement rates triggered once every spring on 3 月 1 日. */
export const AGE_RATES = {
 growUp: 0.09,       // children -> adults
 ageUp: 0.031,       // adults -> seniors
 seniorLeave: 0.088, // seniors leaving / freeing housing capacity
 birth: 0.046,       // baseline yearly birth rate per adult
} as const;

export type AnnualPopStats = { day: number; births: number; grewUp: number; left: number };
export const noPopYear = (): AnnualPopStats => ({ day: -1, births: 0, grewUp: 0, left: 0 });

/** Share of working-age adults participating in the labor force (`0.60 * 11 / 12 === 0.55`). */
export const ADULT_LABOR_PARTICIPATION = 11 / 12;
export const BASELINE_WORKER_SHARE = DEFAULT_AGE_BY_ZONE[1][1] * ADULT_LABOR_PARTICIPATION;

export const RAW_CLINIC_WEIGHT = [0.80, 0.60, 2.50] as const;
export const SCHOOL_LOAD_SCALE = 1 / DEFAULT_AGE_BY_ZONE[1][0];

export const dotAge = (age: readonly [number, number, number], w: readonly [number, number, number]): number =>
 age[0] * w[0] + age[1] * w[1] + age[2] * w[2];

const clinicBaselineDot = dotAge(DEFAULT_AGE_BY_ZONE[1], RAW_CLINIC_WEIGHT);
export const CLINIC_LOAD_WEIGHT: readonly [number, number, number] = [
 RAW_CLINIC_WEIGHT[0] / clinicBaselineDot,
 RAW_CLINIC_WEIGHT[1] / clinicBaselineDot,
 RAW_CLINIC_WEIGHT[2] / clinicBaselineDot,
];

function defaultShareOf(kind: Kind): readonly [number, number, number] {
 const z = ZONE_OF[kind];
 return (z === 1 || z === 4 || z === 5 || z === 6) ? DEFAULT_AGE_BY_ZONE[z] : DEFAULT_AGE_BY_ZONE[1];
}

/** Fresh tuple of default newcomer age shares for a building kind. */
export function defaultAgeOf(kind: Kind): AgeShare {
 const d = defaultShareOf(kind);
 return [d[0], d[1], d[2]];
}

/** Normalize any non-negative triple to sum to 1, falling back to `fallback`. */
export function normalizeAge(c: number, a: number, s: number, fallback: readonly [number, number, number] = DEFAULT_AGE_BY_ZONE[1]): AgeShare {
 const cc = Number.isFinite(c) && c > 0 ? c : 0;
 const aa = Number.isFinite(a) && a > 0 ? a : 0;
 const ss = Number.isFinite(s) && s > 0 ? s : 0;
 const sum = cc + aa + ss;
 if (sum <= 0) return [fallback[0], fallback[1], fallback[2]];
 const nc = cc / sum, na = aa / sum;
 return [nc, na, Math.max(0, 1 - nc - na)];
}

/** Zero-alloc read of a building's normalized age share, defaulting by zone when missing. */
export function readAge(b: Pick<Building, 'kind' | 'age'>): readonly [number, number, number] {
 const a = b.age;
 if (!a) return defaultShareOf(b.kind);
 const c = a[0], ad = a[1], s = a[2];
 if (Number.isFinite(c) && Number.isFinite(ad) && Number.isFinite(s) && c >= 0 && ad >= 0 && s >= 0 && Math.abs(c + ad + s - 1) < 1e-4) {
  return a;
 }
 return normalizeAge(c, ad, s, defaultShareOf(b.kind));
}

/** Read a residential building's normalized age share as a fresh tuple, defaulting by zone when missing. */
export function ageOf(b: Pick<Building, 'kind' | 'age'>): AgeShare {
 const d = defaultAgeOf(b.kind);
 return b.age ? normalizeAge(b.age[0], b.age[1], b.age[2], d) : d;
}

/** Share of residents in a building who participate in the workforce (adults only). */
export const participationOf = (nursery = 0): number => ADULT_LABOR_PARTICIPATION+(.99-ADULT_LABOR_PARTICIPATION)*clamp01(nursery);
export const workforceShareOf = (b: Pick<Building, 'kind' | 'age'>, nursery = 0): number => readAge(b)[1] * participationOf(nursery);

/** Number of workers housed in a residential building. */
export const workersOf = (b: Pick<Building, 'w' | 'd' | 'floors' | 'kind' | 'occ' | 'age' | 'damagedDays'>, nursery = 0): number =>
 Math.round(uses(b).r * occOf(b) * workforceShareOf(b, nursery));

/** Age-weighted service load contributed by a residential building. */
export function serviceDemandOf(b: Pick<Building, 'w' | 'd' | 'floors' | 'kind' | 'occ' | 'age' | 'damagedDays'>, kind: ServiceKind | 'highschool'): number {
 const pop = uses(b).r * occOf(b);
 if (kind === 'school' || kind === 'highschool') return pop * readAge(b)[0] * SCHOOL_LOAD_SCALE;
 if (kind === 'clinic') return pop * dotAge(readAge(b), CLINIC_LOAD_WEIGHT);
 return pop;
}

/** Blend `arrivals` newcomers (aged `incoming`, by default the zone's newcomer mix) into a residential building using population-weighted averaging. */
export function applyInMigration(b: Building, arrivals: number, incoming: AgeShare = defaultAgeOf(b.kind)) {
 const cap = uses(b).r;
 if (cap <= 0 || arrivals <= 0) return;
 const o = occOf(b), oldPop = o * cap;
 const nextOcc = Math.min(1, o + arrivals / cap);
 if (oldPop <= 1e-9) {
  b.age = incoming;
  b.occ = nextOcc;
  return;
 }
 const cur = ageOf(b);
 b.age = normalizeAge(
  cur[0] * oldPop + incoming[0] * arrivals,
  cur[1] * oldPop + incoming[1] * arrivals,
  cur[2] * oldPop + incoming[2] * arrivals,
  incoming,
 );
 b.occ = nextOcc;
}

/** Remove `departures` residents weighted by MOVE_OUT_WEIGHT without making any group negative; returns the leavers' age mix. */
export function applyOutMigration(b: Building, departures: number): AgeShare | undefined {
 const cap = uses(b).r;
 if (cap <= 0 || departures <= 0) return;
 const o = occOf(b), oldPop = o * cap;
 if (oldPop <= 1e-9) { b.occ = 0; return; }
 const lost = Math.min(oldPop, departures);
 const newPop = oldPop - lost;
 const nextOcc = Math.max(0, o - departures / cap);
 if (newPop <= 1e-9) { b.occ = nextOcc; b.age = ageOf(b); return [...b.age] as AgeShare; }

 const cur = ageOf(b);
 const counts: [number, number, number] = [cur[0] * oldPop, cur[1] * oldPop, cur[2] * oldPop];
 let rem = lost;
 for (let pass = 0; pass < 3 && rem > 1e-9; pass++) {
  let wSum = 0;
  for (let i = 0; i < 3; i++) if (counts[i] > 1e-9) wSum += counts[i] * MOVE_OUT_WEIGHT[i];
  if (wSum <= 0) break;
  const stepRem = rem;
  let took = 0;
  for (let i = 0; i < 3; i++) {
   if (counts[i] <= 1e-9) continue;
   const take = Math.min(counts[i], stepRem * (counts[i] * MOVE_OUT_WEIGHT[i] / wSum));
   counts[i] -= take;
   took += take;
  }
  rem = Math.max(0, rem - took);
 }
 const leavers = normalizeAge(cur[0] * oldPop - counts[0], cur[1] * oldPop - counts[1], cur[2] * oldPop - counts[2], cur);
 b.age = normalizeAge(counts[0], counts[1], counts[2], defaultAgeOf(b.kind));
 b.occ = nextOcc;
 return leavers;
}

/** True on 3 月 1 日 (`yearDay === 60`, i.e., `day % 360 === 180` since `day = 0` is 9 月 1 日). */
export const isAnnualSettlementDay = (day: number) => (day + CAL_START) % 360 === 60;

/**
 * Settle one year's deterministic aging, senior departures (capacity-freeing), and births on every
 * residential building. Accepts an optional `preschoolCov` grid hook ahead of `#109` step 2.
 */
export function settleAnnualAge(
 city: City,
 a: Pick<Analysis, 'happiness'> & { coverage: Record<ServiceKind, Float32Array> },
 preschoolCov?: Float32Array,
 childcare: Funding['childcare'] = 'none',
): { births: number; grewUp: number; left: number } {
 const n = city.size;
 let totBirths = 0, totGrewUp = 0, totLeft = 0;
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const cap = uses(b).r;
  if (cap <= 0) continue;
  const pop = occOf(b) * cap;
  if (pop <= 0) continue;

  const [sc, sa, ss] = ageOf(b);
  const c = sc * pop, ad = sa * pop, sr = ss * pop;
  const grewUp = c * AGE_RATES.growUp;
  const aged = ad * AGE_RATES.ageUp;
  const left = sr * AGE_RATES.seniorLeave;

  const c1 = c - grewUp;
  const ad1 = ad + grewUp - aged;
  const sr1 = sr + aged - left;

  const idx = b.y * n + b.x;
  const happy = a.happiness[idx] ?? 0;
  const school = a.coverage.school[idx] ?? 0;
  const preschool = preschoolCov ? (preschoolCov[idx] ?? 0) : 0;
  const happyFactor = clamp01((happy - 0.20) / 0.55);
  const careFactor = 0.25 + 0.75 * clamp01(school) + 0.25 * clamp01(preschool);
  const room = Math.max(0, cap - (c1 + ad1 + sr1));
  const births = Math.min(room, ad * AGE_RATES.birth * happyFactor * careFactor * birthFactor(childcare));

  const c2 = c1 + births;
  const newPop = c2 + ad1 + sr1;
  b.occ = clamp01(newPop / cap);
  b.age = newPop > 1e-9 ? normalizeAge(c2, ad1, sr1, defaultAgeOf(b.kind)) : defaultAgeOf(b.kind);

  totBirths += births;
  totGrewUp += grewUp;
  totLeft += left;
 }
 return { births: Math.round(totBirths), grewUp: Math.round(totGrewUp), left: Math.round(totLeft) };
}

/**
 * Tile-level youth-vs-senior index in `0..1` for residential footprints (`1` = children-heavy,
 * `0.5` = balanced, `0` = senior-heavy), or `-1` outside residential tiles.
 * Matches the `#layer-legend` ramp (`rose` -> `butter` -> `mint`).
 */
export function computeAgeLayer(city: City): Float32Array {
 const n = city.size;
 const out = new Float32Array(n * n).fill(-1);
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const [c, , s] = ageOf(b);
  const v = clamp01(0.5 + (c - s) * 1.4);
  for (let y = b.y; y < b.y + b.d; y++) for (let x = b.x; x < b.x + b.w; x++) out[y * n + x] = v;
 }
 return out;
}

export type AgeSummary = {
 city: { share: AgeShare; pop: number };
 selected: { name: string; share: AgeShare; pop: number } | null;
 year: AnnualPopStats;
};

/** Summarize citywide age shares, optional selected street/building district shares, and March 1 totals. */
export function ageSummary(
 city: City,
 sim: Pick<SimState, 'popYear'>,
 districtBuildings?: { name: string; buildings: Iterable<Building> } | null,
): AgeSummary {
 const sumOf = (iter: Iterable<Building>) => {
  let c = 0, a = 0, s = 0, pop = 0;
  for (const b of iter) {
   if (!housesPeople(ZONE_OF[b.kind])) continue;
   const p = occOf(b) * uses(b).r;
   if (p <= 0) continue;
   const [sc, sa, ss] = ageOf(b);
   c += sc * p; a += sa * p; s += ss * p; pop += p;
  }
  return { share: pop > 0 ? normalizeAge(c, a, s) : [0, 0, 0] as AgeShare, pop: Math.round(pop) };
 };
 const whole = sumOf(city.buildings.values());
 const selected = districtBuildings ? { name: districtBuildings.name, ...sumOf(districtBuildings.buildings) } : null;
 return { city: whole, selected, year: sim.popYear ?? noPopYear() };
}
