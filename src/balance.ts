// Density balance scenarios (#27): the same district with only the housing type changed, run for months and measured.
// Pure and deterministic; used by tests and by `npm run balance` to print the before/after numbers.
import { createEmpty, ZONE_OF, housesPeople, type Zone, type ServiceKind } from './core';
import { newState, step, type SimState } from './sim';
export type Housing = 'low' | 'medium' | 'high' | 'mixed';
export const HOUSING_ZONE: Record<Housing, Zone> = { low: 4, medium: 1, high: 5, mixed: 6 };
// twoSided: housing on both sides of the avenue (twice the homes for the same services); shops and industry move behind it.
export type ScenarioOpts = { seed?: number; jobs?: boolean; services?: boolean; plants?: number; extraRoad?: boolean; extra?: ServiceKind[]; twoSided?: boolean };
const N = 128;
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
 for (const [i, k] of (o.extra ?? []).slice(0, 2).entries()) { const x = [56, 84][i]; c.place(k, x, 54); spurs.push([x+1, 56]); }
 for (const [x, y0] of spurs) for (let y = y0; y < 63; y++) c.roads[y*N+x] = 1;
 return { city: c, sim: newState(o.seed ?? 7) };
}
export type MonthRow = {
 month: number; pop: number; jobs: number; employed: number; jobless: number; commute: number; happiness: number;
 utility: number; money: number; income: number; upkeep: number; homes: number; floors: number; occ: number; removed: number;
 school: number; clinic: number; // residents covered / capacity (service load), 0 without one
 fed: number; imports: number; exports: number; // #53: share of food need met; last month's food trade
};
const loadOf = (l?: { residents: number; capacity: number }) => l && l.capacity ? l.residents/l.capacity : 0;
export function runScenario(city: ReturnType<typeof densityScenario>['city'], s: SimState, months = 12): MonthRow[] {
 const rows: MonthRow[] = []; let removed = 0;
 for (let m = 1; m <= months; m++) {
  let last: ReturnType<typeof step> | null = null;
  for (let d = 0; d < 30; d++) { last = step(city, s); removed += last.removed.filter(b => housesPeople(ZONE_OF[b.kind])).length; }
  const homes = [...city.buildings.values()].filter(b => housesPeople(ZONE_OF[b.kind])), u = last!.analysis.utility;
  rows.push({
   month: m, pop: s.pop, jobs: s.jobs, employed: s.employed, jobless: s.jobless, commute: s.commute, happiness: s.happiness,
   utility: u.capacity ? u.demand/u.capacity : 0, money: s.money, income: s.lastIncome, upkeep: s.lastUpkeep, homes: homes.length,
   floors: homes.length ? homes.reduce((t, b) => t+b.floors, 0)/homes.length : 0,
   occ: homes.length ? homes.reduce((t, b) => t+(b.occ ?? 1), 0)/homes.length : 0, removed,
   school: loadOf(last!.analysis.serviceLoad.school), clinic: loadOf(last!.analysis.serviceLoad.clinic),
   fed: s.food.fed, imports: s.ledger.imports, exports: s.ledger.exports,
  });
 }
 return rows;
}
// Food chain scenarios (#53), on the same 128 map: homes north of the avenue, shops south of it, and behind a back street
// (row 71) workshops (x 40–55) and farmland (x 56–99). imports: homes and shops only, fed from outside. self: the whole chain.
// noMill: farms but no workshops. cut: the whole chain, cut off from the map edge (no trade, no newcomers) by cutOff.
export type FoodPlan = 'imports' | 'self' | 'noMill' | 'cut';
// Cut the avenue short of the map edge: no more trade or newcomers.
export const cutOff = (c: ReturnType<typeof createEmpty>) => { for (let x = 110; x < N; x++) for (const y of [63, 64]) c.roads[y*N+x] = 0; };
export function foodScenario(plan: FoodPlan, seed = 7) {
 const c = createEmpty(N);
 for (let x = 40; x < 100; x++) {
  for (const y of [60, 61, 62]) c.zones[y*N+x] = 1;
  if (x < 70) for (const y of [65, 66, 67]) c.zones[y*N+x] = 2;
  if (plan !== 'imports') for (const y of [72, 73, 74]) { const z = x < 56 ? 3 : 8; if (z === 8 || plan !== 'noMill') c.zones[y*N+x] = z; }
 }
 if (plan !== 'imports') { for (let x = 39; x <= 100; x++) c.roads[71*N+x] = 1; for (const x of [39, 100]) for (let y = 65; y < 71; y++) c.roads[y*N+x] = 1; }
 for (let k = 0; k < 2; k++) c.place('utility', 30+k*3, 60);
 c.place('police', 52, 56); c.place('fire', 60, 56); c.place('school', 70, 56); c.place('clinic', 80, 56); c.place('park', 90, 56);
 for (const x of [53, 61, 71, 81, 91]) for (let y = 58; y < 63; y++) c.roads[y*N+x] = 1;
 return { city: c, sim: newState(seed) };
}
