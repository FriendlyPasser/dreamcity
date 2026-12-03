// Pure summary of the six municipal services: coverage, capacity, upkeep, and the most underserved district (#109). No DOM.
import { City, SERVICE_KINDS, ZONE_OF, housesPeople, occOf, type Building, type ServiceKind } from './core';
import { isLarge, serviceOf } from './large';
import { cityNames } from './names';
import { uses, census, serviceBudget, SERVICE_CATCHMENT, SERVICE_LOAD, SVC_NAME, type AnalysisView, type SimState } from './sim';
import type { Spot } from './blockers';
import type { Layer } from './tools';

export type ServiceDistrict = { name: string; lackPop: number; spot: Spot };
export type ServiceRow = {
 kind: ServiceKind;
 label: string;
 layer: Layer | null;
 count: number;
 covered: number;
 total: number;
 demand: number | null;
 capacity: number | null;
 loadResidents: number | null;
 share: number | null;
 budget: number;
 upkeep: number;
 worst: ServiceDistrict | null;
};

export const SVC_LAYER: Record<ServiceKind, Layer | null> = {
 garbage: 'garbage',
 utility: null,
 police: 'police',
 fire: 'fire',
 school: 'school',
 clinic: 'clinic',
 park: 'park',
};

const spotOf = (b: Building): Spot => ({ x: b.x, y: b.y, w: b.w, d: b.d, tx: b.x, ty: b.y, id: b.id, tiles: b.w * b.d });

/** Compute per-service coverage, load/capacity, upkeep, and worst district for the current snapshot. */
export function serviceRows(city: City, sim: SimState, a: AnalysisView | null): ServiceRow[] {
 const n = city.size;
 const c = census(city);
 const counts: Record<ServiceKind, number> = { ...c.services };
 const homes: { b: Building; pop: number; dist: string; idx: number }[] = [];
 const names = cityNames(city, sim.streets);
 let total = 0;

 for (const b of city.buildings.values()) {
  if (isLarge(b.kind)) { const k = serviceOf(b.kind); if (k) counts[k]++; }
  else if (housesPeople(ZONE_OF[b.kind])) {
   const pop = Math.round(uses(b).r * occOf(b));
   if (pop <= 0) continue;
   total += pop;
   const ad = names.addr.get(b.id);
   const dist = ad ? ad.text.replace(/\s+\d+\s*号$/, '') : `(${b.x},${b.y})`;
   homes.push({ b, pop, dist, idx: b.y * n + b.x });
  }
 }

 return SERVICE_KINDS.map(kind => {
  const budget = serviceBudget(sim, kind);
  const upkeep = Math.round(c.upkeepByService[kind] * budget);
  let covered = 0;
  const byDist = new Map<string, { lackPop: number; bestScore: number; spot: Spot }>();

  if (a) {
   const covMap = a.coverage[kind];
   for (const h of homes) {
    const cov = Math.max(0, Math.min(1, kind === 'school' ? Math.max(covMap[h.idx], a.coverage.highschool[h.idx]) : covMap[h.idx]));
    if (kind === 'utility') covered += cov > 0 ? Math.round(h.pop * cov) : 0;
    else if (cov > SERVICE_CATCHMENT) covered += h.pop;

    const gap = kind === 'utility' ? (cov >= 0.99 ? 0 : 1 - cov) : (cov >= 0.8 ? 0 : 1 - cov);
    const lack = h.pop * gap;
    if (lack > 0) {
     const prev = byDist.get(h.dist);
     if (!prev) byDist.set(h.dist, { lackPop: lack, bestScore: lack, spot: spotOf(h.b) });
     else {
      prev.lackPop += lack;
      if (lack > prev.bestScore) { prev.bestScore = lack; prev.spot = spotOf(h.b); }
     }
    }
   }
  }

  let worst: ServiceDistrict | null = null;
  for (const [name, d] of byDist) {
   if (d.lackPop < 1) continue;
   if (!worst || d.lackPop > worst.lackPop) worst = { name, lackPop: Math.round(d.lackPop), spot: d.spot };
  }

  const primary = SERVICE_LOAD[kind] ? a?.serviceLoad[kind] : undefined;
  const secondary = kind === 'school' ? a?.serviceLoad.highschool : undefined;
  const load = primary && secondary ? {
   capacity: primary.capacity+secondary.capacity,
   residents: primary.residents+secondary.residents,
   share: Math.min(primary.share, secondary.share),
  } : primary ?? secondary;
  return {
   kind,
   label: SVC_NAME[kind],
   layer: SVC_LAYER[kind],
   count: counts[kind],
   covered: Math.min(total, covered),
   total,
   demand: kind === 'utility' ? (a?.utility.demand ?? 0) : null,
   capacity: kind === 'utility' ? (a?.utility.capacity ?? 0) : load ? load.capacity : null,
   loadResidents: load ? load.residents : null,
   share: load ? load.share : null,
   budget,
   upkeep,
   worst,
  };
 });
}
