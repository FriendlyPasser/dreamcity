// What auto build (#262) does besides roads and zones: facilities the city lacks, chores that wait on the player (city events,
// street stories), and the purse (taxes, budgets, funding, loans). Each need looks at the city and returns one edit or nothing.
import { City, ZONE_OF, housesPeople, specs, type Point, type ServiceKind } from './core';
import { POLLUTION_EMISSIONS, SERVICES, serviceBudget, type Analysis, type SimState } from './sim';
import { facilityInfo, landReason, roadPlan, serviceSpot, type Edit, type Facility } from './edits';
import { clearForSite } from './autobuildremodel';
import { roadPlanRule } from './challenges';
import { canUse, type Unlock } from './progress';
import { canInstall } from './installments';
import { softById } from './events';
import { GARBAGE } from './garbage';
import { LOAN_TIERS, borrowRefusal } from './loans';
import { BASE_TAX } from './sim';
import { cloneTaxes } from './taxes';
import { FUNDING_KEYS, newFunding } from './funding';

export type AutoCtx = {
 city: City; sim: SimState; a: Analysis; n: number;
 reserve: number; needsUtility: boolean;
 // Water and power drawn against supply (utilitySupply), to build the next plant before the town runs short.
 utility: { demand: number; capacity: number };
 reserved: Uint8Array; roads: readonly number[];
 // access: each tile's nearest road within reach (-1 none); connected: road tiles joined to the map edge.
 access: Int32Array; connected: Uint8Array;
 unsafeIndustry?: Uint8Array;
 unsafeWaste?: Uint8Array;
 distance: (x: number, y: number) => number;
};
type Need = (c: AutoCtx) => Edit | undefined;
type Chore = (city: City, sim: SimState) => Edit | undefined;

const SPARE = 1500, KEEP = 50, MAX_AUTO_LOANS = 2, RETRY_DAYS = 30, LOW_COVER = .2, MIN_UNCOVERED = 4;
const RICH = 40000, POOR = 3000, FUND_SURPLUS = 300, LEAN_BUDGET = .8, MAX_TAX = BASE_TAX+4, MIN_TAX = BASE_TAX-2, RICH_BUDGET = 1.2;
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

function siteDetail(c: AutoCtx, kind: Facility): 'noEdge' | 'noWater' | 'noAvenue' | 'noWaterPair' | undefined {
 const { city, n } = c;
 if (kind === 'station') {
  for (let i = 0; i < n; i++) {
   if (city.isOpen(i, 0) || city.isOpen(i, n - 1) || city.isOpen(0, i) || city.isOpen(n - 1, i)) return undefined;
  }
  return 'noEdge';
 }
 if (kind === 'dock' || kind === 'pier') {
  let openWater = false;
  for (let y = 0; y < n && !openWater; y++) for (let x = 0; x < n; x++) if (city.isOpen(x, y) && city.water(x, y)) { openWater = true; break; }
  if (!openWater) return 'noWater';
  if (kind === 'pier' && [...city.buildings.values()].some(b => b.kind === 'pier')) return 'noWaterPair';
 }
 if (kind === 'depot' && !c.roads.some(i => city.roads[i] === AVENUE)) return 'noAvenue';
 return undefined;
}

// Money free to spend: a month's upkeep stays in hand, since three month-ends below zero bring austerity.
export const spare = (c: AutoCtx) => c.sim.free ? Infinity : c.sim.money-c.reserve-Math.max(SPARE, c.sim.lastUpkeep);

/** The site for a facility nearest (tx, ty): beside a connected road, on open dry flat land, off the street reservations.
 *  `zoned` also takes zoned tiles nothing has grown on yet (the building clears the zone). */
export function facilitySite(c: AutoCtx, kind: Facility, tx: number, ty: number, zoned = false, spacing = 0, avoid?: Uint8Array): Point | undefined {
 const { city, sim, n, reserved } = c, { w, d } = specs[kind], seen = new Uint8Array(n*n), cands: number[] = [];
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
  let free = true;
  for (let oy = 0; oy < d && free; oy++) for (let ox = 0; ox < w; ox++) if (!tile(i+oy*n+ox)) { free = false; break; }
  if (!free || landReason(city, { x, y }, w, d) || same.some(b => (b.x-x)**2+(b.y-y)**2 < spacing**2)) continue;
  if (serviceSpot(city, sim, kind, { x, y }).ok) return { x, y };
 }
}

/** Build `kind` near (tx, ty) if the purse allows: outright, or in installments for a big one. 'save' when only cash is missing. */
function build(c: AutoCtx, kind: Facility, tx: number, ty: number, spacing = 0, avoid?: Uint8Array, onNoSite?: () => Edit | undefined): Edit | 'save' | undefined {
 const key = kind;
 if (!canUse(c.sim, kind as Unlock) || waiting(c, key)) return;
 const { cost, upkeep } = facilityInfo(kind), money = spare(c);
 const surplus = c.sim.lastIncome - c.sim.lastUpkeep, needSurplus = upkeep + KEEP;
 // Its upkeep has to fit last month's surplus: a city that builds on savings alone goes broke a year later.
 if (!c.sim.free && (c.sim.day < 30 || surplus < needSurplus)) { recordSkip(c.city, kind, { kind: 'surplus', have: Math.round(surplus), need: Math.round(needSurplus) }); return; }
 const installments = money < cost && canInstall(c.sim, cost) && money >= 0 && c.sim.installments.length < 2;
 if (money < cost && !installments) {
  if (canInstall(c.sim, cost)) recordSkip(c.city, 'installments', { kind: 'condition', code: 'installmentGate', have: Math.round(money), need: 0 });
  recordSkip(c.city, kind, { kind: 'cash', have: Math.round(money), need: cost });
  return 'save';
 }
 if (money >= cost && canInstall(c.sim, cost)) recordSkip(c.city, 'installments', { kind: 'condition', code: 'paidCash', have: Math.round(money), need: cost });
 // Street frontage fills with zones early, so a facility may also take zoned lots nothing has grown on.
 const p = facilitySite(c, kind, tx, ty, false, spacing, avoid) ?? facilitySite(c, kind, tx, ty, true, spacing, avoid);
 if (!p) {
  const clear = onNoSite?.();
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

// Neighbourhood services, most needed first: wherever enough homes sit outside a service's reach, build one beside the first such
// home. A gap the city cannot pay for yet holds the cheaper ones below it, so the money is saved for it instead of spent on parks.
const COVERED: readonly ServiceKind[] = ['police', 'fire', 'clinic', 'school', 'garbage', 'park'];
const SPACING: Partial<Record<ServiceKind, number>> = { park: 1 };
// Stations a town of this size may have of one kind. Coverage is capped by each station's load, so a growing town always shows
// some homes outside reach; without a cap one service soaks up every month's surplus and the others never come.
const RESIDENTS_PER_STATION = 800;
const stationCap = (pop: number) => 1+Math.floor(pop/RESIDENTS_PER_STATION);
function coverage(c: AutoCtx): Edit | 'save' | undefined {
 const { city, a, n } = c;
 const have = new Map<string, number>();
 for (const b of city.buildings.values()) have.set(b.kind, (have.get(b.kind) ?? 0)+1);
 for (const kind of COVERED) {
  if (!canUse(c.sim, kind) || serviceBudget(c.sim, kind) <= 0 || (have.get(kind) ?? 0) >= stationCap(c.sim.pop)) continue;
  let count = 0, best = Infinity, tx = 0, ty = 0;
  const uncoveredIds = new Set<number>();
  for (const b of city.buildings.values()) {
   if (!housesPeople(ZONE_OF[b.kind])) continue;
   const i = b.y*n+b.x;
   if (a.coverage.utility[i] <= 0 || a.coverage[kind][i] >= LOW_COVER) continue;
   count++;
   uncoveredIds.add(b.id);
   const d = c.distance(b.x, b.y); if (d < best) { best = d; tx = b.x; ty = b.y; }
  }
  if (count < MIN_UNCOVERED) continue;
  const spacing = SERVICES[kind].radius*(SPACING[kind] ?? .5);
  const e = build(c, kind, tx, ty, spacing, undefined, kind === 'park' ? undefined : () => clearForSite(c, kind, tx, ty, {
   spacing,
   maxDist: SERVICES[kind].radius,
   minUncovered: { uncoveredIds, total: count, threshold: MIN_UNCOVERED },
   minPop: { current: c.sim.pop, floor: (have.get(kind) ?? 0) * RESIDENTS_PER_STATION },
  }));
  if (e) return e;
 }
}

// Everything else the city can have, one of each once it is unlocked, in the order milestones unlock them.
const ONE_EACH: readonly Facility[] = ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill',
 'highschool', 'hospital', 'incinerator', 'depot', 'station', 'policehq', 'firehq', 'lighthouse', 'citypark', 'dock', 'pier', 'pier',
 'gallery', 'powerplant', 'university', 'tvtower', 'airport'];
function catalogue(c: AutoCtx): Edit | undefined {
 const have = new Map<string, number>();
 for (const b of c.city.buildings.values()) have.set(b.kind, (have.get(b.kind) ?? 0)+1);
 const want = new Map<string, number>(), at = centre(c);
 for (const kind of ONE_EACH) {
  want.set(kind, (want.get(kind) ?? 0)+1);
  if ((have.get(kind) ?? 0) >= want.get(kind)!) continue;
  const avoid = POLLUTION_EMISSIONS[kind as keyof typeof POLLUTION_EMISSIONS] ? (c.unsafeWaste ?? c.unsafeIndustry) : undefined;
  const e = build(c, kind, at.x, at.y, 0, avoid); if (e && e !== 'save') return e;
 }
}

// Water and power: the first source that fits, on free land or (`zoned`) on zoned lots nothing has grown on. Plants come
// before wind and sun: a panel adds a sliver of supply, so a town that reaches for the cheapest fit buys panels forever.
export const PLANTS: readonly Facility[] = ['utility', 'powerplant'], CLEAN: readonly Facility[] = ['windmill', 'solar'];
export function powerSource(c: AutoCtx, zoned: boolean, kinds: readonly Facility[] = PLANTS): Edit | undefined {
 const at = centre(c);
 for (const kind of kinds) {
  if (!canUse(c.sim, kind as Unlock) || (!c.sim.free && c.sim.money < facilityInfo(kind).cost+SERVICES.utility.upkeep)) continue;
  const p = facilitySite(c, kind, at.x, at.y, zoned); if (p) return { t: 'service', kind, p };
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

// Choices that wait on the player: a city event, a street story's next act.
const chores: Chore = (city, sim) => {
 const ev = sim.pendingEvent ? softById(sim.pendingEvent) : undefined;
 if (ev?.choices.length) return { t: 'event', choice: ev.choices[sim.day%ev.choices.length].id };
 const arc = sim.stories.find(s => s.pending);
 if (arc) return { t: 'storyChoice', building: arc.building, started: arc.started, act: arc.act, choice: (sim.day%2) as 0 | 1 };
 const hasRecycler = [...city.buildings.values()].some(b => b.kind === 'recycler');
 if (!sim.sorting && hasRecycler) return { t: 'sorting', on: true };
 if (!sim.sorting && canUse(sim, 'recycler')) recordSkip(city, 'sorting', { kind: 'condition', code: 'noRecycler' });
 let maxFill = -1;
 for (const b of city.buildings.values()) {
  if (b.kind !== 'landfill') continue;
  const fill = b.fill ?? 0;
  if (fill > maxFill) maxFill = fill;
  if (fill >= GARBAGE.landfillCap && (sim.free || sim.money >= GARBAGE.conversion + SPARE)) return { t: 'landfillPark', id: b.id };
 }
 if (canUse(sim, 'landfill')) {
  recordSkip(city, 'landfillPark', maxFill < 0
   ? { kind: 'condition', code: 'noLandfill' }
   : { kind: 'condition', code: 'landfillFill', have: Math.round(maxFill), need: GARBAGE.landfillCap });
 }
};

// The purse, looked at once a month: loans repaid when cash allows, budgets follow the balance. Taxes rise only to leave
// austerity and fall back after: every point above the base rate costs residential demand (DEMAND.tax) for as long as it stays.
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
 if (broke) { const k = FUNDING_KEYS.find(k => k !== 'fare' && sim.funding[k] !== base[k]); return k && !sim.austerity.active ? { t: 'funding', key: k, tier: base[k] } : undefined; }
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
// The most congested street becomes a 大道 along its straight run: more room for cars, and the frontage a freight depot needs.
const AVENUE = 3, JAMMED = 1.3, RUN = 12;
function avenue(c: AutoCtx): Edit | undefined {
 const { city, sim, a, n } = c;
 let worst = -1, cost = JAMMED, peak = 0;
 for (const i of c.roads) if (city.roads[i] === 1) {
  if (a.traffic.cost[i] > peak) peak = a.traffic.cost[i];
  if (a.traffic.cost[i] > cost) { cost = a.traffic.cost[i]; worst = i; }
 }
 if (worst < 0) {
  recordSkip(city, 'road:avenue', { kind: 'condition', code: 'traffic', have: Math.round(peak * 100) / 100, need: JAMMED });
  return;
 }
 const x = worst%n, y = (worst/n)|0, street = (x: number, y: number) => city.inside(x, y) && city.roads[y*n+x] === 1;
 const horizontal = street(x-1, y) || street(x+1, y);
 const [dx, dy] = horizontal ? [1, 0] : [0, 1];
 let lo = 0, hi = 0;
 while (lo < RUN/2 && street(x-dx*(lo+1), y-dy*(lo+1))) lo++;
 while (hi < RUN/2 && street(x+dx*(hi+1), y+dy*(hi+1))) hi++;
 const from = { x: x-dx*lo, y: y-dy*lo }, to = { x: x+dx*hi, y: y+dy*hi }, plan = roadPlan(city, sim.money, from, to, AVENUE);
 if (!plan.ok || plan.fresh.length || roadPlanRule(city, sim, plan, AVENUE) || plan.cost > spare(c)) return;
 return { t: 'road', a: from, b: to, level: AVENUE };
}

// The next plant goes up while there is still headroom: a town that waits until it runs short has to borrow for it or stop
// growing while it saves up.
const HEADROOM = .85;
function nextPlant(c: AutoCtx): Edit | undefined {
 const { demand, capacity } = c.utility;
 if (!capacity || demand < capacity*HEADROOM || spare(c) < SERVICES.utility.cost) return;
 return powerSource(c, false) ?? powerSource(c, true);
}

/** Facilities and road upgrades, after water and power and before the next zone. */
export function facilities(c: AutoCtx): Edit | undefined {
 const plant = nextPlant(c); if (plant) return plant;
 const gap = coverage(c);
 return gap === 'save' ? undefined : gap ?? avenue(c) ?? catalogue(c);
}
export function first<A extends unknown[]>(needs: readonly ((...a: A) => Edit | undefined)[], ...a: A) { for (const need of needs) { const e = need(...a); if (e) return e; } }
