import { BLOCK, City, WATER, ZONE_OF, housesPeople, residentsOf, specs, type Point, type ServiceKind } from './core';
import { BASE_TAX, GROW_MIN_DEMAND, POLLUTION_EMISSIONS, ROAD_REACH, SERVICES, TREE_COST, UTILITY_CAPACITY, demandOf, serviceBudget, type AnalysisView, type SimState } from './sim';
import { facilityInfo, landReason, roadPlan, serviceSpot, type Edit, type Facility } from './edits';
import { clearForSite, isRemovableForSpace, projectedUpkeep } from './autobuildremodel';
import { expandRule, roadPlanRule, roadRule } from './challenges';
import { canUse, type Unlock } from './progress';
import { canInstall, installmentTotal } from './installments';
import { GARBAGE, trashRatio } from './garbage';
import { LOAN_TIERS, borrowRefusal } from './loans';
import { cloneTaxes } from './taxes';
import { FUNDING_KEYS, newFunding } from './funding';
import { LARGE, type LargeKind } from './large';
import { outsideWater, sideTouches } from './freight';
import { buildingAccess, MINUTES_PER_TILE, roadAccess, roadComponents } from './traffic';
import { motorRoad } from './roads';
import { INCIDENT, isIncidentKind, stationAccess } from './incidents';
import { expandLeft, expandPrice } from './terrain';
import { collectProblems } from './inspect';
import { THRIVING_DAYS } from './shoppingstreet';
import { shoppingCatchment } from './shopping';
import { FLEET, truckShortfall } from './rawfreight';

export function localShopSites(city: City, a: AnalysisView, access: Int32Array) {
 const homes = a.shopping.shortHomes.size ? new Map([...a.shopping.missing, ...a.shopping.shortHomes]) : a.shopping.missing;
 const motorAccess = homes.size && city.roads.includes(4) ? roadAccess(city, ROAD_REACH, motorRoad) : access;
 const unmet = shoppingCatchment(city, access, homes, motorAccess);
 return (i: number) => unmet.get(i) ?? 0;
}


export type AutoCtx = {
 city: City; sim: SimState; a: AnalysisView; n: number;
 reserve: number; needsUtility: boolean;
 // Water and power drawn against supply (utilitySupply), to build the next plant before the town runs short.
 utility: { demand: number; capacity: number };
 reserved: Uint8Array; roads: readonly number[];
 // access: each tile's nearest road within reach (-1 none); connected: road tiles joined to the map edge.
 access: Int32Array; connected: Uint8Array;
 utilitySiteFilter?: (i: number) => boolean;
 unsafeIndustry?: Uint8Array;
 unsafeWaste?: Uint8Array;
 distance: (x: number, y: number) => number;
};
type Chore = (city: City, sim: SimState) => Edit | undefined;

// #270: from year 3, cash above RICH_HEAL may build coverage while the month runs a deficit no deeper than the cash above
// RICH_HEAL spread over RICH_HEAL_MONTHS; healRunway below still demands 12 months of the deficit after the build's own
// upkeep. Earlier cash is the starting grant, not savings: spending it at a loss sent bay-2 into austerity.
const RICH_HEAL = 10000, RICH_HEAL_MONTHS = 36, RICH_HEAL_DAY = 1080;
const SPARE = 1500, KEEP = 50, MAX_AUTO_LOANS = 2, RETRY_DAYS = 30, LOW_COVER = .2, MIN_UNCOVERED = 4;
const RICH = 40000, POOR = 3000, FUND_SURPLUS = 300, LEAN_BUDGET = .8, MAX_TAX = BASE_TAX+4, MIN_TAX = BASE_TAX-2, RICH_BUDGET = 1.2;
const AVENUE = 3, JAMMED = 1.3, RUN = 12;
// A facility the planner looked for and could not place waits RETRY_DAYS before the next search (sites are the slow part).
const misses = new WeakMap<City, Map<string, number>>();
const waiting = (c: AutoCtx, key: string) => c.sim.day < (misses.get(c.city)?.get(key) ?? -1);
const miss = (c: AutoCtx, key: string) => { let m = misses.get(c.city); if (!m) misses.set(c.city, m = new Map()); m.set(key, c.sim.day+RETRY_DAYS); };

export type SkipReason =
 | { kind: 'cash'; have: number; need: number }
 | { kind: 'surplus'; have: number; need: number }
 | { kind: 'site'; detail?: 'noEdge' | 'noWater' | 'noAvenue' | 'noWaterPair' }
 | { kind: 'condition'; code: string; have?: number; need?: number };

// Why each facility or action was last passed over, for the autoplay report; the planner never reads it.
const skipped = new WeakMap<City, Map<string, SkipReason>>();
export const skipReasons = (city: City) => skipped.get(city) ?? new Map<string, SkipReason>();
export const recordSkip = (city: City, key: string, reason: SkipReason) => {
 let m = skipped.get(city);
 if (!m) skipped.set(city, m = new Map());
 m.set(key, reason);
};

const projCache = new WeakMap<AutoCtx, number>();
export function liveSurplus(c: AutoCtx): number {
 if (c.sim.free) return Infinity;
 let u = projCache.get(c);
 if (u === undefined) projCache.set(c, u = projectedUpkeep(c.city, c.sim, c.a));
 return c.sim.lastIncome - Math.max(c.sim.lastUpkeep, u);
}

// Money free to spend: a month's upkeep stays in hand, since three month-ends below zero bring austerity.
export const spare = (c: AutoCtx) => c.sim.free ? Infinity : c.sim.money-c.reserve-Math.max(SPARE, c.sim.lastUpkeep);

function siteDetail(c: AutoCtx, kind: Facility): 'noEdge' | 'noWater' | 'noAvenue' | 'noWaterPair' | undefined {
 const { city, n } = c;
 if (kind === 'station') {
  for (let i = 0; i < n; i++) {
   if (city.isOpen(i, 0) || city.isOpen(i, n - 1) || city.isOpen(0, i) || city.isOpen(n - 1, i)) return undefined;
  }
  return 'noEdge';
 }
 if (kind === 'dock' || kind === 'pier') {
  if (!hasOpenWater(city)) return 'noWater';
  if (kind === 'pier' && [...city.buildings.values()].some(b => b.kind === 'pier')) return 'noWaterPair';
 }
 if (kind === 'depot' && !c.roads.some(i => city.roads[i] === AVENUE)) return 'noAvenue';
 return undefined;
}

const waterCache = new WeakMap<City, { comp: Int32Array; sizes: number[] }>();
function waterComponents(city: City): { comp: Int32Array; sizes: number[] } {
 const hit = waterCache.get(city);
 if (hit) return hit;
 const n = city.size, N = n * n, comp = new Int32Array(N).fill(-1), sizes: number[] = [];
 const q: number[] = [];
 for (let i = 0; i < N; i++) {
  if (city.terrain[i] !== WATER || comp[i] >= 0) continue;
  const id = sizes.length;
  let count = 0;
  q.length = 0;
  q.push(i);
  comp[i] = id;
  for (let h = 0; h < q.length; h++) {
   const cur = q[h], x = cur % n, y = (cur / n) | 0;
   count++;
   for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
    const j = ny * n + nx;
    if (city.terrain[j] === WATER && comp[j] < 0) { comp[j] = id; q.push(j); }
   }
  }
  sizes.push(count);
 }
 const out = { comp, sizes };
 waterCache.set(city, out);
 return out;
}

function touchedWaterComps(city: City, comp: Int32Array, p: Point, w: number, d: number): Set<number> {
 const out = new Set<number>(), n = city.size;
 sideTouches(p.x, p.y, w, d, (wx, wy) => {
  if (city.inside(wx, wy) && city.terrain[wy * n + wx] === WATER) out.add(comp[wy * n + wx]);
  return false;
 });
 return out;
}

function hasOpenWater(city: City): boolean {
 const n = city.size, B = city.blocks;
 for (let by = 0; by < B; by++) for (let bx = 0; bx < B; bx++) {
  if (!city.open[by * B + bx]) continue;
  const yEnd = Math.min(n, (by + 1) * BLOCK), xEnd = Math.min(n, (bx + 1) * BLOCK);
  for (let y = by * BLOCK; y < yEnd; y++) for (let x = bx * BLOCK; x < xEnd; x++) {
   if (city.terrain[y * n + x] === WATER) return true;
  }
 }
 return false;
}

function hasBigWater(city: City): boolean {
 if (!hasOpenWater(city)) return false;
 const { comp, sizes } = waterComponents(city), n = city.size, B = city.blocks;
 for (let by = 0; by < B; by++) for (let bx = 0; bx < B; bx++) {
  if (!city.open[by * B + bx]) continue;
  const yEnd = Math.min(n, (by + 1) * BLOCK), xEnd = Math.min(n, (bx + 1) * BLOCK);
  for (let y = by * BLOCK; y < yEnd; y++) for (let x = bx * BLOCK; x < xEnd; x++) {
   const id = comp[y * n + x];
   if (id >= 0 && sizes[id] >= 80) return true;
  }
 }
 return false;
}

/** The site for a facility nearest (tx, ty): beside a connected road, on open dry flat land, off the street reservations.
 *  `zoned` also takes zoned tiles nothing has grown on yet (the building clears the zone). */
export function facilitySite(
 c: AutoCtx,
 kind: Facility,
 tx: number,
 ty: number,
 zoned = false,
 spacing = 0,
 avoid?: Uint8Array,
 siteFilter?: (p: Point) => boolean,
 installments = false,
 holeCover?: Float32Array,
): Point | undefined {
 const { city, sim, n, reserved } = c, { w, d } = specs[kind], seen = new Uint8Array(n*n), cands: number[] = [];
 const water = kind === 'dock' || kind === 'pier' ? outsideWater(city) : undefined;
 const same = spacing ? [...city.buildings.values()].filter(b => b.kind === kind) : [];
 for (const r of c.roads) {
  const rx = r%n, ry = (r/n)|0;
  for (let y = ry-d; y <= ry+1; y++) for (let x = rx-w; x <= rx+1; x++) {
   if (x < 0 || y < 0 || x+w > n || y+d > n || seen[y*n+x]) continue;
   seen[y*n+x] = 1; cands.push(y*n+x);
  }
 }
 const dist = (i: number) => (i%n+w/2-tx)**2+(((i/n)|0)+d/2-ty)**2;
 cands.sort((p, q) => dist(p)-dist(q));
 const tile = (i: number) => {
  if (avoid?.[i] || city.roads[i] || reserved[i] || !city.isOpen(i%n, (i/n)|0) || c.access[i] < 0 || !c.connected[c.access[i]]) return false;
  if (city.zones[i] && (!zoned || city.cells[i])) return false;
  const id = city.cells[i]; return !id || !!city.buildings.get(id)?.wild;
 };
 for (const i of cands) {
  const x = i%n, y = (i/n)|0;
  if (siteFilter && !siteFilter({ x, y })) continue;
  let free = true;
  for (let oy = 0; oy < d && free; oy++) for (let ox = 0; ox < w; ox++) if (!tile(i+oy*n+ox)) { free = false; break; }
  const inHole = holeCover ? holeCover[y * n + x] < LOW_COVER : false;
  const sp = inHole ? spacing * .6 : spacing;
  if (!free || landReason(city, { x, y }, w, d) || same.some(b => (b.x-x)**2+(b.y-y)**2 < sp**2)) continue;
  const s = serviceSpot(city, sim, kind, { x, y }, water);
  if (s.ok || (installments && s.edge && s.free && s.road && s.avenue && s.shore && s.wet && s.outside && !s.taken && canUse(sim, kind))) return { x, y };
 }
}


type BuildOpts = {
 spacing?: number;
 avoid?: Uint8Array;
 onNoSite?: () => Edit | undefined;
 netUpkeep?: number;
 unique?: boolean;
 siteFilter?: (p: Point) => boolean;
 coverHeal?: boolean;
 holeCover?: Float32Array;
};

function build(c: AutoCtx, kind: Facility, tx: number, ty: number, opts: BuildOpts = {}): Edit | 'save' | undefined {
 const key = kind;
 if (!canUse(c.sim, kind as Unlock) || waiting(c, key)) return;
 const { cost, upkeep } = facilityInfo(kind), money = spare(c), surplus = liveSurplus(c);
 const effUpkeep = opts.netUpkeep ?? upkeep, needSurplus = effUpkeep + KEEP;
 const cashRunway = !!opts.unique && c.sim.pop >= 800 && effUpkeep - surplus <= 150
  && c.sim.money - cost >= Math.max(SPARE, c.sim.lastUpkeep) + 12 * Math.max(0, effUpkeep - surplus);
 // spare() withholds a full month of upkeep, so ¥20,960 in the bank can still leave
 // nothing to spend (plain-1n year 16). When mood is low, the month is in the black,
 // and cash is already above ¥10k, coverage may use half a month's upkeep as the floor.
 // Do not open this in a deficit (1j) or before the treasury is fat (1o early-game drift).
 // liveSurplus subtracts projectedUpkeep, which runs ahead of the ledger, so a city
 // can post a black month (cash rising) while liveSurplus stays red — richHeal then
 // never fires, which is why 1q and 1r were identical through year 20. Gate on the
 // realized month instead. Keep SPARE + reserve, and a 12-month cushion only for the
 // *new* upkeep the build adds. Refuse a deeper realized deficit (1j).
 const realized = c.sim.lastIncome - c.sim.lastUpkeep;
 const richHeal = !!opts.coverHeal && shouldHealCoverage(c) && c.sim.pop >= 400
  && c.sim.money > RICH_HEAL && realized >= (c.sim.day < RICH_HEAL_DAY ? 0 : -(c.sim.money - RICH_HEAL) / RICH_HEAL_MONTHS);
 const pay = richHeal ? c.sim.money - c.reserve - SPARE : money;
 const healRunway = richHeal
  && pay >= cost
  && c.sim.money - cost - 12 * Math.max(0, effUpkeep - realized) >= SPARE;
 if (!c.sim.free && (c.sim.day < 30 || (surplus < needSurplus && !cashRunway && !healRunway))) {
  recordSkip(c.city, kind, { kind: 'surplus', have: Math.round(surplus), need: Math.round(needSurplus) });
  return opts.coverHeal ? 'save' : undefined;
 }
 const installments = pay < cost && canInstall(c.sim, cost) && c.sim.money >= 0 && c.sim.installments.length < 2
  && surplus >= needSurplus
  && c.sim.money + Math.max(0, surplus - effUpkeep) * 12 >= installmentTotal(cost);
 if (pay < cost && !installments) {
  if (canInstall(c.sim, cost)) recordSkip(c.city, 'installments', { kind: 'condition', code: 'installmentGate', have: Math.round(money), need: 0 });
  recordSkip(c.city, kind, { kind: 'cash', have: Math.round(money), need: cost });
  return 'save';
 }
 if (money >= cost && canInstall(c.sim, cost)) recordSkip(c.city, 'installments', { kind: 'condition', code: 'paidCash', have: Math.round(money), need: cost });
 const spacing = opts.spacing ?? 0;
 // Street frontage fills with zones early, so a facility may also take zoned lots nothing has grown on.
 const p = facilitySite(c, kind, tx, ty, false, spacing, opts.avoid, opts.siteFilter, installments, opts.holeCover)
  ?? facilitySite(c, kind, tx, ty, true, spacing, opts.avoid, opts.siteFilter, installments, opts.holeCover);
 if (!p) {
  const clear = opts.onNoSite?.();
  if (clear) return clear;
  miss(c, key);
  const detail = siteDetail(c, kind);
  recordSkip(c.city, kind, { kind: 'site', ...(detail ? { detail } : {}) });
  return;
 }
 return { t: 'service', kind, p, ...(installments ? { installments: true } : {}) };
}

function centre(c: AutoCtx) {
 let best = Infinity, x = c.n/2, y = c.n/2;
 for (const i of c.roads) { const d = c.distance(i%c.n, (i/c.n)|0); if (d < best) { best = d; x = i%c.n; y = (i/c.n)|0; } }
 return { x, y };
}

const COVERED: readonly ServiceKind[] = ['police', 'fire', 'clinic', 'school', 'garbage', 'park'];
const SPACING: Partial<Record<ServiceKind, number>> = { park: 1 };
// Stations a town of this size may have of one kind. Coverage is capped by each station's load, so a growing town always shows
// some homes outside reach; without a cap one service soaks up every month's surplus and the others never come.
const RESIDENTS_PER_STATION = 800;
const stationCap = (pop: number) => 1+Math.floor(pop/RESIDENTS_PER_STATION);
const healCap = (pop: number, kind?: ServiceKind) => 1+Math.floor(pop / (kind === 'park' ? 150 : 200));
const coverageCap = (c: Pick<AutoCtx, 'sim'>) => shouldHealCoverage(c) ? healCap(c.sim.pop) : stationCap(c.sim.pop);


type UpgradeSpec = { large: LargeKind; small: ServiceKind; equivalent: number; minSmall: number };
const UPGRADES: readonly UpgradeSpec[] = [
 { large: 'highschool', small: 'school', equivalent: 3, minSmall: 2 },
 { large: 'policehq', small: 'police', equivalent: 3, minSmall: 2 },
 { large: 'hospital', small: 'clinic', equivalent: 3, minSmall: 2 },
 { large: 'firehq', small: 'fire', equivalent: 3, minSmall: 2 },
 { large: 'citypark', small: 'park', equivalent: 3, minSmall: 2 },
 { large: 'powerplant', small: 'utility', equivalent: 3, minSmall: 2 },
];
const UPGRADE_FOR_SMALL = new Map<ServiceKind, UpgradeSpec>(UPGRADES.map(u => [u.small, u]));

function buildingCounts(city: City): Map<string, number> {
 const have = new Map<string, number>();
 for (const b of city.buildings.values()) have.set(b.kind, (have.get(b.kind) ?? 0)+1);
 return have;
}

function smallCentroid(city: City, small: ServiceKind, fallback: Point): Point {
 let sx = 0, sy = 0, cnt = 0;
 for (const b of city.buildings.values()) if (b.kind === small) { sx += b.x + b.w / 2; sy += b.y + b.d / 2; cnt++; }
 return cnt ? { x: sx / cnt, y: sy / cnt } : fallback;
}

function retireSuperseded(c: AutoCtx): Edit | undefined {
 const { city, sim } = c;
 const cap = coverageCap(c);
 for (const { large, small, equivalent } of UPGRADES) {
  const larges = [...city.buildings.values()].filter(b => b.kind === large);
  if (!larges.length) continue;
  const smalls = [...city.buildings.values()].filter(b => b.kind === small);
  if (!smalls.length) continue;
  if (small !== 'utility') {
   // A small sitting inside a large's reach is already served. Drop it even while mood
   // is still under HEAL_HAPPINESS: 1s never left the heal path, so the cap-based
   // retire below never ran and the city would pay both upkeeps.
   // Keep at least two edge stations; only erase one whose centre is well inside
   // the large's radius (0.45 × tiles), so outskirts stay covered.
   if (smalls.length >= 3) {
    const reach = LARGE[large].radius * .45;
    let overlapId = -1, overlapDist = Infinity;
    for (const s of smalls) {
     const sx = s.x + s.w / 2, sy = s.y + s.d / 2;
     for (const l of larges) {
      const d = Math.hypot(sx - (l.x + l.w / 2), sy - (l.y + l.d / 2));
      if (d <= reach && d < overlapDist) { overlapDist = d; overlapId = s.id; }
     }
    }
    if (overlapId >= 0) return { t: 'erase', id: overlapId };
   }
   if (smalls.length + larges.length * equivalent <= cap + 1) {
    continue;
   } else if (c.sim.happiness < HEAL_HAPPINESS || uncoveredHomes(c, small).count >= MIN_UNCOVERED) {
    // Don't use shouldHealCoverage here: austerity flips that flag off and we used to
    // retire parks/police while mood was still low (plain-1h: erase:park×28, erase:police×23).
    continue;
   }
  }
  let bestId = -1, bestDist = Infinity;
  for (const s of smalls) {
   if (small === 'utility') {
    const network = c.a.utilityNetworks.get(c.a.utilityComponent[s.y * c.n + s.x]);
    const unit = UTILITY_CAPACITY * serviceBudget(sim, 'utility');
    if (!network || network.capacity - unit < Math.max(network.demand * 1.2, network.demand + 400)) continue;
   }
   let minDist = Infinity;
   for (const l of larges) {
    const d = (s.x - l.x) ** 2 + (s.y - l.y) ** 2;
    if (d < minDist) minDist = d;
   }
   if (minDist < bestDist || (minDist === bestDist && s.id < bestId)) { bestDist = minDist; bestId = s.id; }
  }
  if (bestId >= 0) return { t: 'erase', id: bestId };
 }
}

function upgradeSmall(c: AutoCtx, opts?: { coverHeal?: boolean; servicesOnly?: boolean }): Edit | 'save' | undefined {
 const have = buildingCounts(c.city), cap = coverageCap(c), at = centre(c);
 for (const { large, small, equivalent, minSmall } of UPGRADES) {
  if (opts?.servicesOnly && small === 'utility') continue;
  const smallCount = have.get(small) ?? 0;
  if (!canUse(c.sim, large) || (have.get(large) ?? 0) >= 1 || smallCount < minSmall || waiting(c, large)) continue;
  // During a coverage heal, healCap is so high that the usual retirable count is 0
  // and netUpkeep looks like the full large bill. We will retire up to `equivalent`
  // overlapping smalls, so count them here.
  const retirable = small === 'utility'
   ? Math.min(smallCount, 2)
   : opts?.coverHeal
    ? Math.min(Math.max(0, smallCount - 2), equivalent)
    : Math.min(smallCount, Math.max(0, smallCount + equivalent - (cap + 1)));
  const netUpkeep = Math.max(0, facilityInfo(large).upkeep - retirable * SERVICES[small].upkeep);
  const target = smallCentroid(c.city, small, at);
  const e = build(c, large, target.x, target.y, {
   netUpkeep,
   unique: true,
   coverHeal: opts?.coverHeal,
   onNoSite: () => clearForSite(c, large, target.x, target.y),
  });
  if (e === 'save') {
   if (spare(c) >= facilityInfo(large).cost * 0.4) return 'save';
   continue;
  }
  if (e) return e;
 }
}

function effectiveServiceCount(have: ReadonlyMap<string, number>, kind: ServiceKind): number {
 const up = UPGRADE_FOR_SMALL.get(kind);
 return (have.get(kind) ?? 0) + (up ? (have.get(up.large) ?? 0) * up.equivalent : 0);
}

const gapSpan = (kind: ServiceKind) => isIncidentKind(kind)
 ? (INCIDENT.prompt[kind] - INCIDENT.dispatchMinutes) / MINUTES_PER_TILE : SERVICES[kind].radius;

function uncoveredHomes(c: Pick<AutoCtx, 'city' | 'a' | 'n' | 'distance'>, kind: ServiceKind, densest = false, minCover = LOW_COVER) {
 const { city, a, n } = c;
 const homes: { id: number; x: number; y: number; w: number }[] = [];
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const i = b.y * n + b.x;
  if (a.coverage.utility[i] <= 0 || a.coverage[kind][i] >= minCover) continue;
  // City happiness is resident-weighted (uses.r × occupancy). A high-rise gap moves
  // the average more than the same number of cottages, so we aim at people, not lots.
  homes.push({ id: b.id, x: b.x, y: b.y, w: Math.max(1, residentsOf(b)) });
 }
 const uncoveredIds = new Set(homes.map(h => h.id));
 const residents = homes.reduce((s, h) => s + h.w, 0);
 if (!homes.length) return { count: 0, residents: 0, tx: 0, ty: 0, uncoveredIds };
 let tx = homes[0].x, ty = homes[0].y, best = c.distance(tx, ty);
 if (densest) {
  const cell = Math.max(1, Math.floor(gapSpan(kind) / 2));
  const buckets = new Map<string, { w: number; x: number; y: number }>();
  for (const h of homes) {
   const key = `${Math.floor(h.x / cell)},${Math.floor(h.y / cell)}`;
   const b = buckets.get(key);
   if (b) { b.w += h.w; b.x += h.x * h.w; b.y += h.y * h.w; }
   else buckets.set(key, { w: h.w, x: h.x * h.w, y: h.y * h.w });
  }
  let most = -1;
  for (const b of buckets.values()) if (b.w > most) {
   most = b.w;
   tx = Math.round(b.x / b.w);
   ty = Math.round(b.y / b.w);
  }
 } else {
  for (const h of homes) {
   const d = c.distance(h.x, h.y);
   if (d < best) { best = d; tx = h.x; ty = h.y; }
  }
 }
 return { count: homes.length, residents, tx, ty, uncoveredIds };
}

function hasCoreBaseline(c: AutoCtx): boolean {
 const have = buildingCounts(c.city);
 for (const kind of COVERED) {
  if (!canUse(c.sim, kind) || serviceBudget(c.sim, kind) <= 0) continue;
  if (effectiveServiceCount(have, kind) < 1) return false;
 }
 return true;
}

export const HEAL_HAPPINESS = .6;
/** Low mood and a treasury that can still spend: close coverage gaps before saving for a unique or laying more lots. */
export function shouldHealCoverage(c: Pick<AutoCtx, 'sim'>): boolean {
 return c.sim.happiness < HEAL_HAPPINESS && (!!c.sim.free || c.sim.money > 0) && !c.sim.austerity.active;
}

/** True when a coverage kind is still short of the heal cap and at least MIN_UNCOVERED homes sit outside it. */
export function hasCoverageGap(c: Pick<AutoCtx, 'city' | 'sim' | 'a' | 'n' | 'distance'>): boolean {
 const have = buildingCounts(c.city), cap = coverageCap(c);
 // Hold new lots only for homes still outside reach (< LOW_COVER). Using HEAL_COVER
 // here (1u) froze industrial zoning, jobs dried up, and goods/work slipped off a 0.51 peak.
 for (const kind of COVERED) {
  if (!canUse(c.sim, kind) || serviceBudget(c.sim, kind) <= 0) continue;
  if (effectiveServiceCount(have, kind) >= cap) continue;
  if (uncoveredHomes(c, kind).count >= MIN_UNCOVERED) return true;
 }
 return false;
}


type CoverageOpts = { byGap?: boolean; ignoreCap?: boolean; severeFireGap?: boolean };

function coverage(c: AutoCtx, opts?: CoverageOpts): Edit | 'save' | undefined {
 const have = buildingCounts(c.city);
 // Unlimited stations of one kind soak the surplus (we measured 229 parks and still 8% cover).
 // Healing may run at twice the usual cap so a gap can actually close.
 const capFor = (kind: ServiceKind) => opts?.ignoreCap ? healCap(c.sim.pop, kind) : stationCap(c.sim.pop);
 type Cand = { kind: (typeof COVERED)[number]; count: number; residents: number; tx: number; ty: number; uncoveredIds: Set<number> };
 const cands: Cand[] = [];
 for (const tier of [0, 1, 2] as const) {
  for (const kind of COVERED) {
   if (opts?.severeFireGap && kind !== 'fire') continue;
   const eff = effectiveServiceCount(have, kind);
   if (!canUse(c.sim, kind) || serviceBudget(c.sim, kind) <= 0) continue;
   if (eff >= capFor(kind)) continue;
   if (tier === 0 ? eff !== 0 : tier === 1 ? eff !== 1 : eff < 2) continue;
   const { count, residents, tx, ty, uncoveredIds } = uncoveredHomes(c, kind, !!opts?.byGap);
   if (count < MIN_UNCOVERED) continue;
   if (opts?.severeFireGap && residents < c.sim.pop * .4) continue;
   cands.push({ kind, count, residents, tx, ty, uncoveredIds });
  }
 }
 if (opts?.byGap) {
  // Rank by uncovered residents × need weight so a high-rise gap outranks an equal
  // number of cottages (sim.happiness is resident-weighted).
  const w: Partial<Record<ServiceKind, number>> = { school: .45, police: .35, fire: .25, clinic: .25, park: .22, garbage: .1 };
  cands.sort((a, b) => b.residents * (w[b.kind] ?? .1) / (1 + .25 * effectiveServiceCount(have, b.kind))
   - a.residents * (w[a.kind] ?? .1) / (1 + .25 * effectiveServiceCount(have, a.kind)));
 }
 for (const { kind, count, tx, ty, uncoveredIds } of cands) {
  const emergency = isIncidentKind(kind), span = gapSpan(kind);
  let siteFilter: ((p: Point) => boolean) | undefined;
  if (emergency) {
   const access = roadAccess(c.city, ROAD_REACH, motorRoad), comp = roadComponents(c.city, motorRoad);
   const nearest = [...uncoveredIds].map(id => c.city.buildings.get(id)!)
    .filter(b => buildingAccess(c.city, b, access) >= 0)
    .sort((a, b) => (a.x-tx)**2+(a.y-ty)**2-(b.x-tx)**2-(b.y-ty)**2)[0];
   if (!nearest) continue;
   const network = comp[buildingAccess(c.city, nearest, access)], { w, d } = specs[kind];
   siteFilter = p => comp[stationAccess(c.city, { ...p, w, d }, access)] === network;
  }
  // Parks pack tighter (short radius). Other kinds keep 0.5× spacing, but facilitySite
  // may sit closer when the tile itself is still a coverage hole.
  const spacing = emergency ? 0 : span * (opts?.byGap ? (kind === 'park' ? .35 : .5) : (SPACING[kind] ?? .5));
  const holeCover = opts?.byGap && kind !== 'park' && kind !== 'garbage' ? c.a.coverage[kind] : undefined;
  const e = build(c, kind, tx, ty, {
   spacing,
   siteFilter,
   coverHeal: !!opts?.byGap && !opts.severeFireGap,
   holeCover,
   onNoSite: opts?.severeFireGap || kind === 'park' && !opts?.byGap ? undefined : () => clearForSite(c, kind, tx, ty, {
    spacing: holeCover ? spacing * .6 : spacing,
    maxDist: span * (opts?.byGap ? 2 : 1),
    siteFilter,
    minUncovered: { uncoveredIds, total: count, threshold: MIN_UNCOVERED },
    // The usual floor (stations × 800 residents) is at odds with healCap (pop/200): once
    // a kind is past pop/800, every packed-neighbourhood site is rejected and surplus sits.
    minPop: { current: c.sim.pop, floor: opts?.byGap ? Math.floor(c.sim.pop * .85) : (have.get(kind) ?? 0) * RESIDENTS_PER_STATION },
    allow: b => isRemovableForSpace(b, c.sim) || (!!opts?.byGap && housesPeople(ZONE_OF[b.kind])),
   }),
  });
  // Don't fall through to a cheaper park when a school/clinic is only short on this month's surplus.
  if (e === 'save') return e;
  if (e) return e;
 }
}

const prevAbandoned = new WeakMap<City, number>();
const VACANT_ACT = 3;

type VacancyWhy = 'vacantCommute' | 'vacantJobs' | 'vacantDemand';

function vacancyWhyOf(c: AutoCtx, b: { id: number; x: number; y: number; kind: keyof typeof ZONE_OF }): VacancyWhy {
 const z = ZONE_OF[b.kind];
 const idx = b.y * c.n + b.x;
 const minutes = c.a.traffic.commute.get(b.id) ?? 0;
 const work = c.a.needs.work[idx] ?? 1;
 // Unwanted zones first: an empty home the city still wants is a jobs or commute problem, not "no demand".
 if (demandOf(c.sim.demand, z) <= GROW_MIN_DEMAND) return 'vacantDemand';
 if (housesPeople(z) && Number.isFinite(minutes) && minutes >= 24) return 'vacantCommute';
 if (housesPeople(z) && (!Number.isFinite(minutes) || work < .55)) return 'vacantJobs';
 return work < .7 ? 'vacantJobs' : 'vacantDemand';
}

/** When empty buildings pile up, clear or unzone one, and always record why (#270). */
export function relieveVacancy(c: AutoCtx): Edit | undefined {
 const abandoned = collectProblems(c.city, c.a).filter(p => p.kind === 'abandoned');
 const n = abandoned.length;
 const prev = prevAbandoned.get(c.city) ?? 0;
 prevAbandoned.set(c.city, n);
 if (!n) return;
 const tallies: Record<VacancyWhy, number> = { vacantCommute: 0, vacantJobs: 0, vacantDemand: 0 };
 const picks: { id: number; why: VacancyWhy }[] = [];
 for (const p of abandoned) {
  const b = c.city.buildings.get(p.id);
  if (!b || (b.thrivingDays ?? 0) >= THRIVING_DAYS) continue;
  const why = vacancyWhyOf(c, b);
  tallies[why]++;
  picks.push({ id: b.id, why });
 }
 const dominant = (Object.entries(tallies) as [VacancyWhy, number][]).sort((a, b) => b[1] - a[1])[0][0];
 recordSkip(c.city, 'vacant', { kind: 'condition', code: dominant, have: n, need: 0 });
 // Challenges that cannot buy land keep their standing buildings; the report still names the reason.
 if (expandRule(c.sim)) return;
 const rising = n > prev;
 if (n < VACANT_ACT || (!rising && n < 8) || !picks.length) return;
 // Demolish shells nobody wants, or hopeless long-commute homes when mood is already low.
 // Empty homes the city still wants (no nearby jobs) stay up; the report carries the reason.
 const demandPick = picks.find(p => p.why === 'vacantDemand');
 const commutePick = shouldHealCoverage(c) ? picks.find(p => p.why === 'vacantCommute') : undefined;
 const chosen = demandPick ?? commutePick;
 if (!chosen) return;
 const b = c.city.buildings.get(chosen.id);
 if (!b) return;
 return { t: 'clear', a: { x: b.x, y: b.y }, b: { x: b.x + b.w - 1, y: b.y + b.d - 1 } };
}

export function vacancyTally(city: City): number {
 return prevAbandoned.get(city) ?? 0;
}

function stationCorridorExpand(c: AutoCtx): Edit | 'save' | undefined {
 const { city, sim, n } = c;
 for (let i = 0; i < n; i++) {
  if (city.isOpen(i, 0) || city.isOpen(i, n - 1) || city.isOpen(0, i) || city.isOpen(n - 1, i)) return undefined;
 }
 if (sim.pop < 1000 || expandRule(sim) || !city.land) return undefined;
 const B = city.blocks, by = Math.floor((n / 2 - 1) / BLOCK), startBx = Math.floor(B / 2) + 1;
 const closed: number[] = [];
 for (let bx = startBx; bx < B; bx++) {
  const k = by * B + bx;
  if (!city.open[k]) closed.push(k);
 }
 if (!closed.length || expandLeft(city, sim.milestone) < closed.length) return undefined;
 const price = expandPrice(city);
 if (!sim.free) {
  if (spare(c) >= price) {
   if (liveSurplus(c) < 100 && !(closed.length <= 2 && spare(c) >= price + 2000)) return undefined;
   return { t: 'expand', block: closed[0] };
  }
  return closed.length <= 2 && liveSurplus(c) >= 250 && spare(c) >= price * 0.5 ? 'save' : undefined;
 }
 return { t: 'expand', block: closed[0] };
}

function pierSiteFilter(c: AutoCtx): { tx: number; ty: number; siteFilter?: (p: Point) => boolean; fallbackFilter?: (p: Point) => boolean } {
 const at = centre(c), piers = [...c.city.buildings.values()].filter(b => b.kind === 'pier');
 const { comp, sizes } = waterComponents(c.city);
 if (!piers.length) {
  const largeEnough = (p: Point) => [...touchedWaterComps(c.city, comp, p, 2, 2)].some(id => sizes[id] >= 8);
  return { tx: at.x, ty: at.y, siteFilter: largeEnough };
 }
 const first = piers[0], firstComps = touchedWaterComps(c.city, comp, first, first.w, first.d);
 const sameWater = (minDistSq: number) => (p: Point) => {
  if ((p.x - first.x) ** 2 + (p.y - first.y) ** 2 < minDistSq) return false;
  for (const id of touchedWaterComps(c.city, comp, p, 2, 2)) if (firstComps.has(id)) return true;
  return false;
 };
 return { tx: first.x, ty: first.y, siteFilter: sameWater(36), fallbackFilter: sameWater(9) };
}

const ONE_EACH_DRY: readonly Facility[] = [
 'shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill',
 'station', 'incinerator', 'highschool', 'hospital', 'depot', 'policehq', 'firehq', 'citypark',
 'lighthouse', 'dock', 'pier', 'pier', 'gallery', 'powerplant', 'university', 'tvtower', 'airport',
];
const ONE_EACH_WET: readonly Facility[] = [
 'shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill',
 'pier', 'pier', 'station', 'incinerator', 'lighthouse', 'dock', 'citypark',
 'highschool', 'hospital', 'depot', 'policehq', 'firehq', 'gallery', 'powerplant', 'university', 'tvtower', 'airport',
];
const CLEARABLE_UNIQUE = new Set<Facility>([
 'highschool', 'hospital', 'depot', 'policehq', 'firehq', 'citypark', 'station', 'incinerator',
 'lighthouse', 'dock', 'pier', 'gallery', 'powerplant', 'university', 'tvtower', 'airport',
]);

// Where a depot goes: beside the first avenue, or pave one first (an Edit) when the treasury can carry the depot after it.
function depotAt(c: AutoCtx, heal: boolean, on?: (i: number) => boolean): Point | Edit | undefined {
 const av = c.roads.find(i => c.city.roads[i] === AVENUE && (!on || on(i)));
 if (av !== undefined) return { x: av % c.n, y: (av / c.n) | 0 };
 const dep = facilityInfo('depot');
 const afford = heal ? c.sim.money - c.reserve - SPARE >= dep.cost : liveSurplus(c) >= dep.upkeep + KEEP && spare(c) >= dep.cost * 0.5;
 if (c.sim.free || afford) return avenue(c, true, on);
}

// #270: goods the freight cap keeps outside the gate leave every home short of shopping (goods ~0.65 in year 20 when
// no depot stood). While mood is low the catalogue never runs, so a full gate gets its depot here.
const HELD_SHARE = .03, MAX_DEPOTS = 3;
export function freightRelief(c: AutoCtx): Edit | 'save' | undefined {
 const want = c.sim.food.want + c.sim.daily.want + c.sim.appl.want, held = c.a.freight.stats.heldIn;
 if (held < 1 || held < want * HELD_SHARE || !canUse(c.sim, 'depot' as Unlock)) return;
 if ((buildingCounts(c.city).get('depot') ?? 0) >= MAX_DEPOTS) return;
 // Cap stays on the depot's own road network, so the depot goes on a network whose gate holds goods, the fullest one first
 // that has an avenue (or a street to widen) and a lot, cleared or free, beside it.
 const comp = roadComponents(c.city, motorRoad);
 const nets = [...c.a.freight.cargo].filter(([, v]) => v.heldIn > 0).sort((p, q) => q[1].heldIn - p[1].heldIn).map(([k]) => k);
 for (const net of nets.length ? nets : [undefined]) {
  const on = net === undefined ? undefined : (i: number) => comp[i] === net;
  const at = depotAt(c, true, on);
  if (!at) continue;
  if ('t' in at) return at;
  const siteFilter = on && ((p: Point) => { const r = c.access[p.y * c.n + p.x]; return r >= 0 && on(r); });
  const clear = () => clearForSite(c, 'depot', at.x, at.y, { siteFilter });
  // A lot that only lacks the cash still counts: build may pay for it in installments.
  if (on && !facilitySite(c, 'depot', at.x, at.y, false, 0, undefined, siteFilter, true) && !facilitySite(c, 'depot', at.x, at.y, true, 0, undefined, siteFilter, true) && !clear()) continue;
  return build(c, 'depot', at.x, at.y, { coverHeal: true, unique: true, siteFilter, onNoSite: clear });
 }
}

// #369: a workshop or tech park whose trucks left work undone gets a depot on its road network within half a fleet truck's day
// of it, to lend it trucks; without an avenue there, a street near it is widened first. The neediest one without such a depot
// goes first.
const FLEET_REACH = FLEET.tilesPerDay/2;
export function fleetRelief(c: AutoCtx): Edit | 'save' | undefined {
 if (!canUse(c.sim, 'depot' as Unlock) || (buildingCounts(c.city).get('depot') ?? 0) >= MAX_DEPOTS) return;
 const { raw, goods } = truckShortfall(c.a), short = new Map(raw);
 for (const [id, left] of goods) short.set(id, (short.get(id) ?? 0)+left);
 if (!short.size) return;
 const { city, n } = c, comp = roadComponents(city, motorRoad);
 const depots = [...city.buildings.values()].filter(b => b.kind === 'depot').map(b => buildingAccess(city, b, c.access));
 for (const [id] of [...short].sort((p, q) => q[1]-p[1] || p[0]-q[0])) {
  const b = city.buildings.get(id), road = b ? buildingAccess(city, b, c.access) : -1;
  if (!b || road < 0 || comp[road] < 0) continue;
  const near = (i: number) => comp[i] === comp[road] && Math.abs(i%n-road%n)+Math.abs(((i/n)|0)-((road/n)|0)) <= FLEET_REACH;
  if (depots.some(r => r >= 0 && near(r))) continue;
  const at = depotAt(c, false, near);
  if (!at) continue;
  if ('t' in at) return at;
  const e = build(c, 'depot', b.x, b.y, { siteFilter: p => { const r = c.access[p.y*n+p.x]; return r >= 0 && near(r); } });
  if (e) return e;
 }
}

function catalogue(c: AutoCtx): Edit | 'save' | undefined {
 const have = buildingCounts(c.city);
 const want = new Map<string, number>(), at = centre(c);
 const order = hasBigWater(c.city) ? ONE_EACH_WET : ONE_EACH_DRY;
 const landfillDone = [...c.city.buildings.values()].some(b => b.kind === 'landfill' && (b.fill ?? 0) >= 120000);
 let saving: 'save' | undefined;

 for (const kind of order) {
  want.set(kind, (want.get(kind) ?? 0)+1);
  if ((have.get(kind) ?? 0) >= want.get(kind)!) continue;
  if (kind === 'incinerator' && (have.get('landfill') ?? 0) > 0 && !landfillDone && c.sim.day < 1200) continue;
  if (!canUse(c.sim, kind as Unlock) || waiting(c, kind)) continue;

  const avoid = kind === 'landfill'
   ? (c.unsafeWaste ?? c.unsafeIndustry)
   : POLLUTION_EMISSIONS[kind as keyof typeof POLLUTION_EMISSIONS]
    ? c.unsafeIndustry
    : undefined;
  let tx = at.x, ty = at.y, siteFilter: ((p: Point) => boolean) | undefined;
  let fallbackFilter: ((p: Point) => boolean) | undefined;

  if (kind === 'station') {
   if (siteDetail(c, 'station') === 'noEdge') {
    recordSkip(c.city, 'station', { kind: 'site', detail: 'noEdge' });
    continue;
   }
   tx = c.n - 3; ty = c.n / 2 - 4;
  } else if (kind === 'depot') {
   const at = depotAt(c, false);
   if (at && 't' in at) return at;
   if (at) { tx = at.x; ty = at.y; }
  } else if (kind === 'pier') {
   const pf = pierSiteFilter(c);
   tx = pf.tx; ty = pf.ty; siteFilter = pf.siteFilter; fallbackFilter = pf.fallbackFilter;
  } else {
   const up = UPGRADES.find(u => u.large === kind);
   if (up && (have.get(up.small) ?? 0) > 0) {
    const t = smallCentroid(c.city, up.small, at);
    tx = t.x; ty = t.y;
   }
  }

  const onNoSite = CLEARABLE_UNIQUE.has(kind)
   ? () => clearForSite(c, kind, tx, ty, { avoid, siteFilter })
   : undefined;
  const netUpkeep = kind === 'incinerator'
   ? Math.max(0, facilityInfo('incinerator').upkeep - 100)
   : kind === 'station'
    ? Math.max(0, facilityInfo('station').upkeep - 120)
    : undefined;
  let e = build(c, kind, tx, ty, { avoid, onNoSite, netUpkeep, unique: true, siteFilter });
  if (!e && fallbackFilter) {
   e = build(c, kind, tx, ty, {
    avoid,
    netUpkeep,
    unique: true,
    siteFilter: fallbackFilter,
    onNoSite: () => clearForSite(c, kind, tx, ty, { avoid, siteFilter: fallbackFilter }),
   });
  }
  if (e === 'save') {
   if (kind === 'station' && spare(c) >= 1000) return 'save';
   if (!saving && spare(c) >= facilityInfo(kind).cost * 0.5) saving = 'save';
   continue;
  }
  if (e) return e;
 }
 return saving;
}

// Water and power: the first source that fits, on free land or (`zoned`) on zoned lots nothing has grown on. Plants come
// before wind and sun: a panel adds a sliver of supply, so a town that reaches for the cheapest fit buys panels forever.
export const PLANTS: readonly Facility[] = ['utility', 'powerplant'], CLEAN: readonly Facility[] = ['windmill', 'solar'];
export function powerSource(c: AutoCtx, zoned: boolean, kinds: readonly Facility[] = PLANTS): Edit | undefined {
 const at = centre(c);
 for (const kind of kinds) {
  if (!canUse(c.sim, kind as Unlock) || (!c.sim.free && c.sim.money < facilityInfo(kind).cost+SERVICES.utility.upkeep)) continue;
  const p = facilitySite(c, kind, at.x, at.y, zoned, 0, undefined,
   c.utilitySiteFilter ? ({ x, y }) => c.utilitySiteFilter!(y*c.n+x) : undefined);
  if (p) return { t: 'service', kind, p };
 }
}
/** A loan when the city cannot pay for what it needs now (`cost`): the smallest tier that covers it and whose monthly
 *  repayment last month's surplus can carry. A loan the surplus cannot carry turns a cash gap into a monthly loss. */
export function borrowFor(sim: SimState, cost: number): Edit | undefined {
 if (sim.loans.length >= MAX_AUTO_LOANS) return;
 const surplus = sim.lastIncome-sim.lastUpkeep;
 for (const tier of ['small', 'medium', 'large'] as const) {
  const { principal, months, monthlyRate } = LOAN_TIERS[tier];
  if (sim.money+principal >= cost && surplus >= principal/months+principal*monthlyRate && !borrowRefusal(sim, tier)) return { t: 'borrow', tier };
 }
}

const chores: Chore = (city, sim) => {
 const hasRecycler = [...city.buildings.values()].some(b => b.kind === 'recycler');
 if (!sim.sorting && hasRecycler) return { t: 'sorting', on: true };
 if (!sim.sorting && canUse(sim, 'recycler')) recordSkip(city, 'sorting', { kind: 'condition', code: 'noRecycler' });
 let maxFill = -1;
 for (const b of city.buildings.values()) {
  if (b.kind !== 'landfill') continue;
  const fill = b.fill ?? 0;
  if (fill > maxFill) maxFill = fill;
  // 1ak converted all three landfills into parks far from homes (no joy) and
  // lost processing. 1an used `others < NEED` (660); incinerator+2 landfills
  // is 840, converting one left exactly 660, the remaining landfill was nearly
  // full, and effective throughput collapsed back toward 480. Those parks do
  // not raise city-wide fun. Keep a full incinerator's headroom above NEED.
  if (fill >= GARBAGE.landfillCap && (sim.free || sim.money >= GARBAGE.conversion + SPARE)) {
   const others = wasteThroughputOf(city, sim, b.id);
   if (others < WASTE_THROUGHPUT_NEED + INCINERATOR_THROUGHPUT) {
    recordSkip(city, 'landfillPark', { kind: 'condition', code: 'landfillFill', have: Math.round(fill), need: GARBAGE.landfillCap });
    continue;
   }
   return { t: 'landfillPark', id: b.id };
  }
 }
 if (canUse(sim, 'landfill')) {
  recordSkip(city, 'landfillPark', maxFill < 0
   ? { kind: 'condition', code: 'noLandfill' }
   : { kind: 'condition', code: 'landfillFill', have: Math.round(maxFill), need: GARBAGE.landfillCap });
 }
};

// Taxes rise only to leave austerity and fall back after: every point above the base rate costs residential demand (DEMAND.tax, src/sim.ts).
const purse: Chore = (city, sim) => {
 if (sim.free) return;
 const loan = sim.loans.find(l => sim.money-l.remaining >= RICH);
 if (loan) return { t: 'repay', id: loan.id };
 // Three month-ends below zero bring austerity (AUSTERITY_MONTHS): a loan the day cash turns negative keeps it away.
 if (sim.money < 0 && !sim.austerity.active) { const bridge = borrowFor(sim, 0); if (bridge) return bridge; }
 // Below zero, every service but water and power runs lean at once: austerity only lifts at a month-end in the black.
 const kinds = Object.keys(SERVICES) as ServiceKind[];
 if (sim.money < 0 || sim.austerity.active) {
  const k = kinds.find(k => k !== 'utility' && serviceBudget(sim, k) > LEAN_BUDGET); if (k) return { t: 'budget', kind: k, budget: LEAN_BUDGET };
  const empty = sim.lines.find(l => !l.riderDays); if (empty) return { t: 'unline', id: empty.id };
 }
 if (sim.day%30) return;
 const losing = sim.lastIncome < sim.lastUpkeep, t = sim.taxes;
 const broke = sim.austerity.active || sim.money < 0;
 if (losing && broke && t.r < MAX_TAX) return { t: 'taxes', taxes: { ...cloneTaxes(t), r: t.r+1, c: t.c+1, i: t.i+1 } };
 const floor = sim.money > RICH && sim.happiness < .5 ? MIN_TAX : BASE_TAX;
 if (!losing && !broke && sim.money > POOR && t.r > floor) return { t: 'taxes', taxes: { ...cloneTaxes(t), r: t.r-1, c: t.c-1, i: t.i-1 } };
 if (sim.money > RICH && !sim.austerity.active) { const k = kinds.find(k => serviceBudget(sim, k) < RICH_BUDGET); if (k) return { t: 'budget', kind: k, budget: RICH_BUDGET }; }
 if (losing && broke) {
  const k = kinds.find(k => k !== 'utility' && serviceBudget(sim, k) > 1) ?? kinds.find(k => k !== 'utility' && serviceBudget(sim, k) > LEAN_BUDGET);
  if (k) return { t: 'budget', kind: k, budget: serviceBudget(sim, k) > 1 ? 1 : LEAN_BUDGET };
 }
 const base = newFunding(), surplus = sim.lastIncome-sim.lastUpkeep;
 if (broke || (losing && surplus < -50)) { const k = FUNDING_KEYS.find(k => k !== 'fare' && sim.funding[k] !== base[k]); if (k && !sim.austerity.active) return { t: 'funding', key: k, tier: base[k] }; }
 if (surplus > FUND_SURPLUS && sim.funding.festival === base.festival) return { t: 'funding', key: 'festival', tier: 'low' };
 if (surplus > FUND_SURPLUS*2 && sim.funding.childcare === base.childcare) return { t: 'funding', key: 'childcare', tier: 'low' };
 if (!broke) {
  recordSkip(city, 'taxes', { kind: 'condition', code: 'healthyMoney', have: Math.round(sim.money), need: 0 });
  recordSkip(city, 'borrow', { kind: 'condition', code: 'healthyMoney', have: Math.round(sim.money), need: 0 });
  recordSkip(city, 'budget', { kind: 'condition', code: 'budgetNormal', have: Math.round(sim.money), need: RICH });
 }
 recordSkip(city, 'repay', sim.loans.length
  ? { kind: 'condition', code: 'cashBelowRich', have: Math.round(sim.money), need: RICH }
  : { kind: 'condition', code: 'noLoans' });
 recordSkip(city, 'funding', { kind: 'condition', code: 'surplus', have: Math.round(surplus), need: FUND_SURPLUS });
};

/** Free or bookkeeping edits, done before anything is built (also in austerity: they are how a city gets out of it). */
export const CHORES: readonly Chore[] = [chores, purse];
function hasDepotLot(c: AutoCtx, from: Point, to: Point): boolean {
 const { city, n, reserved } = c;
 const minX = Math.min(from.x, to.x), maxX = Math.max(from.x, to.x);
 const minY = Math.min(from.y, to.y), maxY = Math.max(from.y, to.y);
 const okBox = (bx: number, by: number): boolean => {
  if (bx < 0 || by < 0 || bx + 3 > n || by + 3 > n) return false;
  const base = city.terrain[by * n + bx];
  for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) {
   const j = (by + oy) * n + (bx + ox);
   if (reserved[j] || !city.isOpen(bx + ox, by + oy) || city.water(bx + ox, by + oy) || city.roads[j] || city.terrain[j] !== base) return false;
   const b = city.at(bx + ox, by + oy);
   if (b && b.kind !== 'tree' && b.kind !== 'decor' && ZONE_OF[b.kind] === 0) return false;
  }
  return true;
 };
 for (let ry = minY; ry <= maxY; ry++) for (let rx = minX; rx <= maxX; rx++) {
  for (let k = 0; k < 3; k++) {
   if (okBox(rx - 3, ry - k) || okBox(rx + 1, ry - k) || okBox(rx - k, ry - 3) || okBox(rx - k, ry + 1)) return true;
  }
 }
 return false;
}

// The most congested street becomes a 大道 along its straight run: more room for cars, and the frontage a freight depot needs.
function avenue(c: AutoCtx, forDepot = false, on: (i: number) => boolean = () => true): Edit | undefined {
 const { city, sim, a, n } = c;
 if (forDepot && (roadRule(sim, AVENUE) !== '' || c.roads.some(i => city.roads[i] === AVENUE && on(i)))) return;
 const street = (x: number, y: number) => city.inside(x, y) && city.roads[y*n+x] === 1;
 const buildSpan = (i: number, half: number) => {
  const x = i%n, y = (i/n)|0, horizontal = street(x-1, y) || street(x+1, y);
  const [dx, dy] = horizontal ? [1, 0] : [0, 1];
  let lo = 0, hi = 0;
  while (lo < half && street(x-dx*(lo+1), y-dy*(lo+1))) lo++;
  while (hi < half && street(x+dx*(hi+1), y+dy*(hi+1))) hi++;
  return { from: { x: x-dx*lo, y: y-dy*lo }, to: { x: x+dx*hi, y: y+dy*hi } };
 };
 if (forDepot) {
  const sorted = c.roads.filter(i => city.roads[i] === 1 && on(i))
   .sort((p, q) => (a.traffic.cost[q] - c.distance(q % n, (q / n) | 0) * 1e-6) - (a.traffic.cost[p] - c.distance(p % n, (p / n) | 0) * 1e-6));
  const tried = new Set<string>();
  for (const i of sorted) {
   const { from, to } = buildSpan(i, 2);
   const key = `${from.x},${from.y}-${to.x},${to.y}`;
   if (tried.has(key)) continue;
   tried.add(key);
   if (!hasDepotLot(c, from, to)) continue;
   const plan = roadPlan(city, sim.money, from, to, AVENUE);
   if (!plan.ok || plan.fresh.length || roadPlanRule(city, sim, plan, AVENUE) || plan.cost > spare(c)) continue;
   return { t: 'road', a: from, b: to, level: AVENUE };
  }
  return;
 }
 let worst = -1, cost = JAMMED, peak = 0;
 for (const i of c.roads) if (city.roads[i] === 1) {
  if (a.traffic.cost[i] > peak) peak = a.traffic.cost[i];
  if (a.traffic.cost[i] > cost) { cost = a.traffic.cost[i]; worst = i; }
 }
 if (worst < 0) {
  recordSkip(city, 'road:avenue', { kind: 'condition', code: 'traffic', have: Math.round(peak * 100) / 100, need: JAMMED });
  return;
 }
 const { from, to } = buildSpan(worst, RUN / 2), plan = roadPlan(city, sim.money, from, to, AVENUE);
 if (!plan.ok || plan.fresh.length || roadPlanRule(city, sim, plan, AVENUE) || plan.cost > spare(c)) return;
 return { t: 'road', a: from, b: to, level: AVENUE };
}

// The next plant goes up while there is still headroom: a town that waits until it runs short has to borrow for it or stop
// growing while it saves up.
const HEADROOM = .75;
export const isPowerHold = (c: AutoCtx) => !c.sim.free && c.utility.capacity > 0 && c.utility.demand >= c.utility.capacity*HEADROOM && spare(c) < SERVICES.utility.cost;
function nextPlant(c: AutoCtx): Edit | undefined {
 const { demand, capacity } = c.utility;
 if (!capacity || demand < capacity*HEADROOM || spare(c) < SERVICES.utility.cost) return;
 return powerSource(c, false) ?? (demand >= capacity*.85 ? powerSource(c, true) : undefined);
}

/** Power headroom, upgrades, facilities, and avenues before the next zone. */
// Garbage stations only collect if they can empty into a landfill, incinerator or
// recycler. 1ad never left the heal path, so catalogue never built any, stations
// filled, homes sat at trashCap, and every resident paid GARBAGE.happyPenalty
// (0.04). That gap is almost the whole 0.508 → 0.55 climb. Three landfills
// (throughput 180 each, upkeep 70) are the cheap processor set.
const LANDFILL_THROUGHPUT = 180, INCINERATOR_THROUGHPUT = 480, RECYCLER_THROUGHPUT = 100;
const WASTE_THROUGHPUT_NEED = 500;

function wasteThroughputOf(city: { buildings: Map<number, { kind: string; fill?: number; id: number }> }, sim: { budgets?: { garbage?: number } }, ignoreId = -1): number {
 const bgt = serviceBudget(sim as Parameters<typeof serviceBudget>[0], 'garbage') || 1;
 let land = 0, inc = 0, rec = 0;
 for (const b of city.buildings.values()) {
  if (b.id === ignoreId) continue;
  if (b.kind === 'landfill' && (b.fill ?? 0) < GARBAGE.landfillCap) land++;
  else if (b.kind === 'incinerator') inc++;
  else if (b.kind === 'recycler') rec++;
 }
 return (land * LANDFILL_THROUGHPUT + inc * INCINERATOR_THROUGHPUT + rec * RECYCLER_THROUGHPUT) * bgt;
}

const GARBAGE_STATION_CAP = 16;

function densestTrash(c: AutoCtx): Point | undefined {
 const { city, n } = c, cell = 6;
 const buckets = new Map<string, { w: number; x: number; y: number }>();
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  if (trashRatio(b) < .3) continue;
  const i = b.y * n + b.x;
  if ((c.a.coverage.garbage[i] ?? 0) >= .2) continue;
  const w = Math.max(1, residentsOf(b));
  const key = `${Math.floor(b.x / cell)},${Math.floor(b.y / cell)}`;
  const buck = buckets.get(key);
  if (buck) { buck.w += w; buck.x += b.x * w; buck.y += b.y * w; }
  else buckets.set(key, { w, x: b.x * w, y: b.y * w });
 }
 let most = 0, tx = 0, ty = 0;
 for (const b of buckets.values()) if (b.w > most) {
  most = b.w; tx = Math.round(b.x / b.w); ty = Math.round(b.y / b.w);
 }
 return most > 0 ? { x: tx, y: ty } : undefined;
}

function healWaste(c: AutoCtx): Edit | 'save' | undefined {
 const have = buildingCounts(c.city);
 const at = centre(c);
 if (wasteThroughputOf(c.city, c.sim) < WASTE_THROUGHPUT_NEED) {
  // An incinerator does not fill up, so it is the durable processor. A lone
  // landfill unblocks collection for ~1000 days, then fills (1ak). Cap at one
  // landfill so 1an/1ak's extra pits do not come back.
  if (canUse(c.sim, 'incinerator') && (have.get('incinerator') ?? 0) < 1 && !waiting(c, 'incinerator')) {
   const e = build(c, 'incinerator', at.x, at.y, {
    coverHeal: true,
    unique: true,
    avoid: c.unsafeIndustry,
    netUpkeep: Math.max(0, facilityInfo('incinerator').upkeep - 100),
    onNoSite: () => clearForSite(c, 'incinerator', at.x, at.y, { avoid: c.unsafeIndustry }),
   });
   if (e === 'save' || e) return e;
  }
  if (canUse(c.sim, 'landfill') && (have.get('landfill') ?? 0) < 1 && !waiting(c, 'landfill')) {
   const e = build(c, 'landfill', at.x, at.y, {
    coverHeal: true,
    avoid: c.unsafeWaste ?? c.unsafeIndustry,
    onNoSite: () => clearForSite(c, 'landfill', at.x, at.y, { avoid: c.unsafeWaste ?? c.unsafeIndustry }),
   });
   if (e === 'save' || e) return e;
  }
 }
 // 1al: incinerator+landfill only collected ~33% of residents (penalty still 0.027).
 // Coverage-heal ranks garbage at weight 0.1, so school/police always win. Site
 // extra stations on high-trash homes still outside reach.
 if ((have.get('garbage') ?? 0) >= GARBAGE_STATION_CAP || !canUse(c.sim, 'garbage') || waiting(c, 'garbage')) return;
 if (wasteThroughputOf(c.city, c.sim) < LANDFILL_THROUGHPUT) return; // no processor yet
 const target = densestTrash(c);
 if (!target) return;
 const e = build(c, 'garbage', target.x, target.y, {
  coverHeal: true,
  spacing: GARBAGE.radius * .5,
  onNoSite: () => clearForSite(c, 'garbage', target.x, target.y),
 });
 if (e === 'save' || e) return e;
}

/** Plant a ginkgo by the most polluted home still over the smog threshold. Trees are cheap and
 *  subtract local pollution; stacked factories were leaving a ~0.13 mood drag after coverage recovered (#270). */
function plantCleanAir(c: AutoCtx): Edit | undefined {
 const { city, a, n } = c;
 if (spare(c) < TREE_COST + KEEP) return;
 const SMOG = .35;
 let bestPol = SMOG, best: Point | undefined, bestDist = Infinity;
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const pol = a.pollution[b.y * n + b.x] ?? 0;
  if (pol < SMOG) continue;
  for (let y = b.y - 2; y < b.y + b.d + 2; y++) for (let x = b.x - 2; x < b.x + b.w + 2; x++) {
   if (x < 0 || y < 0 || x >= n || y >= n) continue;
   const i = y * n + x;
   if (city.roads[i] || city.water(x, y) || !city.isOpen(x, y) || city.at(x, y) || c.reserved[i]) continue;
   if (landReason(city, { x, y })) continue;
   const d = (x - b.x) ** 2 + (y - b.y) ** 2;
   if (pol > bestPol || (pol === bestPol && d < bestDist)) { bestPol = pol; best = { x, y }; bestDist = d; }
  }
 }
 return best ? { t: 'tree', p: best } : undefined;
}

export function fillSevereFireGap(c: AutoCtx): Edit | undefined {
 if (c.sim.pop < 1000 || isPowerHold(c) || spare(c) < SERVICES.fire.cost) return;
 const fire = coverage(c, { byGap: true, severeFireGap: true });
 return fire === 'save' ? undefined : fire;
}

export function facilities(c: AutoCtx): Edit | undefined {
 const plant = nextPlant(c); if (plant) return plant;
 const retire = retireSuperseded(c); if (retire) return retire;
 const arterial = avenue(c); if (arterial) return arterial;
 if (isPowerHold(c)) return;
 const fleet = fleetRelief(c);
 if (fleet && fleet !== 'save') return fleet;
 if (shouldHealCoverage(c)) {
  const freight = freightRelief(c);
  if (freight && freight !== 'save') return freight;
  // 1s never reached 0.60 happiness, so catalogue/upgradeSmall never ran and the
  // city finished year 20 with only small stations. After year 11 (1s's balance
  // already set), prefer one large service — more coverage per upkeep — over
  // another small school. Years 1–11 stay on the 1s path (`day > 360 * 11`).
  if (c.sim.day > 360 * 11) {
   // Landfills first: they unlock collection and drop the 0.04 trash penalty,
   // which is larger than the year-20 lift larges alone achieved (1s 0.498 → 1ad 0.508).
   const waste = healWaste(c);
   if (waste && waste !== 'save') return waste;
   // Do not freeze larges while saving for an incinerator (1al delayed HQs and safety slipped).
   const up = upgradeSmall(c, { coverHeal: true, servicesOnly: true });
   if (up && up !== 'save') return up;
   if (up === 'save') return;
  }
  const heal = coverage(c, { byGap: true, ignoreCap: true });
  if (heal && heal !== 'save') return heal;
  const tree = plantCleanAir(c);
  if (tree) return tree;
  if (heal === 'save' || hasCoverageGap(c)) return;
 }
 if (hasCoreBaseline(c) && canUse(c.sim, 'station')) {
  const cor = stationCorridorExpand(c);
  if (cor === 'save') {
   recordSkip(c.city, 'station', { kind: 'cash', have: Math.round(spare(c)), need: expandPrice(c.city) });
   return;
  }
  if (cor) return cor;
 }
 const up = upgradeSmall(c);
 if (up === 'save') return;
 if (up) return up;
 if (hasCoreBaseline(c)) {
  const cat = catalogue(c);
  if (cat === 'save') return;
  if (cat) return cat;
  const gap = coverage(c);
  return gap === 'save' ? undefined : gap;
 }
 const gap = coverage(c);
 if (gap === 'save') return;
 if (gap) return gap;
 const cat = catalogue(c);
 return cat === 'save' ? undefined : cat;
}
export function first<A extends unknown[]>(needs: readonly ((...a: A) => Edit | undefined)[], ...a: A) { for (const need of needs) { const e = need(...a); if (e) return e; } }
