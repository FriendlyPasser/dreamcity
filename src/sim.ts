// Pure, deterministic city simulation. No rendering or DOM; all randomness comes from state.rng so saves replay identically.
import { LANGS, lang, messageIn, zh } from './i18n';
import { monthLabel } from './seasons';
import { GARBAGE, WASTE, isWaste, trashRatio, planGarbage, settleGarbage, type GarbagePlan } from './garbage';
import { INCIDENT, incidentOutcome, incidentSafety, isIncidentKind, noIncidentStats, recordIncidents, responseScore, responseTimes, sampleIncidents, settleIncident, stationAccess, type Incident, type IncidentDispatch, type IncidentStats, type ResponseCache, type ResponseTimes } from './incidents';
import { emergencyFleet, replayEmergencyTrips, type EmergencyReplay } from './emergency';
import { captureMonthStats, type MonthStats } from './monthstats';
import { analyzeDistricts, type District, type DistrictName } from './districts';
import { arrivalSites, touristTrips, touristSpending, isPassenger, PASSENGER_SITES, TOURIST } from './tourism';
import { decorOf } from './decor';
import { isLandmark, LANDMARKS } from './landmarks';
import { UNIVERSITY } from './university';
import { AIRPORT } from './airport';
import { isLarge, LARGE, largeOf, serviceOf } from './large';
import { nearWater } from './terrain';
import { computeTraffic, copyStreetTrips, hasDenseCommuteSites, restoreCommutePricing, roadAccess, buildingAccess, gateRoutes, gateOf, sameTrips, type StreetTrips, type Traffic, type TrafficReprice, type HomeJobs, type Trip, type FixedJobs, type Workplace } from './traffic';
import { packCommute, unpackCommute, type CommuteSite } from './commutesave';
import { stepChallenge, limitsOf } from './challenges';
import { stepScenario, type ScenarioId } from './scenarios';
import { advanceMilestone, floorCap, levelFor, type Milestone } from './progress';
import { claimReadyGoals, type GoalDef } from './goals';
import { festivalOn, stepFestival, type FestivalNote } from './festivals';
import { FESTIVAL_FUND, FUNDING_KEYS, fundingOf, monthFunding, newFunding, noFundingSpend, totalFunding, type Funding, type FundingSpend } from './funding';
import { CLEAN, CULTURE, NURSERY, LIBRARY, libraryCoverage, libraryGrowthMultiplier, nurseryCoverage, cleanCapacity, cultureOpen, isClean, isCulture, SHRINE_FESTIVAL_BOOST } from './neighborhood';
import type { FoodBalance, FoodStats } from './food';
import { recordShopDay } from './shoppingstreet';
import { addShoppingFlow, buyerRuns, retailRoutes, SHOPPING, shoppingCatchment, shoppingTrips, type ShoppingInfo } from './shopping';
import { freightFlow, freightNetwork as connectedFreight, staffedFreight, netCargo, freightStats as freightFlowStats, isFreight, FREIGHT_SITES, noFreight, type FreightInfo, type FreightStats } from './freight';
import type { Fleet } from './goods';
import { inTransit, noRawFreight, receiveRaw, sameFleet, sameStock, seedRawFreight, sendRaw, type RawFreightState } from './rawfreight';
import { balanceChains, chainPulls, tradeNets, CHAINS, GROW_SUPPLY, type Chains } from './chains';
import { noChain, type ChainBalance, type ChainStats, type ExtraRaw } from './goods';
import { roadComponents, neighbours } from './traffic';
import { roadSpec, isLevel, motorRoad } from './roads';
import { ROAD_NOISE_BASE, stampRoadTraffic } from './roadenvironment';
import { planTransit, transitCover, TRANSIT, MODES, TUNNEL, TRACK, settledTransitFares, countTransitDay, noTransitBook, tramQuiet, recordLineRiders, type BusLine, type TransitPlan, type TransitBook } from './transit';
import { City, createDemo, ZONE_OF, SERVICE_KINDS, TERRACE1, TERRACE2, roadConnected, housesPeople, offersJobs, isIndustry, isService, uses, occOf, jobsOf, reservedJobs, reservedOccupancy, type Building, type Kind, type Zone, type ServiceKind } from './core';
import type { StreetStamp } from './names';
import { applyIndustryGrants, homeBudgets, economyBooks, airExportBooks, profitTarget, WAGE, residentialTaxCoefficient, residentialTaxPopulation, noEcon, workingEmployment, type Economy, type EconStats } from './wages';
import { commutePenalty, computeSatisfaction, noPopFlow, recordMoveOut, worstNeed, type NeedScores, type PopFlow } from './people';
import { BASELINE_WORKER_SHARE, applyInMigration, applyOutMigration, computeAgeLayer, defaultAgeOf, isAnnualSettlementDay, noPopYear, readAge, serviceDemandOf, settleAnnualAge, workersOf, type AnnualPopStats } from './age';
import { clampAusterityBudgets, noAusterity, settleLoansMonthEnd, stepAusterity, type ActiveLoan, type AusterityState } from './loans';
import { reserveInterest, settleInstallments, type InstallmentPlan } from './installments';
import { rankOpenings, moveWithin, type Move } from './moves';
import { computeWealthLayer, diluteSavingsOnArrival, seedSteadyWealth, settleDailySavings, syncWealthTiers, wealthTierOf } from './wealth';
import type { AgeShare, WealthTier } from './core';
import { buildYearReport, schoolEntrants, noYearFlow, type YearFlow, type YearReport } from './yearbook';
import { settleEducation } from './education';
import { computeHealthLayer, settleHealth } from './health';
import { countBuildingDay, settleBuildingMonth, type BuildingMonth, type BuildingMonthSum } from './buildinghistory';
import { PUBLIC_JOB, QUALIFIED_PUBLIC_JOB, PUBLIC_PAYROLL_SHARE, cultureStaffExempt, fullStaff, lineWorkId, qualifiedJob, staffFactor, type PublicWork, type Staffing, type StaffFactor } from './publicwork';
// farm / mill: extra demand for farmland and workshops from the food chain (#53), on top of i (see demandOf); forest / lab:
// the same for forestry (wood for daily goods) and tech parks (appliances), #103. mill takes the larger of food's and daily
// goods' workshop gaps.
export type Demand = { r: number; c: number; i: number; farm?: number; mill?: number; forest?: number; lab?: number };
export type { Taxes } from './taxes';
import { blendedRes, bizRate, cloneTaxes, indRate, IND_TAX_KEYS, RES_TAX_KEYS, resRate, type IndTaxKey, type Taxes } from './taxes';
// imports / exports: last month's trade over every chain (#53, #103); since #103 step 3 shops and workshops pay and earn it,
// not the city, so it is a record only. fares / transit: bus fares and the bus service's upkeep (#57). taxR: the part of tax
// paid by residents on their income; wages: the month's wages (a record, #103 step 3). Income is tax + fares, upkeep roads,
// services, trees and transit.
export type Ledger = { tax: number; roads: number; services: number; trees: number; imports: number; exports: number; fares: number; transit: number; taxR: number; wages: number; loanInterest: number; loanRepay: number; installments?: number; reserveInterest?: number; funding?: FundingSpend };
export type Budgets = Record<ServiceKind, number>;
export const SVC_NAME: Record<ServiceKind, string> = { garbage: zh('垃圾'), utility: zh('水电'), police: zh('治安'), fire: zh('消防'), school: zh('教育'), clinic: zh('医疗'), park: zh('公园') };
export const newBudgets = (v = 1): Budgets => ({ garbage: v, utility: v, police: v, fire: v, school: v, clinic: v, park: v });
export const serviceBudget = (s: Pick<SimState, 'budget'> & Partial<Pick<SimState, 'budgets'>>, k: ServiceKind): number => s.budgets?.[k] ?? s.budget ?? 1;
export type SimState = {
 monthStats: MonthStats | null;
 recentIncidents: Incident[];
 monthIncidents: IncidentStats;
 totalIncidents: IncidentStats;
 buildingMonth: BuildingMonth | null; buildingSums: Record<number, BuildingMonthSum>;
 sorting: boolean;
 yearFlow: YearFlow; yearReport: YearReport | null; yearPrev: YearReport | null; yearSeen: number;
 day: number; money: number; rng: number; demand: Demand; pop: number; jobs: number; lastIncome: number; lastUpkeep: number;
 taxes: Taxes; budget: number; budgets: Budgets; happiness: number; ledger: Ledger; commute: number;
 // employed / jobless: workers with and without a job (no road, no route or too few jobs), from the day's commute analysis
 // (like commute, measured before the day's growth). jobs above is job supply from the census.
 employed: number; jobless: number;
 // milestone: index into MILESTONES.
 milestone: number;
 // history: one point per month end, the last HISTORY_MONTHS (#28). historyFrom: the day recording began — 0 for a city
 // started on this version, the load day for an older save (its past was never recorded, so it is not made up).
 history: MonthPoint[]; historyFrom: number;
 // Mid-game (#31): cityName for keepsakes; goalsDone claimed once; facade rooftop gardens.
 cityName: string; goalsDone: string[]; facade: number;
 // moodBoost: happiness added by festivals, fading day by day (see goals.ts).
 moodBoost: number;
 // migrants: today's room for newcomers from outside (#53); movedIn: how many of them actually moved in today.
 // popFlow (#111): month-to-date inflow/outflow and move-out totals attributed by worst need.
 // popYear (#111 step 2): latest March 1 annual settlement totals (births, grewUp, left).
 migrants: number; movedIn: number; popFlow: PopFlow; popYear: AnnualPopStats;
 // food: the day's food chain totals (#53); daily / appl: the same for daily goods and appliances (#103); trade: this month's
 // import cost and export income so far over every chain, settled at month end.
 food: FoodStats; daily: ChainStats; appl: ChainStats; trade: { imports: number; exports: number };
 // Bus lines (#57): the lines as drawn (stop ids in order), the next line id, and today's riders.
 lines: BusLine[]; nextLine: number; riders: number;
 // Bus lanes (#108): road tiles with a bus lane, ascending. Only tiles that are a 大道 count (planTransit).
 lanes: number[];
 // Tram track (#108 step 2): road tiles with track, ascending. Only tiles on a 街道 or 大道 count (planTransit).
 tracks: number[];
 tunnels: number[];
 // Player-renamed streets (#81): one stamp per renamed street, on a tile of that street. Auto names are not saved.
 streets: StreetStamp[];
 districtNames: DistrictName[];
 // Festivals (#82): each festival's attendance the last time it was held (0: not yet, in FESTIVALS order), and the shop income
 // the current festival has brought so far (said in its summary).
 festLast: number[]; festGain: number;
 tourists: number; touristTax: number; festTourists: number;
 // Free build (#84): 1 when money is no limit, everything is unlocked and the whole map is open. A city only ever turns free,
 // never back (there is no edit that clears it). 0: the usual city.
 free: number;
 // Wages and spending (#103 step 3): the day's economy totals, and this month's tax (residents r, businesses b) and wages so
 // far over the days counted. Tax is settled at month end from the days counted, scaled to 30 (a city loaded mid-month pays a
 // full month at the rate of its counted days).
 econ: EconStats; book: { r: number; b: number; w: number; days: number } & TransitBook;
 // Display-only ledger accumulators (#112): commercial/industrial tax split and rewards earned this month.
 bookMore: { c: number; i: number; rewards: number };
 // Freight (#103 step 4): the day's freight cap, goods in and out, what the cap kept out, and trucks (freight.ts).
 freight: FreightStats;
 rawFreight: RawFreightState;
 // Challenge maps (#84): the challenge id ('' for a usual or free-build city), months on its clock, and 1 once its goal was met
 // (the stamp; chMonths stops there). Set only on the day the city is made, never changed by an edit.
 challenge: string; chMonths: number; chDone: number;
 scenario: ScenarioId | ''; scenarioStage: number;
 // Loans and austerity (#112 step 2): active loans (at most MAX_ACTIVE_LOANS), next loan id, and consecutive deficit austerity state.
 loans: ActiveLoan[]; nextLoanId: number; austerity: AusterityState;
 installments: InstallmentPlan[]; nextInstallmentId: number;
 funding: Funding; fundingBook: FundingSpend; busRiders: number;
};
// Reconciled integer breakdown stored at month end (#112) so category trends & explanations need no guesswork.
export type MonthBreakdown = {
 taxR: number; taxC: number; taxI: number; fares: number; rewards: number; touristTax?: number;
 roads: number; roadByLevel: [number, number, number, number?];
 svc: Record<ServiceKind, number>; freight: number; trees: number; transit: number;
 facilityPayroll?: number;
 facilityPayrollByCategory?: Record<ServiceKind | 'freight', number>;
 loanInterest: number; loanRepay: number;
 installments?: number; reserveInterest?: number;
 funding?: FundingSpend;
};
// A month-end record. jobs is job supply (census); employed / jobless / stranded come from the same commute analysis as the
// HUD (#26): stranded = jobless with no road or no route to any job.
export type MonthPoint = {
 day: number; pop: number; jobs: number; employed: number; jobless: number; stranded: number;
 income: number; upkeep: number; money: number; happiness: number; commute: number;
 // #53: food need per day and the share met at month end; the month's import cost and export income.
 food: number; fed: number; imports: number; exports: number;
 detail?: MonthBreakdown;
};
export const HISTORY_MONTHS = 36;
/** Largest-remainder integer split of `target` proportional to non-negative `weights`; sum always equals `target`. */
export function apportion(target: number, weights: readonly number[]): number[] {
 const len = weights.length;
 if (!len) return [];
 const sum = weights.reduce((a, w) => a + Math.max(0, w), 0);
 if (sum <= 0 || target <= 0) {
  const out = new Array<number>(len).fill(0);
  if (target > 0) out[0] = Math.round(target);
  return out;
 }
 const t = Math.round(target);
 const raw = weights.map(w => Math.max(0, w) * t / sum);
 const out = raw.map(v => Math.floor(v));
 let rem = t - out.reduce((a, v) => a + v, 0);
 const order = raw.map((v, i) => ({ i, frac: v - out[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i);
 for (let k = 0; k < order.length && rem > 0; k++, rem--) out[order[k].i]++;
 return out;
}
// DAY_MS: real milliseconds per simulated day at each speed (pause, 1×, 2×, 3×).
export const DAY_MS = [Infinity, 500, 250, 120];
// A free-build city's money (#84): kept at this after every edit and every day, so every price check passes on its own and
// the HUD reads 不限. Large enough that no single edit can spend it.
export const FREE_MONEY = 1_000_000_000;
export const pinFree = (s: Pick<SimState, 'free' | 'money'>) => { if (s.free) s.money = FREE_MONEY; };
export const ROAD_COST = 20, TREE_COST = 30, START_MONEY = 20000, ROAD_REACH = 3, BASE_TAX = 9;
export const MAX_FLOORS: Record<Zone, number> = { 0: 0, 1: 5, 2: 3, 3: 2, 4: 2, 5: 10, 6: 4, 7: 3, 8: 1, 9: 1 };
export const SERVICES: Record<ServiceKind, { label: string; cost: number; upkeep: number; radius: number; desc: string }> = {
 // utility has no radius: it feeds every street-front lot through the roads, up to its capacity (see utilitySupply).
 garbage: { ...WASTE.garbage, radius: GARBAGE.radius },
 utility: { label: zh('水电站'), cost: 3000, upkeep: 200, radius: 0, desc: zh('没有水电，分区不会生长，居民也住不久') },
 police: { label: zh('派出所'), cost: 2000, upkeep: 100, radius: 16, desc: zh('治安让居民安心') },
 fire: { label: zh('消防站'), cost: 2000, upkeep: 100, radius: 16, desc: zh('消防覆盖让居民安心') },
 school: { label: zh('小学'), cost: 2500, upkeep: 120, radius: 18, desc: zh('有孩子的家庭最在意') },
 clinic: { label: zh('社区诊所'), cost: 2500, upkeep: 130, radius: 18, desc: zh('看病方便，满意度更高') },
 park: { label: zh('街心公园'), cost: 800, upkeep: 40, radius: 10, desc: zh('提升周边地价和满意度') },
};
// Water & power: each plant supplies UTILITY_CAPACITY (scaled by the service budget); every zoned building draws by its occupants,
// workshops double. Shortage spreads evenly within each road network.
export const UTILITY_CAPACITY = 2000;
const utilityPlant = (city: City, b: Building) => b.kind === 'utility' ? UTILITY_CAPACITY
 : b.kind === 'powerplant' ? LARGE.powerplant.capacity : isClean(b.kind) ? cleanCapacity(city, b.kind, b) : 0;
const utilityDemand = (b: Building) => { const u = uses(b); return (u.r+u.c+u.i*2)*occOf(b); };
export function utilitySupply(city: City, budget = 1, staff = fullStaff) {
 let demand = 0, plants = 0; // plants: total supply at budget 1
 for (const b of city.buildings.values()) { const cap = utilityPlant(city, b); if (cap) plants += cap*staff(b.id); demand += utilityDemand(b); }
 return { demand: Math.round(demand), capacity: Math.round(plants*budget) };
}

type UtilityNetwork = { demand: number; capacity: number };
function utilityNetworks(city: City, budget: number, processed: GarbagePlan['processed'], access: Int32Array, comp: Int32Array, staff: StaffFactor) {
 const networks = new Map<number, UtilityNetwork>();
 for (const b of city.buildings.values()) {
  const c = comp[buildingAccess(city, b, access)]; if (c === undefined) continue;
  let u = networks.get(c); if (!u) { u = { demand: 0, capacity: 0 }; networks.set(c, u); }
  u.demand += utilityDemand(b);
  const cap = utilityPlant(city, b);
  u.capacity += (cap ? cap*budget*staff(b.id) : 0)+(b.kind === 'incinerator' ? (processed.get(b.id) ?? 0)*GARBAGE.power : 0);
 }
 return networks;
}
export const newState = (seed = 1): SimState => ({
 monthStats: null,
 recentIncidents: [], monthIncidents: noIncidentStats(), totalIncidents: noIncidentStats(),
 buildingMonth: null, buildingSums: {},
 day: 0, money: START_MONEY, rng: seed|0, demand: { r: .5, c: .2, i: .3, farm: 0, mill: 0, forest: 0, lab: 0 }, pop: 0, jobs: 0, lastIncome: 0, lastUpkeep: 0,
 taxes: { r: BASE_TAX, c: BASE_TAX, i: BASE_TAX }, budget: 1, budgets: newBudgets(), happiness: .5, ledger: { tax: 0, roads: 0, services: 0, trees: 0, imports: 0, exports: 0, fares: 0, transit: 0, taxR: 0, wages: 0, loanInterest: 0, loanRepay: 0 }, commute: 0, employed: 0, jobless: 0, milestone: 0, history: [], historyFrom: 0,
 cityName: '未命名街区', goalsDone: [], facade: 0, moodBoost: 0, migrants: 0, movedIn: 0, popFlow: noPopFlow(), popYear: noPopYear(),
 sorting: false, yearFlow: noYearFlow(), yearReport: null, yearPrev: null, yearSeen: -1,
 food: noChain(), daily: noChain(), appl: noChain(), trade: { imports: 0, exports: 0 }, lines: [], nextLine: 1, riders: 0, lanes: [], tracks: [], tunnels: [], streets: [], districtNames: [],
 festLast: [0, 0, 0, 0], festGain: 0, tourists: 0, touristTax: 0, festTourists: 0, free: 0, challenge: '', chMonths: 0, chDone: 0,
 econ: noEcon(), book: { r: 0, b: 0, w: 0, days: 0, ...noTransitBook() }, bookMore: { c: 0, i: 0, rewards: 0 }, freight: noFreight(), rawFreight: noRawFreight(),
 loans: [], nextLoanId: 1, austerity: noAusterity(),
 installments: [], nextInstallmentId: 1,
 funding: newFunding(), fundingBook: noFundingSpend(), busRiders: 0,
 scenario: '', scenarioStage: 0,
});
// Older saves predate taxes, budget and the ledger (M2) and milestones (M4); they keep the milestones their population already earned.
// A state without history starts recording on its current day (see MonthPoint).
// Food fields of a month point recorded before #53: nothing was eaten or traded, nobody went hungry.
const MONTH_FOOD = { food: 0, fed: 1, imports: 0, exports: 0 };
// Neighbourhood stories (#248) were removed in #290: whatever an older state carries for them is dropped here.
type RetiredStoryFields = { storyRng?: unknown; stories?: unknown; storyEndings?: unknown };
export function withoutStories<T extends object>(state: T & RetiredStoryFields) {
 const { storyRng: _rng, stories: _stories, storyEndings: _endings, ...rest } = state;
 return rest;
}
export const upgradeState = (s: Partial<SimState>): SimState => ({ ...newState(), milestone: levelFor(s.pop ?? 0), historyFrom: s.history ? 0 : s.day ?? 0, ...withoutStories(s), budgets: s.budgets ? { ...newBudgets(s.budget ?? 1), ...s.budgets, garbage: s.budgets.garbage ?? 1 } : newBudgets(s.budget ?? 1), yearFlow: { ...noYearFlow(), ...s.yearFlow }, popFlow: s.popFlow ? { movedIn: s.popFlow.movedIn ?? 0, movedOut: s.popFlow.movedOut ?? 0, movedWithin: s.popFlow.movedWithin ?? 0, reasons: { ...noPopFlow().reasons, ...s.popFlow.reasons } } : noPopFlow(), popYear: s.popYear ? { day: s.popYear.day ?? -1, births: s.popYear.births ?? 0, grewUp: s.popYear.grewUp ?? 0, left: s.popYear.left ?? 0 } : noPopYear(), history: s.history ? s.history.map(p => ({ ...MONTH_FOOD, ...p })) : [], goalsDone: s.goalsDone ? [...s.goalsDone] : [], taxes: cloneTaxes({ ...newState().taxes, ...s.taxes }), ledger: { ...newState().ledger, ...s.ledger }, demand: { ...newState().demand, ...s.demand }, food: { ...noChain(), ...s.food }, daily: { ...noChain(), ...s.daily }, appl: { ...noChain(), ...s.appl }, trade: { ...newState().trade, ...s.trade }, lines: s.lines ? s.lines.map(l => ({ ...l, stops: [...l.stops] })) : [], lanes: s.lanes ? [...s.lanes] : [], streets: s.streets ? s.streets.map(p => ({ ...p })) : [], festLast: s.festLast ? [...s.festLast] : [0, 0, 0, 0], econ: { ...noEcon(), ...s.econ }, book: { ...newState().book, ...s.book }, bookMore: { ...newState().bookMore, ...s.bookMore }, freight: { ...noFreight(), ...s.freight }, installments: (s.installments ?? []).map(p => ({ ...p })), nextInstallmentId: s.nextInstallmentId ?? 1, loans: s.loans ? s.loans.map(l => ({ ...l })) : [], nextLoanId: s.nextLoanId ?? 1, austerity: s.austerity ? { ...s.austerity } : noAusterity() });
export function rand(s: SimState) { s.rng = Math.imul(1664525, s.rng)+1013904223|0; return (s.rng>>>0)/4294967296; }
const clamp = (v: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
export { uses };
// Monthly transit upkeep: every stop, plus every running line's vehicles (their number follows the budget, see vehiclesFor).
// Trams (#108 step 2): their stops cost more, and every tile of track that counts is kept up too.
export const transitUpkeep = (stops: number, plan: TransitPlan, tramStops = 0, metroStops = 0) => metroStops*MODES.metro.stopUpkeep+plan.tunnels.length*TUNNEL.upkeep+stops*TRANSIT.stopUpkeep+tramStops*MODES.tram.stopUpkeep+plan.tracks.length*TRACK.upkeep+plan.lines.reduce((a, l) => a+(l.ok ? (l.roster ?? l.buses)*l.mode.vehicleUpkeep : 0), 0);

type FacilityPost = { z: number; upkeep: number; service?: ServiceKind };
const FACILITY_POSTS: Partial<Record<Kind, FacilityPost>> = {};
const post = (kind: Kind, upkeep: number, service?: ServiceKind, z = PUBLIC_JOB) => { FACILITY_POSTS[kind] = { z, upkeep, service }; };
for (const k of ['police', 'fire', 'utility'] as const) post(k, SERVICES[k].upkeep, k);
for (const k of ['school', 'clinic'] as const) post(k, SERVICES[k].upkeep, k, QUALIFIED_PUBLIC_JOB);
for (const k of ['policehq', 'firehq', 'powerplant'] as const) post(k, LARGE[k].upkeep, LARGE[k].base);
for (const k of ['highschool', 'hospital'] as const) post(k, LARGE[k].upkeep, LARGE[k].base, QUALIFIED_PUBLIC_JOB);
for (const k of ['garbage', 'landfill', 'incinerator', 'recycler'] as const) post(k, WASTE[k].upkeep, 'garbage');
for (const k of ['shrine', 'bathhouse', 'community'] as const) post(k, CULTURE[k].upkeep, 'park');
for (const k of ['depot', 'dock'] as const) post(k, FREIGHT_SITES[k].upkeep);
for (const k of ['station', 'pier', 'airport'] as const) post(k, PASSENGER_SITES[k].upkeep);
post('university', UNIVERSITY.upkeep, 'school', QUALIFIED_PUBLIC_JOB);
post('nursery', NURSERY.upkeep, 'school', QUALIFIED_PUBLIC_JOB);
post('library', LIBRARY.upkeep, 'school', QUALIFIED_PUBLIC_JOB);
type BudgetState = Pick<SimState, 'budget'> & Partial<Pick<SimState, 'budgets'>>;
const facilityPay = (f: FacilityPost, s?: BudgetState) => f.upkeep*(s ? f.service ? serviceBudget(s, f.service) : s.budget : 1)*PUBLIC_PAYROLL_SHARE;
export function facilityJobs(kind: Kind, s?: BudgetState) {
 const f = FACILITY_POSTS[kind];
 return f ? Math.floor(facilityPay(f, s)/(30*WAGE[f.z])+1e-9) : 0;
}
const transitJobs = (plan?: TransitPlan) => plan?.lines.reduce((sum, l) => sum+(l.ok ? l.roster ?? l.buses : 0), 0) ?? 0;
function publicWorkplaces(city: City, s: BudgetState, access: Int32Array, plan: TransitPlan, freightFrontages: ReadonlyMap<number, number>) {
 const works = new Map<number, PublicWork>();
 for (const b of city.buildings.values()) {
  const z = FACILITY_POSTS[b.kind]?.z;
  if (z === undefined || b.wild) continue;
  const jobs = facilityJobs(b.kind, s);
  works.set(b.id, { id: b.id, z, jobs, road: freightFrontages.get(b.id) ?? buildingAccess(city, b, access) });
 }
 for (const l of plan.lines) if (l.ok) {
  const id = lineWorkId(l.id);
  works.set(id, { id, z: PUBLIC_JOB, jobs: l.roster ?? l.buses, road: l.stopRoad[0] });
 }
 return works;
}
function dispatchTransit(plan: TransitPlan, operating: (id: number, roster: number, index: number) => number) {
 let lines: TransitPlan['lines'] | undefined;
 plan.lines.forEach((l, i) => {
  if (!l.ok) return;
  const buses = operating(l.id, l.buses, i);
  if (buses === l.buses) return;
  const runs = l.runs/l.buses*buses;
  (lines ??= plan.lines.slice())[i] = { ...l, roster: l.buses, buses, runs, capacity: runs*l.mode.capacity, headway: l.roundTrip/buses };
 });
 return lines ? { ...plan, lines } : plan;
}
function fillPublicPosts(city: City, works: ReadonlyMap<number, PublicWork>, filled: ReadonlyMap<number, number>) {
 const out = new Map<number, Staffing>();
 for (const { id, z, jobs, road } of works.values()) {
  const n = filled.get(id) ?? 0, b = city.buildings.get(id);
  out.set(id, { jobs, filled: n, z, road, factor: b && cultureStaffExempt(b.kind) ? 1 : staffFactor(n, jobs) });
 }
 return out;
}
export function census(city: City, s?: BudgetState, plan?: TransitPlan, nursery = nurseryCoverage(city)) {
 const resPop: Partial<Record<WealthTier, number>> = {};
 let pop = 0, workers = 0, cJobs = 0, iJobs = 0, trees = 0, roads = 0, roadUpkeep = 0, stops = 0, tramStops = 0, metroStops = 0, freightUpkeep = 0;
 const services: Record<ServiceKind, number> = { garbage: 0, utility: 0, police: 0, fire: 0, school: 0, clinic: 0, park: 0 };
 const upkeepByService: Record<ServiceKind, number> = { garbage: 0, utility: 0, police: 0, fire: 0, school: 0, clinic: 0, park: 0 };
 // serviceUpkeep: monthly upkeep of every facility at budget 1, small and large (#78).
 let serviceUpkeep = 0, publicJobs = transitJobs(plan), facilityPayroll = 0;
 const facilityPayrollByCategory = { ...services, freight: 0 };
 for (const b of city.buildings.values()) {
  if (b.wild) continue;
  const z = ZONE_OF[b.kind];
  const f = FACILITY_POSTS[b.kind];
  if (f) {
   const pay = facilityPay(f, s);
   publicJobs += Math.floor(pay/(30*WAGE[f.z])+1e-9);
   facilityPayroll += pay;
   facilityPayrollByCategory[f.service ?? 'freight'] += pay;
  }
  if (z) { const u = uses(b), o = occOf(b); pop += Math.round(u.r*o); if (housesPeople(z)) workers += workersOf(b, nursery.get(b.y*city.size+b.x)); cJobs += Math.round(u.c*o); iJobs += Math.round(u.i*o);
   if (housesPeople(z)) { const t = wealthTierOf(b); resPop[t] = (resPop[t] ?? 0)+Math.round(u.r*o); } }
  else if (b.kind === 'university') { services.school++; upkeepByService.school += UNIVERSITY.upkeep; serviceUpkeep += UNIVERSITY.upkeep; }
  else if (b.kind === 'library') { services.school++; upkeepByService.school += LIBRARY.upkeep; serviceUpkeep += LIBRARY.upkeep; }
  else if (b.kind === 'nursery') { services.school++; upkeepByService.school += NURSERY.upkeep; serviceUpkeep += NURSERY.upkeep; }
  else if (isWaste(b.kind)) { services.garbage++; upkeepByService.garbage += WASTE[b.kind].upkeep; serviceUpkeep += WASTE[b.kind].upkeep; }
  else if (isService(b.kind)) { services[b.kind]++; const u = SERVICES[b.kind].upkeep; upkeepByService[b.kind] += u; serviceUpkeep += u; }
  else if (isClean(b.kind)) { services.utility++; upkeepByService.utility += CLEAN[b.kind].upkeep; serviceUpkeep += CLEAN[b.kind].upkeep; }
  else if (isCulture(b.kind)) { services.park++; upkeepByService.park += CULTURE[b.kind].upkeep; serviceUpkeep += CULTURE[b.kind].upkeep; }
  else if (isLarge(b.kind)) { const u = LARGE[b.kind].upkeep, k = serviceOf(b.kind)!; upkeepByService[k] += u; serviceUpkeep += u; }
  else if (isPassenger(b.kind)) { const u = PASSENGER_SITES[b.kind].upkeep; freightUpkeep += u; serviceUpkeep += u; }
  else if (isFreight(b.kind)) { const u = FREIGHT_SITES[b.kind].upkeep; freightUpkeep += u; serviceUpkeep += u; }
  else if (b.kind==='stop') stops++; else if (b.kind==='tramstop') tramStops++; else if (b.kind==='metrostation') metroStops++; else if (!isLandmark(b.kind)) trees++; // landmarks (#78): no upkeep
 }
 // roads: road tiles of any level; roadUpkeep: their monthly upkeep by level (#57; 街道 ¥0.5 each, as before levels).
 for (const r of city.roads) if (r) { roads++; roadUpkeep += roadSpec(r).upkeep; }
 return { pop, workers, cJobs, iJobs, publicJobs, jobs: cJobs+iJobs+publicJobs, facilityPayroll, facilityPayrollByCategory, resPop, trees, roads, roadUpkeep, services, serviceUpkeep, upkeepByService, freightUpkeep, stops, tramStops, metroStops };
}
// Residents want jobs; shops want shoppers; workshops want workers. Taxes and mood push all three.
// Demand model coefficients, shared with the demand tooltip (explainDemand in inspect.ts) so the two cannot drift apart.
// workers / shoppers / industry: share of residents who hold a job, shop, or staff industry; base: demand with nothing built;
// gap weights scale a supply/need gap; happiness pivots at happyPivot; each tax point above BASE_TAX costs taxWeight.
// resPop weights the residential tier rates (#112 step 3); without it a split group falls back to the 小康 rate.
export type DemandCensus = { pop: number; workers?: number; cJobs: number; iJobs: number; publicJobs?: number; resPop?: Partial<Record<WealthTier, number>> };
export const DEMAND = {
 workers: BASELINE_WORKER_SHARE, shoppers: .18, industry: .5, base: { r: .35, c: .15, i: .25 },
 jobGap: .8, shopGap: .9, industryGap: .9, happyPivot: .45, happy: .6, tax: .035, floor: { r: 40, c: 30, i: 30 },
} as const;
export const demandWorkers = (c: Pick<DemandCensus, 'pop' | 'workers'>): number => c.workers ?? c.pop * DEMAND.workers;
// chains: the day's chains (#53, #103); their gaps lift commercial demand (shops short of residents' need) and the farm,
// forestry, workshop and tech-park shares of industrial demand (see chainPulls).
export function computeDemand(c: DemandCensus, taxes: Taxes = { r: BASE_TAX, c: BASE_TAX, i: BASE_TAX }, happiness = .5, chains: Partial<Chains<Pick<ChainStats, 'need' | 'raw' | 'proc' | 'retail'>>> = {}, unservedHomes = 0): Demand {
 const D = DEMAND, workers = demandWorkers(c), jobs = c.cJobs+c.iJobs+(c.publicJobs ?? 0), shoppers = c.pop*D.shoppers, staff = workers*D.industry;
 const g = chainPulls(chains);
 return {
  // Each industry kind's extra pull also carries how far its own rate sits from the industrial master, so a sub-rate only
  // moves its own kind (d.i stays on the master and may be clamped).
  ...(taxes.ind ? (() => { const off = (k: IndTaxKey) => -(indRate(taxes, k)-taxes.i)*D.tax;
   return { farm: g.farm+off('farm'), mill: g.mill+off('works'), forest: g.forest+off('forest'), lab: g.lab+off('tech') }; })()
   : { farm: g.farm, mill: g.mill, forest: g.forest, lab: g.lab }),
  r: clamp(D.base.r+(jobs-workers)/Math.max(D.floor.r, workers)*D.jobGap+(happiness-D.happyPivot)*D.happy-(blendedRes(taxes, c.resPop)-BASE_TAX)*D.tax),
  c: clamp(D.base.c+(shoppers-c.cJobs)/Math.max(D.floor.c, shoppers)*D.shopGap-(taxes.c-BASE_TAX)*D.tax+g.retail+Math.min(1, unservedHomes/Math.max(1, c.pop))*2),
  i: clamp(D.base.i+(staff-c.iJobs)/Math.max(D.floor.i, staff)*D.industryGap-(taxes.i-BASE_TAX)*D.tax),
 };
}
// Mixed-use grows mostly on residential demand, plus commercial demand when shops are wanted (#27). Its own ground-floor shops
// out-supply its shoppers, so the plain average stalled any mixed-only district; a shop surplus now only slows it (never below
// MIXED_HOME_SHARE of residential demand), and a shop shortage lifts it.
export const MIXED_HOME_SHARE = .6;
export const demandOf = (d: Demand, z: Zone) => z===1||z===4||z===5 ? d.r : z===2 ? d.c : z===8 ? clamp(d.i+(d.farm ?? 0)) : z===3 ? clamp(d.i+(d.mill ?? 0)) : z===9 ? clamp(d.i+(d.forest ?? 0)) : z===7 ? clamp(d.i+(d.lab ?? 0)) : isIndustry(z) ? d.i : z===6 ? d.r*MIXED_HOME_SHARE+Math.max(0, d.c)*(1-MIXED_HOME_SHARE) : 0;
// Grid distance to the nearest road, capped at ROAD_REACH+1.
export function roadDistance(city: City) {
 const n = city.size, dist = new Uint8Array(n*n).fill(ROAD_REACH+1), q: number[] = [];
 for (let i = 0; i < n*n; i++) if (city.roads[i]) { dist[i] = 0; q.push(i); }
 for (let h = 0; h < q.length; h++) {
  const i = q[h], d = dist[i]+1; if (d > ROAD_REACH) continue;
  for (const j of neighbours(i, n)) if (j>=0 && dist[j]>d) { dist[j] = d; q.push(j); }
 }
 return dist;
}
// Service coverage 0..1: walk the road network from the roads touching each station, then step a few tiles off the road.
// existing=false seeds only the extras: the reach of one planned facility, for a cheap hover preview.
// Large facilities (#78) of the kind reach bigRadius instead: their reach is walked on its own and the two maps are combined
// by their max (coverage from several sources is the max of each). A city without one walks once, exactly as before.
// An extra with big set is a planned large facility.
export type CoverageKind = ServiceKind | 'highschool';
const coverageLarge = (kind: CoverageKind) => kind === 'school' || kind === 'highschool' ? undefined : largeOf(kind);
export function serviceCoverage(city: City, kind: CoverageKind, radius: number, extras: Lot[] = [], existing = true, bigRadius = radius) {
 const big = coverageLarge(kind), small: Lot[] = [], large: Lot[] = [];
 if (existing) for (const b of city.buildings.values()) { if (b.kind===kind) small.push(b); else if (b.kind===big) large.push(b); }
 for (const e of extras) (e.big ? large : small).push(e);
 const cov = reach(city, radius, small); if (!large.length) return cov;
 const far = reach(city, bigRadius, large); for (let i = 0; i < cov.length; i++) if (far[i] > cov[i]) cov[i] = far[i];
 return cov;
}
export function reach(city: City, radius: number, lots: Lot[]) {
 const n = city.size, rd = new Int16Array(n*n).fill(-1), cov = new Float32Array(n*n), q: number[] = [];
 const seed = (x0: number, y0: number, w: number, d: number) => {
  for (let y = y0; y < y0+d; y++) for (let x = x0; x < x0+w; x++) {
   if (x<0||y<0||x>=n||y>=n) continue;
   const i = y*n+x; cov[i] = 1;
   for (const j of neighbours(i, n)) if (j>=0 && city.roads[j] && rd[j]<0 && roadConnected(city, i, j)) { rd[j] = 0; q.push(j); }
  }
 };
 for (const e of lots) seed(e.x, e.y, e.w, e.d);
 for (let h = 0; h < q.length; h++) {
  const i = q[h], d = rd[i]+1; if (d > radius) continue;
  for (const j of neighbours(i, n)) if (j>=0 && city.roads[j] && rd[j]<0 && roadConnected(city, i, j)) { rd[j] = d; q.push(j); }
 }
 const steps = new Uint8Array(n*n), spread: number[] = [];
 for (const i of q) { cov[i] = Math.max(cov[i], 1-(rd[i]/(radius+1))**2); spread.push(i); }
 for (let h = 0; h < spread.length; h++) {
  const i = spread[h], v = cov[i]*.9; if (steps[i] >= ROAD_REACH) continue;
  for (const j of neighbours(i, n)) if (j>=0 && !city.roads[j] && cov[j] < v-1e-6 && roadConnected(city, i, j)) { cov[j] = v; steps[j] = steps[i]+1; spread.push(j); }
 }
 return cov;
}
// Box stamp with linear falloff by Chebyshev distance.
const STAMP_AMOUNTS: Map<number, number[]>[] = [];
function stamp(map: Float32Array, n: number, b: Building, r: number, v: number, strongest = false) {
 const byStrength = STAMP_AMOUNTS[r] ??= new Map();
 let amounts = byStrength.get(v);
 if (!amounts) byStrength.set(v, amounts = Array.from({ length: r+1 }, (_, d) => v*(1-d/(r+1))));
 const right = b.x+b.w-1, bottom = b.y+b.d-1;
 const start = Math.max(0, b.x-r), end = Math.min(n, right+r+1);
 for (let y = Math.max(0, b.y-r); y < Math.min(n, bottom+r+1); y++) {
  const dy = Math.max(b.y-y, y-bottom, 0);
  const leftFlat = Math.max(start, b.x-dy), rightFlat = Math.min(end, right+dy+1);
  let i = y*n+start, x = start;
  for (; x < leftFlat; x++, i++) {
   const amount = amounts[b.x-x];
   map[i] = strongest ? Math.max(map[i], amount) : map[i]+amount;
  }
  const amount = amounts[dy];
  for (; x < rightFlat; x++, i++) map[i] = strongest ? Math.max(map[i], amount) : map[i]+amount;
  for (; x < end; x++, i++) {
   const amount = amounts[x-right];
   map[i] = strongest ? Math.max(map[i], amount) : map[i]+amount;
  }
 }
}

function roadStamps(city: City) {
 const n = city.size, noise = new Float32Array(n*n), lv = new Float32Array(n*n).fill(.3);
 for (let i = 0; i < city.roads.length; i++) if (city.roads[i]) {
  const r = roadSpec(city.roads[i]), base = r.capacity ? ROAD_NOISE_BASE : 1;
  noise[i] += r.noise*base;
  for (const j of neighbours(i, n)) if (j>=0 && !city.roads[j]) { noise[j] += r.side*base; lv[j] += r.value; }
 }
 return { noise, lv };
}
// Service load (#27): each police / fire station, school and clinic serves a limited number of residents: everyone living where
// its coverage passes SERVICE_CATCHMENT counts; past capacity every covered tile's coverage shrinks in proportion, down to SERVICE_MIN_SHARE, so dense
// districts feel crowded services until another facility is built. Parks have no capacity.
// Load is pooled per catchment, not city-wide (PR #38 review): a catchment is one connected patch of covered tiles, so facilities
// whose reach touches share their capacity, while a crowded district does not thin out a quiet one across town.
export const SERVICE_LOAD: Partial<Record<CoverageKind, number>> = { police: 1500, fire: 1500, school: 800, highschool: 2400, clinic: 800 };
export const SERVICE_MIN_SHARE = .5, SERVICE_CATCHMENT = .1;
// at: the catchment's lowest tile index, which names it (see loadAt).
export type CatchmentLoad = { at: number; residents: number; capacity: number; share: number };
// residents / capacity: city totals; share: the most crowded catchment's (1 when none is over capacity).
export type ServiceLoad = { residents: number; capacity: number; share: number; groups: CatchmentLoad[] };
export type Lot = { x: number; y: number; w: number; d: number; big?: boolean };
// Only facilities that front a street count toward capacity (an unconnected one serves nobody).
const frontsStreet = (n: number, dist: Uint8Array, b: Lot) => { for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) if (x>=0&&y>=0&&x<n&&y<n&&dist[y*n+x] <= 1) return true; return false; };
const shareOf = (residents: number, capacity: number) => residents <= capacity || !capacity ? 1 : Math.max(SERVICE_MIN_SHARE, capacity/residents);
// Catchments of one capped service from its raw (unscaled) coverage: label holds each covered tile's group index, -1 elsewhere.
// extras: planned facilities counted as if already built.
function catchments(city: City, kind: CoverageKind, raw: Float32Array, dist: Uint8Array, extras: Lot[] = [], staff = fullStaff) {
 const per = SERVICE_LOAD[kind]; if (!per) return undefined;
 const big = coverageLarge(kind), bigPer = big ? LARGE[big].capacity : per;
 const n = city.size, N = n*n, label = new Int32Array(N).fill(-1), groups: CatchmentLoad[] = [], q: number[] = [];
 for (let s = 0; s < N; s++) {
  if (!(raw[s] > 0) || label[s] >= 0) continue;
  const g = groups.length; groups.push({ at: s, residents: 0, capacity: 0, share: 1 });
  q.length = 0; q.push(s); label[s] = g;
  for (let h = 0; h < q.length; h++) for (const j of neighbours(q[h], n)) if (j >= 0 && raw[j] > 0 && label[j] < 0) { label[j] = g; q.push(j); }
 }
 const groupAt = (x: number, y: number) => x>=0&&y>=0&&x<n&&y<n ? label[y*n+x] : -1;
 for (const b of city.buildings.values()) {
  if (b.kind===kind || b.kind===big) { const g = groupAt(b.x, b.y); if (g >= 0 && frontsStreet(n, dist, b)) groups[g].capacity += (b.kind===big ? bigPer : per)*staff(b.id); }
  else if (housesPeople(ZONE_OF[b.kind]) && raw[b.y*n+b.x] > SERVICE_CATCHMENT) groups[label[b.y*n+b.x]].residents += serviceDemandOf(b, kind);
 }
 for (const e of extras) { const g = groupAt(e.x, e.y); if (g >= 0 && frontsStreet(n, dist, e)) groups[g].capacity += e.big ? bigPer : per; }
 let residents = 0, capacity = 0, share = 1;
 for (const g of groups) { g.share = shareOf(g.residents, g.capacity); g.residents = Math.round(g.residents); residents += g.residents; capacity += g.capacity; share = Math.min(share, g.share); }
 const load: ServiceLoad = { residents, capacity, share, groups: groups.filter(g => g.residents || g.capacity) };
 return { load, label, groups };
}
export function kindLoad(city: City, kind: CoverageKind, raw: Float32Array, dist: Uint8Array, extras: Lot[] = []): ServiceLoad | undefined {
 return catchments(city, kind, raw, dist, extras)?.load;
}
export function serviceLoad(city: City, coverage: Record<ServiceKind, Float32Array> & Partial<Record<'highschool', Float32Array>>, dist = roadDistance(city)) {
 const out: Partial<Record<CoverageKind, ServiceLoad>> = {};
 for (const k of Object.keys(SERVICE_LOAD) as CoverageKind[]) { const cov = coverage[k]; if (cov) out[k] = kindLoad(city, k, cov, dist); }
 return out;
}
// The catchment tile i lies in, given that service's coverage (scaled or raw: both are > 0 on the same tiles). Walks the
// covered patch to its lowest tile, the catchment's name. undefined when the tile is not covered.
export function loadAt(l: ServiceLoad, cov: Float32Array, n: number, i: number, names?: Int32Array): CatchmentLoad | undefined {
 if (!(cov[i] > 0)) return undefined;
 const known = names?.[i];
 if (known) return l.groups.find(g => g.at === known-1);
 const seen = new Set<number>([i]), q = [i]; let low = i;
 for (let h = 0; h < q.length; h++) { const t = q[h]; if (t < low) low = t; for (const j of neighbours(t, n)) if (j >= 0 && cov[j] > 0 && !seen.has(j)) { seen.add(j); q.push(j); } }
 if (names) for (const t of q) names[t] = low+1;
 return l.groups.find(g => g.at === low);
}
// Effective (load-scaled) coverage of one service, exactly as analyze() computes it. With extras it answers "what if these
// facilities were built": their reach and their capacity both count, so a preview can show relief under the old facilities too (#27).
export function effectiveCoverage(city: City, kind: CoverageKind, budget: number, dist: Uint8Array, extras: Lot[] = [], staff = fullStaff, cost: Float32Array = new Float32Array(0)) {
 if (isIncidentKind(kind)) {
  const access = roadAccess(city, ROAD_REACH, motorRoad);
  const stations = extras.map(b => ({ ...b, kind, road: stationAccess(city, b, access) }));
  return { cov: responseTimes(city, access, cost, stations)[kind].map(m => responseScore(kind, m)), load: undefined };
 }
 const k = Math.sqrt(budget), radius = kind === 'highschool' ? LARGE.highschool.radius : SERVICES[kind].radius;
 const big = coverageLarge(kind), cov = serviceCoverage(city, kind, Math.round(radius*k), extras, true, Math.round((big ? LARGE[big].radius : radius)*k)), c = catchments(city, kind, cov, dist, extras, staff);
 if (c && c.load.share < 1) for (let i = 0; i < cov.length; i++) { const g = c.label[i]; if (g >= 0) cov[i] *= c.groups[g].share; }
 return { cov, load: c?.load };
}
// entry (#53): per tile, road steps from the nearest city gate to the tile's access road; -1 when that road network does not
// reach the map edge (or no road is in reach). gates: road tiles on the map edge. moves: today's newcomers (gate → home) and
// leavers (home → gate), for the moving vans only; empty unless the analysis came from a step.
// food: the day's food chain per road network (#53); supply: per tile, how well the building there is supplied (FoodBalance
// share), -1 off buildings that take part. supplyDaily / supplyAppl (#103 step 5): the same for daily goods and appliances.
// transit (#57): the day's bus plan, per-line riders, and the walking catchment of stops per tile (-1 off-road, unreached).
export type TransitInfo = { plan: TransitPlan; riders: number[]; cover: Float32Array };
export type StationArrivals = Map<number, number>;
const stationArrivals = new WeakMap<Analysis, StationArrivals>();
export const stationArrivalsOf = (a: Analysis) => stationArrivals.get(a);
// Land value next to water (#58): full bonus on the shore, fading out over reach tiles.
export const WATERSIDE = { reach: 4, value: .1 };
// Elevated terraces enjoy a scenic view bonus to land value (#233 D.3).
export const TERRACE_VALUE = { step1: .04, step2: .08 };
// econ (#103 step 3): the day's household and business books (wages.ts).
// freight (#103 step 4): the day's trucks, freight cap and totals (freight.ts); trade: the day's import cost and export income
// at each network's freight discount.
export type Analysis = { emergencyTrips: EmergencyReplay[]; response: ResponseTimes; responseAtBuilding: Map<number, (number | null)[]>; publicStaff: Map<number, Staffing>; shopping: ShoppingInfo; garbage: GarbagePlan; tourists: number; touristTax: number; freight: FreightInfo; rawInTransit: ExtraRaw; trade: { imports: number; exports: number }; econ: Economy; transit: TransitInfo; food: FoodBalance; daily: ChainBalance; appl: ChainBalance; supply: Float32Array; supplyDaily: Float32Array; supplyAppl: Float32Array; entry: Int32Array; gates: number; moves: Trip[]; serviceLoad: Partial<Record<CoverageKind, ServiceLoad>>; traffic: Traffic; dist: Uint8Array; coverage: Record<CoverageKind, Float32Array>; utility: UtilityNetwork; utilityNetworks: Map<number, UtilityNetwork>; utilityComponent: Int32Array; pollution: Float32Array; noise: Float32Array; trafficEnvironment: Uint8Array; landValue: Float32Array; happiness: Float32Array; needs: NeedScores; age: Float32Array; wealth: Float32Array; health: Float32Array; library: Map<number, number>; districts: District[] };
export type LayerMaps = Pick<Analysis, 'supplyDaily' | 'supplyAppl' | 'age' | 'wealth' | 'health'> & { transit: TransitInfo['cover'] };
export function isOnDemandLayer(layer: string): layer is keyof LayerMaps {
 return layer === 'supplyDaily' || layer === 'supplyAppl' || layer === 'age' || layer === 'wealth' || layer === 'health' || layer === 'transit';
}
export type AnalysisView = Omit<Analysis, keyof LayerMaps | 'garbage' | 'freight' | 'response'> & {
 garbage: Omit<GarbagePlan, 'flow'>;
 freight: Omit<FreightInfo, 'flow'>;
 transit: Omit<TransitInfo, 'cover'>;
 street?: StreetTrips;
 stationArrivals?: StationArrivals;
};
export type AnalyzeBreakdown = { roads: number; services: number; utility: number; stamps: number; transit: number; shore: number; chains1: number; traffic: number; chains2: number; total: number };
type CachedService = { budget: number; sig: number[]; raw: Float32Array; label: Int32Array | null; ats: number[]; caps: [id: number, group: number, capacity: number][] };
type CachedStamps = { pollution: Float32Array; noise: Float32Array; lvBase: Float32Array; cheer: Float32Array; green: Float32Array; culture?: Float32Array; shrine?: Float32Array };
type AnalysisCache = {
 size: number;
 roads: Uint8Array;
 dist: ReturnType<typeof roadDistance>;
 access: ReturnType<typeof roadAccess>;
 accessTerrain: Uint8Array;
 routes: ReturnType<typeof gateRoutes>;
 entry: Int32Array<ArrayBuffer>;
 comp: ReturnType<typeof roadComponents>;
 truckComp: ReturnType<typeof roadComponents>;
 truckAccess: ReturnType<typeof roadAccess>;
 response: ResponseCache;
 terrain: Uint8Array;
 shore: Float32Array<ArrayBuffer> | null;
 services: Partial<Record<CoverageKind, CachedService>>;
 stampSig: number[];
 stamps: CachedStamps | null;
 roadStamps?: ReturnType<typeof roadStamps>;
 transitKey: string;
 transitPlan: TransitPlan | null;
 coverZones: Uint8Array;
 coverCells: Int32Array;
 transitCover: ReturnType<typeof transitCover> | null;
 freightSig: number[];
 freightNetwork: ReturnType<typeof connectedFreight> | null;
 commute?: DailyCommute;
 chainSignature?: ChainSignature;
 chainInputs?: { freight: AnalysisCache['freightNetwork']; canImport: boolean; stock: ExtraRaw; fleet: Fleet; first: Chains<ChainBalance>; retail: ReturnType<typeof retailRoutes> };
 chainLayers?: ReturnType<typeof chainLayers>;
 chainBooks?: { policies: string; balance: Chains<ChainBalance>; traffic: Traffic; plan: TransitPlan; shoppers: ReadonlyMap<number, number>; econ: Economy; touristTax: number; airPremium: number };
};
type DailyCommute = { state: AnalysisState; day: number; sites: Map<number, number>; geometry: Int32Array; plan: TransitPlan; publicKey: string; fare: Funding['fare']; visitors: Trip[]; canImport: boolean; base?: Float32Array; traffic: Traffic; reprice: TrafficReprice; settledCells?: Int32Array };
const COMMUTE_REFRESH_DAYS = 3;
const CHAIN_CACHE_BUILDINGS = 4_000;
type CommuteMode = 'exact' | 'dense';
function copyTrafficBuffers(t: Traffic): Traffic {
 return copyStreetTrips(t, { ...t, flow: t.flow.slice(), cost: t.cost.slice(), transit: { ...t.transit, segments: t.transit.segments.map(v => v.slice()) } });
}
const trafficResidents = (b: Building) => uses(b).r*reservedOccupancy(b);
function staffing(city: City, filled: Pick<ReadonlyMap<number, number>, 'get'>) {
 let shares: Map<number, number> | undefined;
 for (const b of city.buildings.values()) {
  if (!offersJobs(ZONE_OF[b.kind])) continue;
  const capacity = uses(b).c+uses(b).i;
  if (!capacity) continue;
  const workers = Math.min(filled.get(b.id) ?? 0, jobsOf(b));
  const share = workers/capacity;
  if (share === 0 || share !== occOf(b)) (shares ??= new Map()).set(b.id, share);
 }
 return shares;
}
// Yesterday's commutes still hold every home's workplaces, unless residents who moved within the city took theirs along.
// Commutes loaded from a save carry none: they take the city's, which were saved with them.
function sameWorkplaces(now: ReadonlyMap<number, readonly Workplace[]>, homes: ReadonlyMap<number, HomeJobs>) {
 let k = 0;
 for (const [id, h] of homes) {
  if (!h.places) continue;
  k++;
  const l = now.get(id);
  if (l !== h.places && (!l || l.length !== h.places.length || l.some((p, i) => p.id !== h.places![i].id || p.n !== h.places![i].n))) return false;
 }
 if (!k) for (const [id, h] of homes) { const l = now.get(id); if (l) h.places = l.map(p => ({ ...p })); }
 return !k || k === now.size;
}
function dailyTraffic(city: City, cache: AnalysisCache, state: AnalysisState, day: number, access: Int32Array, comp: ReturnType<typeof roadComponents>, plan: TransitPlan, base: Float32Array, visitors: Trip[], fare: Funding['fare'], canImport: boolean, fixed: FixedJobs, works: ReadonlyMap<number, PublicWork>, nursery: Map<number, number>, signature: string, settleVisitors?: (filled: ReadonlyMap<number, number>) => Trip[]): Traffic {
 const prev = cache.commute;
 if (prev && prev.state === state && prev.publicKey === signature && sameWorkplaces(fixed.prior, prev.traffic.employment.homes) && day > prev.day && day-prev.day < COMMUTE_REFRESH_DAYS && day%COMMUTE_REFRESH_DAYS !== 0
    && prev.settledCells && sameI32(city.cells, prev.settledCells)
    && fare === prev.fare && canImport === prev.canImport && sameTrips(visitors, prev.visitors)) {
  // Reuse through normal occupancy churn, but do not defer a large build or demolition.
  const limit = Math.max(1, Math.floor(prev.sites.size*.01));
  const workplaces = prev.traffic.employment.filled;
  let changes = 0, matched = 0, open = 0;
  for (const [id, b] of city.buildings) {
   const z = ZONE_OF[b.kind]; if (!z) continue;
   const offers = offersJobs(z);
   if (offers && reservedJobs(b) > 0) {
    if (!workplaces.has(id)) { changes = limit+1; break; }
    open++;
   }
   const old = prev.sites.get(id);
   if (!old) changes++;
   else {
    matched++;
    const g = prev.geometry;
    if (g[old] !== z || g[old+1] !== b.x || g[old+2] !== b.y || g[old+3] !== b.w || g[old+4] !== b.d || g[old+5] !== b.floors) changes += 2;
   }
   if (changes > limit) break;
  }
  for (const w of works.values()) if (w.jobs) open++;
  if (open === workplaces.size && changes+prev.sites.size-matched <= limit
      && (!settleVisitors || sameTrips(settleVisitors(workplaces), prev.visitors))) {
   if (prev.base && sameNums(base, prev.base)) return copyTrafficBuffers(prev.traffic);
   const traffic = prev.reprice(base, prev.traffic);
   return copyStreetTrips(prev.traffic, { ...traffic, transit: { ...traffic.transit, segments: traffic.transit.segments.map(v => v.slice()) } });
  }
 }
 const reuse: { reprice?: TrafficReprice } = {};
 let assignedVisitors = visitors;
 const traffic = computeTraffic(city, access, trafficResidents, undefined, reservedJobs, comp, plan, base, visitors, fare, reuse, true, fixed, works, nursery,
  settleVisitors && (filled => assignedVisitors = settleVisitors(filled)));
 if (!reuse.reprice?.fitsSave) {
  cache.commute = undefined;
  return traffic;
 }
 const sites = prev?.sites ?? new Map<number, number>();
 sites.clear();
 const needed = city.buildings.size*6;
 const geometry = prev && prev.geometry.length >= needed ? prev.geometry : new Int32Array(Math.ceil(needed*1.25));
 let i = 0;
 for (const [id, b] of city.buildings) {
  const z = ZONE_OF[b.kind]; if (!z) continue;
  sites.set(id, i);
  geometry[i++] = z; geometry[i++] = b.x; geometry[i++] = b.y;
  geometry[i++] = b.w; geometry[i++] = b.d; geometry[i++] = b.floors;
 }
 // Worker snapshots transfer these arrays. Keep a private copy attached across days.
 const savedBase = prev?.base ?? new Float32Array(base.length);
 savedBase.set(base);
 cache.commute = { state, day, sites, geometry, plan, fare, visitors: assignedVisitors, canImport, publicKey: signature, base: savedBase, traffic: copyTrafficBuffers(traffic), reprice: reuse.reprice, settledCells: prev?.settledCells };
 return traffic;
}
const ANALYSIS_CACHE = new WeakMap<City, AnalysisCache>();
type RoadTrafficDay = { state: AnalysisState; day: number; plan: TransitPlan; traffic: Pick<Traffic, 'flow' | 'transit'>; base: Float32Array; flowBuffer?: Float32Array };
const ROAD_TRAFFIC_DAY = new WeakMap<City, RoadTrafficDay>();

export function serializeSimulationCity(city: City, state: SimState) {
 const data = city.serialize(), cache = ANALYSIS_CACHE.get(city), prev = cache?.commute;
 if (!cache || !prev || prev.state !== state || !prev.settledCells
     || state.day <= prev.day || state.day-prev.day >= COMMUTE_REFRESH_DAYS || state.day%COMMUTE_REFRESH_DAYS === 0
     || !sameU8(city.roads, cache.roads) || !sameU8(city.terrain, cache.accessTerrain)
     || !sameI32(city.cells, prev.settledCells) || transitSignature(city, state) !== cache.transitKey) return data;
 const sites: CommuteSite[] = [];
 for (const [id, i] of prev.sites) {
  const g = prev.geometry;
  sites.push([id, g[i], g[i+1], g[i+2], g[i+3], g[i+4], g[i+5]]);
 }
 const pricing = prev.reprice.snapshot();
 const latest = ROAD_TRAFFIC_DAY.get(city);
 const roadTraffic = latest?.state === state && latest.day === state.day-1
  ? { base: latest.base, flow: latest.traffic.flow } : undefined;
 data.commute = packCommute({ day: prev.day, sites, transitKey: prev.publicKey, fare: prev.fare, visitors: prev.visitors,
  canImport: prev.canImport, base: new Float32Array(city.roads.length), traffic: { ...prev.traffic, flow: pricing.flow }, pricing, roadTraffic }, city.size);
 return data;
}

function restoreDailyCommute(city: City, state: AnalysisState, cache: AnalysisCache, scheduled: TransitPlan, plan: TransitPlan, publicKey: string) {
 const bytes = city.takeCommute(), day = state.day;
 if (!bytes || day === undefined || day%COMMUTE_REFRESH_DAYS === 0) return;
 let saved: ReturnType<typeof unpackCommute>;
 try { saved = unpackCommute(bytes, city.size); } catch (error) {
  if (error instanceof RangeError || error instanceof TypeError) return;
  throw error;
 }
 if (day <= saved.day || day-saved.day >= COMMUTE_REFRESH_DAYS || !saved.transitKey.startsWith(cache.transitKey+'|')) return;
 if (saved.traffic.transit.segments.length !== plan.lines.length || saved.traffic.transit.segments.some((seg, i) => seg.length !== Math.max(0, plan.lines[i].path.length-1))) return;
 const roster = scheduled.lines.length ? saved.transitKey.slice(saved.transitKey.lastIndexOf('|')+1).split(',').map(Number) : [];
 if (roster.length !== scheduled.lines.length || scheduled.lines.some((l, i) => l.ok && (!Number.isInteger(roster[i]) || roster[i] < 1 || roster[i] > l.buses))) return;
 const priorPlan = dispatchTransit(scheduled, (_id, _roster, i) => roster[i]);
 const { base, flow } = saved.roadTraffic ?? { base: saved.base, flow: saved.traffic.flow };
 ROAD_TRAFFIC_DAY.set(city, { state, day: day-1, plan: priorPlan, base, traffic: { flow, transit: saved.traffic.transit } });
 if (saved.transitKey !== publicKey) return;
 const reprice = saved.pricing && restoreCommutePricing(city, plan, saved.traffic, saved.pricing);
 if (!reprice) return;
 for (const [id, h] of saved.traffic.employment.homes) { const places = city.workplaces.get(id); if (places) h.places = places; }
 const sites = new Map<number, number>(), geometry = new Int32Array(saved.sites.length*6);
 for (const [id, ...g] of saved.sites) { geometry.set(g, sites.size*6); sites.set(id, sites.size*6); }
 cache.commute = { state, day: saved.day, sites, geometry, plan, fare: saved.fare, visitors: saved.visitors, publicKey,
  canImport: saved.canImport, base: saved.base, traffic: saved.traffic, reprice, settledCells: city.cells.slice() };
}
const KIND_CODE = new Map<string, number>();
const kindCode = (k: string) => { let c = KIND_CODE.get(k); if (c === undefined) { c = KIND_CODE.size + 1; KIND_CODE.set(k, c); } return c; };
const CAPPED_SERVICES: CoverageKind[] = ['school', 'highschool'];
const SVC_KIND_SET = new Set<ServiceKind>(SERVICE_KINDS.filter(k => k !== 'utility' && !isIncidentKind(k)));
const CACHED_KINDS: CoverageKind[] = [...SVC_KIND_SET, 'highschool'];
const SVC_PARENT = new Map<Kind, ServiceKind>();
for (const k of SVC_KIND_SET) { SVC_PARENT.set(k, k); if (largeOf(k)) SVC_PARENT.set(largeOf(k), k); }
export function clearAnalysisCache(city?: City) { if (city) ANALYSIS_CACHE.delete(city); }
function sameU8(a: Uint8Array, b: Uint8Array): boolean {
 if (a.length !== b.length) return false;
 if ((a.length & 3) === 0 && (a.byteOffset & 3) === 0 && (b.byteOffset & 3) === 0) {
  const ua = new Uint32Array(a.buffer, a.byteOffset, a.length >>> 2), ub = new Uint32Array(b.buffer, b.byteOffset, b.length >>> 2);
  for (let i = 0; i < ua.length; i++) if (ua[i] !== ub[i]) return false;
  return true;
 }
 for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
 return true;
}
function sameI32(a: Int32Array, b: Int32Array): boolean {
 if (a.length !== b.length) return false;
 for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
 return true;
}
function sameNums(a: readonly number[] | Float32Array, b: readonly number[] | Float32Array): boolean {
 if (a.length !== b.length) return false;
 for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
 return true;
}
type ChainSignature = { role: Float64Array; homes: Float64Array; roleLength: number; homeLength: number };
function chainInputChanges(cache: AnalysisCache, city: City, raw: GarbagePlan['raw']) {
 const size = city.buildings.size, prev = cache.chainSignature;
 const sig = prev && prev.role.length >= size*14 ? prev : {
  role: new Float64Array(Math.ceil(size*1.25)*14), homes: new Float64Array(Math.ceil(size*1.25)*2), roleLength: -1, homeLength: -1,
 };
 const { role, homes } = sig;
 let r = 0, h = 0, rolesMatch = sig === prev, homesMatch = sig === prev;
 for (const [id, b] of city.buildings) {
  const z = ZONE_OF[b.kind], extra = raw.size ? raw.get(id) : undefined;
  if (!z && !extra && b.kind !== 'university' && !isPassenger(b.kind)) continue;
  const kind = kindCode(b.kind), occ = occOf(b), age = b.age;
  const c = age?.[0] ?? -1, a = age?.[1] ?? -1, s = age?.[2] ?? -1;
  const wealth = b.wealth === 'poor' ? -1 : b.wealth === 'rich' ? 1 : 0, daily = extra?.daily ?? 0, appl = extra?.appl ?? 0;
  if (rolesMatch) rolesMatch = role[r] === id && role[r+1] === kind && role[r+2] === b.x && role[r+3] === b.y && role[r+4] === b.w && role[r+5] === b.d
   && role[r+6] === b.floors && role[r+7] === occ && role[r+8] === c && role[r+9] === a && role[r+10] === s && role[r+11] === wealth && role[r+12] === daily && role[r+13] === appl;
  if (rolesMatch) r += 14;
  else {
   role[r++] = id; role[r++] = kind; role[r++] = b.x; role[r++] = b.y; role[r++] = b.w; role[r++] = b.d;
   role[r++] = b.floors; role[r++] = occ; role[r++] = c; role[r++] = a; role[r++] = s; role[r++] = wealth; role[r++] = daily; role[r++] = appl;
  }
  if (housesPeople(z)) {
   const health = b.health ?? 0, savings = city.savings.get(id) ?? 0;
   if (homesMatch) homesMatch = homes[h] === health && homes[h+1] === savings;
   if (homesMatch) h += 2;
   else { homes[h++] = health; homes[h++] = savings; }
  }
 }
 rolesMatch &&= sig.roleLength === r;
 homesMatch &&= sig.homeLength === h;
 sig.roleLength = r; sig.homeLength = h;
 cache.chainSignature = sig;
 return { rolesMatch, homesMatch };
}
function samePayroll(a: Traffic, b: Traffic) {
 if (a === b || a.employment === b.employment) return true;
 if (!sameNums(a.transit.lines, b.transit.lines) || a.employment.homes.size !== b.employment.homes.size || a.employment.filled.size !== b.employment.filled.size) return false;
 for (const [id, h] of a.employment.homes) {
  const old = b.employment.homes.get(id);
  if (!old || h.minutes !== old.minutes || h.transitFare !== old.transitFare || !sameNums(h.by, old.by)) return false;
 }
 for (const [id, filled] of a.employment.filled) if (filled !== b.employment.filled.get(id)) return false;
 return true;
}
function chainLayers(city: City, bal: Chains<ChainBalance>, nets: FreightInfo['nets']) {
 const N = city.size*city.size, supply = new Float32Array(N).fill(-1), supplyDaily = new Float32Array(N).fill(-1), supplyAppl = new Float32Array(N).fill(-1);
 const layerOf = { food: supply, daily: supplyDaily, appl: supplyAppl };
 for (const { id: chain } of CHAINS) for (const [id, v] of bal[chain].share) {
  const b = city.buildings.get(id)!, layer = layerOf[chain];
  for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) layer[y*city.size+x] = v;
 }
 const final = CHAINS.map(k => bal[k.id]);
 return { bal, supply, supplyDaily, supplyAppl, stats: freightFlowStats(final, nets), cargo: netCargo(final), trade: tradeNets(bal) };
}
function shoppingVisits(bal: Chains<ChainBalance>) {
 const visits = new Map<number, number>();
 for (const k of CHAINS) for (const [i, units] of bal[k.id].purchases) visits.set(i, (visits.get(i) ?? 0)+units);
 return visits;
}
function retailTrips(city: City, bal: Chains<ChainBalance>, retail: ReturnType<typeof retailRoutes>, visits: ReadonlyMap<number, number>) {
 return shoppingTrips(city, retail, visits, id => (bal.food.role.get(id)?.need ?? 0)+(bal.daily.role.get(id)?.need ?? 0)+(bal.appl.role.get(id)?.need ?? 0));
}
function shoppingInfo(bal: Chains<ChainBalance>, retail: ReturnType<typeof retailRoutes>, visits: ReadonlyMap<number, number>, trips: ShoppingInfo['trips'], econ: Economy, crossWalks: boolean): ShoppingInfo {
 const missing = new Map<number, number>(), customers = new Map<number, number[]>();
 const crowded = new Map<number, number>(), shortHomes = new Map<number, number>();
 for (const f of retail.uncovered) if (bal.food.role.get(f.id)?.need) {
  missing.set(f.id, f.low ? SHOPPING.lowDensityReach : SHOPPING.reach);
 }
 for (const i of visits.keys()) {
  const shop = retail.fronts[retail.sellers[i]].id, home = retail.fronts[retail.buyers[i]].id;
  const list = customers.get(shop);
  if (list) list.push(home); else customers.set(shop, [home]);
 }
 CHAINS.forEach((k, ci) => {
  const B = bal[k.id], waiting = new Map<number, number>(), soldOut = new Set<number>();
  for (const [id, h] of econ.homes) {
   const short = h.want[ci]-h.find[ci];
   if (short > 1e-6 && !missing.has(id)) waiting.set(id, short);
  }
  if (!waiting.size) return;
  for (const [id, sold] of B.sales) {
   const g = B.groups[B.group.get(id)!];
   if (sold >= B.role.get(id)!.retail-1e-6 && (g.ordered! >= g.retail-1e-6 ||
    g.ordered! >= g.need-1e-6 && g.ordered! > g.sold+1e-6)) soldOut.add(id);
  }
  if (!soldOut.size) return;
  const shopShort = new Map<number, number>();
  const links = buyerRuns(retail), { fronts, runs, sellers, walks } = retail;
  const matches: number[] = [];
  for (const id of waiting.keys()) {
   const f = fronts[retail.index.get(id)!];
   if (!f) continue;
   const group = B.group.get(id);
   let matched = false;
   for (let r = links[f.index]-1; r >= 0 && !matched; r = links[fronts.length+r]-1) {
    for (let i = runs[r]; i < runs[r+1]; i++) {
     const shop = fronts[sellers[i]].id;
     if (!soldOut.has(shop) || (B.group.get(shop) !== group && !(crossWalks && walks[i]))) continue;
     matches.push(i);
     matched = true;
     break;
    }
   }
  }
  matches.sort((a, b) => a-b);
  for (const i of matches) {
   const f = fronts[retail.buyers[i]], shop = fronts[sellers[i]].id;
   shortHomes.set(f.id, f.low ? SHOPPING.lowDensityReach : SHOPPING.reach);
   shopShort.set(shop, (shopShort.get(shop) ?? 0)+waiting.get(f.id)!);
  }
  for (const [id, short] of shopShort) crowded.set(id, Math.max(crowded.get(id) ?? 0, (B.sales.get(id)!+short)/k.retailPerJob));
 });
 return { trips, missing, customers, crowded, shortHomes };
}
function isStampBuilding(b: Building): boolean {
 if (b.wild) return b.kind === 'tree';
 const z = ZONE_OF[b.kind];
 return b.kind==='landfill' || b.kind==='incinerator' || b.kind==='airport' || b.kind==='station' || z===3||z===7||z===8||z===9||z===2||z===6||z===4 || b.kind==='tree' || isLandmark(b.kind) || b.kind==='decor' || b.kind==='utility' || b.kind==='powerplant' || b.kind==='citypark' || isCulture(b.kind);
}
function transitSignature(city: City, s: Pick<SimState,'budget'> & Partial<Pick<SimState,'lines'|'lanes'|'tracks'|'tunnels'>>): string {
 const lines = (s.lines ?? []).map(l => `${l.id}:${l.mode ?? ''}:${l.name}:${l.color}:${l.vehicles ?? ''}:${l.stops.map(id => { const b = city.buildings.get(id); return b ? `${id}@${b.kind},${b.x},${b.y}` : `${id}@`; }).join(',')}`).join(';');
 const lanes = (s.lanes ?? []).join(','), tracks = (s.tracks ?? []).join(',');
 return `${s.budget}|${lines}|${lanes}|${tracks}|${(s.tunnels ?? []).join(',')}`;
}
function staticCatchment(city: City, kind: CoverageKind, raw: Float32Array, dist: Uint8Array) {
 const per = SERVICE_LOAD[kind]; if (!per) return null;
 const big = coverageLarge(kind), bigPer = big ? LARGE[big].capacity : per, n = city.size, N = n*n;
 const label = new Int32Array(N).fill(-1), ats: number[] = [], caps: CachedService['caps'] = [], q: number[] = [];
 for (let s = 0; s < N; s++) {
  if (!(raw[s] > 0) || label[s] >= 0) continue;
  const g = ats.length; ats.push(s);
  q.length = 0; q.push(s); label[s] = g;
  for (let h = 0; h < q.length; h++) for (const j of neighbours(q[h], n)) if (j >= 0 && raw[j] > 0 && label[j] < 0) { label[j] = g; q.push(j); }
 }
 for (const b of city.buildings.values()) {
  if (b.kind===kind || b.kind===big) { const g = b.x>=0&&b.y>=0&&b.x<n&&b.y<n ? label[b.y*n+b.x] : -1; if (g >= 0 && frontsStreet(n, dist, b)) caps.push([b.id, g, b.kind===big ? bigPer : per]); }
 }
 return { label, ats, caps };
}
type AnalysisState = Pick<SimState,'budget'|'taxes'> & Partial<Pick<SimState,'budgets'|'moodBoost'|'money'|'lines'|'lanes'|'tracks'|'tunnels'|'day'|'pop'|'happiness'|'food'|'funding'|'austerity'|'sorting'|'rawFreight'|'rng'|'recentIncidents'>>;
const DAILY_RESPONSE = new WeakMap<City, { state: AnalysisState; cache: ResponseCache }>();

function dailyResponse(city: City, state: AnalysisState): ResponseCache {
 const saved = DAILY_RESPONSE.get(city);
 if (saved?.state === state) return saved.cache;
 const cache = {};
 DAILY_RESPONSE.set(city, { state, cache });
 return cache;
}
export function analyze(city: City, s: AnalysisState = newState(), useCache = true): Analysis {
 return analyzeImpl(city, s, useCache).analysis;
}
export function analyzeTimed(city: City, s: AnalysisState = newState(), useCache = true): { analysis: Analysis; timing: AnalyzeBreakdown } {
 const timing: AnalyzeBreakdown = { roads: 0, services: 0, utility: 0, stamps: 0, transit: 0, shore: 0, chains1: 0, traffic: 0, chains2: 0, total: 0 };
 const { analysis } = analyzeImpl(city, s, useCache, timing);
 return { analysis, timing };
}
function analyzeImpl(city: City, s: AnalysisState, useCache: boolean, timing?: AnalyzeBreakdown, dailyStep = false, commuteMode?: CommuteMode, dispatch?: IncidentDispatch) {
 const tStart = timing ? performance.now() : 0;
 const n = city.size, N = n*n;
 let cache = useCache ? ANALYSIS_CACHE.get(city) : undefined;
 const roadsChanged = !cache || cache.size !== n || !sameU8(city.roads, cache.roads) || !sameU8(city.terrain, cache.accessTerrain);
 let dist: ReturnType<typeof roadDistance>, access: ReturnType<typeof roadAccess>, routes: ReturnType<typeof gateRoutes>, entry: Int32Array<ArrayBuffer>, comp: ReturnType<typeof roadComponents>;
 let truckComp: ReturnType<typeof roadComponents>, truckAccess: ReturnType<typeof roadAccess>;
 const tRoads0 = timing ? performance.now() : 0;
 if (useCache && !roadsChanged && cache) {
  dist = cache.dist.slice(); access = cache.access; routes = cache.routes; entry = cache.entry.slice(); comp = cache.comp;
  truckComp = cache.truckComp; truckAccess = cache.truckAccess;
 } else {
  dist = roadDistance(city); access = roadAccess(city, ROAD_REACH); routes = gateRoutes(city); entry = new Int32Array(N);
  for (let i = 0; i < N; i++) entry[i] = access[i] >= 0 ? routes.dist[access[i]] : -1;
  comp = roadComponents(city);
  const promenades = city.roads.includes(4);
  truckComp = promenades ? roadComponents(city, motorRoad) : comp;
  truckAccess = promenades ? roadAccess(city, ROAD_REACH, motorRoad) : access;
  if (useCache) {
   const next: AnalysisCache = {
    size: n, roads: city.roads.slice(), dist: dist.slice(), access, accessTerrain: city.terrain.slice(), routes, entry: entry.slice(), comp, truckComp, truckAccess,
    terrain: new Uint8Array(0), shore: null, services: {}, response: {},
    stampSig: [], stamps: null, transitKey: '', transitPlan: null,
    coverZones: new Uint8Array(0), coverCells: new Int32Array(0), transitCover: null,
    freightSig: [], freightNetwork: null,
   };
   cache = next;
   ANALYSIS_CACHE.set(city, next);
  }
 }
 if (timing) timing.roads = performance.now() - tRoads0;

 const tTransit0 = timing ? performance.now() : 0;
 const tKey = useCache ? transitSignature(city, s) : '';
 const planHit = useCache && !!cache && !roadsChanged && !!cache.transitPlan && cache.transitKey === tKey && (!(s.lines ?? []).some(l => l.mode === 'ferry') || sameU8(city.terrain, cache.terrain));
 let scheduled: TransitPlan;
 if (planHit && cache) scheduled = cache.transitPlan!;
 else {
  scheduled = planTransit(city, s.lines, s.budget, s.lanes, s.tracks, s.tunnels);
  if (cache) { cache.transitKey = tKey; cache.transitPlan = scheduled; cache.transitCover = null; }
 }
 const freightSig: number[] = [];
 if (cache) for (const b of city.buildings.values()) if (isFreight(b.kind)) freightSig.push(b.id, kindCode(b.kind), b.x, b.y, b.w, b.d);
 const baseFreight = cache && !roadsChanged && cache.freightNetwork && sameNums(cache.freightSig, freightSig)
  ? cache.freightNetwork : connectedFreight(city, truckComp);
 if (cache && baseFreight !== cache.freightNetwork) {
  cache.freightNetwork = baseFreight;
  cache.freightSig = freightSig;
 }
 const works = publicWorkplaces(city, s, access, scheduled, baseFreight.frontages), past = new Map<number, number>();
 // Fleet and childcare must be available before commuters choose a route and before the day's workforce is known.
 if (works.size && city.workplaces.size) for (const places of city.workplaces.values()) for (const p of places) {
  const w = works.get(p.id);
  if (w && w.z === p.z && w.road >= 0) past.set(p.id, (past.get(p.id) ?? 0)+p.n);
 }
 const priorStaff: StaffFactor = id => {
  const work = works.get(id);
  return work ? staffFactor(past.get(id) ?? 0, work.jobs) : 1;
 };
 const nursery = nurseryCoverage(city, priorStaff);
 const plan = dispatchTransit(scheduled, (id, roster) => Math.ceil(roster*staffFactor(past.get(lineWorkId(id)) ?? 0, roster)));
 const publicKey = cache ? tKey + '|' + [...works.values()].map(w => `${w.id}:${w.jobs}:${w.z}:${w.road}${city.buildings.get(w.id)?.kind === 'nursery' && w.road >= 0 ? ':'+priorStaff(w.id) : ''}`).join(';') + '|' + plan.lines.map(l => l.buses).join(',') : '';
 if (cache && !cache.commute) restoreDailyCommute(city, s, cache, scheduled, plan, publicKey);
 if (timing) timing.transit = performance.now() - tTransit0;

 const baseSites = arrivalSites(city, access);
 const stationRoads = baseSites.filter(s => s.station).map(s => s.road);
 if (stationRoads.length) {
  const migration = gateRoutes(city, stationRoads);
  for (let i = 0; i < N; i++) entry[i] = access[i] >= 0 ? migration.dist[access[i]] : -1;
 }

 const tFreight0 = timing ? performance.now() : 0;
 const { frontages, ports } = baseFreight;
 const priorRaw = s.rawFreight ?? noRawFreight(), received = receiveRaw(city, priorRaw, truckAccess, truckComp);
 const canImport = (s.money ?? START_MONEY) > 0, taxes = s.taxes, funding = fundingOf(s);
 const localRoads = truckComp === comp ? undefined : { comp, access };
 const gateOk = (r: number) => { const net = baseFreight.nets.get(truckComp[r]); return !!(net?.lanes || net?.docks); };
 const wasteBudget = serviceBudget(s, 'garbage'), sorting = s.sorting ?? false;
 const wasteRadius = Math.round(GARBAGE.radius*Math.sqrt(wasteBudget));
 const wasteCoverage = serviceCoverage(city, 'garbage', wasteRadius);
 const wasteReach = (b: Building, radius: number) => reach(city, radius, [b]);
 const estimatedGarbage = planGarbage(city, wasteBudget, sorting, access, truckAccess, truckComp, wasteCoverage, ROAD_REACH, wasteReach, false, priorStaff);
 const chainCache = city.buildings.size >= CHAIN_CACHE_BUILDINGS ? cache : undefined;
 const changes = chainCache && chainInputChanges(chainCache, city, estimatedGarbage.raw), prevChains = chainCache?.chainInputs;
 const retail = retailRoutes(city, access, truckAccess);
 const baseChains = changes?.rolesMatch && prevChains?.retail === retail && prevChains.freight === baseFreight && prevChains.canImport === canImport && sameStock(prevChains.stock, received.stock) && sameFleet(prevChains.fleet, received.fleet)
  ? prevChains.first : balanceChains(city, truckComp, truckAccess, gateOk, canImport, undefined, baseFreight.nets, estimatedGarbage.raw, localRoads, received.stock, undefined, retail, undefined, undefined, undefined, received.fleet);
 if (chainCache && baseChains !== prevChains?.first) chainCache.chainInputs = { freight: baseFreight, canImport, stock: received.stock, fleet: received.fleet, first: baseChains, retail };
 const estimatedTrucks = freightFlow(city, CHAINS.map(k => baseChains[k.id]), truckAccess, truckComp, baseFreight.nets, frontages, ports, { flow: received.flow.slice(), trucks: received.truckCount });
 const estimatedVisits = shoppingVisits(baseChains);
 const expectedTrips = retailTrips(city, baseChains, retail, estimatedVisits);
 for (let i = 0; i < N; i++) estimatedTrucks.flow[i] += estimatedGarbage.flow[i];
 const staffedSites = (staff: StaffFactor) => baseSites.map(site => site.id === undefined ? site : { ...site, cap: site.cap*staff(site.id) });
 const estimatedVisitors = touristTrips(city, s, access, comp, undefined, staffedSites(priorStaff));
 const arrivals: StationArrivals = new Map();
 let passengerSites: ReturnType<typeof arrivalSites>, visitors: ReturnType<typeof touristTrips>;
 let settledStaff: Map<number, Staffing> | undefined;
 const settleVisitors = baseSites.some(site => site.id !== undefined) ? (filled: ReadonlyMap<number, number>) => {
  const staffing = settledStaff = fillPublicPosts(city, works, filled);
  passengerSites = staffedSites(id => staffing.get(id)?.factor ?? 1);
  visitors = touristTrips(city, s, access, comp, arrivals, passengerSites);
  return visitors.trips;
 } : undefined;
 if (timing) timing.chains1 = performance.now() - tFreight0;

 const tTraffic0 = timing ? performance.now() : 0;
 const dense = commuteMode ? commuteMode === 'dense' : hasDenseCommuteSites(city, access, trafficResidents, works, nursery);
 const commuteCache = dense ? cache : undefined;
 if (cache && !commuteCache) cache.commute = undefined;
 const fixed: FixedJobs = { prior: city.workplaces, day: dailyStep ? s.day : undefined, wage: WAGE };
 const previousDailyCommute = cache?.commute;
 const shoppingBase = expectedTrips.some(t => !t.walk) ? new Float32Array(N) : undefined;
 if (shoppingBase) addShoppingFlow(city, expectedTrips, shoppingBase);
 const commuteBase = shoppingBase ? estimatedTrucks.flow.slice() : estimatedTrucks.flow;
 if (shoppingBase) for (let i = 0; i < N; i++) commuteBase[i] += shoppingBase[i];
 const traffic = dailyStep && commuteCache && s.day !== undefined
  ? dailyTraffic(city, commuteCache, s, s.day, access, comp, plan, commuteBase, estimatedVisitors.trips, funding.fare, canImport, fixed, works, nursery, publicKey, settleVisitors)
  : computeTraffic(city, access, trafficResidents, undefined, reservedJobs, comp, plan, commuteBase, estimatedVisitors.trips, funding.fare, undefined, dense, fixed, works, nursery, settleVisitors);
 const publicStaff = settledStaff ?? fillPublicPosts(city, works, traffic.employment.filled);
 passengerSites ??= baseSites;
 visitors ??= estimatedVisitors;
 const staff: StaffFactor = id => publicStaff.get(id)?.factor ?? 1;
 if (timing) timing.traffic = performance.now() - tTraffic0;

 // Single pass over buildings when caching to match structural signatures without re-scanning per subsystem.
 const tSvc0 = timing ? performance.now() : 0;
 const load: Partial<Record<CoverageKind, ServiceLoad>> = {};
 let coverage: Record<ServiceKind, Float32Array>, secondary: { cov: Float32Array; load?: ServiceLoad };
 let stampsHit = false;
 let stampNums: number[] | null = null;
 if (useCache && cache) {
  const prevStamp = cache.stampSig;
  const svcSigs: Partial<Record<CoverageKind, number[]>> = {};
  for (const k of CACHED_KINDS) svcSigs[k] = [];
  let sMatch = !!cache.stamps, sk = 0;
  if (!sMatch) stampNums = [];
  for (const b of city.buildings.values()) {
   const sv = SVC_PARENT.get(b.kind);
   if (sv) svcSigs[sv]!.push(b.id, kindCode(b.kind), b.x, b.y, b.w, b.d);
   if (b.kind === 'highschool') svcSigs.highschool!.push(b.id, b.x, b.y, b.w, b.d);
   if (isStampBuilding(b)) {
    const kc = kindCode(b.kind) * (b.wild ? -1 : 1);
    if (sMatch && sk + 8 <= prevStamp.length && prevStamp[sk]===b.id && prevStamp[sk+1]===kc && prevStamp[sk+2]===b.x && prevStamp[sk+3]===b.y && prevStamp[sk+4]===b.w && prevStamp[sk+5]===b.d && prevStamp[sk+6]===b.floors && prevStamp[sk+7]===b.variant) {
     sk += 8;
    } else {
     if (sMatch) { stampNums = prevStamp.slice(0, sk); sMatch = false; }
     stampNums!.push(b.id, kc, b.x, b.y, b.w, b.d, b.floors, b.variant);
    }
   }
  }
  if (sMatch && sk === prevStamp.length) stampsHit = !roadsChanged;
  else if (sMatch) stampNums = prevStamp.slice(0, sk);

  const res: Partial<Record<CoverageKind, number[]>> = {};
  for (const k of CACHED_KINDS) {
   const bgt = serviceBudget(s, k === 'highschool' ? 'school' : k), sqrtB = Math.sqrt(bgt);
   const sig = svcSigs[k]!, cs = cache.services[k];
   if (roadsChanged || !cs || cs.budget !== bgt || !sameNums(cs.sig, sig)) {
    const radius = k === 'highschool' ? LARGE.highschool.radius : SERVICES[k].radius, big = coverageLarge(k);
    const raw = serviceCoverage(city, k, Math.round(radius*sqrtB), [], true, Math.round((big ? LARGE[big].radius : radius)*sqrtB));
    const st = SERVICE_LOAD[k] ? staticCatchment(city, k, raw, dist) : null;
    cache.services[k] = { budget: bgt, sig, raw, label: st?.label ?? null, ats: st?.ats ?? [], caps: st?.caps ?? [] };
   }
   if (SERVICE_LOAD[k]) res[k] = new Array(cache.services[k]!.ats.length).fill(0);
  }
  for (const b of city.buildings.values()) {
   if (!housesPeople(ZONE_OF[b.kind])) continue;
   const idx = b.y*n+b.x;
   for (const k of CAPPED_SERVICES) {
    const cs = cache.services[k]!;
    if (cs.raw[idx] > SERVICE_CATCHMENT) res[k]![cs.label![idx]] += serviceDemandOf(b, k);
   }
  }
  const covObj: Partial<Record<CoverageKind, Float32Array>> = {};
  for (const k of CACHED_KINDS) {
   const cs = cache.services[k]!;
   if (!SERVICE_LOAD[k]) { covObj[k] = cs.raw.slice(); continue; }
   const rs = res[k]!, groups: CatchmentLoad[] = [], shares = new Float64Array(cs.ats.length);
   let residents = 0, capacity = 0, share = 1;
   const capacities = new Float64Array(cs.ats.length);
   for (const [id, g, cap] of cs.caps) capacities[g] += cap*staff(id);
   for (let g = 0; g < cs.ats.length; g++) {
    const cap = capacities[g], sh = shareOf(rs[g], cap), rd = Math.round(rs[g]);
    shares[g] = sh; residents += rd; capacity += cap; share = Math.min(share, sh);
    if (rd || cap) groups.push({ at: cs.ats[g], residents: rd, capacity: cap, share: sh });
   }
   load[k] = { residents, capacity, share, groups };
   const cov = cs.raw.slice();
   if (share < 1) for (let i = 0; i < N; i++) { const g = cs.label![i]; if (g >= 0) cov[i] *= shares[g]; }
   covObj[k] = cov;
  }
  const { highschool, ...services } = covObj;
  coverage = services as Record<ServiceKind, Float32Array>;
  secondary = { cov: highschool!, load: load.highschool };
 } else {
  coverage = Object.fromEntries([...SVC_KIND_SET].map(k => { const e = effectiveCoverage(city, k, serviceBudget(s, k), dist, [], staff); if (e.load) load[k] = e.load; return [k, e.cov]; })) as Record<ServiceKind, Float32Array>;
  secondary = effectiveCoverage(city, 'highschool', serviceBudget(s, 'school'), dist, [], staff);
 }
 load.highschool = secondary.load;
 const response = responseTimes(city, truckAccess, traffic.cost, [], coverage, dailyStep ? dailyResponse(city, s) : cache?.response, dailyStep ? s.day : undefined);
 const educationCoverage = coverage.school.map((p, i) => Math.max(p, secondary.cov[i]));
 if (timing) timing.services = performance.now() - tSvc0;

 // Utilities: each lot shares the capacity of its connected road network.
 const tUtil0 = timing ? performance.now() : 0;
 const wasteChanged = [...works.keys()].some(id => {
  const b = city.buildings.get(id);
  return b && isWaste(b.kind) && staff(id) !== priorStaff(id);
 });
 const garbage = wasteChanged
  ? planGarbage(city, wasteBudget, sorting, access, truckAccess, truckComp, wasteCoverage, ROAD_REACH, wasteReach, false, staff)
  : estimatedGarbage;
 const utilityBudget = serviceBudget(s, 'utility');
 const utility = utilitySupply(city, utilityBudget, staff); utility.capacity += garbage.power;
 const networks = utilityNetworks(city, utilityBudget, garbage.processed, access, comp, staff);
 const shares = new Map([...networks].map(([c, u]) => [c, u.capacity <= 0 ? 0 : u.demand <= u.capacity ? 1 : u.capacity/u.demand]));
 const utilityComponent = access.map(road => comp[road] ?? -1);
 coverage.utility = Float32Array.from(utilityComponent, c => shares.get(c) ?? 0);
 for (const b of city.buildings.values()) {
  const c = comp[buildingAccess(city, b, access)] ?? -1, share = shares.get(c) ?? 0;
  for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) {
   utilityComponent[y*n+x] = c; coverage.utility[y*n+x] = share;
  }
 }
 if (timing) timing.utility = performance.now() - tUtil0;

 const tStamps0 = timing ? performance.now() : 0;
 let pollution: Float32Array, noise: Float32Array, lv: Float32Array, cheer: Float32Array, green: Float32Array;
 let culture: Float32Array | undefined, shrine: Float32Array | undefined;
 if (useCache && cache && stampsHit && cache.stamps) {
  pollution = cache.stamps.pollution.slice(); noise = cache.stamps.noise.slice(); lv = cache.stamps.lvBase.slice(); cheer = cache.stamps.cheer; green = cache.stamps.green;
  ({ culture, shrine } = cache.stamps);
 } else {
  const roads = cache ? cache.roadStamps ??= roadStamps(city) : roadStamps(city);
  pollution = new Float32Array(N); noise = cache ? roads.noise.slice() : roads.noise; lv = cache ? roads.lv.slice() : roads.lv;
  cheer = new Float32Array(N); green = new Float32Array(N);
  for (const b of city.buildings.values()) {
   if (b.kind === 'tree') {
    stamp(pollution, n, b, 2, -.08);
    if (!b.wild) { stamp(lv, n, b, 3, .07); stamp(green, n, b, 3, 0.25); }
    continue;
   }
   if (b.wild) continue;
   const z = ZONE_OF[b.kind];
   const emission = POLLUTION_EMISSIONS[b.kind];
   if (emission) stamp(pollution, n, b, emission.radius, emission.amount);
   if (z===3) { stamp(noise, n, b, 4, .3); stamp(lv, n, b, 5, -.08); }
   else if (z===7) stamp(noise, n, b, 2, .1); // tech park: clean, a little traffic hum
   else if (z===8) { stamp(noise, n, b, 1, .05); stamp(pollution, n, b, FARM_CLEAN.radius, -FARM_CLEAN.amount); } // farmland soaks up pollution
  else if (z===9) { stamp(lv, n, b, FOREST_VALUE.reach, FOREST_VALUE.value); stamp(pollution, n, b, 3, -.08); stamp(green, n, b, FOREST_VALUE.reach, 0.25); } // forestry (#103): woods lift the land around them
   else if (z===2) { stamp(noise, n, b, 2, .15); stamp(lv, n, b, 4, .025*b.floors); }
   else if (z===6) { stamp(noise, n, b, 2, .1); stamp(lv, n, b, 4, .03); }
   else if (z===4) stamp(lv, n, b, 2, .03); // garden lots
   else if (isLandmark(b.kind)) { const l = LANDMARKS[b.kind]; stamp(lv, n, b, l.reach, l.value); stamp(cheer, n, b, l.reach, l.cheer); }
   else if (b.kind==='decor') { const d = decorOf(b); if (d) { stamp(lv, n, b, d.reach, d.value); if (d.id === 'bed') stamp(green, n, b, d.reach, 0.18); } } // #78: no air cleaning
   else if (b.kind==='station') stamp(lv, n, b, 6, .08);
   else if (b.kind==='airport') stamp(noise, n, b, AIRPORT.noiseReach, AIRPORT.noise);
   else if (b.kind==='incinerator') stamp(noise, n, b, 5, .35);
   else if (b.kind==='utility') stamp(noise, n, b, 3, .2);
   else if (b.kind==='powerplant') stamp(noise, n, b, 4, .25);
   else if (isCulture(b.kind) && cultureOpen(city, b)) {
    const f = CULTURE[b.kind];
    stamp(b.kind === 'shrine' ? (shrine ??= new Float32Array(N)) : (culture ??= new Float32Array(N)), n, b, f.reach, f.cheer, true);
   }
   else if (b.kind==='citypark') { const l = LARGE.citypark; stamp(lv, n, b, l.reach!, l.value!); stamp(green, n, b, 6, 0.35); }
  }
  for (let i = 0; i < N; i++) green[i] = clamp(green[i], 0, 1);
  if (useCache && cache && stampNums) {
   cache.stampSig = stampNums;
   cache.stamps = { pollution: pollution.slice(), noise: noise.slice(), lvBase: lv.slice(), cheer, green, culture, shrine };
  }
 }
 const festival = shrine && festivalOn(s.day ?? 0);
 if (culture || festival) {
  const budget = serviceBudget(s, 'park');
  cheer = cheer.slice();
  for (let i = 0; i < N; i++) cheer[i] += ((culture?.[i] ?? 0)+(festival ? shrine![i]*(1+SHRINE_FESTIVAL_BOOST) : 0))*budget;
 }
 if (timing) timing.stamps = performance.now() - tStamps0;

 let cover: Float32Array;
 const trafficEnvironment = new Uint8Array(N);
 const previousRoadTraffic = ROAD_TRAFFIC_DAY.get(city);
 const yesterday = previousRoadTraffic && previousRoadTraffic.state === s && previousRoadTraffic.day === (s.day ?? 0)-1
  ? previousRoadTraffic : previousDailyCommute && previousDailyCommute.state === s && previousDailyCommute.day < (s.day ?? 0) ? previousDailyCommute : undefined;
 if (yesterday?.base) {
  stampRoadTraffic(city, yesterday.traffic.flow, yesterday.base, yesterday.plan, pollution, noise, trafficEnvironment);
  tramQuiet(city, yesterday.plan, yesterday.traffic.transit.lines, noise);
 }
 if (cache && planHit && cache.transitCover && sameU8(city.zones, cache.coverZones) && sameI32(city.cells, cache.coverCells)) {
  cover = cache.transitCover.slice();
 } else {
  cover = transitCover(city, plan, ROAD_REACH);
  if (cache) { cache.coverZones = city.zones.slice(); cache.coverCells = city.cells.slice(); cache.transitCover = cover.slice(); }
 }
 if (plan.lines.some(l => l.ok && l.kind === 'tram')) {
  const lifted = new Uint8Array(N);
  for (const l of plan.lines) if (l.ok && l.kind === 'tram') for (const i of l.path) for (const j of neighbours(i, n)) if (j>=0 && !city.roads[j] && !lifted[j]) { lifted[j] = 1; lv[j] += TRACK.value; }
 }
 const c = coverage;
 // Waterside lots are worth more (#58); a dry map gets all zeros, so older cities are unchanged.
 const tShore0 = timing ? performance.now() : 0;
 let shore: ReturnType<typeof nearWater>;
 if (useCache && cache && cache.shore && sameU8(city.terrain, cache.terrain)) {
  shore = cache.shore;
 } else {
  shore = nearWater(city, WATERSIDE.reach);
  if (useCache && cache) { cache.terrain = city.terrain.slice(); cache.shore = shore; }
 }
 if (timing) timing.shore = performance.now() - tShore0;
 for (let i = 0; i < N; i++) {
  pollution[i] = clamp(pollution[i], 0, 1);
  noise[i] = clamp(noise[i], 0, 1);
  const safety = (c.police[i]+c.fire[i])/2, care = (educationCoverage[i]+c.clinic[i])/2;
  const view = city.terrain[i] === TERRACE2 ? TERRACE_VALUE.step2 : city.terrain[i] === TERRACE1 ? TERRACE_VALUE.step1 : 0;
  lv[i] = clamp(lv[i]+(dist[i]===1 ? .05 : 0)+shore[i]*WATERSIDE.value+view+c.park[i]*.2+safety*.12+care*.12-pollution[i]*.45-noise[i]*.12, 0, 1);
 }
 // Chains (#53, #103): a home short of food, daily goods or appliances loses mood in proportion; imports need money in the bank. supply (the layer) stays food's.
 const tChains20 = timing ? performance.now() : 0;
 const emergency = dailyStep && !dispatch ? emergencyFleet(city, truckAccess, truckComp, traffic.cost, kind => serviceBudget(s, kind), staff) : undefined;
 const incidents = dailyStep ? sampleIncidents(city, s.day ?? 0, s.rng ?? 1, lv, response, dispatch ?? emergency?.dispatch) : [];
 let disturbances: Set<number> | undefined;
 for (const event of incidents) if (incidentOutcome(event) === 'disturbance') {
  const zone = ZONE_OF[city.buildings.get(event.id)!.kind];
  if (zone === 2 || zone === 6) (disturbances ??= new Set()).add(event.id);
 }
 const incidentDip = incidentSafety(n, s.day ?? 0, [...(s.recentIncidents ?? []), ...incidents]);
 // Freight estimates guide commuters' routes. The harvest and shipments use the workers who actually got there.
 const payroll = workingEmployment(city, traffic.employment);
 const staffed = staffing(city, payroll.filled);
 const nets = staffedFreight(city, truckComp, baseFreight, staff);
 const university = works.size && [...works.keys()].some(id => city.buildings.get(id)?.kind === 'university' && staff(id) < 1);
 const resettle = !!(staffed || nets !== baseFreight.nets || garbage !== estimatedGarbage || university);
 const prevBooks = chainCache?.chainBooks;
 const taxPop = residentialTaxPopulation(city);
 const policies = chainCache ? [taxes.c, residentialTaxCoefficient(taxPop), ...IND_TAX_KEYS.map(k => indRate(taxes, k)), ...RES_TAX_KEYS.map(k => resRate(taxes, k)), ...FUNDING_KEYS.map(k => funding[k])].join('|') : '';
 let bal: Chains<ChainBalance>, econ: Economy, touristTax: number, airPremium: number;
 if (prevBooks && payroll === traffic.employment && !disturbances && !resettle && !passengerSites.some(site => site.id !== undefined) && prevChains?.first === baseChains && prevBooks.plan === plan && prevBooks.shoppers.size === visitors.shoppers.size
    && [...visitors.shoppers].every(([id, n]) => prevBooks.shoppers.get(id) === n)
    && prevBooks.policies === policies && changes?.homesMatch && samePayroll(prevBooks.traffic, traffic)) {
  ({ balance: bal, econ, touristTax, airPremium } = prevBooks);
 } else {
  const budgets = homeBudgets(city, payroll, taxes, funding.childcare, taxPop);
  bal = resettle || budgets.cash.size
   ? balanceChains(city, truckComp, truckAccess, gateOk, canImport, undefined, nets, garbage.raw, localRoads, received.stock, staffed, retail, resettle ? undefined : baseChains, budgets.cash.size ? budgets.cash : undefined, staff, received.fleet)
   : baseChains;
  econ = economyBooks(city, bal, budgets.homes, payroll, taxes, budgets.childSpend, plan, access, traffic.transit.lines, staff, disturbances);
  airPremium = city.buildings.size ? airExportBooks(city, bal.appl, econ, taxes, truckComp, staff).premium : 0;
  touristTax = touristSpending(city, econ, visitors.shoppers, taxes.c);
  applyIndustryGrants(city, econ, taxes, funding);
  if (chainCache && payroll === traffic.employment && !disturbances) chainCache.chainBooks = { policies, balance: bal, traffic, plan, shoppers: visitors.shoppers, econ, touristTax, airPremium };
 }
 const sameShopping = CHAINS.every(k => bal[k.id].purchases === baseChains[k.id].purchases);
 const visits = sameShopping ? estimatedVisits : shoppingVisits(bal);
 const shopping = shoppingInfo(bal, retail, visits, sameShopping ? expectedTrips : retailTrips(city, bal, retail, visits), econ, !!localRoads);
 let shoppingFlowChanged = false;
 if (!sameShopping) {
  if (shoppingBase) for (let i = 0; i < N; i++) traffic.flow[i] -= shoppingBase[i];
  shoppingFlowChanged = addShoppingFlow(city, shopping.trips, traffic.flow) || !!shoppingBase;
 }
 if (dailyStep && s.day !== undefined) {
  // The commute cache retains the forecast; the road environment uses the settled, transferable flow.
  const settled = commuteCache?.commute;
  let flowBuffer = previousRoadTraffic?.flowBuffer;
  let flow: Float32Array;
  if (!shoppingFlowChanged && settled?.state === s && settled.day === s.day) flow = settled.traffic.flow;
  else {
   flow = flowBuffer ??= new Float32Array(N);
   flow.set(traffic.flow);
  }
  ROAD_TRAFFIC_DAY.set(city, { state: s, day: s.day, plan, traffic: { flow, transit: traffic.transit }, base: estimatedTrucks.flow, flowBuffer });
 }
 // The day's freight totals follow the final balance (what was bought); the trucks on the roads stay the first balance's.
 let layers = chainCache?.chainLayers;
 // Do not clone one-use layers just to keep an unused snapshot on a changing day.
 const keepLayers = !!chainCache && (bal === prevChains?.first || bal === prevBooks?.balance);
 if (!layers || layers.bal !== bal) {
  layers = chainLayers(city, bal, nets);
  if (chainCache) chainCache.chainLayers = keepLayers ? layers : undefined;
 }
 const trucks = bal !== baseChains
  ? freightFlow(city, CHAINS.map(k => bal[k.id]), truckAccess, truckComp, nets, frontages, ports, { flow: received.flow, trucks: received.truckCount })
  : estimatedTrucks;
 if (bal !== baseChains) for (let i = 0; i < N; i++) trucks.flow[i] += garbage.flow[i];
 const freight: FreightInfo = { ...trucks, stats: { ...layers.stats, trucks: trucks.stats.trucks }, cargo: layers.cargo };
 const trade = { ...layers.trade, exports: layers.trade.exports+airPremium };
 const supply = keepLayers ? layers.supply.slice() : layers.supply, supplyDaily = keepLayers ? layers.supplyDaily.slice() : layers.supplyDaily, supplyAppl = keepLayers ? layers.supplyAppl.slice() : layers.supplyAppl;
 const { food, daily, appl } = bal;
 const rawFreight = dailyStep ? sendRaw(city, received, priorRaw.nextId, bal, truckAccess, truckComp, ports, traffic.cost) : priorRaw;
 const waiting = inTransit(dailyStep ? rawFreight.trucks : received.trucks, 'stock');
 const library = libraryCoverage(city, serviceBudget(s, 'school'), undefined, staff);
 const garbageLand = new Float32Array(N);
 for (const b of city.buildings.values()) if ((b.trash ?? 0) > 0) for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) { const i = y*n+x, before = lv[i]; lv[i] = Math.max(0, before-GARBAGE.landPenalty*trashRatio(b)); garbageLand[i] = before; }
 const { needs, happiness } = computeSatisfaction(city, {
  incidentDip,
  library,
  taxesR: s.taxes.r,
  taxesRes: s.taxes.res,
  moodBoost: s.moodBoost ?? 0,
  commutePressure: commutePressure(s.pop ?? 0),
  coverage: { ...coverage, school: educationCoverage },
  pollution,
  noise,
  landValue: lv,
  garbageLand, sorting: s.sorting,
  cheer,
  supply,
  supplyDaily,
  supplyAppl,
  foodFed: food.stats.fed,
  dailyFed: daily.stats.fed,
  applFed: appl.stats.fed,
  traffic,
  transitCover: cover,
  shore,
  green,
  homes: econ.homes,
 });
 const transit: TransitInfo = { plan, riders: traffic.transit.lines, cover };
 const age = computeAgeLayer(city);
 const wealth = computeWealthLayer(city);
 const health = computeHealthLayer(city);
 const districts = analyzeDistricts(city);
 if (timing) { timing.chains2 = performance.now() - tChains20; timing.total = performance.now() - tStart; }
 const responseAtBuilding = new Map<number, (number | null)[]>();
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) {
  const i = b.y*n+b.x;
  const fire = response.fire[i], police = response.police[i], clinic = response.clinic[i];
  if (fire === Infinity && police === Infinity && clinic === Infinity) continue;
  responseAtBuilding.set(b.id, [fire === Infinity ? null : fire, police === Infinity ? null : police, clinic === Infinity ? null : clinic]);
 }
 const analysis: Analysis = { emergencyTrips: emergency ? replayEmergencyTrips(emergency.trips, s.day ?? 0) : [], response, responseAtBuilding, publicStaff, shopping, garbage, tourists: visitors.tourists, touristTax, econ, transit, food, daily, appl, supply, supplyDaily, supplyAppl, entry, gates: routes.gates, moves: [], serviceLoad: load, traffic, dist, coverage: { ...coverage, highschool: secondary.cov }, utility, utilityNetworks: networks, utilityComponent, pollution, noise, trafficEnvironment, landValue: lv, happiness, needs, age, wealth, health, library, freight, rawInTransit: waiting, trade, districts };
 stationArrivals.set(analysis, arrivals);
 return { analysis, rawFreight, access, comp, incidents };
}
export { commutePenalty };
// A home's mood penalty mixes its employed workers' commute with the jobless share (#26): a building where a quarter of the
// workers find no job carries a quarter of the jobless penalty. Homes without workers yet are treated as jobless, as before.
export function homePenalty(h: HomeJobs | undefined, anyJobs: boolean) {
 if (!h || !h.workers) return commutePenalty(Infinity, anyJobs);
 const employed = (h.workers-h.jobless)/h.workers;
 return (employed ? employed*commutePenalty(h.minutes, anyJobs) : 0)+(1-employed)*commutePenalty(Infinity, anyJobs);
}
// Slim lots stay low so streets keep a human scale; high-density lots may go about twice as tall.
export const maxFloors = (b: Pick<Building,'w'|'d'|'kind'>) => { const z = ZONE_OF[b.kind], a = b.w*b.d, tall = z===5;
 return Math.min(MAX_FLOORS[z], a===1 ? (tall ? 4 : 3) : a===2 ? (tall ? 6 : 4) : (tall ? 10 : 5)); };
const GROW_KIND: Record<Exclude<Zone, 0>, Kind> = { 1: 'home', 2: 'shop', 3: 'factory', 4: 'cottage', 5: 'highrise', 6: 'mixed', 7: 'lab', 8: 'farm', 9: 'forest' };
const FOOTPRINTS = [[2,2],[2,1],[1,2],[1,1]] as const;
// Growth rules (#28 reads the same ones to explain blocked lots). An empty zoned tile is a candidate lot when it is within
// ROAD_REACH of a street and has water & power; nothing grows while the plants are at capacity; a zone grows only while its
// demand is above GROW_MIN_DEMAND.
export const GROW_MIN_DEMAND = .05;
// Homes also need a road network that reaches the map edge (#53): nobody can move in otherwise. Shops and industry do not
// (their staff are residents), though a cut-off network has nobody to staff them.
export type LotBlock = 'road' | 'outside' | 'utility' | 'plantFull' | 'demand';
const reachable = (city: City, a: Pick<Analysis, 'entry'>, i: number) => a.entry[i] >= 0 || !housesPeople(city.zones[i] as Zone);
type LotAnalysis = Pick<Analysis, 'dist' | 'coverage' | 'entry' | 'utilityComponent' | 'utilityNetworks'>;
const soldOutSites = new WeakMap<ShoppingInfo, Map<number, number>>();
export function soldOutShopSites(city: City, { shopping }: Pick<Analysis, 'shopping'>) {
 let sites = soldOutSites.get(shopping);
 if (!sites) {
  if (shopping.shortHomes.size) {
   const access = roadAccess(city, ROAD_REACH);
   const motorAccess = city.roads.includes(4) ? roadAccess(city, ROAD_REACH, motorRoad) : access;
   sites = shoppingCatchment(city, access, shopping.shortHomes, motorAccess);
  } else sites = new Map();
  soldOutSites.set(shopping, sites);
 }
 return sites;
}
export const lotUtility = (a: LotAnalysis, i: number) => a.utilityNetworks.get(a.utilityComponent[i]);
const plantsFull = (a: LotAnalysis, i: number) => { const u = lotUtility(a, i); return !u || u.demand >= u.capacity; };
export const lotOpen = (city: City, a: LotAnalysis, i: number) => !!city.zones[i] && !city.cells[i] && !city.roads[i] && a.dist[i]<=ROAD_REACH && reachable(city, a, i) && a.coverage.utility[i]>0 && !plantsFull(a, i);
/** Why an empty zoned tile is not growing, in the order the rules apply; null when it can grow (it is waiting its turn). */
export function lotBlock(city: City, a: LotAnalysis & Pick<Analysis, 'shopping'>, s: Pick<SimState, 'demand'>, i: number): LotBlock | null {
 if (a.dist[i] > ROAD_REACH) return 'road';
 if (!reachable(city, a, i)) return 'outside';
 if (a.coverage.utility[i] <= 0) return 'utility';
 if (plantsFull(a, i)) return 'plantFull';
 const z = city.zones[i] as Zone;
 if (demandOf(s.demand, z) <= GROW_MIN_DEMAND && !(z===2 && soldOutShopSites(city, a).has(i))) return 'demand';
 return null;
}
function lotFits(city: City, a: Analysis, z: Zone, x: number, y: number, w: number, d: number) {
 if (!city.canPlace(x, y, w, d)) return false;
 for (let j = y; j < y+d; j++) for (let i = x; i < x+w; i++) { const k = j*city.size+i; if (city.zones[k]!==z || !lotOpen(city, a, k)) return false; }
 return true;
}
// Where occupancy settles: residents follow mood; shops and workshops follow land value and taxes; mixed-use the weaker of both. No utilities caps everything;
// a shortage pulls the target down toward that cap in proportion.
// Shops without stock, workshops without raw material and raw sites without buyers (#53, #103) are capped the same way, by
// their supply in their chain (chainSupply).
export function targetOcc(b: Building, a: Analysis, s: SimState) {
 return targetOccAt(b, a, s, b.y*Math.round(Math.sqrt(a.dist.length))+b.x);
}
function targetOccAt(b: Building, a: Analysis, s: SimState, idx: number) {
 const u = a.coverage.utility[idx];
 if (u <= 0) return .25;
 const z = ZONE_OF[b.kind], residential = housesPeople(z);
 const home = residential ? clamp(.15+a.happiness[idx]*1.15, 0, 1) : 0;
 if (residential && z !== 6) return u>=1 ? home : Math.min(home, .25+(home-.25)*u);
 const work = workTargetOcc(b, a, s, idx, z);
 // Mixed-use (#27): the homes upstairs fill by mood like any home, and the ground-floor shops need land value and spare
 // commercial demand; the building settles at the weaker of the two, so it is never an unconditional upgrade on plain housing.
 const t = z===6 ? Math.min(home, work) : work;
 return u>=1 ? t : Math.min(t, .25+(t-.25)*u);
}
function workTargetOcc(b: Building, a: Analysis, s: SimState, idx: number, z: Zone) {
 const sup = chainSupply(b, a);
 const tax = bizRate(s.taxes, z);
 // A business's books (#103 step 3) move its target: profit fills it up, losses slowly empty it (profitTarget).
 // Mixed-use is a home first: its ground-floor shops' books show on its card but do not empty the homes above them.
 const firm = a.econ?.firms.get(b.id);
 const capacity = b.kind === 'farm' ? 1 : .55+a.landValue[idx]*.6;
 const base = clamp(capacity-(tax-BASE_TAX)*.03-(z!==3 ? a.pollution[idx]*.4 : 0), 0, 1);
 const capped = sup>=1 ? base : Math.min(base, .25+(base-.25)*sup);
 const work = Math.min(1, (firm && z !== 6 ? profitTarget(capped, firm.margin) : capped)+.5*(firm?.grantMargin ?? 0));
 return z===2 ? Math.max(work, Math.min(1, (a.shopping.crowded.get(b.id) ?? 0)/uses(b).c)) : work;
}
// Use for starting maps depicting an already functioning city. A newly zoned factory starts empty.
export function seedRawSupplies(city: City, s: SimState) {
 const comp = roadComponents(city, motorRoad), access = roadAccess(city, ROAD_REACH, motorRoad);
 const { nets, ports } = connectedFreight(city, comp), empty = noRawFreight();
 const traffic = computeTraffic(city, roadAccess(city, ROAD_REACH), trafficResidents, undefined, reservedJobs);
 const staffed = staffing(city, traffic.employment.filled);
 const received = receiveRaw(city, empty, access, comp);
 const balance = balanceChains(city, comp, access, road => nets.has(comp[road]), s.money > 0, undefined, nets, undefined, undefined, new Map(), staffed, undefined, undefined, undefined, undefined, received.fleet);
 const dispatch = sendRaw(city, received, empty.nextId, balance, access, comp, ports);
 const steady = balanceChains(city, comp, access, road => nets.has(comp[road]), s.money > 0, undefined, nets, undefined, undefined, undefined, staffed);
 s.rawFreight = seedRawFreight(city, dispatch.trucks, steady);
}

// The demo city as a new player opens it (#80): createDemo's layout with every zoned building at the occupancy it settles at,
// so it opens in its steady state instead of losing residents and jobs over its first weeks. Mood follows who works where,
// so a few rounds.
export function openDemo() {
 const city = createDemo(), s = newState();
 for (let k = 0; k < 4; k++) {
  seedRawSupplies(city, s);
  const a = analyze(city, s), t = [...city.buildings.values()].filter(b => ZONE_OF[b.kind]>0).map(b => [b, targetOcc(b, a, s)] as const);
  for (const [b, v] of t) { b.occ = v; if (housesPeople(ZONE_OF[b.kind])) b.age = defaultAgeOf(b.kind); }
 }
 seedRawSupplies(city, s);
 seedSteadyWealth(city, analyze(city, s).econ.homes);
 const a = analyze(city, s), t = [...city.buildings.values()].filter(b => ZONE_OF[b.kind]>0).map(b => [b, targetOcc(b, a, s)] as const);
 for (const [b, v] of t) b.occ = v;
 return city;
}
// How well a working building is supplied in its chain (0..1): shops (and mixed-use's ground floor) by their food stock, as
// before #103; workshops by raw material over both chains they process, weighted by the capacity each got; farms in food,
// forestry in daily goods, tech parks in appliances (parts: 0 on a network without a gate). Homes take theirs through mood.
export function chainSupply(b: Building, a: Pick<Analysis, 'food' | 'daily' | 'appl'>) {
 const z = ZONE_OF[b.kind];
 if (housesPeople(z) && z!==6) return 1;
 if (z===7) return a.appl.share.get(b.id) ?? 1;
 if (z===9) return a.daily.share.get(b.id) ?? 1;
 if (z===3) {
  let w = 0, t = 0;
  for (const bal of [a.food, a.daily]) { const r = bal.role.get(b.id), v = bal.share.get(b.id); if (r && r.proc > 0 && v !== undefined) { w += r.proc; t += r.proc*v; } }
  return w > 0 ? t/w : (a.food.share.get(b.id) ?? 1);
 }
 return a.food.share.get(b.id) ?? 1;
}
// A home short of daily goods or appliances (#103) stays at its floors until supply returns.
export const homeShort = (b: Building, a: Pick<Analysis, 'daily' | 'appl'>) => (a.daily.share.get(b.id) ?? 1) < GROW_SUPPLY || (a.appl.share.get(b.id) ?? 1) < GROW_SUPPLY;
// Whether a building may add a floor today (before the day's dice): demand for its zone, mostly occupied, below its height
// limits, on valuable enough land, (a home) not short of daily goods or appliances, and (a business, #103 step 3) not losing money.
export const losing = (b: Building, a: Partial<Pick<Analysis, 'econ'>>) => (a.econ?.firms.get(b.id)?.profit ?? 0) < 0;
// Adding a floor must not invent residents: occupancy is a share of capacity, so it is scaled to keep the current headcount
// and the new rooms fill through newcomers (#53).
export function addFloor(b: Building) {
 const z = ZONE_OF[b.kind], head = housesPeople(z) ? uses(b).r * occOf(b) : 0;
 b.floors++;
 if (z===1 && b.floors>=4 && b.w*b.d>=2) b.kind = 'tower';
 if (head > 0) {
  const cap = uses(b).r;
  b.occ = cap > 0 ? Math.min(1, head / cap) : 0;
 }
}

export function canAddFloor(b: Building, a: Pick<Analysis, 'daily' | 'appl' | 'landValue'> & Partial<Pick<Analysis, 'econ' | 'shopping'>>, s: Pick<SimState, 'demand' | 'milestone' | 'free'>) {
 const z = ZONE_OF[b.kind], n = Math.round(Math.sqrt(a.landValue.length)), v = a.landValue[b.y*n+b.x];
 return (demandOf(s.demand, z) > .1 || z===2 && (a.shopping?.crowded.get(b.id) ?? 0) > uses(b).c) && occOf(b) > .7 && !(housesPeople(z) && homeShort(b, a)) && !(offersJobs(z) && z !== 6 && losing(b, a)) && b.floors < Math.min(maxFloors(b), floorCap(s.milestone, s.free)) && v > .38+b.floors*(z===5 ? .04 : .08);
}
// Farmland cleans the air around it (a belt of farms buffers homes from workshops): pollution removed at the plot, fading
// out over radius tiles. A tree removes .08 over 2 tiles; a workshop adds .45 over 6.
export const FARM_CLEAN = { radius: 5, amount: .15 };
export const POLLUTION_EMISSIONS: Partial<Record<Building['kind'], { radius: number; amount: number }>> = {
 factory: { radius: 6, amount: .45 }, lab: { radius: 2, amount: .05 },
 landfill: { radius: 7, amount: .65 }, incinerator: { radius: 5, amount: .3 },
};
// A 林场 (#103) lifts land value around it like a stand of trees (a street tree: .07 over 3), a little wider.
export const FOREST_VALUE = { reach: 4, value: .06 };
// Average pollution over a building's footprint at or above this marks the lot as polluted.
export const POLLUTED_LOT = .2;
export const footprintPollution = (p: Float32Array, n: number, b: Lot) => { let t = 0; for (let j = b.y; j < b.y+b.d; j++) for (let i = b.x; i < b.x+b.w; i++) t += p[j*n+i]; return t/(b.w*b.d); };
// Newcomers per day (#53): residential demand draws them, a happy city draws more, and each gate lane lets at most gateFlow
// through. slack: a trickle still comes while demand is a little below zero. Without it a city of homes and workshops only
// locks up: too few workers keeps industry from growing, too few jobs keeps residential demand at zero, and nobody comes.
export const MIGRATION = { perDemand: 40, gateFlow: 60, slack: .15 };
const commutePressure = (pop: number) => clamp((pop-1500)/1500, 0, 1);
export const migrantRoom = (s: Pick<SimState, 'demand' | 'happiness'>, gates: number, stations = 0, pressure = 0, minutes = 0) =>
 Math.round(Math.min(gates*MIGRATION.gateFlow+stations*TOURIST.migrants, Math.max(0, s.demand.r+MIGRATION.slack)*MIGRATION.perDemand*(.5+s.happiness))*(1-pressure*clamp((minutes-18)*.015, 0, .65)));
// A building's distance to the nearest gate: the best of its footprint tiles; -1 when none reaches one.
export function buildingEntry(entry: Int32Array, n: number, b: Lot) {
 let e = -1;
 for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) { const v = entry[y*n+x]; if (v >= 0 && (e < 0 || v < e)) e = v; }
 return e;
}
// Moving vans for the renderer: the busiest MAX_VANS homes' arrivals (gate → home) and departures (home → gate). Not saved.
const MAX_VANS = 40;
const EXTRA_HOME_FIRST_DAY = 360;
const EXTRA_HOME_MOOD_FLOOR = .25;
const EXTRA_HOME_ADMISSION_FLOOR = .55;
const EXTRA_HOME_STABLE_MOOD = .52;
const EXTRA_HOME_CHURN = .045;

function reachableJobVacancies(city: City, a: Analysis, access: Int32Array, comp: Int32Array) {
 const vacancies = new Map<number, number>();
 const nursery = nurseryCoverage(city, id => a.publicStaff.get(id)?.factor ?? 1);
 const { filled, homes } = a.traffic.employment;
 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind];
  if (!z) continue;
  const component = comp[buildingAccess(city, b, access)];
  if (!(component >= 0)) continue;
  // Spare tech jobs may require qualifications these newcomers do not have.
  const taken = filled.get(b.id) ?? 0;
  // On-network matches cancel; metro and ferry commuters count against the network where they work.
  const home = homes.get(b.id), employed = home ? home.workers-home.jobless : 0;
  const jobs = b.damagedDays ? taken : !offersJobs(z) ? 0 : z === 7 ? Math.min(jobsOf(b), taken) : jobsOf(b);
  const workers = b.damagedDays ? employed : housesPeople(z) ? workersOf(b, nursery.get(b.y*city.size+b.x)) : 0;
  vacancies.set(component, (vacancies.get(component) ?? 0)+jobs-taken-(workers-employed));
 }
 for (const { road, z, jobs, filled } of a.publicStaff.values()) {
  const component = comp[road];
  if (component >= 0 && !qualifiedJob(z)) vacancies.set(component, (vacancies.get(component) ?? 0)+jobs-filled);
 }
 return vacancies;
}

function movingVans(city: City, a: Analysis, came: Map<number, number>, gone: Map<number, number>, within: Move[], useCache: boolean): Trip[] {
 if (!came.size && !gone.size && !within.length) return [];
 const cached = useCache ? ANALYSIS_CACHE.get(city) : undefined;
 const access = cached && sameU8(city.roads, cached.roads) && sameU8(city.terrain, cached.accessTerrain) ? cached.access : roadAccess(city, ROAD_REACH);
 const n = city.size, gateDist = new Int32Array(n*n).fill(-1);
 for (let i = 0; i < n*n; i++) if (city.roads[i]) gateDist[i] = a.entry[i];
 const arrivals = stationArrivalsOf(a), stations = new Map<number, number>();
 if (arrivals && came.size) {
  for (const site of arrivalSites(city, access)) if (site.station && !stations.has(site.road)) stations.set(site.road, site.id!);
  if (stations.size) for (const [id, count] of came) {
   const b = city.buildings.get(id);
   if (!b) continue;
   const home = buildingAccess(city, b, access), station = home >= 0 ? stations.get(gateOf(city, gateDist, home)) : undefined;
   if (station !== undefined) arrivals.set(station, (arrivals.get(station) ?? 0)+count);
  }
 }
 const out: Trip[] = [], top = (m: Map<number, number>) => [...m].sort((p, q) => q[1]-p[1] || p[0]-q[0]).slice(0, MAX_VANS/2);
 for (const [list, inbound] of [[top(came), true], [top(gone), false]] as const) for (const [id, k] of list) {
  const b = city.buildings.get(id); if (!b || k < .5) continue;
  const home = buildingAccess(city, b, access), gate = home >= 0 ? gateOf(city, gateDist, home) : -1;
   if (gate >= 0 && gate !== home) out.push(inbound ? { from: gate, to: home, n: Math.round(k) || 1 } : { from: home, to: gate, n: Math.round(k) || 1 });
 }
 for (const m of [...within].sort((p, q) => q.n-p.n || p.from-q.from || p.to-q.to).slice(0, MAX_VANS/2)) {
  const p = city.buildings.get(m.from), q = city.buildings.get(m.to); if (!p || !q || m.n < .5) continue;
  const from = buildingAccess(city, p, access), to = buildingAccess(city, q, access);
  if (from >= 0 && to >= 0 && from !== to) out.push({ from, to, n: Math.round(m.n) || 1 });
 }
 return out;
}
export type StepResult = { challenge?: string; // id of a challenge stamped this day (#84)
  grown: Building[]; upgraded: Building[]; removed: Building[]; monthEnd: boolean; milestones: Milestone[]; goals: GoalDef[]; festival: FestivalNote | null; analysis: Analysis; burned: Incident[] };
// One simulated day.
export function step(city: City, s: SimState, useCache = true, commuteMode?: CommuteMode, dispatch?: IncidentDispatch): StepResult {
 if (s.day > 0 && s.day % 30 === 0) s.popFlow = noPopFlow();
 for (const b of city.buildings.values()) if (b.damagedDays && --b.damagedDays === 0) delete b.damagedDays;
 const { analysis: a, rawFreight, access, comp, incidents } = analyzeImpl(city, s, useCache, undefined, true, commuteMode, dispatch), n = city.size;
 s.rawFreight = rawFreight;
 city.workplaces.clear();
 for (const [id, h] of a.traffic.employment.homes) if (h.places) city.workplaces.set(id, h.places);
 countBuildingDay(city, s, a);
 if ((s.day+1)%30 === 0) settleBuildingMonth(city, s, a, s.day+1);
 settleEducation(city, a.coverage.school, a.coverage.highschool, b => libraryGrowthMultiplier(a.library.get(b.y*city.size+b.x) ?? 0));
 settleHealth(city, a.coverage.clinic, a.coverage.park, a.pollution, a.noise);
 settleGarbage(city, a, s.milestone >= levelFor(150));
 const policy = fundingOf(s);
 settleDailySavings(city, a.econ.homes);
 s.tourists = a.tourists; s.touristTax += a.touristTax;
 const res: StepResult = { grown: [], upgraded: [], removed: [], monthEnd: false, milestones: [], goals: [], festival: null, analysis: a, burned: [] };
 const displaced = new Set<number>();
 for (const e of incidents) {
  const b = city.buildings.get(e.id)!;
  const outcome = settleIncident(b, e);
  if (outcome === 'burned') { res.burned.push(e); displaced.add(e.id); }
 }
 recordIncidents(s.monthIncidents, incidents);
 recordIncidents(s.totalIncidents, incidents);
 s.recentIncidents = [...s.recentIncidents, ...incidents].filter(e => s.day-e.day < INCIDENT.historyDays);
 let entrants: number | null = null;
 // Growth: sample empty, zoned, serviced lots within reach of a road.
 // New buildings only move in while the plants have spare capacity.
 const lots: number[][] = [[], [], [], [], [], [], [], [], [], []];
 for (let i = 0; i < n*n; i++) if (lotOpen(city, a, i)) lots[city.zones[i]].push(i);
 const growLots = (z: keyof typeof GROW_KIND, candidates: number[], dem: number) => {
  if (!candidates.length || dem <= GROW_MIN_DEMAND) return;
  for (let t = 0, tries = Math.ceil(dem*3); t < tries; t++) {
   const i = candidates[Math.floor(rand(s)*candidates.length)], x = i%n, y = (i/n)|0;
   if (rand(s) > dem*(z===8 ? 1 : .45+a.landValue[i])) continue;
   // Bigger lots first most of the time; a lone tile sometimes becomes a small garden.
   const start = rand(s) < .55 ? 0 : Math.floor(rand(s)*FOOTPRINTS.length);
   for (let f = 0; f < FOOTPRINTS.length; f++) {
    const [w, d] = FOOTPRINTS[(start+f)%FOOTPRINTS.length];
    if (!lotFits(city, a, z, x, y, w, d)) continue;
    const garden = w*d===1 && (z===1 || z===2 || z===4) && rand(s) < .3;
    // Low density starts as a one-storey cottage, high density at two or three floors, mixed-use with one floor of homes over the shops.
    const floors = z===1 ? 1+Math.floor(rand(s)*2) : z===5 ? Math.min(2+Math.floor(rand(s)*2), floorCap(s.milestone, s.free)) : z===6 ? 2 : z===7 ? 1+Math.floor(rand(s)*2) : 1;
    const b = garden ? city.place('tree', x, y, rand(s) < .4 ? 1 : 3, Math.floor(rand(s)*3))
     : city.place(GROW_KIND[z], x, y, Math.floor(rand(s)*5), Math.floor(rand(s)*3), { w, d, floors });
    // New homes start empty and fill with newcomers from outside; shops and workshops open half staffed by residents.
    if (b) { if (!garden) { b.occ = housesPeople(z) ? 0 : .5; if (housesPeople(z)) b.age = defaultAgeOf(b.kind); } res.grown.push(b); }
    break;
   }
  }
 };
 for (const z of [1, 2, 3, 4, 5, 6, 7, 8, 9] as const) {
  const dem = demandOf(s.demand, z), candidates = lots[z];
  if (z===2 && candidates.length && a.shopping.shortHomes.size) {
   const sites = soldOutShopSites(city, a), local: number[] = [], other: number[] = [];
   for (const i of candidates) (sites.has(i) ? local : other).push(i);
   growLots(z, local, Math.max(DEMAND.base.c, dem));
   growLots(z, other, dem);
  } else growLots(z, candidates, dem);
 }
 // Occupancy drifts toward its target; long-empty buildings are abandoned and their lot frees up.
 // A home or shop abandoned on polluted land is reclaimed by nature: every tile of its footprint turns into a tree.
 // Homes only fill with newcomers (#53): today's migrants go to homes on a network that reaches a gate, nearest gate first;
 // a home that is cut off, or still waiting its turn, keeps its residents. Leaving needs no room.
 const list: Building[] = [], targets: number[] = [];
 for (const b of city.buildings.values()) if (ZONE_OF[b.kind]>0) { list.push(b); targets.push(targetOccAt(b, a, s, b.y*n+b.x)); }
 const want: { b: Building; e: number; room: number }[] = [];
 const extra: typeof want = [];
 const settled = s.day >= EXTRA_HOME_FIRST_DAY;
 const stations = arrivalSites(city, access, id => a.publicStaff.get(id)?.factor ?? 1).reduce((sum, site) => sum+(site.station ? site.cap/PASSENGER_SITES.station.cap : 0), 0);
 s.migrants = migrantRoom(s, a.gates, stations, commutePressure(s.pop), a.traffic.avgCommute);
 const gone = new Map<number, number>(), goneAge = new Map<number, AgeShare>(), local: typeof want = [];
 const leave = (b: Building, lost: number) => { gone.set(b.id, lost); const age = applyOutMigration(b, lost); if (age) goneAge.set(b.id, age); };
 for (let i = 0; i < list.length; i++) {
  const b = list[i];
  if (b.damagedDays) continue;
  if (displaced.has(b.id)) {
   if (housesPeople(ZONE_OF[b.kind]) && occOf(b) > 0) leave(b, occOf(b)*uses(b).r);
   b.occ = 0;
   continue;
  }
  recordShopDay(b, a.food);
  const target = targets[i], o = occOf(b), next = Math.abs(target-o) < .02 ? target : o+Math.sign(target-o)*.02;
  // A home no gate reaches still takes residents moving within its own road network.
  if (housesPeople(ZONE_OF[b.kind]) && next > o) { const e = buildingEntry(a.entry, n, b), room = (next-o)*uses(b).r; if (e >= 0) want.push({ b, e, room }); else local.push({ b, e: Infinity, room }); continue; }
  const z = ZONE_OF[b.kind];
  if (settled && housesPeople(z)) {
   const idx = b.y*n+b.x, mood = a.happiness[idx];
   const limit = z === 6 ? workTargetOcc(b, a, s, idx, z) : 1;
   if (mood >= EXTRA_HOME_MOOD_FLOOR && a.coverage.utility[idx] >= 1 && target >= Math.min(1, .15+mood*1.15)) {
    const beds = uses(b).r;
    const lost = beds*(o > limit ? Math.min(.02, o-limit)
     : (o-target)*EXTRA_HOME_CHURN*clamp((EXTRA_HOME_STABLE_MOOD-mood)/(EXTRA_HOME_STABLE_MOOD-EXTRA_HOME_MOOD_FLOOR), 0, 1)**3);
    if (lost > 0) leave(b, lost);
    const e = buildingEntry(a.entry, n, b);
    if (mood >= EXTRA_HOME_ADMISSION_FLOOR && s.demand.r > 0 && o < limit) (e >= 0 ? extra : local).push({ b, e: e >= 0 ? e : Infinity, room: Math.min(limit-o, .02)*beds });
    continue;
   }
  }
  if (housesPeople(ZONE_OF[b.kind]) && next < o) {
   leave(b, (o-next)*uses(b).r);
   continue;
  }
  b.occ = next;
 }
 const within: Move[] = [];
 if (displaced.size) {
  const survivors = new Map([...gone].filter(([id]) => displaced.has(id)));
  if (survivors.size) {
   const vacancies: typeof want = [];
   for (const b of list) if (housesPeople(ZONE_OF[b.kind]) && !b.damagedDays && !displaced.has(b.id) && !gone.has(b.id)) {
    const room = (1-occOf(b))*uses(b).r;
    if (room > 0) {
     const e = buildingEntry(a.entry, n, b);
     vacancies.push({ b, e: e < 0 ? Infinity : e, room });
    }
   }
   rankOpenings(city, a, access, [vacancies]);
   const moved = moveWithin(city, a, access, comp, survivors, vacancies, goneAge, displaced);
   within.push(...moved);
   for (const [id, left] of survivors) gone.set(id, left);
   const taken = new Map<number, number>();
   for (const m of moved) taken.set(m.to, (taken.get(m.to) ?? 0)+m.n);
   for (const o of [...want, ...extra, ...local]) o.room = Math.max(0, o.room-(taken.get(o.b.id) ?? 0));
  }
 }
 rankOpenings(city, a, access, [want, extra, local]);
 within.push(...moveWithin(city, a, access, comp, gone, [...want, ...extra, ...local], goneAge));
 for (const m of within) { s.popFlow.movedWithin += m.n; s.yearFlow.movedWithin += m.n; }
 let room = s.migrants; const came = new Map<number, number>();
 const arrive = (b: Building, count: number) => {
  room -= count;
  const oldPop = occOf(b)*uses(b).r;
  applyInMigration(b, count);
  diluteSavingsOnArrival(city, b, oldPop, count);
  came.set(b.id, count);
 };
 for (const w of want) { if (room <= 0) break; arrive(w.b, Math.min(room, w.room)); }
 if (room > 0 && extra.length) {
  const vacancies = reachableJobVacancies(city, a, access, comp);
  for (const w of extra) {
   if (room <= 0) break;
   const component = comp[buildingAccess(city, w.b, access)], vacanciesHere = vacancies.get(component) ?? 0;
   const k = Math.min(room, w.room, vacanciesHere);
   if (k <= 0) continue;
   // Reserve whole positions: per-building rounding can turn a fractional resident into one worker.
   vacancies.set(component, vacanciesHere-Math.ceil(k));
   arrive(w.b, k);
  }
 }
 s.movedIn = Math.round(s.migrants-room);
 s.yearFlow.movedIn += s.movedIn;
 s.popFlow.movedIn += s.movedIn;
 for (const [id, lost] of gone) {
  const b = city.buildings.get(id); if (!b || lost <= 0) continue;
  s.popFlow.movedOut += lost;
  s.yearFlow.movedOut += lost;
  const k = displaced.has(id) ? 'safety' : worstNeed(a.needs, b.y * n + b.x, readAge(b));
  s.popFlow.reasons[k] = (s.popFlow.reasons[k] ?? 0) + lost;
 }
 if (isAnnualSettlementDay(s.day)) {
  entrants = schoolEntrants(city);
  const yr = settleAnnualAge(city, a, undefined, policy.childcare);
  s.popYear = { day: s.day, ...yr };
 }
 syncWealthTiers(city, a.econ.homes);
 a.moves = movingVans(city, a, came, gone, within, useCache);
 for (const { id } of res.burned) {
  const b = city.remove(id);
  if (b) res.removed.push(b);
 }
 // Homes waiting for newcomers are not abandoned while anyone is coming at all.
 const waiting = new Set(s.migrants > 0 ? want.map(w => w.b.id) : []);
 for (const b of list) {
  if (city.buildings.has(b.id) && !b.damagedDays && occOf(b) < .2 && !waiting.has(b.id) && rand(s) < .01) {
   const dirty = (housesPeople(ZONE_OF[b.kind]) || ZONE_OF[b.kind]===2) && footprintPollution(a.pollution, n, b) >= POLLUTED_LOT;
   if (housesPeople(ZONE_OF[b.kind])) recordMoveOut(s, uses(b).r * occOf(b), worstNeed(a.needs, b.y * n + b.x, readAge(b)));
   city.remove(b.id); res.removed.push(b);
   if (dirty) for (let j = b.y; j < b.y+b.d; j++) for (let i = b.x; i < b.x+b.w; i++) {
    const t = city.place('tree', i, j, rand(s) < .4 ? 1 : 3, Math.floor(rand(s)*3)); if (t) res.grown.push(t);
   }
  }
 }
 // Upgrades on valuable, well-occupied land with demand.
 const alive = list.filter(b => city.buildings.has(b.id) && !b.damagedDays);
 let crowdedShop: Building | undefined, crowdedDemand = 0;
 for (const [id, jobs] of a.shopping.crowded) {
  const b = city.buildings.get(id);
  if (!b || b.damagedDays || ZONE_OF[b.kind] !== 2) continue;
  const excess = jobs-uses(b).c;
  if (excess > crowdedDemand && canAddFloor(b, a, s)) { crowdedShop = b; crowdedDemand = excess; }
 }
 for (let k = 0; k < Math.min(2, alive.length); k++) {
  const b = alive[Math.floor(rand(s)*alive.length)];
  if (b !== crowdedShop && canAddFloor(b, a, s) && rand(s) < .2) {
   addFloor(b); res.upgraded.push(b);
  }
 }
 if (crowdedShop && rand(s) < .2) { addFloor(crowdedShop); res.upgraded.push(crowdedShop); }
 const c = census(city, s, a.transit.plan, nurseryCoverage(city, id => a.publicStaff.get(id)?.factor ?? 1));
 const bm = s.bookMore ?? (s.bookMore = { c: 0, i: 0, rewards: 0 });
 // Festivals (#82): a lift on mood and shop income while one is on; no rng. Lands in moodBoost, applied just below.
 const moneyPreFest = s.money;
 res.festival = stepFestival(city, s, c.cJobs, c.pop);
 if (!s.free && s.money > moneyPreFest) bm.rewards += s.money - moneyPreFest;
 let weight = 0, mood = 0;
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) { const w = uses(b).r*occOf(b); weight += w; mood += w*a.happiness[b.y*n+b.x]; }
 s.happiness = weight ? mood/weight : .5;
 // A festival's lift sits on top of the day's mood and fades (half-life about two weeks).
 if (s.moodBoost > 0) { s.happiness = clamp(s.happiness+s.moodBoost, 0, 1); s.moodBoost = s.moodBoost > .002 ? s.moodBoost*.95 : 0; }
 s.commute = a.traffic.avgCommute;
 { const e = a.traffic.employment; s.employed = e.employed; s.jobless = e.noJob+e.noRoute+e.noRoad; }
 s.food = { ...a.food.stats }; s.daily = { ...a.daily.stats }; s.appl = { ...a.appl.stats }; s.riders = a.traffic.transit.riders;
 s.busRiders = a.traffic.transit.busRiders;
 s.lines = recordLineRiders(s.lines, a.transit.plan.lines.map(l => l.id), a.traffic.transit.lines);
 const fundingBook = { ...s.fundingBook };
 for (const key of FUNDING_KEYS) fundingBook[key] += a.econ.grants?.[key] ?? 0;
 fundingBook.festival += FESTIVAL_FUND[policy.festival].daily;
 s.fundingBook = fundingBook;
 // Wages (#103 step 3): the day's taxes and wages go into the month's book.
 s.econ = { ...a.econ.stats };
 s.book = {
  r: s.book.r+a.econ.stats.taxR, b: s.book.b+a.econ.stats.taxB, w: s.book.w+a.econ.stats.wages, days: s.book.days+1,
  ...countTransitDay(s.book, a.transit.plan, s.riders, a.traffic.transit.lines, policy.fare),
 };
 bm.c += a.econ.stats.taxC ?? 0; bm.i += a.econ.stats.taxI ?? 0;
 { const t = a.trade; s.trade = { imports: s.trade.imports+t.imports, exports: s.trade.exports+t.exports }; }
 s.freight = { ...a.freight.stats };
 s.demand = computeDemand(c, s.taxes, s.happiness, s, a.shopping.missing.size+a.shopping.shortHomes.size);
 if (stations) s.demand.c = Math.min(1, s.demand.c+.05);
 s.pop = c.pop; s.jobs = c.jobs;
 const moneyPreRew = s.money;
 res.milestones = advanceMilestone(s, !limitsOf(s).noRewards);
 res.goals = claimReadyGoals(city, s);
 if (!s.free && s.money > moneyPreRew) bm.rewards += s.money - moneyPreRew;
 const monthStats = (s.day+1)%30 === 0 ? captureMonthStats(city, { ...s, day: s.day+1 }, a) : null;
 s.day++;
 if (s.day%30===0) {
  res.monthEnd = true;
  const sameBudget = SERVICE_KINDS.every(k => serviceBudget(s, k) === s.budget);
  const services = sameBudget ? c.serviceUpkeep*s.budget : c.freightUpkeep*s.budget + SERVICE_KINDS.reduce((sum, k) => sum + c.upkeepByService[k]*serviceBudget(s, k), 0);
  // Tax on income and on value added (#103 step 3), from the days counted this month, scaled to 30.
  const k = s.book.days ? 30/s.book.days : 0;
  const settledLoans = s.free ? { remaining: [], principalPaid: 0, interestPaid: 0 } : settleLoansMonthEnd(s.loans);
  const installments = settleInstallments(s.free ? [] : s.installments);
  const reserve = reserveInterest(s.money, s.free);
  s.installments = installments.remaining;
  const fare = settledTransitFares(s.book);
  const funding = monthFunding(s.fundingBook, fare.subsidy);
  if (s.free) s.loans = [];
  else s.loans = settledLoans.remaining;
  s.ledger = {
   tax: Math.round((s.book.r+s.book.b)*k), taxR: Math.round(s.book.r*k), wages: Math.round(s.book.w*k),
   roads: Math.round(c.roadUpkeep), services: Math.round(services), trees: Math.round(c.trees*.2),
   imports: Math.round(s.trade.imports), exports: Math.round(s.trade.exports),
   fares: fare.income, transit: Math.round(transitUpkeep(c.stops, a.transit.plan, c.tramStops, c.metroStops)),
   loanInterest: settledLoans.interestPaid, loanRepay: settledLoans.principalPaid,
   installments: installments.paid, reserveInterest: reserve,
   ...(totalFunding(funding) ? { funding } : {}),
  };
  const [taxC, taxI] = apportion(s.ledger.tax-s.ledger.taxR, [bm.c, bm.i]);
  const roadRaw = [0, 0, 0, 0];
  for (const r of city.roads) if (r) roadRaw[(isLevel(r) ? r : 1)-1] += roadSpec(r).upkeep;
  const roadByLevel = apportion(s.ledger.roads, roadRaw[3] ? roadRaw : roadRaw.slice(0, 3)) as MonthBreakdown['roadByLevel'];
  const svcWeights = [...SERVICE_KINDS.map(kind => c.upkeepByService[kind]*(sameBudget ? s.budget : serviceBudget(s, kind))), c.freightUpkeep*s.budget];
  const svcAlloc = apportion(s.ledger.services, svcWeights);
  const svc = Object.fromEntries(SERVICE_KINDS.map((kind, idx) => [kind, svcAlloc[idx]])) as Record<ServiceKind, number>;
  const categories = [...SERVICE_KINDS, 'freight'] as const;
  const payrollAlloc = apportion(Math.round(c.facilityPayroll), categories.map(kind => c.facilityPayrollByCategory[kind]));
  const facilityPayrollByCategory = Object.fromEntries(categories.map((kind, i) => [kind, Math.min(svcAlloc[i], payrollAlloc[i])])) as NonNullable<MonthBreakdown['facilityPayrollByCategory']>;
  const detail: MonthBreakdown = {
   taxR: s.ledger.taxR, taxC, taxI, touristTax: Math.min(taxC, Math.round(s.touristTax*k)), fares: s.ledger.fares, rewards: Math.round(bm.rewards),
   roads: s.ledger.roads, roadByLevel, svc, freight: svcAlloc[SERVICE_KINDS.length],
   trees: s.ledger.trees, transit: s.ledger.transit,
   facilityPayroll: categories.reduce((n, k) => n+facilityPayrollByCategory[k], 0), facilityPayrollByCategory,
   loanInterest: s.ledger.loanInterest, loanRepay: s.ledger.loanRepay,
   installments: s.ledger.installments, reserveInterest: s.ledger.reserveInterest,
   ...(s.ledger.funding ? { funding: s.ledger.funding } : {}),
  };
  s.trade = { imports: 0, exports: 0 }; s.book = { r: 0, b: 0, w: 0, days: 0, ...noTransitBook() };
  s.bookMore = { c: 0, i: 0, rewards: 0 }; s.touristTax = 0;
  s.fundingBook = noFundingSpend();
  s.lastIncome = s.ledger.tax+s.ledger.fares+reserve;
  s.lastUpkeep = s.ledger.roads+s.ledger.services+s.ledger.trees+s.ledger.transit+s.ledger.loanInterest+s.ledger.loanRepay+totalFunding(s.ledger.funding)+installments.paid;
  s.money += s.lastIncome-s.lastUpkeep; pinFree(s);
  const austerityStep = stepAusterity(s.austerity, s.money, s.free);
  s.austerity = austerityStep.next;
  if (austerityStep.justEntered) { clampAusterityBudgets(s); s.funding = newFunding(); }
  const e = a.traffic.employment;
  s.history = [...s.history, {
   day: s.day, pop: s.pop, jobs: s.jobs, employed: s.employed, jobless: s.jobless, stranded: e.noRoute+e.noRoad,
   income: s.lastIncome, upkeep: s.lastUpkeep, money: s.money, happiness: Math.round(s.happiness*1000)/1000, commute: Math.round(s.commute*10)/10,
   food: Math.round(s.food.need), fed: Math.round(s.food.fed*1000)/1000, imports: s.ledger.imports, exports: s.ledger.exports,
   detail,
  }].slice(-HISTORY_MONTHS);
  // Two draws once spent on rolling city events (removed in #341): keeping them keeps every city's days, and the pinned
  // simulation fingerprints, the same as before.
  rand(s); rand(s);
  const stamped = stepChallenge(city, s); if (stamped) res.challenge = stamped.id;
 }
 stepScenario(city, s, a);
 if (entrants !== null) {
  s.yearPrev = s.yearReport;
  s.yearReport = buildYearReport(s, s.popYear, entrants, s.pop);
  s.yearFlow = noYearFlow();
 }
 pinFree(s); // goals may have paid out
 if (monthStats) { s.monthStats = monthStats; s.monthIncidents = noIncidentStats(); }
 const commute = useCache ? ANALYSIS_CACHE.get(city)?.commute : undefined;
 if (commute && s.day%COMMUTE_REFRESH_DAYS !== 0) {
  if (commute.settledCells) commute.settledCells.set(city.cells);
  else commute.settledCells = city.cells.slice();
 }
 return res;
}
export { dateLabel } from './seasons';
// Month reports are written out in the language that was showing when the month closed. A city saved in the other
// language drops them on load (they come back at the next month end) rather than show the wrong language.
export function forThisLanguage(s: SimState): SimState {
 const otherLocales = LANGS.filter(l => l.id !== lang);
 const food = s.monthStats?.industry?.[0];
 const foreignStats = ([
  ['食物', food?.name],
  ['城外运进', food?.nodes?.[0]?.label],
 ] as const).some(([key, value]) => value !== messageIn(lang, key) &&
  otherLocales.some(l => value === messageIn(l.id, key)));
 if (foreignStats) return { ...s, monthStats: null, buildingMonth: null };
 const month = s.buildingMonth;
 if (month && month.label !== monthLabel(month.day-1) &&
  otherLocales.some(l => month.label === monthLabel(month.day-1, l.id))) return { ...s, buildingMonth: null };
 return s;
}
