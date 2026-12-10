// The save container: one format for IndexedDB slots and for exported files, with a version number, step-by-step migrations
// and a full check before anything is loaded. Pure (no DOM, no storage), so tests cover every path.
//
// Versions
//  1  (before this file) { city: CityData, sim, savedAt } stored as-is; city.size missing on pre-M5 128×128 maps.
//  2  { format: 'dreamcity-save', version: 2, savedAt, city, sim } — same city/sim content, now labelled.
//  3  sim.history (last 12 month-end points) and sim.historyFrom (#28). A version-2 save gets an empty history that starts on
//     its saved day: its past months were never recorded, so none are invented.
//  4  Mid-game keepsakes (#31): cityName, goalsDone, facade, pendingEvent, eventDay. Older saves get defaults; nothing invented.
//  5  City gates (#53): sim.migrants / movedIn. Homes now fill only from a road that reaches the map edge, so an older city
//     whose roads never touch it is given one free road there when it loads (gateFix, see loadCity).
//  6  Food chain (#53): sim.food (the day's chain), sim.trade (month-to-date), ledger.imports / exports, demand.farm / mill,
//     and food / fed / imports / exports on month points. Older months record no food and no trade (fed 1): nothing invented.
//  7  Road levels (#57): city.roads holds 0..3 (1 街道, 2 小路, 3 大道). Older roads are all 1, i.e. 街道: nothing changes.
//  8  Buses (#57): 'stop' buildings, sim.lines / nextLine / riders, ledger.fares / transit. Older saves have no lines.
//  9  Terrain and expansion (#58): optional city.terrain (0 land, 1 water), city.open (one byte per 32×32 block) and
//     city.land (preset + seed). Older saves have none of them: flat ground, every block open, so nothing changes.
// 10  Player-renamed streets (#81): sim.streets, a list of { at, axis, name }. Auto-generated names are not saved;
//     a version-9 save gets an empty list.
// 11  Resident mailbox (#81): sim.letters, mailSeen, mailBorn. Auto addresses and surnames are not stored as a
//     table; a version-10 save starts with an empty mailbox (mailBorn 0, so the current world is marked seen
//     on load and does not flood the box with old news).
// 12  Retired resident task fields (removed in version 45).
// 13  Festivals and city events (#82): sim.festLast, festGain, eventRng, eventAt, eventOnce, eventLast, traces. A version-12
//     save has held no festival yet and has no traces; its event stream is seeded from its sim rng (EVENT_SALT), and a
//     pending event it carries gets no particular spot (eventAt -1: its trace goes on the first road when answered).
// 14  Street decorations (#78): 'decor' buildings (variant = DECORS index; 花坛 / 小广场 / 喷泉). The shape is unchanged and
//     older saves have none, so the step only relabels; the bump makes an older game report a newer save instead of an unknown kind.
// 15  Landmarks (#78): 3×3 'lighthouse' / 'gallery' / 'tvtower' buildings and the 'landmarks' goal. The shape is unchanged
//     and older saves have none, so the step only relabels (as for 14).
// 16  Large facilities (#78): 3×3 'highschool' / 'hospital' / 'policehq' / 'firehq' / 'citypark' / 'powerplant' buildings.
//     The shape is unchanged and older saves have none, so the step only relabels (as for 14).
// 17  Free build (#84): sim.free (0 or 1). Every older save is a usual city (0): same money, unlocks and days as before.
// 18  Daily goods and appliances (#103 step 2): zone 9 (林业区) and 'forest' buildings; sim.daily / sim.appl (the day's two
//     new chains), and demand.forest / lab. sim.food's flows are renamed to the neutral chain names (crops → raw, mill →
//     proc, cropsIn → rawIn, cropsOut → rawOut). An older city gets empty new chains, filled on its first day.
// 19  Wages and spending (#103 step 3): sim.econ (the day's wages, spending and business totals), sim.book (this month's tax
//     and wages so far, and the days counted), ledger.taxR / wages, and want on each chain's flows. Tax moves from heads and
//     jobs to income and value added. An older city gets an empty book (its first month is settled from the days counted after
//     loading, scaled to 30), want = need (nobody was short of money), and zeroed totals filled on its first day.
// 20  Freight (#103 step 4): 3×3 'depot' (货运站) and 'dock' (码头) buildings, sim.freight (the day's freight cap, goods in and
//     out, what the cap kept out, trucks) and heldIn / heldOut on each chain's flows. A version-19 city had no cap: nothing
//     was held (0), and its freight totals are zero until its first day fills them.
// 21  Industry letters (#103 step 5): letters may carry the triggers 'hiring' (a workshop nearby is hiring) and
//     'imports' (the shops' daily goods come from outside). The shape is unchanged
//     and older saves have none, so the step only relabels (as for 14); the bump makes an older game report a newer save
//     instead of rejecting an unknown letter.
// 22  Challenge maps (#84): sim.challenge (a challenge id, '' for none), chMonths (months on its clock) and chDone (1 once
//     stamped). Every older save is a usual city ('' / 0 / 0): no rules, no clock, same money and days as before.
// 23  Bus transfers, per-line vehicles and bus lanes (#108 step 1): sim.lanes (bus-lane road tiles, ascending) and an optional
//     vehicles on each line (its own count at budget 1). A version-22 save has no lanes, and its lines run the old two buses.
// 24  Trams (#108 step 2): sim.tracks (tram-track road tiles, ascending), 'tramstop' buildings, and an optional mode 'tram' on a
//     line. A version-23 save has no track, and every line in it is a bus line, so it runs day by day as before.
// 25  Drop the 90-day buffer for old saves (#110): sim.needsFrom is removed from version 18–24 saves; daily goods and
//     appliances count in full from the load day.
// 26  Per-service budgets (#109): sim.budgets splits sim.budget across the 6 public services; older saves copy sim.budget.
// 27  Population flow & need breakdown (#111): sim.popFlow records monthly movedIn/movedOut and move-out reasons.
// 28  Detailed ledger & 36-month history (#112 step 1): HISTORY_MONTHS extended to 36, sim.bookMore tracks C/I tax and
//     rewards for display, and MonthPoint.detail holds each settled month's reconciled breakdown (optional for older history).
// 29  Age structure & annual settlement (#111 step 2): optional b.age ([children, adults, seniors]) on residential
//     buildings and sim.popYear annual counts (births, grewUp, left). Older saves default residential age by zone.
// 30  Loans and austerity (#112 step 2): sim.loans (active loans, at most MAX_ACTIVE_LOANS), sim.nextLoanId, sim.austerity
//     (austerity state), ledger.loanInterest / loanRepay, and loanInterest / loanRepay on month breakdown and details.
// 31  Residential wealth tiers and savings (#111 step 4): optional b.wealth ('poor' | 'rich'; omitted when 'mid') and sparse
//     packed city.savings. Older saves start at savings = 0 ('mid'), no grace period.
// 32  Remove resident mail (#134): discard letters, mailSeen and mailBorn; completion notices carry residents’ thanks.
// 33  Passenger sites and tourists (#108 step 4).
// 34  Settlement-year reports (#111 step 5): observation counters, current/previous reports and dismissed notice day.
// 35  Culture and clean energy (#109 step 5): five building kinds; older cities need no new fields.
// 36  Finance policies (#112 step 4): neutral tiers, no accrued policy expenses, and no separately counted bus riders on old saves.
// 37  Residence education (#109 step 2): older homes start at zero; secondary coverage, nursery kind.
// 38  Residence health (#109 step 3): older homes start at zero.
// 39  University (#109 step 2): one street-fronting 4×4 campus per city; older saves only change version.
// 41  Metro (#108 step 3): sim.tunnels, metrostation buildings and mode 'metro' lines.
// 42  Finer taxes (#112 step 3): optional sim.taxes.ind (工坊/科技园/农田/林场) and sim.taxes.res (拮据/小康/宽裕); absent = follows the master.
// 43  Project installments and reserve interest (#112 step 5): old cities have no payment plans.
// 44  Garbage (#109 step 4): zero trash, sorting off, independent garbage budget and historical expense.
// 45  Remove resident wishes without changing balances or progression.
// 46  Settled building details (#192): older saves start without a building report.
// 47  Bus city (#194): optional per-line consecutive rider days; old lines start unobserved.
// 48  Settled monthly statistics (#189): older saves wait for the next settlement; no past report is invented.
// 49  Wild nature (#196): only newly generated landscapes have wild trees and seed-based ground cover.
// 50  Shopping streets (#221): optional thrivingDays on shops and mixed-use buildings; older shops start unobserved.
// 51  Endgame milestones (#234): existing milestone IDs are unchanged.
// 52  Monthly transit averages (#233): count only transit days observed after loading an older save.
// 53  Pedestrian streets (#233): road level 4 and an optional fourth expense entry in the monthly accounts.
// 54  District names (#233): only names the player sets; automatic character and names are derived.
// 55  Neighbourhood stories (#233): separate random stream, active stories, endings and optional shop plaques.
// 56  Terrace micro-terrain (#233 D.3): city.terrain holds 0..3 (0 flat, 1 water, 2 step-1, 3 step-2) and land.preset
//     adds 'terrace'. Older saves only hold 0..1 and plain/valley/bay, so the step only relabels.
// 57  Story scenarios (#233 D.3): scenario ID and number of completed stages.
// 58  Japanese month reports (#233 E.2): no schema change; older games cannot validate Japanese labels.
// 59  Neighbourhood stories removed (#290): storyRng, stories, storyEndings and shop plaques (building.keepsake) are dropped.
// 60  Dense-city commute assignments survive reloading, so saving does not change the next day's simulation.
// 61  Raw cargo trucks and each processor's arrived stock survive reloading. Older cities begin with empty stock.
// 63  City events removed (#341): pendingEvent, eventDay, eventRng, eventAt, eventOnce, eventLast and traces are dropped.
// 64  New-city tutorial removed (#342): tutorial is dropped.
// 65  Fixed workplaces and moves within the city (#355): optional city.workplaces (each home's jobs by workplace) and
//     movedWithin in sim.popFlow, sim.yearFlow and the year reports. Older saves start at 0 and assign jobs once on load.
// 66  Public workplaces (#357): new job buckets; discard the old commute cache, keep fixed private workplaces.
// 67  Workshop and depot fleets (#369); legacy raw deliveries become available stock.
// To add a field: bump SAVE_VERSION, add MIGRATIONS[old] that fills it for older saves without inventing
// data, and check it in checkSim. Every load (slot, file, safety) goes through readSave, so there is one entry point.
import { zh } from './i18n';
import { isTaxes } from './taxes';
import { CHAIN_LAYER, STAGES } from './industry';
import { CHAINS } from './chains';
import { SVC_LAYER } from './services';
import { GARBAGE, isWaste, trashSource } from './garbage';
import { City, BLOCK, WATER, TERRAIN_MAX, LEGACY_SIZE, SAVINGS_RAW_MAX, unpackWorkplaces, SERVICE_KINDS, WEALTH_TIERS, ZONE_OF, housesPeople, specs, type AgeShare, type Building, type CityData, type Kind, type Preset, type ServiceKind, type WealthTier } from './core';
import { cleanDistrictName, type DistrictName } from './districts';
import { defaultAgeOf, noPopYear } from './age';
import { noYearFlow } from './yearbook';
import { upgradeState, withoutStories, forThisLanguage, newBudgets, HISTORY_MONTHS, type SimState, type MonthPoint, type MonthBreakdown } from './sim';
import { NEED_KINDS, noPopFlow } from './people';
import { FESTIVALS } from './festivals';
import { FUNDING_KEYS, isFundingChoice, newFunding, noFundingSpend, type Funding, type FundingSpend } from './funding';
import { DECORS } from './decor';
import { isChallengeId } from './challenges';
import { isScenarioId, SCENARIOS } from './scenarios';
import { isLandmark } from './landmarks';
import { isLarge } from './large';
import { MILESTONES } from './progress';
import { MAX_LINES, MAX_LINE_STOPS, MAX_VEHICLES, legacyFareBook, noTransitBook, type BusLine } from './transit';
import { connectToEdge } from './traffic';
import { checkAlbum, type AlbumPhoto } from './album';
import { FLOW_KEYS, noChain, type Materials } from './goods';
import { noEcon } from './wages';
import { isFreight, noFreight } from './freight';
import { noRawFreight, type RawFreightState, type RawTruck } from './rawfreight';
import { FLEET_COMMODITIES, noWorkshopFleet, type FleetTrip, type WorkshopFleet } from './fleet';
import { LOAN_TIERS, LOAN_TIER_ORDER, MAX_ACTIVE_LOANS, noAusterity, type LoanTier } from './loans';
import { isClean, isCulture } from './neighborhood';
import { formatBuildingCard, type BuildingReport } from './inspect';
import { monthLabel } from './seasons';
import { hasShop } from './shops';
import { MAX_THRIVING_DAYS } from './shoppingstreet';

function dropWishes(s: Raw): Raw {
 const clean = { ...s };
 for (const key of ['wishes', 'wishSeq', 'wishRng', 'wishNext', 'wishDeclined', 'wishOnce']) delete clean[key];
 return clean;
}
export const SAVE_FORMAT = 'dreamcity-save', SAVE_VERSION = 67;
// gateFix: the save predates city gates (#53); loadCity links its roads to the map edge.
export type SaveGame = { city: CityData; sim: SimState; savedAt: number; gateFix?: boolean };
export type StoredSave = { format: typeof SAVE_FORMAT; version: number; savedAt: number; city: CityData; sim: SimState };
export type SaveProblem = 'corrupt' | 'version';
// Thrown for content problems (not storage problems, see SaveError in save.ts).
export class SaveContentError extends Error {
 constructor(readonly kind: SaveProblem, readonly detail: string) { super(detail); this.name = 'SaveContentError'; }
}
const corrupt = (detail: string): never => { throw new SaveContentError('corrupt', detail); };
type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

export const toStored = (g: SaveGame): StoredSave => ({ format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: g.savedAt, city: g.city, sim: g.sim });
// Which version a raw object is, or a corrupt error when it is not a save at all.
export function versionOf(raw: unknown): number {
 if (!isObj(raw)) return corrupt(zh('不是存档数据'));
 if (raw.format === SAVE_FORMAT) {
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) return corrupt(zh('版本号无效'));
  return raw.version;
 }
 if ('format' in raw) return corrupt(zh('不是梦城存档'));
 if (isObj(raw.city) && isObj(raw.sim)) return 1;
 return corrupt(zh('缺少城市或模拟数据'));
}
// A step either patches the save or just advances the version, as listed above.
const VERSION_ONLY = new Set([6, 7, 8, 11, 13, 14, 15, 20, 30, 34, 38, 39, 41, 48, 49, 50, 52, 54, 55, 57]);
const MIGRATIONS: Partial<Record<number, (raw: Raw) => Raw>> = {
 1: raw => ({ format: SAVE_FORMAT, version: 2, savedAt: raw.savedAt ?? 0, city: raw.city, sim: raw.sim }),
 2: raw => ({ ...raw, version: 3, sim: isObj(raw.sim) ? { ...raw.sim, history: [], historyFrom: raw.sim.day } : raw.sim }),
 3: raw => ({ ...raw, version: 4, sim: isObj(raw.sim) ? {
   ...raw.sim,
   cityName: typeof raw.sim.cityName === 'string' ? raw.sim.cityName : zh('未命名街区'),
   goalsDone: Array.isArray(raw.sim.goalsDone) ? raw.sim.goalsDone : [],
   facade: raw.sim.facade === 1 ? 1 : 0,
   moodBoost: typeof raw.sim.moodBoost === 'number' ? raw.sim.moodBoost : 0,
  } : raw.sim }),
 4: raw => ({ ...raw, version: 5, sim: isObj(raw.sim) ? { ...raw.sim, migrants: 0, movedIn: 0 } : raw.sim }),
 5: raw => ({ ...raw, version: 6, sim: isObj(raw.sim) ? {
   ...raw.sim,
   history: Array.isArray(raw.sim.history) ? raw.sim.history.map(p => isObj(p) ? { food: 0, fed: 1, imports: 0, exports: 0, ...p } : p) : raw.sim.history,
  } : raw.sim }),
 // Player-renamed streets (#81). Older saves have none.
 9: raw => ({ ...raw, version: 10, sim: isObj(raw.sim) ? { ...raw.sim, streets: Array.isArray(raw.sim.streets) ? raw.sim.streets : [] } : raw.sim }),
 // Resident mailbox (#81). Older saves start empty; mailBorn 0 means prime on load.
 10: raw => ({ ...raw, version: 11, sim: isObj(raw.sim) ? { ...raw.sim, letters: Array.isArray(raw.sim.letters) ? raw.sim.letters : [], mailSeen: Array.isArray(raw.sim.mailSeen) ? raw.sim.mailSeen : [], mailBorn: raw.sim.mailBorn === 1 ? 1 : 0 } : raw.sim }),
 // Festivals (#82). No festival held yet.
 12: raw => ({ ...raw, version: 13, sim: isObj(raw.sim) ? { ...raw.sim, festLast: [0, 0, 0, 0], festGain: 0 } : raw.sim }),
 // Free build (#84). Older saves are usual cities.
 16: raw => ({ ...raw, version: 17, sim: isObj(raw.sim) ? { ...raw.sim, free: 0 } : raw.sim }),
 // Daily goods and appliances (#103). Food's flows get neutral names; the new chains start empty.
 17: raw => ({ ...raw, version: 18, sim: isObj(raw.sim) ? {
   ...raw.sim,
   food: isObj(raw.sim.food) ? renameFlows(raw.sim.food) : raw.sim.food,
   daily: noChain(), appl: noChain(),
   demand: isObj(raw.sim.demand) ? { ...raw.sim.demand, forest: 0, lab: 0 } : raw.sim.demand,
  } : raw.sim }),
 // Wages and spending (#103 step 3). An empty month book and zero totals; every chain wanted what it needed.
 18: raw => {
  const sim = raw.sim; if (!isObj(sim)) return { ...raw, version: 19 };
  // Fields already there (a newer save labelled older, as tests do) are kept.
  const want = (f: unknown) => isObj(f) ? { want: f.need, ...f } : f;
  return { ...raw, version: 19, sim: {
   econ: noEcon(), book: { r: 0, b: 0, w: 0, days: 0 }, ...sim, food: want(sim.food), daily: want(sim.daily), appl: want(sim.appl),
   ledger: isObj(sim.ledger) ? { taxR: 0, wages: 0, ...sim.ledger } : sim.ledger,
  } };
 },
 // Freight (#103 step 4). Nothing was held at a city gate before the cap; the day's freight totals start at zero.
 19: raw => {
  const sim = raw.sim; if (!isObj(sim)) return { ...raw, version: 20 };
  const held = (f: unknown) => isObj(f) ? { heldIn: 0, heldOut: 0, ...f } : f;
  return { ...raw, version: 20, sim: { freight: noFreight(), ...sim, food: held(sim.food), daily: held(sim.daily), appl: held(sim.appl) } };
 },
 // Challenge maps (#84). Every older save is a usual city: no challenge, no clock, no stamp.
 21: raw => ({ ...raw, version: 22, sim: isObj(raw.sim) ? { ...raw.sim, challenge: '', chMonths: 0, chDone: 0 } : raw.sim }),
 // #108: no bus lanes yet; lines keep no vehicles field, which reads as the old two buses per line.
 22: raw => ({ ...raw, version: 23, sim: isObj(raw.sim) ? { ...raw.sim, lanes: [] } : raw.sim }),
 // #108 step 2: no tram track yet; lines without a mode are bus lines.
 23: raw => ({ ...raw, version: 24, sim: isObj(raw.sim) ? { ...raw.sim, tracks: [] } : raw.sim }),
 // #110: drop sim.needsFrom from version 18–24 saves; daily goods and appliances count in full on load.
 24: raw => {
  if (!isObj(raw.sim)) return { ...raw, version: 25 };
  const { needsFrom: _, ...sim } = raw.sim;
  return { ...raw, version: 25, sim };
 },
 25: raw => {
  if (!isObj(raw.sim)) return { ...raw, version: 26 };
  const base = typeof raw.sim.budget === 'number' && Number.isFinite(raw.sim.budget) ? raw.sim.budget : 1;
  return { ...raw, version: 26, sim: { ...raw.sim, budgets: isObj(raw.sim.budgets) ? { ...newBudgets(base), ...raw.sim.budgets } : newBudgets(base) } };
 },
 26: raw => {
  if (!isObj(raw.sim)) return { ...raw, version: 27 };
  return { ...raw, version: 27, sim: { ...raw.sim, popFlow: noPopFlow() } };
 },
 27: raw => {
  if (!isObj(raw.sim)) return { ...raw, version: 28 };
  return { ...raw, version: 28, sim: { bookMore: { c: 0, i: 0, rewards: 0 }, ...raw.sim } };
 },
 28: raw => {
  const sim = isObj(raw.sim) ? { popYear: noPopYear(), ...raw.sim } : raw.sim;
  const city = isObj(raw.city) && Array.isArray(raw.city.buildings) ? {
   ...raw.city,
   buildings: raw.city.buildings.map((b: unknown) => {
    if (!isObj(b) || b.age !== undefined || typeof b.kind !== 'string' || !Object.hasOwn(specs, b.kind)) return b;
    return housesPeople(ZONE_OF[b.kind as Kind]) ? { ...b, age: defaultAgeOf(b.kind as Kind) } : b;
   }),
  } : raw.city;
  return { ...raw, version: 29, ...(city !== undefined ? { city } : {}), ...(sim !== undefined ? { sim } : {}) };
 },
 29: raw => ({
  ...raw,
  version: 30,
  sim: isObj(raw.sim) ? {
   ...raw.sim,
   loans: Array.isArray(raw.sim.loans) ? raw.sim.loans : [],
   nextLoanId: typeof raw.sim.nextLoanId === 'number' ? raw.sim.nextLoanId : 1,
   austerity: isObj(raw.sim.austerity) ? raw.sim.austerity : noAusterity(),
   ledger: isObj(raw.sim.ledger) ? { loanInterest: 0, loanRepay: 0, ...raw.sim.ledger } : raw.sim.ledger,
   history: Array.isArray(raw.sim.history)
    ? raw.sim.history.map(p => isObj(p) && isObj(p.detail) ? { ...p, detail: { loanInterest: 0, loanRepay: 0, ...p.detail } } : p)
    : raw.sim.history,
  } : raw.sim,
 }),
 31: raw => {
  if (!isObj(raw.sim)) return { ...raw, version: 32 };
  const { letters, mailSeen, mailBorn, ...sim } = raw.sim;
  return { ...raw, version: 32, sim };
 },
 32: raw => ({ ...raw, version: 33, sim: isObj(raw.sim) ? { ...raw.sim, tourists: 0, touristTax: 0, festTourists: 0 } : raw.sim }),
 33: raw => ({ ...raw, version: 34, sim: isObj(raw.sim) ? { ...raw.sim, yearFlow: noYearFlow(), yearReport: null, yearPrev: null, yearSeen: -1 } : raw.sim }),
 35: raw => ({ ...raw, version: 36, sim: isObj(raw.sim) ? { ...raw.sim, funding: newFunding(), fundingBook: noFundingSpend(), busRiders: 0 } : raw.sim }),
 36: raw => ({ ...raw, version: 37, city: isObj(raw.city) && Array.isArray(raw.city.buildings) ? { ...raw.city, buildings: raw.city.buildings.map(b => isObj(b) && housesPeople(ZONE_OF[b.kind as Kind]) ? { ...b, edu: b.edu ?? 0 } : b) } : raw.city }),
 37: raw => ({ ...raw, version: 38, city: isObj(raw.city) && Array.isArray(raw.city.buildings) ? { ...raw.city, buildings: raw.city.buildings.map(b => isObj(b) && housesPeople(ZONE_OF[b.kind as Kind]) ? { ...b, health: b.health ?? 0 } : b) } : raw.city }),
 40: raw => ({ ...raw, version: 41, sim: isObj(raw.sim) ? { ...raw.sim, tunnels: [] } : raw.sim }),
 42: raw => ({ ...raw, version: 43, sim: isObj(raw.sim) ? { ...raw.sim, installments: [], nextInstallmentId: 1 } : raw.sim }),
 43: raw => ({ ...raw, version: 44, city: isObj(raw.city) && Array.isArray(raw.city.buildings) ? { ...raw.city, buildings: raw.city.buildings.map(b => isObj(b) && trashSource(b as unknown as Building) ? { ...b, trash: b.trash ?? 0 } : b) } : raw.city,
  sim: isObj(raw.sim) ? { ...raw.sim, sorting: false, budgets: { ...(isObj(raw.sim.budgets) ? raw.sim.budgets : newBudgets()), garbage: 1 }, history: Array.isArray(raw.sim.history) ? raw.sim.history.map(p => isObj(p) && isObj(p.detail) && isObj(p.detail.svc) ? { ...p, detail: { ...p.detail, svc: { ...p.detail.svc, garbage: 0 } } } : p) : raw.sim.history } : raw.sim }),
 44: raw => ({ ...raw, version: 45, sim: isObj(raw.sim) ? dropWishes(raw.sim) : raw.sim }),
 45: raw => ({ ...raw, version: 46, sim: isObj(raw.sim) ? { ...raw.sim, buildingMonth: null, buildingSums: {} } : raw.sim }),
 46: raw => ({ ...raw, version: 47, sim: isObj(raw.sim) && Array.isArray(raw.sim.lines) ? { ...raw.sim, lines: raw.sim.lines.map(l => { if (!isObj(l)) return l; const { riderDays: _, ...line } = l; return line; }) } : raw.sim }),
 47: raw => ({ ...raw, version: 48, sim: isObj(raw.sim) ? { ...raw.sim, monthStats: null } : raw.sim }),
 51: raw => ({ ...raw, version: 52, sim: isObj(raw.sim) && isObj(raw.sim.book) ? { ...raw.sim, book: { ...raw.sim.book, ...noTransitBook() } } : raw.sim }),
 53: raw => ({ ...raw, version: 54, sim: isObj(raw.sim) ? { ...raw.sim, districtNames: [] } : raw.sim }),
 56: raw => ({ ...raw, version: 57, sim: isObj(raw.sim) ? { ...raw.sim, scenario: '', scenarioStage: 0 } : raw.sim }),
 58: raw => ({ ...raw, version: 59, sim: isObj(raw.sim) ? withoutStories(raw.sim) : raw.sim, city: isObj(raw.city) && Array.isArray(raw.city.buildings)
  ? { ...raw.city, buildings: raw.city.buildings.map(b => { if (!isObj(b)) return b; const { keepsake: _, ...rest } = b; return rest; }) } : raw.city }),
 59: raw => {
  if (!isObj(raw.city)) return { ...raw, version: 60 };
  const { commute: _, ...city } = raw.city;
  return { ...raw, version: 60, city };
 },
 60: raw => ({ ...raw, version: 61, sim: isObj(raw.sim) ? { ...raw.sim, rawFreight: noRawFreight() } : raw.sim }),
 61: raw => {
  const version = 62, sim = raw.sim;
  if (!isObj(sim) || !isObj(sim.book)) return { ...raw, version };
  const { ridersSum, boardingsSum } = sim.book;
  const savedFare = isObj(sim.funding) ? sim.funding.fare : undefined;
  const policy = isObj(sim.austerity) && sim.austerity.active === true ? 'full'
   : isFundingChoice('fare', savedFare) ? savedFare as Funding['fare'] : 'full';
  // Earlier saves know how many trips took place, not the policy on each of those days.
  const fares = typeof ridersSum === 'number' && isObj(boardingsSum)
   ? legacyFareBook({ ridersSum, boardingsSum: boardingsSum as Record<string, number> }, policy)
   : { fareIncomeSum: 0, fareSubsidySum: 0 };
  return { ...raw, version, sim: { ...sim, book: { ...sim.book, ...fares } } };
 },
 62: raw => ({ ...raw, version: 63, sim: isObj(raw.sim) ? dropEvents(raw.sim) : raw.sim }),
 63: raw => ({ ...raw, version: 64, sim: isObj(raw.sim) ? dropTutorial(raw.sim) : raw.sim }),
 64: raw => ({ ...raw, version: 65, sim: isObj(raw.sim) ? withinMoves(raw.sim) : raw.sim }),
 65: raw => ({ ...raw, version: 66, city: isObj(raw.city) ? withoutCommute(raw.city) : raw.city }),
 66: raw => ({ ...raw, version: 67, sim: isObj(raw.sim) ? { ...raw.sim, workshopFleet: noWorkshopFleet() } : raw.sim }),
};
const withoutCommute = ({ commute: _commute, ...city }: Raw) => city;
const withinMoves = (sim: Raw) => ({ ...sim,
 ...Object.fromEntries((['popFlow', 'yearFlow', 'yearReport', 'yearPrev'] as const).filter(k => isObj(sim[k])).map(k => [k, { movedWithin: 0, ...(sim[k] as Raw) }])),
});
const dropTutorial = ({ tutorial: _t, ...sim }: Raw) => sim;
const dropEvents = ({ pendingEvent: _p, eventDay: _d, eventRng: _r, eventAt: _a, eventOnce: _o, eventLast: _l, traces: _t, ...sim }: Raw) => sim;
const RENAMED: Record<string, string> = { crops: 'raw', mill: 'proc', cropsIn: 'rawIn', cropsOut: 'rawOut' };
const renameFlows = (f: Raw) => Object.fromEntries(Object.entries(f).map(([k, v]) => [RENAMED[k] ?? k, v]));
// to: stop at that version (tests check one step at a time); every load goes all the way.
export function migrate(raw: unknown, to = SAVE_VERSION): Raw {
 let v = versionOf(raw), cur = raw as Raw;
 if (v > SAVE_VERSION) throw new SaveContentError('version', zh`存档版本 ${v}，当前游戏只支持到版本 ${SAVE_VERSION}`);
 while (v < to) {
  const step = MIGRATIONS[v];
  if (!step && !VERSION_ONLY.has(v)) return corrupt(zh`无法从版本 ${v} 升级`);
  cur = step ? step(cur) : { ...cur, version: v+1 };
  v++;
 }
 return cur;
}
const ROAD_MAX = 4; // highest road level (roads.ts)
const MAX_SIZE = 1024, MIN_SIZE = 8, MAX_FLOORS = 40, MAX_SIDE = 4, ZONES = 9;
const int = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const isByte = (v: unknown): v is number => int(v, 0, 255);
const isWealthTier = (v: unknown): v is WealthTier => WEALTH_TIERS.some(t => t === v);
function checkSavings(v: unknown): Uint8Array {
 let out: Uint8Array;
 if (v instanceof Uint8Array) out = v.slice();
 else if (Array.isArray(v)) {
  if (!v.every(isByte)) corrupt(zh('居民积蓄数据无效'));
  out = Uint8Array.from(v);
 } else {
  return corrupt(zh('居民积蓄数据无效'));
 }
 if (out.byteLength % 8 !== 0) return corrupt(zh('居民积蓄数据长度无效'));
 const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
 for (let off = 0; off < out.byteLength; off += 8) {
  const id = view.getUint32(off, true);
  const raw = view.getUint32(off + 4, true);
  if (id < 1 || raw > SAVINGS_RAW_MAX) return corrupt(zh('居民积蓄数据无效'));
 }
 return out;
}
// Accepts a Uint8Array or (older hand-made / JSON saves) a plain number array; returns a fresh Uint8Array.
function bytes(v: unknown, n: number, max: number, what: string): Uint8Array {
 let out: Uint8Array;
 if (v instanceof Uint8Array) out = v.slice();
 else if (Array.isArray(v)) { if (!v.every(x => int(x, 0, 255))) corrupt(zh`${what}含有非法数值`); out = Uint8Array.from(v as number[]); }
 else return corrupt(zh`${what}缺失`);
 if (out.length !== n) corrupt(zh`${what}长度 ${out.length}，应为 ${n}（数据可能被截断）`);
 for (let i = 0; i < out.length; i++) if (out[i] > max) corrupt(zh`${what}第 ${i} 格的值 ${out[i]} 无效`);
 return out;
}
function checkCity(raw: unknown): CityData {
 if (!isObj(raw)) return corrupt(zh('城市数据缺失'));
 const size = raw.size ?? LEGACY_SIZE;
 if (!int(size, MIN_SIZE, MAX_SIZE)) corrupt(zh`地图尺寸 ${String(size)} 无效`);
 const n = size as number, N = n*n;
 const roads = bytes(raw.roads, N, ROAD_MAX, zh('道路数据')), zones = bytes(raw.zones, N, ZONES, zh('分区数据'));
 // #58, #233 D.3: terrain (0 flat, 1 water, 2..3 terrace steps) and open blocks are optional (older saves: flat and fully open).
 const terrain = raw.terrain === undefined ? undefined : bytes(raw.terrain, N, TERRAIN_MAX, zh('地形数据'));
 const B = Math.ceil(n/BLOCK), open = raw.open === undefined ? undefined : bytes(raw.open, B*B, 1, zh('地块开放数据'));
 const cleanSavings = raw.savings === undefined ? undefined : checkSavings(raw.savings);
 let land: CityData['land'];
 if (raw.land !== undefined) {
  const l = raw.land as Raw;
  if (!isObj(l) || !['plain', 'valley', 'bay', 'terrace'].includes(l.preset as string) || !int(l.seed, 0, 2**31-1)) corrupt(zh('地形预设无效'));
  if (l.nature !== undefined && l.nature !== 1) corrupt(zh('自然地貌版本无效'));
  land = { preset: l.preset as Preset, seed: l.seed as number };
  if (l.nature === 1) land.nature = 1;
 }
 if (!Array.isArray(raw.buildings)) corrupt(zh('建筑列表缺失'));
 const grid = new Int32Array(N), seen = new Set<number>(), buildings: Building[] = [];
 let maxId = 0;
 for (const [k, b] of (raw.buildings as unknown[]).entries()) {
  if (!isObj(b)) corrupt(zh`第 ${k+1} 栋建筑数据无效`);
  const o = b as Raw, at = zh`建筑 #${String(o.id)}`;
  if (!int(o.id, 1, 2**31-1)) corrupt(zh`第 ${k+1} 栋建筑的 id 无效`);
  const id = o.id as number;
  if (seen.has(id)) corrupt(zh`建筑 id ${id} 重复`);
  seen.add(id); maxId = Math.max(maxId, id);
  if (typeof o.kind !== 'string' || !Object.hasOwn(specs, o.kind)) corrupt(zh`${at} 的类型「${String(o.kind)}」未知`);
  const maxSide = o.kind === 'airport' ? 6 : MAX_SIDE;
  if (!int(o.w, 1, maxSide) || !int(o.d, 1, maxSide)) corrupt(zh`${at} 的占地尺寸无效`);
  if (!int(o.x, 0, n-1) || !int(o.y, 0, n-1) || (o.x as number)+(o.w as number) > n || (o.y as number)+(o.d as number) > n) corrupt(zh`${at} 的占地超出地图`);
  if (!int(o.floors, 0, MAX_FLOORS)) corrupt(zh`${at} 的层数无效`);
  if (!int(o.color, 0, 255) || !int(o.variant, 0, 255)) corrupt(zh`${at} 的外观数据无效`);
  if (isLandmark(o.kind as Kind) && (o.w !== 3 || o.d !== 3)) corrupt(zh`${at} 的地标占地无效`);
  if (isLarge(o.kind as Kind) && (o.w !== 3 || o.d !== 3)) corrupt(zh`${at} 的大型设施占地无效`);
  if ((o.kind === 'station' || o.kind === 'pier' || o.kind === 'airport') && (o.w !== specs[o.kind].w || o.d !== specs[o.kind].d)) corrupt(zh`${at} 的客运设施占地无效`);
  if (o.kind === 'airport' && buildings.some(b => b.kind === 'airport')) corrupt(zh('地方小机场每座城市只能有一座'));
  if (isFreight(o.kind as Kind) && (o.w !== 3 || o.d !== 3)) corrupt(zh`${at} 的货运设施占地无效`);
  const kind = o.kind as Kind;
  if (kind === 'university') {
   if (o.w !== 4 || o.d !== 4) corrupt(zh`${at} 的大学占地无效`);
   if (buildings.some(b => b.kind === 'university')) corrupt(zh('大学每座城市只能有一座'));
  }
  if ((kind === 'library' || kind === 'nursery' || isCulture(kind) || isClean(kind)) && (o.w !== specs[kind].w || o.d !== specs[kind].d)) corrupt(zh`${at} 的街区设施占地无效`);
  if (isWaste(kind) && (o.w !== specs[kind].w || o.d !== specs[kind].d)) corrupt(zh`${at} 的垃圾设施占地无效`);
  for (const [key, allowed, cap] of [['trash', trashSource({ kind }), GARBAGE.trashCap], ['store', kind === 'garbage', GARBAGE.storeCap], ['recyclable', kind === 'garbage', typeof o.store === 'number' ? o.store : 0], ['fill', kind === 'landfill', GARBAGE.landfillCap]] as const) {
   if (o[key] !== undefined && (!allowed || !fin(o[key]) || (o[key] as number) < 0 || (o[key] as number) > cap)) corrupt(zh`${at} 的 ${key} 无效`);
  }
  if (o.kind === 'decor' && (!int(o.variant, 0, DECORS.length-1) || o.w !== 1 || o.d !== 1)) corrupt(zh`${at} 的装饰类型无效`);
  if (o.occ !== undefined && !(fin(o.occ) && (o.occ as number) >= 0 && (o.occ as number) <= 1)) corrupt(zh`${at} 的入住率无效`);
  if (o.edu !== undefined && !(fin(o.edu) && (o.edu as number) >= 0 && (o.edu as number) <= 1)) corrupt(zh`${at} 的受教育程度无效`);
  if (o.health !== undefined && !(fin(o.health) && (o.health as number) >= 0 && (o.health as number) <= 1)) corrupt(zh`${at} 的健康度无效`);
  if (o.thrivingDays !== undefined && (!hasShop(kind) || !int(o.thrivingDays, 0, MAX_THRIVING_DAYS))) corrupt(zh`${at} 的 ${'thrivingDays'} 无效`);
  let cleanAge: AgeShare | undefined;
  if (o.age !== undefined) {
   const rawAge = o.age;
   if (!Array.isArray(rawAge) || rawAge.length !== 3) return corrupt(zh`${at} 的年龄比例无效`);
   const [c, a, s] = rawAge as unknown[];
   if (!fin(c) || !fin(a) || !fin(s)) return corrupt(zh`${at} 的年龄比例无效`);
   if ((c as number) < 0 || (c as number) > 1 || (a as number) < 0 || (a as number) > 1 || (s as number) < 0 || (s as number) > 1) return corrupt(zh`${at} 的年龄比例无效`);
   const ageSum = (c as number) + (a as number) + (s as number);
   if (ageSum < 0.99 || ageSum > 1.01) return corrupt(zh`${at} 的年龄比例之和无效`);
   cleanAge = [c as number, a as number, s as number];
  }
  let cleanWealth: WealthTier | undefined;
  if (o.wealth !== undefined) {
   if (!isWealthTier(o.wealth)) return corrupt(zh`${at} 的富裕档位无效`);
   if (o.wealth !== 'mid') cleanWealth = o.wealth;
  }
  const x = o.x as number, y = o.y as number, w = o.w as number, d = o.d as number;
  for (let j = y; j < y+d; j++) for (let i = x; i < x+w; i++) {
   const c = j*n+i; if (grid[c]) corrupt(zh`${at} 与建筑 #${grid[c]} 占地重叠`); grid[c] = id;
  }
  if (terrain) {
   const base = terrain[y*n+x];
   for (let j = y; j < y+d; j++) for (let i = x; i < x+w; i++) {
    const t = terrain[j*n+i];
    if (t === WATER) corrupt(zh`${at} 建在水面上`);
    if (t !== base) corrupt(zh`${at} 跨越了不同高度的台地`);
   }
  }
  const clean: Building = { id, x, y, w, d, floors: o.floors as number, color: o.color as number, kind: o.kind as Kind, variant: o.variant as number };
  if (o.wild !== undefined) {
   if (kind !== 'tree' || w !== 1 || d !== 1 || o.wild !== true) corrupt(zh`${at} 的野生树木标记无效`);
   clean.wild = true;
  }
  if (o.occ !== undefined) clean.occ = o.occ as number;
  if (cleanAge) clean.age = cleanAge;
  if (cleanWealth) clean.wealth = cleanWealth;
  if (housesPeople(ZONE_OF[kind]) && o.edu !== undefined) clean.edu = o.edu as number;
  if (housesPeople(ZONE_OF[kind]) && o.health !== undefined) clean.health = o.health as number;
  if (o.trash !== undefined) clean.trash = o.trash as number;
  if (o.store !== undefined) clean.store = o.store as number;
  if (o.recyclable !== undefined) clean.recyclable = o.recyclable as number;
  if (o.fill !== undefined) clean.fill = o.fill as number;
  if (o.thrivingDays) clean.thrivingDays = o.thrivingDays as number;
  buildings.push(clean);
 }
 // A next id at or below an existing id would hand out duplicates; it is derived data, so it is repaired, not rejected.
 const nextId = int(raw.nextId, 1, 2**31-1) && (raw.nextId as number) > maxId ? raw.nextId as number : maxId+1;
 const out: CityData = { version: 1, size: n, roads, zones, buildings, nextId };
 if (terrain) out.terrain = terrain; if (open) out.open = open; if (land) out.land = land;
 if (cleanSavings && cleanSavings.byteLength > 0) out.savings = cleanSavings;
 if (raw.commute instanceof Uint8Array && raw.commute.length) out.commute = raw.commute;
 if (raw.workplaces !== undefined) {
  const bytes = raw.workplaces instanceof Uint8Array ? raw.workplaces.slice() : Array.isArray(raw.workplaces) && raw.workplaces.every(isByte) ? Uint8Array.from(raw.workplaces) : null;
  const list = bytes && unpackWorkplaces(bytes);
  if (!list || [...list.keys()].some(id => !seen.has(id))) corrupt(zh('工作单位数据无效'));
  if (bytes!.byteLength) out.workplaces = bytes!;
 }
 return out;
}
const MONTH_KEYS: (keyof MonthPoint)[] = ['day', 'pop', 'jobs', 'employed', 'jobless', 'stranded', 'income', 'upkeep', 'money', 'happiness', 'commute', 'food', 'fed', 'imports', 'exports'];
const DETAIL_NUMS = ['taxR', 'taxC', 'taxI', 'fares', 'rewards', 'roads', 'freight', 'trees', 'transit', 'loanInterest', 'loanRepay'] as const;
function checkFundingSpend(raw: unknown, field: string): FundingSpend {
 if (!isObj(raw)) return corrupt(zh`模拟状态 ${field} 无效`);
 for (const k of FUNDING_KEYS) if (!fin(raw[k]) || (raw[k] as number) < 0) corrupt(zh`模拟状态 ${field}.${k} 无效`);
 return Object.fromEntries(FUNDING_KEYS.map(k => [k, raw[k]])) as FundingSpend;
}
function checkMonthDetail(raw: unknown): MonthBreakdown {
 if (!isObj(raw)) return corrupt(zh('模拟状态 history.detail 无效'));
 for (const k of ['installments', 'reserveInterest', 'facilityPayroll'] as const) if (raw[k] !== undefined && (!fin(raw[k]) || (raw[k] as number) < 0)) corrupt(zh`模拟状态 history.detail.${k} 无效`);
 for (const k of DETAIL_NUMS) if (!fin(raw[k]) || (raw[k] as number) < 0) corrupt(zh`模拟状态 history.detail.${k} 无效`);
 if (raw.touristTax !== undefined && (!fin(raw.touristTax) || (raw.touristTax as number) < 0 || (raw.touristTax as number) > (raw.taxC as number))) corrupt(zh('模拟状态 history.detail.touristTax 无效'));
 const rl = raw.roadByLevel;
 if (!Array.isArray(rl) || (rl.length !== 3 && rl.length !== 4) || !rl.every(v => fin(v) && (v as number) >= 0)) return corrupt(zh('模拟状态 history.detail.roadByLevel 无效'));
 if (!isObj(raw.svc)) return corrupt(zh('模拟状态 history.detail.svc 无效'));
 for (const k of SERVICE_KINDS) if (!fin(raw.svc[k]) || (raw.svc[k] as number) < 0) corrupt(zh`模拟状态 history.detail.svc.${k} 无效`);
 const payroll = raw.facilityPayrollByCategory;
 if (payroll !== undefined && (!isObj(payroll) || [...SERVICE_KINDS, 'freight'].some(k => !fin(payroll[k]) || (payroll[k] as number) < 0))) corrupt(zh('模拟状态 history.detail 无效'));
 return {
  touristTax: fin(raw.touristTax) && (raw.touristTax as number) >= 0 ? raw.touristTax as number : 0,
  taxR: raw.taxR as number, taxC: raw.taxC as number, taxI: raw.taxI as number, fares: raw.fares as number, rewards: raw.rewards as number,
  roads: raw.roads as number, roadByLevel: rl.slice() as MonthBreakdown['roadByLevel'],
  svc: Object.fromEntries(SERVICE_KINDS.map(k => [k, (raw.svc as Raw)[k] as number])) as Record<ServiceKind, number>,
  freight: raw.freight as number, trees: raw.trees as number, transit: raw.transit as number,
  loanInterest: raw.loanInterest as number, loanRepay: raw.loanRepay as number,
  ...(raw.installments === undefined ? {} : { installments: raw.installments as number }),
  ...(raw.reserveInterest === undefined ? {} : { reserveInterest: raw.reserveInterest as number }),
  ...(raw.facilityPayroll === undefined ? {} : { facilityPayroll: raw.facilityPayroll as number }),
  ...(payroll === undefined ? {} : { facilityPayrollByCategory: payroll as NonNullable<MonthBreakdown['facilityPayrollByCategory']> }),
  ...(raw.funding === undefined ? {} : { funding: checkFundingSpend(raw.funding, 'history.detail.funding') }),
 };
}
function checkBuildingHistory(s: SimState) {
 const bad = () => corrupt(zh('模拟状态 building history 无效'));
 if (!isObj(s.buildingSums)) bad();
 for (const [id, sum] of Object.entries(s.buildingSums)) {
  if (!int(Number(id), 1, 1e9) || !isObj(sum) || !int(sum.days, 1, 30) || !fin(sum.turnover) || sum.turnover < 0 || !fin(sum.profit)
   || !Array.isArray(sum.raw) || sum.raw.length !== 3 || !sum.raw.every(v => fin(v) && v >= 0)) bad();
 }
 const m = s.buildingMonth;
 if (m === null) return;
 if (!isObj(m) || !int(m.day, 30, s.day) || m.day%30 !== 0 || m.label !== monthLabel(m.day-1) || !isObj(m.reports)) bad();
 const finiteTree = (v: unknown, depth = 0): boolean => {
  if (depth > 12) return false;
  if (typeof v === 'number') return fin(v);
  if (v && typeof v === 'object') return Object.values(v).every(x => finiteTree(x, depth+1));
  return v === null || v === undefined || typeof v === 'string' || typeof v === 'boolean';
 };
 for (const [id, value] of Object.entries(m.reports)) {
  if (!isObj(value) || !finiteTree({ ...value, commute: null })) bad();
  const r = value as unknown as BuildingReport;
  if (r.commute !== null && r.commute !== Infinity && !fin(r.commute)) bad();
  if (!int(r.id, 1, 1e9) || String(r.id) !== id || !Object.hasOwn(specs, r.kind) || typeof r.label !== 'string'
   || !['floors', 'occ', 'zone', 'residents', 'jobs', 'landValue', 'pollution', 'noise', 'happiness'].every(k => fin((value as unknown as Raw)[k]))
   || !isObj(r.coverage) || !SERVICE_KINDS.every(k => fin(r.coverage[k]))
   || !Array.isArray(r.why) || !r.why.every(w => typeof w === 'string') || !Array.isArray(r.goods)
   || ![r.books, r.transit, ...(r.facility ? [r.facility] : [])].every(rows => Array.isArray(rows) && rows.every(row => Array.isArray(row) && row.length === 2 && row.every(v => typeof v === 'string')))) bad();
  try { formatBuildingCard(r); } catch { bad(); }
 }
}

function checkRawFreight(raw: unknown, size: number): RawFreightState {
 const bad = () => corrupt(zh`模拟状态 ${'rawFreight'} 无效`);
 const limit = Number.MAX_SAFE_INTEGER, tiles = size*size;
 const amount = (v: unknown): v is number => typeof v === 'number' && v > 0 && v <= limit;
 if (!isObj(raw) || !int(raw.nextId, 1, limit) || !Array.isArray(raw.trucks) || !Array.isArray(raw.stock) || raw.stock.length > tiles) return bad();
 const nextId = raw.nextId as number, truckIds = new Set<number>(), factories = new Set<number>();
 const trucks = raw.trucks.map((value: unknown): RawTruck => {
  // Portable files store each truck as a compact row. Slot saves keep the simulation's object format.
  const row = Array.isArray(value) && value.length === 6
   ? { id: value[0], factory: value[1], commodity: value[2], amount: value[3], position: value[4], path: value[5] }
   : value;
  if (!isObj(row) || !int(row.id, 1, nextId-1) || !int(row.factory, 1, 2**31-1) || !amount(row.amount)) return bad();
  const { commodity, position } = row, id = row.id as number;
  const path = row.path instanceof Uint8Array ? unpackTruckPath(row.path, size) : row.path;
  if (truckIds.has(id) || (commodity !== 'food' && commodity !== 'daily' && commodity !== 'appl') ||
   !Array.isArray(path) || !path.length || path.length > tiles ||
   !path.every((tile, i) => int(tile, 0, tiles-1) && (!i || Math.abs(tile%size-path[i-1]%size)+Math.abs(Math.floor(tile/size)-Math.floor(path[i-1]/size)) === 1)) ||
   typeof position !== 'number' || !Number.isFinite(position) || position < 0 || position > path.length-1) return bad();
  truckIds.add(id);
  return { id, factory: row.factory as number, commodity, amount: row.amount, path, position };
 });
 const stock = raw.stock.map((row: unknown): RawFreightState['stock'][number] => {
  if (!isObj(row) || !int(row.factory, 1, 2**31-1) || !isObj(row.materials)) return bad();
  const factory = row.factory as number, materials: Materials = {};
  if (factories.has(factory)) return bad();
  factories.add(factory);
  for (const id of ['food', 'daily', 'appl'] as const) {
   const v = row.materials[id];
   if (v !== undefined) {
    if (!amount(v)) return bad();
    materials[id] = v;
   }
  }
  return { factory, materials };
 });
 return { nextId, trucks, stock };
}

function checkWorkshopFleet(raw: unknown, size: number): WorkshopFleet {
 const bad = () => corrupt(zh`模拟状态 ${'workshopFleet'} 无效`);
 const maxId=Number.MAX_SAFE_INTEGER, tiles=size*size, seen=new Set<number>(), stocks=new Set<number>();
 if (!isObj(raw) || !int(raw.nextId,1,maxId) || !Array.isArray(raw.trips) || !Array.isArray(raw.stock)) return bad();
 const nextId=raw.nextId as number;
 const trips=raw.trips.map((entry:unknown):FleetTrip=>{
  const t=Array.isArray(entry) && entry.length===14 ? {
   id:entry[0],owner:entry[1],factory:entry[2],target:entry[3],cargo:entry[4],commodity:entry[5],amount:entry[6],
   path:entry[7],loads:entry[8],drop:entry[9],position:entry[10],unloaded:entry[11],
   ...(entry[12]!==null || entry[13]!==null ? {dropAt:entry[12],freeAt:entry[13]} : {}),
  } : entry;
  if (!isObj(t) || !int(t.id,1,nextId-1) || !int(t.owner,1,2**31-1) || !int(t.factory,1,2**31-1) || !int(t.target,0,2**31-1)
    || (t.cargo!=='raw' && t.cargo!=='goods' && t.cargo!=='export') || !FLEET_COMMODITIES.some(k=>k===t.commodity)
    || !fin(t.amount) || Number(t.amount)<=0 || typeof t.unloaded!=='boolean' || seen.has(t.id as number)) return bad();
  const path=t.path instanceof Uint8Array ? unpackTruckPath(t.path,size,tiles*4) : t.path;
  if (!Array.isArray(path) || !path.length || path.length>tiles*4 || path[0]!==path.at(-1)
    || !path.every((tile,i)=>int(tile,0,tiles-1)&&(!i||Math.abs(tile%size-path[i-1]%size)+Math.abs(Math.floor(tile/size)-Math.floor(path[i-1]/size))===1))
    || !int(t.drop,0,path.length-1) || !fin(t.position) || Number(t.position)<0 || Number(t.position)>path.length-1
    || !Array.isArray(t.loads) || !t.loads.length || !t.loads.every(l=>isObj(l)&&int(l.at,0,t.drop as number)&&fin(l.amount)&&Number(l.amount)>0)) return bad();
  if (t.unloaded ? Number(t.position)<Number(t.drop) : Number(t.position)>Number(t.drop)) return bad();
  if ((t.freeAt!==undefined || t.dropAt!==undefined) &&
    (!fin(t.freeAt) || !fin(t.dropAt) || Number(t.dropAt)>Number(t.freeAt))) return bad();
  seen.add(t.id as number);
  return {...t,path} as FleetTrip;
 });
 const stock=raw.stock.map((s:unknown):WorkshopFleet['stock'][number]=>{
  if (!isObj(s) || !int(s.factory,1,2**31-1) || !isObj(s.goods) || stocks.has(s.factory as number)) return bad();
  const factory=s.factory as number, goods:Materials={};
  stocks.add(factory);
  for (const k of FLEET_COMMODITIES) {
   const v=s.goods[k];
   if (v===undefined) continue;
   if (!fin(v) || Number(v)<=0) return bad();
   goods[k]=v as number;
  }
  return {factory,goods};
 });
 let priorFlow: WorkshopFleet['priorFlow'];
 if (raw.priorFlow!==undefined) {
  const packed = raw.priorFlow instanceof Uint8Array ? raw.priorFlow : undefined;
  if (packed && (packed.byteLength%8 || packed.byteLength/8>tiles)) return bad();
  const view = packed && new DataView(packed.buffer, packed.byteOffset, packed.byteLength);
  const entries = view ? Array.from({ length: view.byteLength/8 }, (_,i) =>
   [view.getUint32(i*8,true),view.getFloat32(i*8+4,true)]) : raw.priorFlow;
  if (!Array.isArray(entries) || entries.length>tiles) return bad();
  let last=-1;
  priorFlow=entries.map((v:unknown):[number,number]=>{
   if (!Array.isArray(v) || v.length!==2 || !int(v[0],last+1,tiles-1) || !fin(v[1]) || v[1]<=0) return bad();
   last=v[0]; return [v[0],v[1]];
  });
 }
 let backlog: WorkshopFleet['backlog'];
 if (raw.backlog!==undefined) {
  if (!Array.isArray(raw.backlog)) return bad();
  backlog=raw.backlog.map((entry:unknown)=>{
   const o=Array.isArray(entry) && entry.length===5 ? {
    factory:entry[0],target:entry[1],commodity:entry[2],cargo:entry[3],amount:entry[4],
   } : entry;
   if (!isObj(o) || !int(o.factory,1,2**31-1) || (o.cargo!=='goods' && o.cargo!=='export')
     || !int(o.target,o.cargo==='goods' ? 1 : 0,o.cargo==='goods' ? 2**31-1 : 0) ||
     !FLEET_COMMODITIES.some(k=>k===o.commodity) || !fin(o.amount) || Number(o.amount)<=0) return bad();
   return {factory:o.factory,target:o.target,commodity:o.commodity,cargo:o.cargo,amount:o.amount} as NonNullable<WorkshopFleet['backlog']>[number];
  });
 }
 return {nextId,trips,stock,...(backlog?.length ? {backlog} : {}),...(priorFlow ? {priorFlow} : {})};
}

function packFleetFlow(flow: NonNullable<WorkshopFleet['priorFlow']>) {
 const bytes = new Uint8Array(flow.length*8), view = new DataView(bytes.buffer);
 flow.forEach(([tile,value],i) => { view.setUint32(i*8,tile,true); view.setFloat32(i*8+4,value,true); });
 return bytes;
}

function settleLegacyTrucks(freight: RawFreightState) {
 const stock=new Map(freight.stock.map(s=>[s.factory,s.materials]));
 for (const t of freight.trucks) {
  const materials=stock.get(t.factory) ?? {};
  materials[t.commodity]=(materials[t.commodity] ?? 0)+t.amount;
  stock.set(t.factory,materials);
 }
 return {nextId:freight.nextId,trucks:[],stock:[...stock].map(([factory,materials])=>({factory,materials}))};
}

// A truck path stores its first tile and the edge count, then four directions per byte.
function packTruckPath(path: number[], size: number) {
 const edges = path.length-1, bytes = new Uint8Array(8+Math.ceil(edges/4)), view = new DataView(bytes.buffer);
 view.setUint32(0, path[0], true); view.setUint32(4, edges, true);
 for (let i = 0; i < edges; i++) {
  const delta = path[i+1]-path[i], direction = delta === -1 ? 0 : delta === 1 ? 1 : delta === -size ? 2 : 3;
  bytes[8+(i>>2)] |= direction<<((i%4)*2);
 }
 return bytes;
}
function unpackTruckPath(bytes: Uint8Array, size: number, limit = size*size) {
 if (bytes.length < 8) return null;
 const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), edges = view.getUint32(4, true);
 if (edges >= limit || bytes.length !== 8+Math.ceil(edges/4)) return null;
 const path = [view.getUint32(0, true)];
 const delta = [-1, 1, -size, size];
 for (let i = 0; i < edges; i++) {
  const direction = (bytes[8+(i>>2)]>>((i%4)*2))&3;
  path.push(path[i]+delta[direction]);
 }
 return path;
}

function checkSim(raw: unknown, size: number, legacyFreight: boolean): SimState {
 if (!isObj(raw)) return corrupt(zh('模拟状态缺失'));
 const blocks = Math.ceil(size/BLOCK)**2, names = raw.districtNames;
 if (!Array.isArray(names) || names.length > blocks) corrupt(zh('街区名称数据无效'));
 const districtNames: DistrictName[] = [], seen = new Set<number>();
 for (const d of names as unknown[]) {
  if (!isObj(d) || !int(d.block, 0, blocks-1) || typeof d.name !== 'string' || !d.name || cleanDistrictName(d.name) !== d.name || seen.has(d.block as number)) return corrupt(zh('街区名称数据无效'));
  districtNames.push({ block: d.block as number, name: d.name }); seen.add(d.block as number);
 }
 if (raw.installments !== undefined && (!Array.isArray(raw.installments) || !raw.installments.every(isObj))) corrupt(zh('模拟状态 installments 无效'));
 if (!isObj(raw.funding) || !FUNDING_KEYS.every(k => isFundingChoice(k, (raw.funding as Raw)[k]))) corrupt(zh('模拟状态 funding 无效'));
 const fundingBook = checkFundingSpend(raw.fundingBook, 'fundingBook');
 for (const k of ['taxes', 'ledger', 'demand', 'food', 'daily', 'appl', 'trade'] as const) if (raw[k] !== undefined && !isObj(raw[k])) corrupt(zh`模拟状态 ${k} 无效`);
 if (raw.lines !== undefined && (!Array.isArray(raw.lines) || !raw.lines.every(isObj) || raw.lines.length > MAX_LINES)) corrupt(zh('模拟状态 lines 无效'));
 const rawFreight = checkRawFreight(raw.rawFreight, size);
 const workshopFleet = checkWorkshopFleet(raw.workshopFleet,size);
 const s = forThisLanguage(upgradeState(structuredClone({ ...dropWishes(raw), rawFreight:legacyFreight ? settleLegacyTrucks(rawFreight) : rawFreight, workshopFleet }) as Partial<SimState>)), bad = (what: string) => corrupt(zh`模拟状态 ${what} 无效`);
 s.districtNames = districtNames;
 checkBuildingHistory(s);
 s.fundingBook = fundingBook;
 if (!int(s.busRiders, 0, s.riders)) bad('busRiders');
 if (s.ledger.funding !== undefined) s.ledger.funding = checkFundingSpend(s.ledger.funding, 'ledger.funding');
 delete (s as Raw).needsFrom;
 if (!int(s.day, 0, 1e9)) bad('day');
 if (s.monthStats !== null) {
  const m = s.monthStats;
  if (!isObj(m) || !int(m.day, 30, s.day) || m.day % 30 !== 0 || !Array.isArray(m.industry) || m.industry.length !== 3) bad('monthStats');
  for (const [i, id] of (['food', 'daily', 'appl'] as const).entries()) {
   const r = m.industry[i];
   if (!isObj(r) || r.id !== id || (r.layer !== CHAIN_LAYER[id] && r.layer !== 'traffic')) bad('monthStats.industry');
   if (r.name !== CHAINS[i].words.name || r.unit !== CHAINS[i].words.unit) bad('monthStats.label');
   for (const k of ['name', 'unit', 'rawName', 'goodsName', 'shortText'] as const) if (typeof r[k] !== 'string' || r[k].length > 500) bad('monthStats.text');
   for (const k of ['fed', 'rawLocal', 'rawIn', 'rawOut', 'local', 'proc', 'imported', 'exported', 'sold', 'want'] as const) if (!fin(r[k]) || r[k] < 0) bad('monthStats.number');
   if (r.fed > 1 || (r.short !== null && !['poor','shops','freight','raw','proc','cutoff','broke','out'].includes(r.short))) bad('monthStats.short');
   if (!Array.isArray(r.nodes) || r.nodes.length !== 6) bad('monthStats.nodes');
   for (const [j, stage] of [...STAGES, 'export'].entries()) {
    const n = r.nodes[j];
    if (!isObj(n) || n.stage !== stage || typeof n.label !== 'string' || n.label.length > 100 || !fin(n.value) || n.value < 0 || (n.capacity !== null && (!fin(n.capacity) || n.capacity < 0)) || typeof n.short !== 'boolean') bad('monthStats.nodes');
   }
  }
  const text = (v: unknown, max = 500) => typeof v === 'string' && v.length <= max;
  const positive = (v: unknown) => typeof v === 'number' && fin(v) && v >= 0;
  const ratio = (v: unknown) => positive(v) && (v as number) <= 1;
  const numbers = (v: unknown, keys: readonly string[]) => isObj(v) && keys.every(k => positive(v[k]));
  const spot = (v: unknown) => numbers(v, ['x','y','w','d','tx','ty','tiles']) && isObj(v) && (v.id === undefined || int(v.id, 1, 2**31-1));
  const p = m.people;
  if (!numbers(p, ['pop','jobs','employed','jobless','happiness','commute','movedIn','movedOut']) || !ratio(p.happiness)) bad('monthStats.people');
  if (!Array.isArray(p.reasons) || p.reasons.length > NEED_KINDS.length || !p.reasons.every(r => isObj(r) && NEED_KINDS.includes(r.kind) && text(r.label) && positive(r.count))) bad('monthStats.people.reasons');
  if (!Array.isArray(p.needs) || p.needs.length !== NEED_KINDS.length) bad('monthStats.people.needs');
  for (const [i, kind] of NEED_KINDS.entries()) {
   const n = p.needs[i];
   if (!isObj(n) || n.kind !== kind || !text(n.label) || !text(n.desc) || !ratio(n.score) || typeof n.hasPop !== 'boolean') bad('monthStats.people.needs');
   if (n.worst !== null && (!isObj(n.worst) || !text(n.worst.name) || !ratio(n.worst.score) || !positive(n.worst.pop) || !spot(n.worst.spot))) bad('monthStats.people.worst');
  }
  if (!numbers(m.wealth, ['poor','mid','rich','pop','avgSavings'])) bad('monthStats.wealth');
  if (!isObj(m.age) || !positive(m.age.pop) || !Array.isArray(m.age.share) || m.age.share.length !== 3 || !m.age.share.every(ratio)) bad('monthStats.age');
  if (!Array.isArray(m.services) || m.services.length !== SERVICE_KINDS.length) bad('monthStats.services');
  for (const [i, kind] of SERVICE_KINDS.entries()) {
   const r = m.services[i];
   if (!numbers(r, ['count','covered','total','budget','upkeep']) || r.kind !== kind || !text(r.label) || r.layer !== SVC_LAYER[kind]) bad('monthStats.services');
   for (const k of ['demand','capacity','loadResidents'] as const) if (r[k] !== null && !positive(r[k])) bad('monthStats.services.capacity');
   if (r.share !== null && !ratio(r.share)) bad('monthStats.services.share');
   if (r.worst !== null && (!isObj(r.worst) || !text(r.worst.name) || !positive(r.worst.lackPop) || !spot(r.worst.spot))) bad('monthStats.services.worst');
  }
  const g = m.garbage;
  if (!numbers(g, ['generated','collected','processed','stored','remaining']) || !Array.isArray(g.facilities) || g.facilities.length > 100000) bad('monthStats.garbage');
  const ids = new Set<number>();
  for (const f of g.facilities) {
   if (!isObj(f) || !int(f.id, 1, 2**31-1) || ids.has(f.id) || !text(f.label) || !Array.isArray(f.rows) || f.rows.length > 10 || !f.rows.every(r => Array.isArray(r) && r.length === 2 && r.every(v => text(v)))) bad('monthStats.garbage.facilities');
   ids.add(f.id);
  }
 }
 if (!isObj(s.yearFlow)) bad('yearFlow');
 for (const k of ['movedIn', 'movedOut', 'movedWithin', 'borrowed', 'earlyRepaid'] as const) if (!fin(s.yearFlow[k]) || s.yearFlow[k] < 0) bad(`yearFlow.${k}`);
 if (!int(s.yearSeen, -1, 1e9)) bad('yearSeen');
 for (const k of ['yearReport', 'yearPrev'] as const) {
  const r = s[k];
  if (r === null) continue;
  if (!isObj(r)) bad(k);
  for (const field of ['day', 'births', 'entrants', 'grewUp', 'left', 'movedIn', 'movedOut', 'population', 'income', 'spend', 'borrowed', 'repaid', 'months'] as const) if (!fin(r![field]) || r![field] < 0) bad(`${k}.${field}`);
  if (r!.movedWithin !== undefined && (!fin(r!.movedWithin) || r!.movedWithin < 0)) bad(`${k}.movedWithin`);
  if (!int(r!.day, 0, 1e9) || !int(r!.months, 0, 12)) bad(k);
  for (const field of ['biggestIncome', 'biggestSpend'] as const) {
   const category = r![field];
   if (!isObj(category) || typeof category.label !== 'string' || category.label.length > 40 || !fin(category.amount) || category.amount < 0) bad(`${k}.${field}`);
  }
 }
 for (const k of ['money', 'pop', 'jobs', 'lastIncome', 'lastUpkeep', 'commute', 'happiness', 'budget'] as const) if (!fin(s[k])) bad(k);
 if (!int(s.rng, -(2**31), 2**31-1)) bad('rng');
 if (s.pop < 0 || s.jobs < 0 || s.commute < 0) bad(zh('人口 / 岗位 / 通勤'));
 if (s.happiness < 0 || s.happiness > 1) bad('happiness');
 if (raw.sorting !== undefined && typeof raw.sorting !== 'boolean') bad('sorting');
 if (s.budget <= 0 || s.budget > 3) bad('budget');
 if (raw.budgets !== undefined && !isObj(raw.budgets)) bad('budgets');
 for (const k of SERVICE_KINDS) { const v = s.budgets[k]; if (!fin(v) || v <= 0 || v > 3) bad(`budgets.${k}`); }
 if (raw.popFlow !== undefined && !isObj(raw.popFlow)) bad('popFlow');
 if (!fin(s.popFlow.movedIn) || s.popFlow.movedIn < 0) bad('popFlow.movedIn');
 if (!fin(s.popFlow.movedOut) || s.popFlow.movedOut < 0) bad('popFlow.movedOut');
 if (!fin(s.popFlow.movedWithin) || s.popFlow.movedWithin < 0) bad('popFlow.movedWithin');
 if (!isObj(s.popFlow.reasons)) bad('popFlow.reasons');
 for (const k of NEED_KINDS) if (!fin(s.popFlow.reasons[k]) || s.popFlow.reasons[k] < 0) bad(`popFlow.reasons.${k}`);
 if (raw.popYear !== undefined && !isObj(raw.popYear)) bad('popYear');
 if (!int(s.popYear.day, -1, 1e9)) bad('popYear.day');
 for (const k of ['births', 'grewUp', 'left'] as const) if (!fin(s.popYear[k]) || s.popYear[k] < 0) bad(`popYear.${k}`);
 for (const k of ['r', 'c', 'i'] as const) { if (!fin(s.taxes[k]) || s.taxes[k] < 0 || s.taxes[k] > 100) bad(`taxes.${k}`); if (!fin(s.demand[k])) bad(`demand.${k}`); }
 if (!isTaxes(s.taxes)) bad('taxes');
 for (const k of ['tax', 'roads', 'services', 'trees', 'imports', 'exports', 'fares', 'transit', 'taxR', 'wages', 'loanInterest', 'loanRepay'] as const) if (!fin(s.ledger[k]) || s.ledger[k] < 0) bad(`ledger.${k}`);
 if (raw.econ !== undefined && !isObj(raw.econ)) bad('econ');
 for (const [k, v] of Object.entries(s.econ)) if (!fin(v) || (k !== 'profit' && v < 0)) bad(`econ.${k}`);
 if (raw.freight !== undefined && !isObj(raw.freight)) bad('freight');
 for (const [k, v] of Object.entries(s.freight)) if (!fin(v) || v < 0) bad(`freight.${k}`);
 if (raw.book !== undefined && !isObj(raw.book)) bad('book');
 for (const k of ['r', 'b', 'w'] as const) if (!fin(s.book[k]) || s.book[k] < 0) bad(`book.${k}`);
 if (!int(s.book.days, 0, 1e9)) bad('book.days');
 if (!int(s.book.transitDays, 0, Math.min(30, s.book.days))) bad('book.transitDays');
 if (!int(s.book.ridersSum, 0, Number.MAX_SAFE_INTEGER) || (!s.book.transitDays && s.book.ridersSum)) bad('book.ridersSum');
 if (!isObj(s.book.boardingsSum) || Object.entries(s.book.boardingsSum).some(([k, v]) =>
  !/^(bus|tram|ferry|metro):[1-9]\d*$/.test(k) || !int(v, 1, s.book.ridersSum))) bad('book.boardingsSum');
 for (const k of ['fareIncomeSum', 'fareSubsidySum'] as const) if (!fin(s.book[k]) || s.book[k] < 0 || (!s.book.transitDays && s.book[k])) bad(`book.${k}`);
 if (raw.bookMore !== undefined && !isObj(raw.bookMore)) bad('bookMore');
 for (const k of ['c', 'i', 'rewards'] as const) if (!fin(s.bookMore[k]) || s.bookMore[k] < 0) bad(`bookMore.${k}`);
 for (const k of ['farm', 'mill', 'forest', 'lab'] as const) if (!fin(s.demand[k])) bad(`demand.${k}`);
 for (const c of ['food', 'daily', 'appl'] as const) {
  for (const k of FLOW_KEYS) if (!fin(s[c][k]) || s[c][k] < 0) bad(`${c}.${k}`);
  const unaffordable = s[c].unaffordable;
  if (unaffordable !== undefined && (!fin(unaffordable) || unaffordable < 0)) bad(`${c}.unaffordable`);
  if (!fin(s[c].fed) || s[c].fed < 0 || s[c].fed > 1) bad(`${c}.fed`);
 }
 for (const k of ['imports', 'exports'] as const) if (!fin(s.trade[k]) || s.trade[k] < 0) bad(`trade.${k}`);
 if (!int(s.milestone, 0, MILESTONES.length-1)) bad('milestone');
 if (!int(s.historyFrom, 0, 1e9)) bad('historyFrom');
 if (!Array.isArray(s.history)) bad('history');
 // Only the last HISTORY_MONTHS are kept; a longer list (hand-edited file) is trimmed, not rejected.
 s.history = s.history.slice(-HISTORY_MONTHS).map((p: unknown) => {
  if (!isObj(p)) return bad('history');
  for (const k of MONTH_KEYS) if (!fin(p[k])) bad(`history.${k}`);
  const out = Object.fromEntries(MONTH_KEYS.map(k => [k, p[k]])) as MonthPoint;
  if (p.detail !== undefined) out.detail = checkMonthDetail(p.detail);
  return out;
 });
 if (typeof s.cityName !== 'string' || s.cityName.length > 24) bad('cityName');
 if (!Array.isArray(s.goalsDone) || !s.goalsDone.every(id => typeof id === 'string')) bad('goalsDone');
 s.goalsDone = [...new Set(s.goalsDone)];
 if (s.facade !== 0 && s.facade !== 1) bad('facade');
 if (!fin(s.moodBoost) || s.moodBoost < 0 || s.moodBoost > 1) bad('moodBoost');
 if (!int(s.migrants, 0, 1e9)) bad('migrants');
 if (!int(s.movedIn, 0, 1e9)) bad('movedIn');
 if (!int(s.riders, 0, 1e9)) bad('riders');
 const ids = new Set<number>();
 s.lines = s.lines.map(l => {
  if (!int(l.id, 1, 1e6) || ids.has(l.id)) bad('lines.id'); ids.add(l.id);
  if (typeof l.name !== 'string' || l.name.length > 24) bad('lines.name');
  if (!int(l.color, 0, 0xffffff)) bad('lines.color');
  if (!Array.isArray(l.stops) || l.stops.length > MAX_LINE_STOPS || !l.stops.every(id => int(id, 1, 2**31-1))) bad('lines.stops');
  if (l.vehicles !== undefined && !int(l.vehicles, 1, MAX_VEHICLES)) bad('lines.vehicles');
  if (l.mode !== undefined && l.mode !== 'tram' && l.mode !== 'ferry' && l.mode !== 'metro') bad('lines.mode');
  const out: BusLine = { id: l.id, name: l.name, color: l.color, stops: [...l.stops] };
  if (l.vehicles !== undefined) out.vehicles = l.vehicles;
  if (l.riderDays !== undefined) {
   if (!int(l.riderDays, 0, 7)) bad('lines.riderDays');
   out.riderDays = l.riderDays;
  }
  if (l.stopEditDay !== undefined) {
   if (!int(l.stopEditDay, 0, s.day)) bad('lines.stopEditDay');
   out.stopEditDay = l.stopEditDay;
  }
  if (l.mode === 'tram' || l.mode === 'ferry' || l.mode === 'metro') out.mode = l.mode;
  return out;
 });
 if (!Array.isArray(s.lanes) || !s.lanes.every(i => int(i, 0, 2**31-1))) bad('lanes');
 s.lanes = [...new Set(s.lanes)].sort((a, b) => a-b);
 if (!Array.isArray(s.tracks) || !s.tracks.every(i => int(i, 0, 2**31-1))) bad('tracks');
 s.tracks = [...new Set(s.tracks)].sort((a, b) => a-b);
 if (!Array.isArray(s.tunnels) || !s.tunnels.every(i => int(i, 0, 2**31-1))) bad('tunnels');
 s.tunnels = [...new Set(s.tunnels)].sort((a, b) => a-b);
 // Like nextId: derived, so repaired rather than rejected.
 if (!int(s.nextLine, 1, 1e6) || [...ids].some(id => id >= s.nextLine)) s.nextLine = Math.max(0, ...ids)+1;
 if (!Array.isArray(s.streets)) bad('streets');
 s.streets = s.streets.map(p => {
  if (!int(p.at, 0, 2**31-1) || (p.axis !== 'x' && p.axis !== 'y') || typeof p.name !== 'string' || !p.name.length || p.name.length > 16) bad('streets');
  return { at: p.at, axis: p.axis, name: p.name };
 });
 if (!Array.isArray(s.festLast) || s.festLast.length !== FESTIVALS.length || !s.festLast.every(v => int(v, 0, 1e9))) bad('festLast');
 if (!int(s.festGain, 0, 1e12)) bad('festGain');
 for (const k of ['tourists', 'touristTax', 'festTourists'] as const) if (!fin(s[k]) || s[k] < 0) bad(k);
 if (s.free !== 0 && s.free !== 1) bad('free');
 if (typeof s.challenge !== 'string' || (s.challenge && !isChallengeId(s.challenge))) bad('challenge');
 if (s.challenge && s.free) bad('challenge');
 if (!int(s.chMonths, 0, 1e7) || (!s.challenge && s.chMonths)) bad('chMonths');
 if (s.chDone !== 0 && s.chDone !== 1 || (!s.challenge && s.chDone)) bad('chDone');
 if (s.scenario !== '' && (!isScenarioId(s.scenario) || s.challenge)) bad('scenario');
 if (!int(s.scenarioStage, 0, isScenarioId(s.scenario) ? SCENARIOS[s.scenario].goals.length : 0)) bad('scenarioStage');
 if (raw.loans !== undefined && !Array.isArray(raw.loans)) bad('loans');
 if (!Array.isArray(s.loans) || s.loans.length > MAX_ACTIVE_LOANS) bad('loans');
 if (!Array.isArray(s.installments)) bad('installments');
 const planIds = new Set<number>();
 s.installments = s.installments.map(p => {
  if (!isObj(p) || !int(p.id, 1, 1e9) || planIds.has(p.id as number)) bad('installments.id');
  planIds.add(p.id as number);
  if (typeof p.label !== 'string' || !p.label.length || p.label.length > 80) bad('installments.label');
  if (!int(p.total, 1, 1e9) || !int(p.remaining, 1, p.total as number) || !int(p.monthsLeft, 1, 12)) bad('installments.amount');
  return { id: p.id as number, label: p.label as string, total: p.total as number, remaining: p.remaining as number, monthsLeft: p.monthsLeft as number };
 });
 if (!int(s.nextInstallmentId, 1, 1e9) || [...planIds].some(id => id >= s.nextInstallmentId)) bad('nextInstallmentId');
 for (const key of ['installments', 'reserveInterest'] as const) {
  if (s.ledger[key] !== undefined && (!fin(s.ledger[key]) || s.ledger[key]! < 0)) bad(`ledger.${key}`);
 }
 const loanIds = new Set<number>();
 s.loans = s.loans.map(l => {
  if (!isObj(l)) bad('loans');
  if (!int(l.id, 1, 1e9) || loanIds.has(l.id as number)) bad('loans.id');
  loanIds.add(l.id as number);
  if (typeof l.tier !== 'string' || !LOAN_TIER_ORDER.includes(l.tier as LoanTier)) bad('loans.tier');
  const spec = LOAN_TIERS[l.tier as LoanTier];
  if (!int(l.remaining, 1, spec.principal)) bad('loans.remaining');
  if (!int(l.monthsLeft, 1, spec.months)) bad('loans.monthsLeft');
  if (!int(l.borrowedDay, 0, 1e9)) bad('loans.borrowedDay');
  return { id: l.id as number, tier: l.tier as LoanTier, remaining: l.remaining as number, monthsLeft: l.monthsLeft as number, borrowedDay: l.borrowedDay as number };
 });
 if (!int(s.nextLoanId, 1, 1e9) || [...loanIds].some(id => id >= s.nextLoanId)) {
  s.nextLoanId = Math.max(0, ...loanIds) + 1;
 }
 if (!isObj(s.austerity)) bad('austerity');
 if (typeof s.austerity.active !== 'boolean') bad('austerity.active');
 if (!int(s.austerity.deficitMonths, 0, 1e9)) bad('austerity.deficitMonths');
 s.austerity = { active: s.austerity.active, deficitMonths: s.austerity.deficitMonths };
 return s;
}
// Migrate and check a raw save. Throws SaveContentError ('version' for a newer game, 'corrupt' otherwise); never returns
// something City.from could choke on.
export function readSave(raw: unknown): SaveGame {
 const m = migrate(raw), gateFix = versionOf(raw) < 5;
 const savedAt = fin(m.savedAt) ? m.savedAt as number : 0;
 const city = checkCity(m.city), size = city.size ?? LEGACY_SIZE, sim = checkSim(m.sim, size, versionOf(raw)<67);
 if (sim.tunnels.some(i => i >= size*size)) corrupt(zh('模拟状态 tunnels 无效'));
 return { city, sim, savedAt, ...(gateFix ? { gateFix } : {}) };
}
// The city a save loads into; older, smaller maps are centred (City.from). A save from before city gates gets its free road
// to the map edge here, after centring, so it lands on the real edge; linked: the road tiles laid (0 when none were needed).
export function loadCity(g: SaveGame, minSize: number) {
 const city = City.from(g.city, minSize);
 const from = g.city.size ?? LEGACY_SIZE, offset = (city.size-from)>>1, wide = Math.ceil(from/BLOCK);
 const names = new Map<number, DistrictName>();
 for (const { block, name } of g.sim.districtNames) {
  const x = (block%wide)*BLOCK, y = Math.floor(block/wide)*BLOCK;
  const at = city.blockOf(offset+(x+Math.min(x+BLOCK, from))/2, offset+(y+Math.min(y+BLOCK, from))/2);
  if (!names.has(at)) names.set(at, { block: at, name });
 }
 const oldFreight = g.sim.rawFreight;
 const shift = (tile:number)=>(Math.floor(tile/from)+offset)*city.size+tile%from+offset;
 const rawFreight = offset ? { ...oldFreight, trucks: oldFreight.trucks.map(t => ({...t,path:t.path.map(shift)})) } : oldFreight;
 const fleet=g.sim.workshopFleet, workshopFleet:WorkshopFleet=offset ? {...fleet,trips:fleet.trips.map(t=>({...t,path:t.path.map(shift)})),
  ...(fleet.priorFlow ? {priorFlow:fleet.priorFlow.map(([tile,flow]):[number,number]=>[shift(tile),flow])} : {})} : fleet;
 return { city, rawFreight, workshopFleet, districtNames: [...names.values()], linked: g.gateFix ? connectToEdge(city) : 0 };
}

// File export: JSON, with each Uint8Array written as { "$bytes": "<base64>" } so the file stays text and round-trips exactly.
const B64 = '$bytes';
const INF = '$infinity';
function toBase64(u: Uint8Array) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i+0x8000)); return btoa(s); }
function fromBase64(s: string) { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; }
// album (#83): the city's growth album rides along only when the player asks; it sits beside the versioned save content, so
// SAVE_VERSION is unchanged and older games simply ignore it.
export function encodeSaveFile(g: SaveGame, album?: AlbumPhoto[]): string {
 const out = toStored(g), size = g.city.size ?? LEGACY_SIZE, freight = g.sim.rawFreight;
 const trucks = freight.trucks.map(t => [t.id, t.factory, t.commodity, t.amount, t.position, packTruckPath(t.path, size)]);
 const fleet=g.sim.workshopFleet, trips=fleet.trips.map(t=>[
  t.id,t.owner,t.factory,t.target,t.cargo,t.commodity,t.amount,packTruckPath(t.path,size),t.loads,t.drop,t.position,t.unloaded,t.dropAt ?? null,t.freeAt ?? null,
 ]);
 const backlog=fleet.backlog?.map(o=>[o.factory,o.target,o.commodity,o.cargo,o.amount]);
 const workshopFleet = { ...fleet, trips, backlog, priorFlow: fleet.priorFlow && packFleetFlow(fleet.priorFlow) };
 const payload = { ...out, sim: { ...out.sim, rawFreight: { ...freight, trucks }, workshopFleet }, ...(album?.length ? { album } : {}) };
 return JSON.stringify(payload, (_k, v) => v instanceof Uint8Array ? { [B64]: toBase64(v) } : v === Infinity ? { [INF]: true } : v);
}
export function decodeSaveFile(text: string): SaveGame & { album?: AlbumPhoto[] } {
 let raw: unknown;
 try {
  raw = JSON.parse(text, (_k, v) => {
   if (isObj(v) && v[INF] === true && Object.keys(v).length === 1) return Infinity;
   if (isObj(v) && typeof v[B64] === 'string' && Object.keys(v).length === 1) {
    try { return fromBase64(v[B64] as string); } catch { return corrupt(zh('二进制字段编码损坏')); }
   }
   return v;
  });
 } catch (e) { if (e instanceof SaveContentError) throw e; return corrupt(zh('文件不是有效的 JSON（可能不完整）')); }
 const g = readSave(raw), album = isObj(raw) ? checkAlbum(raw.album) : [];
 return album.length ? { ...g, album } : g;
}
export const saveFileName = (g: SaveGame, now = new Date()) => {
 const p = (n: number) => String(n).padStart(2, '0');
 return `dreamcity-${now.getFullYear()}${p(now.getMonth()+1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}-day${g.sim.day}.json`;
};
