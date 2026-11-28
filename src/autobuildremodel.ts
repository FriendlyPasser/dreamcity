import type { AutoCtx } from './autobuildneeds';
import { STREET_LENGTH, STREET_SPACING, repairTargets } from './autobuildroads';
import { roadPlanRule, roadRule } from './challenges';
import {
 City, SERVICE_KINDS, ZONE_OF, housesPeople, lPath, residentsOf, roadConnected, specs,
 type Building, type Kind, type Point, type Zone,
} from './core';
import { decorOf } from './decor';
import { facilityInfo, landReason, type Edit, type Facility } from './edits';
import { FREIGHT_SITES, freightFrontage, isFreight, hasWater, sideTouches } from './freight';
import { totalFunding } from './funding';
import { GARBAGE } from './garbage';
import { installmentPart } from './installments';
import { LARGE } from './large';
import { installmentFor } from './loans';
import { cleanCapacity, isClean } from './neighborhood';
import { canUse } from './progress';
import { ROAD_LEVELS } from './roads';
import {
 GROW_MIN_DEMAND, POLLUTED_LOT, POLLUTION_EMISSIONS, ROAD_REACH, SERVICES, UTILITY_CAPACITY,
 census, demandOf, footprintPollution, serviceBudget, transitUpkeep, utilitySupply,
 type Analysis, type SimState,
} from './sim';
import { MODES } from './transit';
import { neighbours } from './traffic';

export const BASE_ZONE: Record<Zone, Zone> = { 0: 0, 1: 1, 4: 1, 5: 1, 2: 2, 6: 2, 3: 3, 7: 7, 8: 8, 9: 9 };
export const REDEV_WAIT_LOTS = 8;

export type RemodelCtx = AutoCtx & {
 zones: readonly Zone[];
 empty: (x: number, y: number) => boolean;
 available: (x: number, y: number) => boolean;
 unsafeIndustry: Uint8Array;
 unsafeHome: Uint8Array;
 unsafeFor: (z: Zone) => Uint8Array | null;
 waiting: () => number[];
 comp: Int32Array;
};

export type ClearRectOpts = {
 flat: boolean;
 allow: (b: Building) => boolean;
 allowEmptyZones?: boolean;
};

export type ClearRectResult =
 | { ok: true; buildings: Map<number, Building>; score: number }
 | { ok: false };

export type ClearSiteOpts = {
 spacing?: number;
 maxDist?: number;
 avoid?: Uint8Array;
 allow?: (b: Building) => boolean;
 minUncovered?: { uncoveredIds: ReadonlySet<number>; total: number; threshold: number };
 minPop?: { current: number; floor: number };
 siteFilter?: (p: Point) => boolean;
};

export const activeStoryIds = (sim: SimState): Set<number> => new Set(sim.stories.map(s => s.building));

export const isProtected = (b: Building, stories: ReadonlySet<number>): boolean =>
 Boolean(b.keepsake) || stories.has(b.id);

// Auto build never knocks down a place people live or work in that its zone still wants: only trees, decor, and zoned
// buildings that stand mostly empty or whose zone has no demand. Its edits cannot be undone by the player.
export const VACANT = .35;
export const isRemovableForSpace = (b: Building, stories: ReadonlySet<number>, sim: Pick<SimState, 'demand'>): boolean =>
 !isProtected(b, stories) && (b.kind === 'tree' || b.kind === 'decor'
  || (ZONE_OF[b.kind] > 0 && ((b.occ ?? 1) < VACANT || demandOf(sim.demand, ZONE_OF[b.kind]) <= GROW_MIN_DEMAND)));

export function buildingLoss(b: Building, sim: SimState): number {
 if (b.wild) return 0;
 if (b.kind === 'tree' || b.kind === 'decor') return 1;
 const z = ZONE_OF[b.kind];
 if (!z) return 1000;
 const occ = b.occ ?? 1;
 const size = b.w * b.d * b.floors;
 if (occ < 0.25) return 10 + size * occ;
 if (demandOf(sim.demand, z) <= GROW_MIN_DEMAND) return 50 + size * (0.5 + occ);
 return 500 + size * (1 + occ * 4);
}

export function clearRectCheck(
 city: City,
 sim: SimState,
 stories: ReadonlySet<number>,
 x: number,
 y: number,
 w: number,
 d: number,
 opts: ClearRectOpts,
): ClearRectResult {
 if (!city.inside(x, y) || !city.inside(x + w - 1, y + d - 1)) return { ok: false };
 const n = city.size;
 const baseTerrain = city.terrain[y * n + x];
 const buildings = new Map<number, Building>();
 let zoneCount = 0;

 for (let ty = y; ty < y + d; ty++) {
  for (let tx = x; tx < x + w; tx++) {
   const idx = ty * n + tx;
   if (!city.isOpen(tx, ty) || city.water(tx, ty) || city.roads[idx]) return { ok: false };
   if (opts.flat && city.terrain[idx] !== baseTerrain) return { ok: false };
   if (city.zones[idx] > 0) zoneCount++;
   const b = city.at(tx, ty);
   if (b) buildings.set(b.id, b);
  }
 }

 for (const b of buildings.values()) {
  if (isProtected(b, stories) || !opts.allow(b)) return { ok: false };
 }

 if (buildings.size === 0 && (!opts.allowEmptyZones || zoneCount === 0)) return { ok: false };

 let score = 0.5 * zoneCount;
 for (const b of buildings.values()) score += buildingLoss(b, sim);
 return { ok: true, buildings, score };
}

export function projectedUpkeep(city: City, sim: SimState, a: Analysis): number {
 const c = census(city);
 const sameBudget = SERVICE_KINDS.every(k => serviceBudget(sim, k) === sim.budget);
 const services = sameBudget
  ? c.serviceUpkeep * sim.budget
  : c.freightUpkeep * sim.budget + SERVICE_KINDS.reduce((sum, k) => sum + c.upkeepByService[k] * serviceBudget(sim, k), 0);
 const transit = transitUpkeep(c.stops, a.transit.plan, c.tramStops, c.metroStops);
 const loans = sim.loans.reduce((sum, l) => {
  const inst = installmentFor(l);
  return sum + inst.principal + inst.interest;
 }, 0);
 const installments = sim.installments.reduce((sum, p) => sum + installmentPart(p), 0);
 const funding = sim.austerity.active ? 0 : totalFunding(sim.ledger.funding);
 return Math.round(c.roadUpkeep) + Math.round(services) + Math.round(c.trees * .2) + Math.round(transit) + loans + installments + funding;
}

type CoreGroup = 'police' | 'fire' | 'clinic' | 'school' | 'garbage' | 'waste';

const CORE_GROUP: Partial<Record<Kind, CoreGroup>> = {
 police: 'police', policehq: 'police',
 fire: 'fire', firehq: 'fire',
 clinic: 'clinic', hospital: 'clinic',
 school: 'school', highschool: 'school',
 garbage: 'garbage',
 landfill: 'waste', recycler: 'waste', incinerator: 'waste',
};

const CORE_BUDGET_KIND: Record<CoreGroup, 'police' | 'fire' | 'clinic' | 'school' | 'garbage'> = {
 police: 'police',
 fire: 'fire',
 clinic: 'clinic',
 school: 'school',
 garbage: 'garbage',
 waste: 'garbage',
};

const TIER1_PARK_CULTURE = new Set<Kind>(['park', 'citypark', 'bathhouse', 'community', 'shrine']);
const TIER1_SCHOOL = new Set<Kind>(['library', 'nursery', 'university']);
const FARE_AND_FREIGHT = new Set<Kind>(['airport', 'depot', 'dock', 'station']);

export function austerityTrim(city: City, sim: SimState, a: Analysis): Edit | undefined {
 if (sim.free || !sim.austerity.active || sim.day < 30) return undefined;
 if (projectedUpkeep(city, sim, a) <= sim.lastIncome) return undefined;

 const stories = activeStoryIds(sim);
 const usedStops = new Set(sim.lines.flatMap(l => l.stops));
 const groupCounts: Record<CoreGroup, number> = { police: 0, fire: 0, clinic: 0, school: 0, garbage: 0, waste: 0 };
 let powerCount = 0;

 for (const b of city.buildings.values()) {
  const g = CORE_GROUP[b.kind];
  if (g) groupCounts[g]++;
  if (b.kind === 'utility' || b.kind === 'powerplant' || isClean(b.kind)) powerCount++;
 }

 const utilityBgt = serviceBudget(sim, 'utility');
 const u = utilitySupply(city, utilityBgt);
 const currentCap = u.capacity + a.garbage.power;
 const powerCapOf = (b: Building): number => {
  if (b.kind === 'utility') return UTILITY_CAPACITY * utilityBgt;
  if (b.kind === 'powerplant') return LARGE.powerplant.capacity * utilityBgt;
  if (isClean(b.kind)) return cleanCapacity(city, b.kind, b) * utilityBgt;
  return 0;
 };

 let bestTier = Infinity;
 let bestUpkeep = -Infinity;
 let bestId = Infinity;

 for (const b of city.buildings.values()) {
  if (isProtected(b, stories) || ZONE_OF[b.kind] > 0) continue;

  let tier = -1;
  let monthlyUpkeep = 0;

  if ((b.kind === 'stop' || b.kind === 'tramstop' || b.kind === 'metrostation') && !usedStops.has(b.id)) {
   tier = 0;
   monthlyUpkeep = b.kind === 'stop' ? MODES.bus.stopUpkeep : b.kind === 'tramstop' ? MODES.tram.stopUpkeep : MODES.metro.stopUpkeep;
  } else if (TIER1_PARK_CULTURE.has(b.kind)) {
   tier = 1;
   monthlyUpkeep = facilityInfo(b.kind as Facility).upkeep * serviceBudget(sim, 'park');
  } else if (TIER1_SCHOOL.has(b.kind)) {
   tier = 1;
   monthlyUpkeep = facilityInfo(b.kind as Facility).upkeep * serviceBudget(sim, 'school');
  } else if (FARE_AND_FREIGHT.has(b.kind)) {
   // They bring in tourists, fares and cheaper freight, so they go last.
   tier = 5;
   monthlyUpkeep = facilityInfo(b.kind as Facility).upkeep * sim.budget;
  } else if (b.kind === 'utility' || b.kind === 'powerplant' || isClean(b.kind)) {
   if (powerCount > 1 && currentCap - powerCapOf(b) > Math.max(u.demand * 1.15, u.demand + 100)) {
    tier = 2;
    monthlyUpkeep = facilityInfo(b.kind as Facility).upkeep * utilityBgt;
   }
  } else if (CORE_GROUP[b.kind]) {
   const g = CORE_GROUP[b.kind]!;
   const incOk = b.kind !== 'incinerator' || currentCap - (a.garbage.processed.get(b.id) ?? 0) * GARBAGE.power > u.demand;
   if (groupCounts[g] >= 2 && incOk) {
    tier = 3;
    monthlyUpkeep = facilityInfo(b.kind as Facility).upkeep * serviceBudget(sim, CORE_BUDGET_KIND[g]);
   }
  } else if (b.kind === 'pier' && !usedStops.has(b.id) && sim.scenario !== 'islands') {
   tier = 4;
   monthlyUpkeep = facilityInfo('pier').upkeep * sim.budget;
  }

  if (tier < 0) continue;
  if (tier < bestTier || (tier === bestTier && (monthlyUpkeep > bestUpkeep || (monthlyUpkeep === bestUpkeep && b.id < bestId)))) {
   bestTier = tier;
   bestUpkeep = monthlyUpkeep;
   bestId = b.id;
  }
 }

 return bestId < Infinity ? { t: 'erase', id: bestId } : undefined;
}

export function clearPolluter(ctx: RemodelCtx, blockedOnly: boolean): Edit | undefined {
 const { city, sim, a, n } = ctx;
 const stories = activeStoryIds(sim);

 const canRemovePolluter = (p: Building): boolean => {
  if (!POLLUTION_EMISSIONS[p.kind] || isProtected(p, stories)) return false;
  if (blockedOnly && p.kind !== 'factory' && p.kind !== 'lab') return false;
  if (!city.openRect(p.x, p.y, p.x + p.w - 1, p.y + p.d - 1)) return false;
  if (p.kind === 'incinerator') {
   const loss = (a.garbage.processed.get(p.id) ?? 0) * GARBAGE.power;
   if (ctx.utility.capacity - loss <= ctx.utility.demand) return false;
  }
  return true;
 };

 const pollutedHomes: Building[] = [];
 if (!blockedOnly) {
  for (const b of city.buildings.values()) {
   if (housesPeople(ZONE_OF[b.kind]) && (b.occ ?? 1) > 0 && footprintPollution(a.pollution, n, b) >= POLLUTED_LOT) {
    pollutedHomes.push(b);
   }
  }
  if (!pollutedHomes.length) return undefined;
 } else if (!ctx.zones.some(housesPeople)) {
  return undefined;
 }

 let best: Building | undefined;
 let bestTier = Infinity;
 let bestCount = 0;

 for (const p of city.buildings.values()) {
  if (!canRemovePolluter(p)) continue;
  const r = POLLUTION_EMISSIONS[p.kind]!.radius;
  const x0 = Math.max(0, p.x - r), y0 = Math.max(0, p.y - r);
  const x1 = Math.min(n - 1, p.x + p.w - 1 + r), y1 = Math.min(n - 1, p.y + p.d - 1 + r);

  let count = 0;
  if (!blockedOnly) {
   for (const h of pollutedHomes) {
    if (h.x <= x1 && h.x + h.w - 1 >= x0 && h.y <= y1 && h.y + h.d - 1 >= y0) count++;
   }
  } else {
   for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
     const idx = ty * n + tx;
     if (ctx.empty(tx, ty) && ctx.access[idx] >= 0 && ctx.connected[ctx.access[idx]] && ctx.unsafeHome[idx]) {
      count++;
     }
    }
   }
  }
  if (count <= 0) continue;

  const tier = p.kind === 'factory' || p.kind === 'lab' ? 0 : 1;
  if (tier < bestTier || (tier === bestTier && (count > bestCount || (count === bestCount && (!best || p.id < best.id))))) {
   best = p;
   bestTier = tier;
   bestCount = count;
  }
 }

 return best ? { t: 'clear', a: { x: best.x, y: best.y }, b: { x: best.x + best.w - 1, y: best.y + best.d - 1 } } : undefined;
}

class MinHeap {
 private keys = new Float64Array(256);
 private vals = new Int32Array(256);
 size = 0;
 lastKey = 0;

 push(key: number, val: number) {
  let i = this.size++;
  if (i === this.keys.length) {
   const nk = new Float64Array(i * 2), nv = new Int32Array(i * 2);
   nk.set(this.keys);
   nv.set(this.vals);
   this.keys = nk;
   this.vals = nv;
  }
  const keys = this.keys, vals = this.vals;
  while (i > 0) {
   const p = (i - 1) >> 1;
   if (keys[p] <= key) break;
   keys[i] = keys[p];
   vals[i] = vals[p];
   i = p;
  }
  keys[i] = key;
  vals[i] = val;
 }

 pop(): number {
  const keys = this.keys, vals = this.vals;
  const top = vals[0];
  this.lastKey = keys[0];
  const size = --this.size;
  if (size) {
   const lk = keys[size], lv = vals[size];
   let i = 0;
   for (;;) {
    let c = i * 2 + 1;
    if (c >= size) break;
    if (c + 1 < size && keys[c + 1] < keys[c]) c++;
    if (keys[c] >= lk) break;
    keys[i] = keys[c];
    vals[i] = vals[c];
    i = c;
   }
   keys[i] = lk;
   vals[i] = lv;
  }
  return top;
 }
}

export function clearForRepair(ctx: RemodelCtx, powerReserve: number): Edit | undefined {
 const { city, sim, roads, connected, comp, empty, reserve, n } = ctx;
 const { targets, power, any } = repairTargets(city, connected, comp);
 if (!any || !roads.length || (!sim.free && sim.money < powerReserve + ROAD_LEVELS[1].cost) || roadRule(sim, 1)) return undefined;

 const N = n * n;
 const stories = activeStoryIds(sim);
 const bestCost = new Float64Array(N).fill(Infinity);
 const steps = new Int8Array(N).fill(-1);
 const prev = new Int32Array(N).fill(-1);
 const heap = new MinHeap();

 for (const r of roads) {
  bestCost[r] = 0;
  steps[r] = 0;
  heap.push(0, r);
 }

 while (heap.size) {
  const cur = heap.pop();
  if (heap.lastKey > bestCost[cur]) continue;
  const curSteps = steps[cur];

  for (const j of neighbours(cur, n)) {
   if (j < 0 || !roadConnected(city, cur, j)) continue;

   if (comp[j] >= 0) {
    if (curSteps === 0 || connected[j] || !targets[comp[j]]) continue;
    const path: number[] = [];
    for (let k = cur; steps[k] > 0; k = prev[k]) path.push(k);
    if (path.every(idx => empty(idx % n, (idx / n) | 0))) continue;

    const first = path[path.length - 1], last = path[0];
    const cells = new Set(path);
    const keep = power[comp[j]] ? powerReserve : reserve;
    if (!sim.free && path.length * ROAD_LEVELS[1].cost + keep + Math.ceil(path.length * ROAD_LEVELS[1].upkeep) > sim.money) continue;

    for (const [aIdx, bIdx] of [[first, last], [last, first]]) {
     const start = { x: aIdx % n, y: (aIdx / n) | 0 };
     const end = { x: bIdx % n, y: (bIdx / n) | 0 };
     const lp = lPath(start, end);
     if (lp.length !== path.length || !lp.every(p => cells.has(p.y * n + p.x))) continue;
     if (roadPlanRule(city, sim, { fresh: lp, changed: [] }, 1)) continue;

     const s = lp.findIndex(p => !empty(p.x, p.y));
     if (s < 0) continue;
     let e = s;
     if (s + 1 < lp.length && !empty(lp[s + 1].x, lp[s + 1].y)) {
      const dx = lp[s + 1].x - lp[s].x, dy = lp[s + 1].y - lp[s].y;
      e = s + 1;
      while (e + 1 < lp.length && !empty(lp[e + 1].x, lp[e + 1].y) && lp[e + 1].x - lp[e].x === dx && lp[e + 1].y - lp[e].y === dy) e++;
     }

     const pA = lp[s], pB = lp[e];
     const rx = Math.min(pA.x, pB.x), ry = Math.min(pA.y, pB.y);
     const rw = Math.abs(pB.x - pA.x) + 1, rd = Math.abs(pB.y - pA.y) + 1;
     const check = clearRectCheck(city, sim, stories, rx, ry, rw, rd, {
      flat: false,
      allow: b => isRemovableForSpace(b, stories, sim),
      allowEmptyZones: true,
     });
     if (check.ok) return { t: 'clear', a: { x: rx, y: ry }, b: { x: rx + rw - 1, y: ry + rd - 1 } };
    }
   } else if (curSteps < STREET_LENGTH) {
    const nx = j % n, ny = (j / n) | 0;
    let stepCost: number;
    if (empty(nx, ny)) {
     stepCost = 1;
    } else {
     if (!city.isOpen(nx, ny) || city.water(nx, ny) || city.roads[j]) continue;
     const b = city.at(nx, ny);
     if (b) {
      if (!isRemovableForSpace(b, stories, sim)) continue;
      stepCost = 100 + buildingLoss(b, sim);
     } else {
      stepCost = 100;
     }
    }
    const nextCost = bestCost[cur] + stepCost;
    if (nextCost < bestCost[j]) {
     bestCost[j] = nextCost;
     steps[j] = curSteps + 1;
     prev[j] = cur;
     heap.push(nextCost, j);
    }
   }
  }
 }
}

function uniqueInstanceTaken(city: City, kind: Facility): boolean {
 for (const b of city.buildings.values()) {
  if (b.kind === kind && (kind === 'airport' || kind === 'university' || kind === 'lighthouse' || kind === 'gallery' || kind === 'tvtower')) {
   return true;
  }
 }
 return false;
}

export function clearForSite(
 c: AutoCtx,
 kind: Facility,
 tx: number,
 ty: number,
 opts?: ClearSiteOpts,
): Edit | undefined {
 if (uniqueInstanceTaken(c.city, kind)) return undefined;
 const { city, sim, n, reserved } = c;
 const { w, d } = specs[kind];
 const need = isFreight(kind) ? FREIGHT_SITES[kind].need : kind === 'pier' ? 'water' : null;
 if (need === 'water' && !hasWater(city)) return undefined;

 const stories = activeStoryIds(sim);
 const allow = opts?.allow ?? ((b: Building) => isRemovableForSpace(b, stories, sim));
 const spacing = opts?.spacing ?? 0;
 const same = spacing ? [...city.buildings.values()].filter(b => b.kind === kind) : [];

 const seen = new Uint8Array(n * n);
 const cands: number[] = [];
 for (const r of c.roads) {
  const rx = r % n, ry = (r / n) | 0;
  for (let y = ry - d; y <= ry + 1; y++) {
   for (let x = rx - w; x <= rx + 1; x++) {
    if (x < 0 || y < 0 || x + w > n || y + d > n || seen[y * n + x]) continue;
    seen[y * n + x] = 1;
    cands.push(y * n + x);
   }
  }
 }

 let bestRank = Infinity;
 let bestPoint: Point | undefined;

 for (const i of cands) {
  const x = i % n, y = (i / n) | 0;
  if (opts?.maxDist !== undefined && Math.abs(x - tx) + Math.abs(y - ty) > opts.maxDist) continue;
  if (opts?.siteFilter && !opts.siteFilter({ x, y })) continue;
  if (same.some(b => (b.x - x) ** 2 + (b.y - y) ** 2 < spacing ** 2)) continue;

  let tilesOk = true;
  for (let oy = 0; oy < d && tilesOk; oy++) {
   for (let ox = 0; ox < w; ox++) {
    const j = i + oy * n + ox;
    if (reserved[j] || !city.isOpen(x + ox, y + oy) || city.water(x + ox, y + oy) || city.roads[j]
     || c.access[j] < 0 || !c.connected[c.access[j]] || opts?.avoid?.[j]) {
     tilesOk = false;
     break;
    }
   }
  }
  if (!tilesOk || landReason(city, { x, y }, w, d) !== '') continue;
  if (!isClean(kind) && !sideTouches(x, y, w, d, (rx, ry) => city.road(rx, ry) && !!c.connected[ry * n + rx])) continue;
  if (kind === 'station' && x !== 0 && y !== 0 && x + w !== n && y + d !== n) continue;
  if (isFreight(kind) && freightFrontage(city, kind, x, y, w, d) < 0) continue;
  if (need === 'water' && !sideTouches(x, y, w, d, (rx, ry) => city.water(rx, ry) && !city.road(rx, ry))) continue;

  const check = clearRectCheck(city, sim, stories, x, y, w, d, { flat: true, allow });
  if (!check.ok) continue;

  if (opts?.minUncovered) {
   let removed = 0;
   for (const b of check.buildings.values()) if (opts.minUncovered.uncoveredIds.has(b.id)) removed++;
   if (opts.minUncovered.total - removed < opts.minUncovered.threshold) continue;
  }
  if (opts?.minPop) {
   let residentsRemoved = 0;
   for (const b of check.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) residentsRemoved += residentsOf(b);
   if (opts.minPop.current - residentsRemoved < opts.minPop.floor) continue;
  }

  const distSq = (x + w / 2 - tx) ** 2 + (y + d / 2 - ty) ** 2;
  const rank = check.score * 10000 + distSq;
  if (rank < bestRank) {
   bestRank = rank;
   bestPoint = { x, y };
  }
 }

 return bestPoint ? { t: 'clear', a: bestPoint, b: { x: bestPoint.x + w - 1, y: bestPoint.y + d - 1 } } : undefined;
}

export function clearForUtility(ctx: RemodelCtx): Edit | undefined {
 let best = Infinity, cx = ctx.n / 2, cy = ctx.n / 2;
 for (const i of ctx.roads) {
  const d = ctx.distance(i % ctx.n, (i / ctx.n) | 0);
  if (d < best) {
   best = d;
   cx = i % ctx.n;
   cy = (i / ctx.n) | 0;
  }
 }
 for (const kind of ['utility', 'powerplant', 'windmill', 'solar'] as const) {
  if (!canUse(ctx.sim, kind)) continue;
  if (!ctx.sim.free && ctx.sim.money < facilityInfo(kind).cost + SERVICES.utility.upkeep) continue;
  const edit = clearForSite(ctx, kind, cx, cy);
  if (edit) return edit;
 }
}

const DIRECTIONS: readonly [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const MAX_PUNCH = 4;

export function clearForCorridor(ctx: RemodelCtx): Edit | undefined {
 const { city, sim, roads, empty, available, reserved, distance, reserve, n } = ctx;
 if (roadRule(sim, 1)) return undefined;
 const minCost = 3 * (ROAD_LEVELS[1].cost + ROAD_LEVELS[1].upkeep);
 if (!sim.free && sim.money < reserve + minCost) return undefined;

 const stories = activeStoryIds(sim);
 const safe = (patch: number[]) => ctx.needsUtility || ctx.zones.some(z => patch.every(j => !ctx.unsafeFor(z)?.[j]));
 const maxAfford = sim.free ? STREET_LENGTH : Math.floor((sim.money - reserve) / (ROAD_LEVELS[1].cost + ROAD_LEVELS[1].upkeep));

 let bestPriority = Infinity;
 let bestScore = Infinity;
 let bestUsable = -1;
 let bestDist = Infinity;
 let bestEdit: Edit | undefined;

 for (const r of roads) {
  const rx = r % n, ry = (r / n) | 0;
  for (const [dx, dy] of DIRECTIONS) {
   const ax = rx + dx, ay = ry + dy;
   if (!city.inside(ax, ay) || city.road(ax, ay)) continue;

   const isDeadEnd = city.road(ax - 2 * dx, ay - 2 * dy)
    && !city.road(ax - dx + dy, ay - dy - dx)
    && !city.road(ax - dx - dy, ay - dy + dx);
   const onGrid = dx === 0 ? ax % STREET_SPACING === 0 : ay % STREET_SPACING === 0;
   const priority = isDeadEnd ? 0 : onGrid ? 1 : 2;
   if (priority > bestPriority) continue;

   const rayTiles: number[] = [];
   let prevIdx = r;
   let blockedCount = 0;
   let firstBlocked = -1;
   let lastBlocked = -1;
   let lastEmpty = -1;

   for (let k = 0; k < STREET_LENGTH; k++) {
    const x = ax + dx * k, y = ay + dy * k, idx = y * n + x;
    if (!city.inside(x, y) || !city.isOpen(x, y) || city.water(x, y) || city.roads[idx] || !roadConnected(city, prevIdx, idx)) break;
    if (k >= 2 && [1, 2].some(d => city.road(x + dy * d, y - dx * d) || city.road(x - dy * d, y + dx * d))) break;
    const b = city.at(x, y);
    if (b && !isRemovableForSpace(b, stories, sim)) break;

    if (!empty(x, y)) {
     blockedCount++;
     if (blockedCount > MAX_PUNCH) break;
     if (firstBlocked < 0) firstBlocked = k;
     lastBlocked = k;
    } else {
     lastEmpty = k;
    }
    prevIdx = idx;
    rayTiles.push(idx);
   }

   if (firstBlocked < 0 || lastEmpty <= lastBlocked) continue;

   const pA = { x: ax + dx * firstBlocked, y: ay + dy * firstBlocked };
   const pB = { x: ax + dx * lastBlocked, y: ay + dy * lastBlocked };
   const clx = Math.min(pA.x, pB.x), cly = Math.min(pA.y, pB.y);
   const clw = Math.abs(pB.x - pA.x) + 1, cld = Math.abs(pB.y - pA.y) + 1;
   const check = clearRectCheck(city, sim, stories, clx, cly, clw, cld, {
    flat: false,
    allow: b => isRemovableForSpace(b, stories, sim),
    allowEmptyZones: priority < 2,
   });
   if (!check.ok) continue;

   if (priority === 2) {
    const cleared = new Set<number>();
    let minX = clx, maxX = clx + clw - 1, minY = cly, maxY = cly + cld - 1;
    for (let ty = cly; ty < cly + cld; ty++) for (let tx = clx; tx < clx + clw; tx++) cleared.add(ty * n + tx);
    for (const b of check.buildings.values()) {
     minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x + b.w - 1);
     minY = Math.min(minY, b.y); maxY = Math.max(maxY, b.y + b.d - 1);
     for (let ty = b.y; ty < b.y + b.d; ty++) for (let tx = b.x; tx < b.x + b.w; tx++) cleared.add(ty * n + tx);
    }
    let thrashes = false;
    for (let py = Math.max(0, minY - 1); py <= Math.min(n - 2, maxY) && !thrashes; py++) {
     for (let px = Math.max(0, minX - 1); px <= Math.min(n - 2, maxX); px++) {
      const patch = [py * n + px, py * n + px + 1, (py + 1) * n + px, (py + 1) * n + px + 1];
      const ok = patch.every(j => {
       if (reserved[j] || ctx.access[j] < 0 || !ctx.connected[ctx.access[j]]) return false;
       const tx = j % n, ty = (j / n) | 0;
       return available(tx, ty) || (cleared.has(j) && city.isOpen(tx, ty) && !city.water(tx, ty) && !city.roads[j]);
      });
      if (ok && ctx.zones.some(z => patch.every(j => !ctx.unsafeFor(z)?.[j]))) thrashes = true;
     }
    }
    if (thrashes) continue;
   }

   const minLen = Math.max(3, lastBlocked + 2);
   const lengths = new Set([minLen, 6, STREET_LENGTH, rayTiles.length, maxAfford]);
   for (const length of lengths) {
    if (length < minLen || length > rayTiles.length || length > maxAfford) continue;
    const roadSlice = rayTiles.slice(0, length);
    const fresh = roadSlice.map(idx => ({ x: idx % n, y: (idx / n) | 0 }));
    if (roadPlanRule(city, sim, { fresh, changed: [] }, 1)) continue;
    if (!sim.free && length * ROAD_LEVELS[1].cost + reserve + Math.ceil(length * ROAD_LEVELS[1].upkeep) > sim.money) continue;

    const newRoad = new Set(roadSlice);
    const reach = new Set<number>();
    for (const i of newRoad) {
     const ix = i % n, iy = (i / n) | 0;
     for (let oy = -ROAD_REACH; oy <= ROAD_REACH; oy++) {
      for (let ox = -ROAD_REACH; ox <= ROAD_REACH; ox++) {
       const x = ix + ox, y = iy + oy;
       if (Math.abs(ox) + Math.abs(oy) <= ROAD_REACH && empty(x, y) && !newRoad.has(y * n + x)) reach.add(y * n + x);
      }
     }
    }
    const usable = new Set<number>();
    for (const i of reach) {
     const x = i % n, y = (i / n) | 0;
     if (x + 1 >= n || y + 1 >= n) continue;
     const patch = [i, i + 1, i + n, i + n + 1];
     if (safe(patch) && patch.every(j => !reserved[j] && !newRoad.has(j) && empty(j % n, (j / n) | 0) && (reach.has(j) || available(j % n, (j / n) | 0)))) {
      for (const j of patch) if (!available(j % n, (j / n) | 0)) usable.add(j);
     }
    }
    if (usable.size < 4) continue;

    const bx = ax + dx * (length - 1), by = ay + dy * (length - 1);
    const dist = distance((ax + bx) / 2, (ay + by) / 2);
    if (
     priority < bestPriority
     || (priority === bestPriority && (check.score < bestScore
      || (check.score === bestScore && (usable.size > bestUsable
       || (usable.size === bestUsable && dist < bestDist)))))
    ) {
     bestPriority = priority;
     bestScore = check.score;
     bestUsable = usable.size;
     bestDist = dist;
     bestEdit = { t: 'clear', a: { x: clx, y: cly }, b: { x: clx + clw - 1, y: cly + cld - 1 } };
    }
   }
  }
 }

 return bestEdit;
}

const densityRank = (z: Zone): number => z === 5 ? 3 : z === 1 || z === 6 ? 2 : z === 4 ? 1 : 0;

export function clearForRedevelop(
 ctx: RemodelCtx,
 zoneForFn: (z: Zone, i: number) => Zone,
 thresholds: { low: number; high: number; mixedPop: number },
): Edit | undefined {
 const { city, sim, a, n, access, connected, reserved, unsafeFor, unsafeHome, distance } = ctx;
 const stories = activeStoryIds(sim);
 const wait = ctx.waiting();

 const anchors: number[] = [];
 for (let y = 0; y < n - 1; y++) {
  for (let x = 0; x < n - 1; x++) {
   const i = y * n + x;
   if (access[i] < 0 || !connected[access[i]] || reserved[i]) continue;
   if (access[i + 1] < 0 || !connected[access[i + 1]] || reserved[i + 1]) continue;
   if (access[i + n] < 0 || !connected[access[i + n]] || reserved[i + n]) continue;
   if (access[i + n + 1] < 0 || !connected[access[i + n + 1]] || reserved[i + n + 1]) continue;
   if (city.roads[i] || city.roads[i + 1] || city.roads[i + n] || city.roads[i + n + 1]) continue;
   if (!city.cells[i] && !city.cells[i + 1] && !city.cells[i + n] && !city.cells[i + n + 1]) continue;
   if (landReason(city, { x, y }, 2, 2) !== '') continue;
   anchors.push(i);
  }
 }

 for (let zi = 0; zi < ctx.zones.length; zi++) {
  const z = ctx.zones[zi];
  if (wait[BASE_ZONE[z]] >= REDEV_WAIT_LOTS) continue;
  const unsafe = unsafeFor(z);
  const higher = ctx.zones.slice(0, zi);
  let bestRank = Infinity;
  let bestAt = -1;

  for (const i of anchors) {
   if (unsafe && (unsafe[i] || unsafe[i + 1] || unsafe[i + n] || unsafe[i + n + 1])) continue;
   if (higher.some(z0 => { const u0 = unsafeFor(z0); return !u0 || (!u0[i] && !u0[i + 1] && !u0[i + n] && !u0[i + n + 1]); })) continue;
   const x = i % n, y = (i / n) | 0;
   const check = clearRectCheck(city, sim, stories, x, y, 2, 2, {
    flat: true,
    allow: b => isRemovableForSpace(b, stories, sim) && (b.kind === 'tree' || b.kind === 'decor' || BASE_ZONE[ZONE_OF[b.kind]] !== BASE_ZONE[z]),
   });
   if (!check.ok) continue;
   const rank = check.score * 10000 + distance(x + 0.5, y + 0.5);
   if (rank < bestRank) {
    bestRank = rank;
    bestAt = i;
   }
  }
  if (bestAt >= 0) {
   const x = bestAt % n, y = (bestAt / n) | 0;
   return { t: 'clear', a: { x, y }, b: { x: x + 1, y: y + 1 } };
  }
 }

 if (ctx.zones.includes(1) && wait[1] < REDEV_WAIT_LOTS) {
  let bestRank = Infinity;
  let bestAt = -1;

  for (const i of anchors) {
   if (unsafeHome[i] || unsafeHome[i + 1] || unsafeHome[i + n] || unsafeHome[i + n + 1]) continue;
   const nextZ = zoneForFn(1, i);
   const nextRank = densityRank(nextZ);
   if (nextRank <= 1) continue;

   const x = i % n, y = (i / n) | 0;
   const check = clearRectCheck(city, sim, stories, x, y, 2, 2, {
    flat: true,
    allow: b => !isProtected(b, stories) && (
     b.kind === 'tree' || b.kind === 'decor'
     || (housesPeople(ZONE_OF[b.kind]) && densityRank(ZONE_OF[b.kind]) > 0 && densityRank(ZONE_OF[b.kind]) < nextRank && b.floors <= 2 && (b.occ ?? 1) < VACANT)
    ),
   });
   if (!check.ok) continue;

   const resBuildings: Building[] = [];
   let lvDrop = 0;
   for (const b of check.buildings.values()) {
    if (housesPeople(ZONE_OF[b.kind])) resBuildings.push(b);
    if (b.kind === 'cottage') lvDrop += 0.03;
    else if (b.kind === 'tree') lvDrop += 0.07;
    else if (b.kind === 'decor') lvDrop += decorOf(b)?.value ?? 0;
   }
   if (!resBuildings.length) continue;

   // Margin above zoneFor thresholds prevents clearing cottages or trees only to re-zone low density.
   if (sim.pop >= thresholds.mixedPop && lvDrop > 0) {
    const req = (nextZ === 5 ? thresholds.high : thresholds.low) + lvDrop + 0.005;
    if (a.landValue[i] < req) continue;
   }

   let residentsLost = 0;
   for (const b of resBuildings) residentsLost += residentsOf(b);
   const rank = residentsLost * 1000 + distance(x + 0.5, y + 0.5);
   if (rank < bestRank) {
    bestRank = rank;
    bestAt = i;
   }
  }
  if (bestAt >= 0) {
   const x = bestAt % n, y = (bestAt / n) | 0;
   return { t: 'clear', a: { x, y }, b: { x: x + 1, y: y + 1 } };
  }
 }
}
