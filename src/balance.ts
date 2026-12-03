// Density balance scenarios (#27): the same district with only the housing type changed, run for months and measured.
// Pure and deterministic; used by tests and by `npm run balance` to print the before/after numbers.
import { zh } from './i18n';
import { createEmpty, City, ZONE_OF, housesPeople, roadLine, specs, type Building, type Kind, type Zone, type ServiceKind } from './core';
import { newState, step, analyze, census, effectiveCoverage, roadDistance, utilitySupply, uses, SERVICES, UTILITY_CAPACITY, transitUpkeep, maxFloors, seedRawSupplies, type SimState } from './sim';
import { LARGE, isLarge, largeOf, serviceOf } from './large';
import { ageSummary, defaultAgeOf } from './age';
import { creditLimit, borrowCheck, LOAN_TIERS, type LoanTier } from './loans';
import { applyEdit } from './edits';
import { FUNDING_KEYS, noFundingSpend } from './funding';
import { WASTE, isWaste, garbageGeneration, trashSource, type WasteKind } from './garbage';
import { colorsOf, STOP_KIND, TRACK, TUNNEL, MODES, transitFares, type ModeKind } from './transit';
import { ledgerReport } from './ledger';
import { carCapacity } from './traffic';

export type TransitSetup = 'bus' | 'tram' | 'metro';
export const TRANSIT_POPULATIONS = [2000, 5000, 8000] as const;
export const TRANSIT_SETUPS: TransitSetup[] = ['bus', 'tram', 'metro'];
export const TRANSIT_SETUP_NAMES: Record<TransitSetup, string> = { bus: zh('只有公交'), tram: zh('加电车'), metro: zh('加地铁') };

export function transitDistrict(population: number, setup: TransitSetup) {
 if (!Number.isInteger(population) || population < 1 || population > 8800) throw new RangeError('population must be 1..8800');
 const city = new City(128), sim = newState(31), n = city.size;
 for (let y = 16; y <= 88; y += 8) for (let x = 16; x <= 104; x++) city.roads[y*n+x] = 1;
 for (let x = 16; x <= 104; x += 8) for (let y = 16; y <= 88; y++) city.roads[y*n+x] = 1;
 for (let x = 104; x < n; x++) city.roads[48*n+x] = 1;
 const feeders = [24, 48, 72, 96].map(x => [17, 33, 49, 65, 81].map(y => [x+1, y] as [number, number]));
 const busLots = feeders.flat();
 const xs = [18, 21, 26, 29, 34, 37, 42, 45, 50, 53, ...(population > 8000 ? [58] : [])];
 const homes = xs.length*10, floors = Math.min(5, Math.ceil(population/(homes*16))); let home = 0;
 for (let y = 17; y <= 89; y += 8) for (const x of xs) {
  const b = city.place('home', x, y, 0, 0, { w: 2, d: 2, floors })!;
  b.occ = (Math.floor(population/homes)+(home++ < population%homes ? 1 : 0))/(16*floors);
 }
 for (const y of [33, 35, 37, 73, 75, 77]) for (const x of [65, 67, 69, 73, 75, 77, 81, 83, 85, 89, 91, 93, 97, 99, 101]) {
  if (busLots.some(([sx, sy]) => sx >= x && sx < x+2 && sy >= y && sy < y+2)) continue;
  // Staffed shops need most of the district's workforce: two retail lots for every workshop lot.
  const kind = x%8 !== 3 ? 'shop' : 'factory', floors = maxFloors({ kind, w: 2, d: 2 });
  const b = city.place(kind, x, y, 0, 0, { w: 2, d: 2, floors })!;
  b.occ = Math.min(1, population/8000);
 }
 for (const y of [19, 43, 83]) for (const x of [18, 42, 66, 90]) {
  city.place('utility', x, y); city.place('school', x+3, y); city.place('clinic', x, y+3); city.place('park', x+3, y+3);
 }
 const vehicles = Math.max(2, Math.ceil(population/2000));
 const add = (mode: ModeKind, points: [number, number][]) => {
  const id = sim.nextLine++, stops = points.map(([x, y]) => {
   const b = city.place(STOP_KIND[mode], x, y);
   if (!b) throw new Error(`occupied transit stop: ${x},${y}`);
   return b.id;
  });
  sim.lines.push({ id, name: `${MODES[mode].name} ${id}`, color: colorsOf(mode)[id%6], stops, vehicles, ...(mode === 'bus' ? {} : { mode }) });
 };
 for (const stops of feeders) add('bus', stops);
 for (const y of [32, 72]) {
  const mode = setup === 'bus' ? 'bus' : 'tram';
  add(mode, [18, 26, 34, 42, 50, 58, 66, 74, 82, 90, 98].map(x => [x, y-1]));
  if (mode === 'tram') for (let x = 18; x <= 98; x++) sim.tracks.push(y*n+x);
  if (setup === 'metro') {
   add('metro', [22, 38, 54, 70, 86, 102].map(x => [x, y-2]));
   for (let x = 22; x <= 102; x++) sim.tunnels.push((y-2)*n+x);
  }
 }
 sim.tracks.sort((a, b) => a-b); sim.tunnels.sort((a, b) => a-b);
 const counts = census(city);
 sim.pop = counts.pop; sim.jobs = counts.cJobs+counts.iJobs; sim.money = 1_000_000; sim.milestone = 7;
 seedRawSupplies(city, sim);
 return { city, sim };
}

export function transitBalance(population: number, setup: TransitSetup) {
 const { city, sim } = transitDistrict(population, setup), a = analyze(city, sim), t = a.traffic, plan = a.transit.plan;
 if (plan.lines.some(l => !l.ok)) throw new Error(plan.lines.filter(l => !l.ok).map(l => l.why).join('; '));
 const report = ledgerReport(city, sim, a), c = census(city);
 let pcuTiles = 0, peakLoad = 0, congested = 0;
 for (let i = 0; i < city.roads.length; i++) if (city.roads[i]) {
  pcuTiles += t.flow[i]; const load = t.flow[i]/carCapacity(city.roads[i]);
  peakLoad = Math.max(peakLoad, load); if (load > 1) congested++;
 }
 const fares = transitFares(plan, t.transit.riders, t.transit.lines, sim.funding.fare).income, upkeep = transitUpkeep(c.stops, plan, c.tramStops, c.metroStops);
 const capital = c.stops*MODES.bus.stopCost+c.tramStops*MODES.tram.stopCost+c.metroStops*MODES.metro.stopCost+sim.tracks.length*TRACK.cost+sim.tunnels.length*TUNNEL.cost;
 return { population: c.pop, setup, commuters: t.commuters, riders: t.transit.residentRiders, transfers: t.transit.transfers,
  share: t.commuters ? t.transit.residentRiders/t.commuters : 0, commute: t.avgCommute, pcuTiles, peakLoad, congested,
  fares, upkeep, operatingNet: fares-upkeep, monthlyNet: report.mtd.projectedNet, capital,
  lineRiders: t.transit.lines, lines: plan.lines.length, vehicles: plan.lines.reduce((sum, l) => sum+l.buses, 0) };
}
export function transitMonth(population: number, setup: TransitSetup) {
 const { city, sim } = transitDistrict(population, setup);
 let commute = 0, riders = 0, transfers = 0;
 for (let day = 0; day < 30; day++) {
  const { analysis } = step(city, sim);
  commute += analysis.traffic.avgCommute; riders += analysis.traffic.transit.riders; transfers += analysis.traffic.transit.transfers;
 }
 return { population, setup, endPopulation: sim.pop, commute: commute/30, riders: riders/30, transfers: transfers/30,
  monthlyNet: sim.lastIncome-sim.lastUpkeep, fares: sim.ledger.fares, upkeep: sim.ledger.transit };
}

export function commuteDistrict(withBus: boolean) {
 const city = new City(128), sim = newState(7), n = city.size;
 for (let y = 32; y <= 64; y++) city.roads[y*n+70] = 1;
 for (let x = 70; x < n; x++) city.roads[48*n+x] = 1;
 for (const y of [32, 48, 64]) {
  for (let x = 20; x <= 70; x++) city.roads[y*n+x] = 1;
  for (const side of [-2, 1]) {
   for (const x of [24, 26, 28, 34, 36, 38]) city.place('highrise', x, y+side, 0, 0, { w: 2, d: 2, floors: 6 })!.occ = 5/6;
   for (const x of [50, 52, 54, 60, 62, 64]) city.place(x%4 === 0 ? 'shop' : 'lab', x, y+side, 0, 0, { w: 2, d: 2, floors: 3 })!.occ = .85;
  }
  for (const x of [21, 41, 67]) city.place('utility', x, y+1);
  city.place('school', 21, y-2); city.place('clinic', 41, y-2);
  city.place('police', 30, y-2); city.place('fire', 32, y-2); city.place('park', 32, y+1);
  if (withBus) {
   const stops = [30, 40, 56, 66].map(x => city.place('stop', x, y+1)!.id), id = sim.nextLine++;
   sim.lines.push({ id, name: `通勤线 ${id}`, color: sim.lines.length, stops, vehicles: 6 });
  }
 }
 sim.pop = census(city).pop; sim.money = 50_000; sim.milestone = 6;
 return { city, sim };
}
export type Housing = 'low' | 'medium' | 'high' | 'mixed';
export const HOUSING_ZONE: Record<Housing, Zone> = { low: 4, medium: 1, high: 5, mixed: 6 };
// twoSided: housing on both sides of the avenue (twice the homes for the same services); shops and industry move behind it.
export type ScenarioOpts = { seed?: number; jobs?: boolean; services?: boolean; plants?: number; extraRoad?: boolean; extra?: ServiceKind[]; twoSided?: boolean; maintainedGarbage?: boolean };
const N = 128;
function stripGarbage(c: City) {
 for (const x of [44, 64, 84]) { c.place('garbage', x, 51, 0); for (let y = 53; y < 63; y++) c.roads[y*N+x] = 1; }
 for (let y = 65; y <= 86; y++) c.roads[y*N+37] = 1;
 for (let x = 37; x <= 40; x++) c.roads[64*N+x] = 1;
 for (const y of [79, 83]) c.place('landfill', 34, y, 0);
}
// North of the avenue (rows 63–64): a 60×3 housing strip. South: a 60×3 shop strip; industry sits behind a back street (row 71)
// so its pollution does not reach the homes. Services stand at fixed spots, so every housing type gets the same coverage.
export function densityScenario(h: Housing, o: ScenarioOpts = {}) {
 const c = createEmpty(N), z = HOUSING_ZONE[h];
 // The two-sided district is shorter (x 52–87) so every home sits inside the one school's and clinic's reach: their capacity, not
 // their radius, is what runs out.
 const [X0, X1] = o.twoSided ? [52, 88] : [40, 100];
 for (let x = X0; x < X1; x++) {
  for (const y of [60, 61, 62]) c.zones[y*N+x] = z;
  // Two-sided: twice the residents, so a second shop strip (rows 68–70, off the row-71 street) keeps them fed (#53).
  if (o.twoSided) { for (const y of [65, 66, 67]) c.zones[y*N+x] = z; if (o.jobs !== false) { for (const y of [68, 69, 70, 72, 73, 74]) c.zones[y*N+x] = 2; for (const y of [76, 77, 78]) c.zones[y*N+x] = 3; } }
  else if (o.jobs !== false) { for (const y of [65, 66, 67]) c.zones[y*N+x] = 2; for (const y of [72, 73, 74]) c.zones[y*N+x] = 3; }
 }
 if (o.twoSided && o.jobs !== false) { for (let x = X0-1; x <= X1; x++) c.roads[75*N+x] = 1; for (const x of [X0-1, 70, X1]) for (let y = 72; y < 75; y++) c.roads[y*N+x] = 1; }
 if (o.jobs !== false) { for (let x = X0-1; x <= X1; x++) c.roads[71*N+x] = 1; for (const x of [X0-1, 70, X1]) for (let y = 65; y < 71; y++) c.roads[y*N+x] = 1; }
 // A back lane behind the homes (row 58) joined at both ends: a second route for commuters, when asked for.
 if (o.extraRoad) { for (let x = X0-1; x <= X1; x++) c.roads[58*N+x] = 1; for (const x of [X0-1, X1]) for (let y = 59; y < 63; y++) c.roads[y*N+x] = 1; }
 for (let k = 0; k < (o.plants ?? 2); k++) c.place('utility', 30+k*3, 60);
 if (o.services !== false) { c.place('police', 52, 56); c.place('fire', 60, 56); c.place('school', 70, 56); c.place('clinic', 80, 56); c.place('park', 90, 56); }
 // Services sit north of the homes, reached through short spurs from the back lane / a stub so their coverage walks the roads.
 // Extra facilities (at most two) stand one row further north, each with its own spur.
 const spurs: [number, number][] = [53, 61, 71, 81, 91].map(x => [x, 57]);
 for (const [i, k] of (o.extra ?? []).slice(0, 2).entries()) { const x = [56, 82][i]; c.place(k, x, 54); spurs.push([x+1, 56]); }
 for (const [x, y0] of spurs) for (let y = y0; y < 63; y++) c.roads[y*N+x] = 1;
 const sim = newState(o.seed ?? 7);
 if (o.services !== false) {
  stripGarbage(c);
  if (o.maintainedGarbage) sim.budgets.garbage = 1.5;
  if (o.maintainedGarbage && o.jobs !== false) for (const x of [X0, 71, X1-2]) {
   if (!c.place('garbage', x, 69, 0)) throw new Error(`density garbage station does not fit: ${x},69`);
  }
 }
 return { city: c, sim };
}
export type MonthRow = {
 month: number; pop: number; jobs: number; employed: number; jobless: number; commute: number; happiness: number; tourists: number;
 utility: number; money: number; income: number; upkeep: number; homes: number; floors: number; occ: number; removed: number;
 school: number; clinic: number; // residents covered / capacity (service load), 0 without one
 trash: number; homeTrash: number; // peak daily mean stock per building in the month
 fed: number; imports: number; exports: number; // #53: share of food need met; last month's trade (every chain since #103)
 daily: number; appl: number; // #103: share of daily-goods and appliance need met
 // #103 step 3: last month's tax and its residential part; the same month by the old rule (by head and by job, on this month
 // end's census); the day's resident income, shop and workshop profit, and goods found but not paid for.
 tax: number; taxR: number; oldTax: number; earn: number; profit: number; noAfford: number;
};
// The tax rule before #103 step 3, on a city as it stands: by head and by job.
export const oldTax = (city: City, s: Pick<SimState, 'taxes'>) => { const c = census(city); return c.pop*s.taxes.r*.13+c.cJobs*s.taxes.c*.1+c.iJobs*s.taxes.i*.1; };
const loadOf = (l?: { residents: number; capacity: number }) => l && l.capacity ? l.residents/l.capacity : 0;
export function runScenario(city: ReturnType<typeof densityScenario>['city'], s: SimState, months = 12): MonthRow[] {
 const rows: MonthRow[] = []; let removed = 0;
 for (let m = 1; m <= months; m++) {
  let last: ReturnType<typeof step> | null = null, trash = 0, homeTrash = 0;
  for (let d = 0; d < 30; d++) {
   last = step(city, s); removed += last.removed.filter(b => housesPeople(ZONE_OF[b.kind])).length;
   let sources = 0, homes = 0, stock = 0, homeStock = 0;
   for (const b of city.buildings.values()) if (trashSource(b)) {
    sources++; stock += b.trash ?? 0;
    if (housesPeople(ZONE_OF[b.kind])) { homes++; homeStock += b.trash ?? 0; }
   }
   trash = Math.max(trash, sources ? stock/sources : 0); homeTrash = Math.max(homeTrash, homes ? homeStock/homes : 0);
  }
  const homes = [...city.buildings.values()].filter(b => housesPeople(ZONE_OF[b.kind])), u = last!.analysis.utility;
  rows.push({
   month: m, pop: s.pop, jobs: s.jobs, employed: s.employed, jobless: s.jobless, commute: s.commute, happiness: s.happiness, tourists: s.tourists,
   utility: u.capacity ? u.demand/u.capacity : 0, money: s.money, income: s.lastIncome, upkeep: s.lastUpkeep, homes: homes.length,
   floors: homes.length ? homes.reduce((t, b) => t+b.floors, 0)/homes.length : 0,
   occ: homes.length ? homes.reduce((t, b) => t+(b.occ ?? 1), 0)/homes.length : 0, removed,
   school: loadOf(last!.analysis.serviceLoad.school), clinic: loadOf(last!.analysis.serviceLoad.clinic), trash, homeTrash,
   fed: s.food.fed, imports: s.ledger.imports, exports: s.ledger.exports, daily: s.daily.fed, appl: s.appl.fed,
   tax: s.ledger.tax, taxR: s.ledger.taxR, oldTax: oldTax(city, s), earn: s.econ.income, profit: s.econ.profit, noAfford: s.econ.noAfford,
  });
 }
 return rows;
}
// Food chain scenarios (#53), on the same 128 map: homes north of the avenue, shops south of it, and behind a back street
// (row 71) workshops (x 40–55), farmland (x 56–87) and forestry (x 88–99; farmland too for noMill). imports: homes and shops only, fed from outside. self: the whole chain.
// noMill: farms but no workshops. cut: the whole chain, cut off from the map edge (no trade, no newcomers) by cutOff.
export type FoodPlan = 'imports' | 'self' | 'noMill' | 'cut';
// Cut the avenue short of the map edge: no more trade or newcomers.
export const cutOff = (c: ReturnType<typeof createEmpty>) => { for (let x = 110; x < N; x++) for (const y of [63, 64]) c.roads[y*N+x] = 0; };
export function foodScenario(plan: FoodPlan, seed = 7) {
 const c = createEmpty(N);
 for (let x = 40; x < 100; x++) {
  for (const y of [60, 61, 62]) c.zones[y*N+x] = 1;
  if (x < 60) for (const y of [65, 66, 67]) c.zones[y*N+x] = 2;
  // #103: the whole chain also grows its own wood (forestry x 88–99), so daily goods are local too.
  if (plan !== 'imports') for (const y of [72, 73, 74]) { const z = x < 56 ? 3 : x >= 88 && plan !== 'noMill' ? 9 : 8; if (z !== 3 || plan !== 'noMill') c.zones[y*N+x] = z; }
 }
 if (plan !== 'imports') { for (let x = 39; x <= 100; x++) c.roads[71*N+x] = 1; for (const x of [39, 100]) for (let y = 65; y < 71; y++) c.roads[y*N+x] = 1; }
 for (let k = 0; k < 2; k++) c.place('utility', 30+k*3, 60);
 c.place('police', 52, 56); c.place('fire', 60, 56); c.place('school', 70, 56); c.place('clinic', 80, 56); c.place('park', 90, 56);
 for (const x of [53, 61, 71, 81, 91]) for (let y = 58; y < 63; y++) c.roads[y*N+x] = 1;
 stripGarbage(c);
 if (plan === 'self' || plan === 'cut') {
  // Connect the farms to their workforce and put some processing beside the fields.
  for (const x of [70, 80, 90]) for (let y = 65; y < 71; y++) c.roads[y*N+x] = 1;
  for (const [x0, x1] of [[56, 61], [64, 69], [72, 77], [80, 85]]) for (let x = x0; x <= x1; x++) for (const y of [72, 73, 74]) c.zones[y*N+x] = 3;
  for (let x = 39; x <= 48; x++) c.roads[75*N+x] = 1;
  for (let y = 72; y < 75; y++) c.roads[y*N+39] = 1;
  for (let x = 40; x < 48; x++) for (let y = 76; y < 78; y++) c.zones[y*N+x] = 3;
 }
 return { city: c, sim: newState(seed) };
}
// Large facilities (#78): one district served two ways, small facilities only or large ones only (and a mix), placed greedily
// on the same reserved lots until every service reaches its residents without overload. Measured with the district fully
// occupied (analyze), then run for a few months to see that the mood holds. `npm run balance` prints the table.
// The district: B×B blocks on the 9-tile road rhythm (two-lane streets, 7×7 lots), one street run out to the east edge.
// Civic blocks ((bx+by)%3==0) stay empty and offer facility lots on their edges: eight 2×2 (corners and mid-sides) or four
// 3×3 (corners), every one on a street. The other blocks cycle through homes (medium density, 3 floors), tech parks and shops.
export type FacilityPlan = 'small' | 'large' | 'mixed';
const CIVIC_FLOORS = { home: 3, lab: 3, shop: 3 };
export function facilityDistrict(blocks: number, floors = 3) {
 const n = 128, c = new City(n), O = 6, end = O+9*blocks-2;
 for (let v = O-2; v <= end; v++) if (roadLine(v)) for (let u = O-2; u <= end; u++) { c.roads[v*n+u] = 1; c.roads[u*n+v] = 1; }
 for (let x = end; x < n; x++) for (const y of [O-2, O-1]) c.roads[y*n+x] = 1;
 // Freight (#103 step 4): every north–south street also runs on to the north edge, so the district's imports are never held
 // at a city gate. This scenario compares facilities, not freight.
 for (let u = O-2; u <= end; u++) if (roadLine(u)) for (let y = 0; y < O-2; y++) c.roads[y*n+u] = 1;
 const civic: { x: number; y: number }[] = []; let k = 0;
 const P = ['home', 'lab', 'home', 'shop', 'home', 'lab', 'home', 'home'] as const;
 for (let by = 0; by < blocks; by++) for (let bx = 0; bx < blocks; bx++) {
  const x0 = O+9*bx, y0 = O+9*by;
  if ((bx+by)%3 === 0) { civic.push({ x: x0, y: y0 }); continue; }
  const t = P[k++%P.length], kind = t === 'home' ? 'home' : t === 'lab' ? 'lab' : 'shop';
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
   const x = x0+i*2+(i === 2 ? 1 : 0), y = y0+j*2+(j === 2 ? 1 : 0);
   for (let yy = y; yy < y+2; yy++) for (let xx = x; xx < x+2; xx++) c.zones[yy*n+xx] = ZONE_OF[kind];
   c.place(kind, x, y, (i+j)%5, 0, { w: 2, d: 2, floors: kind === 'home' ? floors : CIVIC_FLOORS[kind] });
  }
 }
 return { city: c, civic };
}
const SERVICE_ORDER: ServiceKind[] = ['police', 'fire', 'school', 'clinic', 'park'];
// served: residents' mean (load-scaled) coverage of a service; placement stops once it reaches SERVED_TARGET with no overload.
export const SERVED_TARGET = .6;
type Lot = { x: number; y: number; big: boolean };
function lotsOf(civic: { x: number; y: number }[], plan: FacilityPlan): Lot[] {
 const out: Lot[] = [];
 for (const b of civic) {
  if (plan !== 'large') for (const [dx, dy] of [[0, 0], [5, 0], [0, 5], [5, 5], [3, 0], [0, 3], [5, 3], [3, 5]]) out.push({ x: b.x+dx, y: b.y+dy, big: false });
  if (plan !== 'small') for (const [dx, dy] of [[0, 0], [4, 0], [0, 4], [4, 4]]) out.push({ x: b.x+dx, y: b.y+dy, big: true });
 }
 return out;
}
export type FacilityRow = {
 plan: FacilityPlan; pop: number; facilities: number; large: number; cost: number; upkeep: number; tiles: number;
 served: Record<Exclude<ServiceKind, 'utility'>, number>; overloaded: number; happiness: number; landValue: number;
 utility: number; kinds: string; months: number; popAfter: number; happinessAfter: number;
};
export function facilityScenario(blocks: number, plan: FacilityPlan, months = 3, seed = 7, floors = 3): FacilityRow {
 const { city: c, civic } = facilityDistrict(blocks, floors), n = c.size;
 const homes = [...c.buildings.values()].filter(b => housesPeople(ZONE_OF[b.kind])), pop = homes.reduce((t, b) => t+uses(b).r, 0);
 const free = lotsOf(civic, plan === 'large' ? 'mixed' : plan), taken: { x: number; y: number; w: number; d: number }[] = [];
 const fits = (l: Lot) => { const w = l.big ? 3 : 2; return !taken.some(t => l.x < t.x+t.w && t.x < l.x+w && l.y < t.y+t.d && t.y < l.y+w); };
 const put = (kind: Kind, l: Lot) => { c.place(kind, l.x, l.y, 0); taken.push({ x: l.x, y: l.y, w: l.big ? 3 : 2, d: l.big ? 3 : 2 }); };
 const dist = roadDistance(c);
 const score = (cov: Float32Array) => homes.reduce((t, b) => t+Math.min(1, cov[b.y*n+b.x])*uses(b).r, 0), served = (cov: Float32Array) => score(cov)/pop;
 // Water and power first: enough plants for the district's demand, cheapest per unit first (the large one when allowed).
 { const need = utilitySupply(c).demand; let have = 0;
  while (have < need) { const big = plan !== 'small' && (plan === 'large' || need-have > UTILITY_CAPACITY), l = free.find(x => x.big === big && fits(x)) ?? free.find(fits); if (!l) break;
   put(l.big ? 'powerplant' : 'utility', l); have += l.big ? LARGE.powerplant.capacity : UTILITY_CAPACITY; } }
 // Then each service: add the facility with the best gain (per upkeep, for the mix) until it serves its target, or nothing helps.
 for (const k of SERVICE_ORDER) {
  for (let guard = 0; guard < 40; guard++) {
   const now = effectiveCoverage(c, k, 1, dist); if (served(now.cov) >= SERVED_TARGET && (!now.load || now.load.share >= 1)) break;
   const base = score(now.cov); let best: Lot | null = null, gain = 0;
   for (const l of free) {
    if (k === 'school' ? l.big : plan === 'large' && !l.big) continue;
    if (!fits(l)) continue;
    const g = (score(effectiveCoverage(c, k, 1, dist, [{ x: l.x, y: l.y, w: l.big ? 3 : 2, d: l.big ? 3 : 2, big: l.big }]).cov)-base)/(plan === 'mixed' ? (l.big ? LARGE[largeOf(k)].upkeep : SERVICES[k].upkeep) : 1);
    if (g > gain+1e-9) { gain = g; best = l; }
   }
   if (!best) break; put(best.big ? largeOf(k) : k, best);
  }
 }
 const s = newState(seed); s.milestone = 8;
 const a = analyze(c, s), facs = [...c.buildings.values()].filter(b => serviceOf(b.kind));
 const count = new Map<string, number>(); for (const b of facs) count.set(specs[b.kind].label, (count.get(specs[b.kind].label) ?? 0)+1);
 const info = (b: Building) => isLarge(b.kind) ? LARGE[b.kind] : SERVICES[b.kind as ServiceKind];
 const hw = (m: Float32Array) => homes.reduce((t, b) => t+m[b.y*n+b.x]*uses(b).r, 0)/pop;
 const row: FacilityRow = {
  plan, pop, facilities: facs.length, large: facs.filter(b => isLarge(b.kind)).length,
  cost: facs.reduce((t, b) => t+info(b).cost, 0), upkeep: census(c).serviceUpkeep, tiles: facs.reduce((t, b) => t+b.w*b.d, 0),
  served: { police: served(a.coverage.police), fire: served(a.coverage.fire), school: served(a.coverage.school), clinic: served(a.coverage.clinic), park: served(a.coverage.park), garbage: served(a.coverage.garbage) },
  overloaded: Object.values(a.serviceLoad).filter(l => l && l.share < 1).length,
  happiness: hw(a.happiness), landValue: hw(a.landValue), utility: a.utility.capacity ? a.utility.demand/a.utility.capacity : 0,
  kinds: [...count].map(([k, v]) => `${k}×${v}`).join(' '), months, popAfter: 0, happinessAfter: 0,
 };
 s.money = 1e6; for (let d = 0; d < months*30; d++) step(c, s);
 row.popAfter = s.pop; row.happinessAfter = s.happiness;
 return row;
}

// Industry scenarios (#103 step 2): a ~2000-resident district built in one go on the 9-tile road rhythm, run for months.
// Blocks of nine 2×2 lots: medium homes (3 floors), one block of high-rises (5 floors), shops (3 floors), and civic blocks.
// self: its own food, wood and appliances (two farm blocks, two forestry blocks, two workshop blocks, a tech-park block).
// imports: the same homes and shops, the same tech parks (appliances only ever come from imported parts), and shops (2 floors)
// in place of the farms, forestry and workshops, so both have about the same jobs. One street runs out to the east edge.
// cut: self with its street to the map edge removed (no trade: no parts, so no appliances); cutNoWood: cut, and no forestry
// either (no daily goods). They show what the two new shortages cost in mood.
export type IndustryPlan = 'imports' | 'self' | 'cut' | 'cutNoWood';
type BlockKind = 'home' | 'highrise' | 'shop' | 'shop2' | 'farm' | 'forest' | 'factory' | 'lab' | 'civic' | '';
const INDUSTRY_GRID: Record<IndustryPlan, BlockKind[][]> = {
 self: [['farm', 'farm', 'forest', 'forest', 'factory', 'factory'], ['lab', '', '', '', '', ''], ['civic', 'home', 'shop', 'home', 'civic'], ['civic', 'home', 'highrise', 'highrise', 'civic']],
 cut: [['farm', 'farm', 'forest', 'forest', 'factory', 'factory'], ['lab', '', '', '', '', ''], ['civic', 'home', 'shop', 'home', 'civic'], ['civic', 'home', 'highrise', 'highrise', 'civic']],
 cutNoWood: [['farm', 'farm', '', '', 'factory', 'factory'], ['lab', '', '', '', '', ''], ['civic', 'home', 'shop', 'home', 'civic'], ['civic', 'home', 'highrise', 'highrise', 'civic']],
 imports: [['shop2', 'shop2', 'shop2', 'shop2', 'shop2', ''], ['lab', '', '', '', '', ''], ['civic', 'home', 'shop', 'home', 'civic'], ['civic', 'home', 'highrise', 'highrise', 'civic']],
};
const CIVIC: Kind[][] = [['utility', 'police', 'fire', 'park'], ['school', 'clinic', 'park', 'utility'], ['police', 'fire', 'park', 'school', 'clinic'], ['school', 'clinic', 'park', 'utility']];
export function industryDistrict(plan: IndustryPlan) {
 return buildIndustryDistrict(plan);
}
function buildIndustryDistrict(plan: IndustryPlan, garbageLayout = false) {
 const grid = INDUSTRY_GRID[plan].slice();
 if (garbageLayout) grid[1] = ['lab', '', 'highrise', '', 'highrise', ''];
 const n = N, c = new City(n), O = 6, rows = grid.length, cols = grid[0].length;
 const endX = O+9*cols-2, endY = O+9*rows-2;
 for (let v = O-2; v <= Math.max(endX, endY); v++) if (roadLine(v)) {
  if (v <= endY) for (let u = O-2; u <= endX; u++) c.roads[v*n+u] = 1;
  if (v <= endX) for (let u = O-2; u <= endY; u++) c.roads[u*n+v] = 1;
 }
 if (plan === 'imports' || plan === 'self') for (let x = endX; x < n; x++) for (const y of [O+9*2-2, O+9*2-1]) c.roads[y*n+x] = 1;
 let civic = 0;
 grid.forEach((row, by) => row.forEach((t, bx) => {
  if (!t) return;
  const x0 = O+9*bx, y0 = O+9*by, lots: [number, number][] = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) lots.push([x0+i*2+(i === 2 ? 1 : 0), y0+j*2+(j === 2 ? 1 : 0)]);
  if (t === 'civic') {
   for (const [k, kind] of CIVIC[civic++].entries()) if (!garbageLayout || kind !== 'utility') c.place(kind, lots[k][0], lots[k][1], 0);
   return;
  }
  const kind: Kind = t === 'shop2' ? 'shop' : t, floors = t === 'home' ? 3 : t === 'highrise' ? 5 : t === 'shop' ? 2 : t === 'shop2' ? 2 : 1;
  for (const [x, y] of lots) {
   for (let yy = y; yy < y+2; yy++) for (let xx = x; xx < x+2; xx++) c.zones[yy*n+xx] = ZONE_OF[kind];
   // Workshops start part-empty, leaving workers for the tech parks.
   const b = c.place(kind, x, y, (x+y)%5, 0, { w: 2, d: 2, floors }); if (b) b.occ = housesPeople(ZONE_OF[kind]) ? .9 : kind === 'factory' ? .6 : .8;
  }
 }));
 for (const [x, y] of [[15, 17], [33, 17], [51, 17], [8, 38], [42, 38], [47, 38]]) c.place('garbage', x, y, 0);
 if (garbageLayout && !c.place('powerplant', 51, 19)) throw new Error('garbage scenario: powerplant does not fit');
 for (let y = 40; y <= 54; y++) c.roads[y*n+4] = 1;
 for (const x of [5, 9, 13]) { c.place('landfill', x, 52, 0); for (let xx = 4; xx <= x+2; xx++) c.roads[51*n+xx] = 1; }
 const s = newState(7); s.milestone = 8;
 seedRawSupplies(c, s);
 return { city: c, sim: s };
}
export function industryScenario(plan: IndustryPlan, months = 6, seed = 7) {
 const { city, sim } = industryDistrict(plan); sim.rng = seed|0;
 return { rows: runScenario(city, sim, months), sim };
}

export type GarbageStrategy = 'landfill' | 'incinerator' | 'sorting';
export function garbageScenario(strategy: GarbageStrategy, months = 12) {
 const { city, sim } = buildIndustryDistrict('self', true);
 for (const b of [...city.buildings.values()]) if (isWaste(b.kind) && b.kind !== 'garbage') city.remove(b.id);
 for (let x = 4; x <= 27; x++) city.roads[51*city.size+x] = 1;
 const kinds: WasteKind[] = strategy === 'landfill' ? ['landfill','landfill','landfill'] : strategy === 'incinerator' ? ['incinerator','incinerator'] : ['recycler','recycler','recycler','landfill','landfill'];
 kinds.forEach((kind,i) => { if (!city.place(kind,5+i*4,52)) throw new Error(`garbage scenario: ${kind} does not fit`); });
 sim.sorting = strategy === 'sorting';
 const facilities = [...city.buildings.values()].filter(b => isWaste(b.kind));
 const cost = facilities.reduce((n,b) => n+WASTE[b.kind as WasteKind].cost,0);
 sim.money -= cost;
 const rows = runScenario(city,sim,months), a = analyze(city,sim);
 const sum = (m: ReadonlyMap<number,number>) => [...m.values()].reduce((n,v) => n+v,0);
 const processed = (kind: WasteKind) => sum(new Map([...a.garbage.processed].filter(([id]) => city.buildings.get(id)?.kind === kind)));
 return { strategy, city, sim, rows, cost, wasteUpkeep: facilities.reduce((n,b) => n+WASTE[b.kind as WasteKind].upkeep,0),
  generated: sum(garbageGeneration(city,a)), collected: sum(a.garbage.collected), processed: sum(a.garbage.processed),
  pollution: a.pollution.reduce((n,v) => n+v,0), landfill: processed('landfill'), power: a.garbage.power,
  wood: [...a.garbage.raw.values()].reduce((n,r) => n+r.daily,0), parts: [...a.garbage.raw.values()].reduce((n,r) => n+r.appl,0),
  fill: facilities.reduce((n,b) => n+(b.fill??0),0),
 };
}

export function fundingScenario(maximum: boolean) {
 const { city, sim } = industryDistrict('self');
 const a = city.place('stop', 37, 33)!, b = city.place('stop', 55, 6)!;
 city.place('station', 125, 19);
 city.place('gallery', 44, 18);
 sim.lines = [{ id: 1, name: zh('环城路'), color: 0, stops: [a.id, b.id], vehicles: 8 }];
 if (maximum) sim.funding = { fare: 'free', festival: 'high', childcare: 'high', shops: 'high', works: 'high', tech: 'high', farm: 'high', forest: 'high' };
 let bus = 0, tourists = 0, happiness = 0, profit = 0, income = 0;
 const spend = noFundingSpend();
 for (let i = 0; i < 360; i++) {
  if (step(city, sim).monthEnd) {
   for (const key of FUNDING_KEYS) spend[key] += sim.ledger.funding?.[key] ?? 0;
  }
  bus += sim.busRiders; tourists += sim.tourists; happiness += sim.happiness;
  profit += sim.econ.profit; income += sim.econ.income;
 }
 return {
  net: sim.history.map(p => p.income-p.upkeep), spend, bus: bus/360, tourists: tourists/360,
  happiness: happiness/360, profit: profit/360, income: income/360, births: sim.popYear.births,
  attendance: sim.festLast.reduce((sum, n) => sum+n, 0),
 };
}
// Old saves and tax (#103 step 3): a city on the rules before step 3 is loaded on day `at` (mid-month), the way a version-18
// save loads: an empty month book. Its first month's tax against what the old rule charges the same city on the load day
// and at that month end.
export function oldSaveTax(make: () => { city: City; sim: SimState }, at = 45) {
 const { city, sim } = make();
 for (let d = 0; d < at; d++) step(city, sim);
 const atLoad = oldTax(city, sim); sim.book = newState().book;
 while (sim.day%30) step(city, sim);
 return { atLoad, atEnd: oldTax(city, sim), first: sim.ledger.tax };
}

export type AgeYearRow = {
 year: number; pop: number; happy: number;
 children: number; adults: number; seniors: number;
 births: number; grewUp: number; left: number;
};

/** 20-year age-structure simulation on a ~2,000-resident city with vs without schools (#111 step 2). */
export function ageScenario(opts: { withSchool: boolean; years?: number; seed?: number }): AgeYearRow[] {
 const years = opts.years ?? 20;
 const { city, civic } = facilityDistrict(4, 3);
 const s = newState(opts.seed ?? 7);
 s.free = 1;
 const taken: { x: number; y: number; w: number; d: number }[] = [];
 const placeOne = (kind: ServiceKind, cIdx: number) => {
  const c = civic[cIdx % civic.length];
  for (let dy = 0; dy <= 5; dy += 2) for (let dx = 0; dx <= 5; dx += 2) {
   const x = c.x + dx, y = c.y + dy;
   if (taken.some(t => x < t.x + t.w && t.x < x + 2 && y < t.y + t.d && t.y < y + 2)) continue;
   if (city.place(kind, x, y, 2, 0)) { taken.push({ x, y, w: 2, d: 2 }); return; }
  }
 };
 for (let i = 0; i < civic.length; i++) {
  placeOne('utility', i);
  placeOne('police', i);
  placeOne('fire', i);
  placeOne('clinic', i);
  placeOne('park', i);
  placeOne('park', i);
  if (opts.withSchool) placeOne('school', i);
 }
 for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) b.age = defaultAgeOf(b.kind);
 for (let i = 0; i < 30; i++) step(city, s);
 const rows: AgeYearRow[] = [];
 for (let y = 1; y <= years; y++) {
  for (let d = 0; d < 360; d++) step(city, s);
  const sum = ageSummary(city, s);
  rows.push({
   year: y,
   pop: sum.city.pop,
   happy: s.happiness,
   children: sum.city.share[0],
   adults: sum.city.share[1],
   seniors: sum.city.share[2],
   births: sum.year.births,
   grewUp: sum.year.grewUp,
   left: sum.year.left,
  });
 }
 return rows;
}

// Loan treasury calibration scenarios (#112 step 2):
// Pure, deterministic simulation of credit limits, loan borrowing, monthly amortizations,
// and austerity stress tests on a ~2,000-resident balanced district.
export type LoanScenarioRow = {
 name: string;
 borrowedTiers: LoanTier[];
 borrowedPrincipal: number;
 creditLimitAtBorrow: number;
 months: number;
 pop: number;
 money: number;
 creditLimit: number;
 loansLeft: number;
 totalInterest: number;
 totalPrincipalRepaid: number;
 austerityMonths: number;
 austerityTriggered: boolean;
 clearedWithinTerm: boolean;
};

export type LoanScenarioResult = {
 scenarioA: {
  baseline: LoanScenarioRow;
  borrowSmall: LoanScenarioRow;
 };
 scenarioB: LoanScenarioRow;
 rows: LoanScenarioRow[];
};

function runLoanTrack(
 name: string,
 warmupDays: number,
 months: number,
 borrowTiers: (s: SimState) => LoanTier[],
 seed?: number,
): LoanScenarioRow {
 const { city: c, sim: s } = industryDistrict('self');
 if (seed !== undefined) s.rng = seed;
 for (let d = 0; d < warmupDays; d++) step(c, s);
 const creditLimitAtBorrow = creditLimit(s);
 const borrowedTiers: LoanTier[] = [];
 let borrowedPrincipal = 0;
 for (const tier of borrowTiers(s)) {
  if (!borrowCheck(s, tier).ok) continue;
  applyEdit(c, s, { t: 'borrow', tier });
  borrowedTiers.push(tier);
  borrowedPrincipal += LOAN_TIERS[tier].principal;
 }
 let totalInterest = 0, totalPrincipalRepaid = 0, austerityMonths = 0;
 for (let d = 0; d < months * 30; d++) {
  step(c, s);
  if (s.day % 30 === 0) {
   totalInterest += s.ledger.loanInterest;
   totalPrincipalRepaid += s.ledger.loanRepay;
   if (s.austerity.active) austerityMonths++;
  }
 }
 return {
  name,
  borrowedTiers,
  borrowedPrincipal,
  creditLimitAtBorrow,
  months,
  pop: s.pop,
  money: s.money,
  creditLimit: creditLimit(s),
  loansLeft: s.loans.length,
  totalInterest,
  totalPrincipalRepaid,
  austerityMonths,
  austerityTriggered: austerityMonths > 0 || s.austerity.active,
  clearedWithinTerm: s.loans.length === 0,
 };
}

export function loanScenario(opts: { seed?: number } = {}): LoanScenarioResult {
 const baseline = runLoanTrack('baseline', 30, 12, () => [], opts.seed);
 const borrowSmall = runLoanTrack('borrow_small', 30, 12, () => ['small'], opts.seed);
 const scenarioB = runLoanTrack('max_credit_stress', 90, 36, s => {
  const picked: LoanTier[] = [];
  let left = creditLimit(s);
  for (const tier of ['large', 'medium', 'small'] as const) {
   while (picked.length < 3 && left >= LOAN_TIERS[tier].principal) {
    picked.push(tier);
    left -= LOAN_TIERS[tier].principal;
   }
  }
  return picked;
 }, opts.seed);
 return { scenarioA: { baseline, borrowSmall }, scenarioB, rows: [baseline, borrowSmall, scenarioB] };
}
