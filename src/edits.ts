// Player edits as plain commands. Pure and deterministic: the main thread applies them at once to its mirror for instant feedback,
// the simulation worker applies the same command to the authoritative city, so both stay identical.
import { zh, LOCALE, shown, LIST, paren } from './i18n';
import { GARBAGE, WASTE, isWaste, type WasteKind } from './garbage';
import { City, lPath, specs, cloneBuilding, yuan, type Building, ZONE_OF, ZONE_NAME, SERVICE_COLOR, type CleanKind, type CultureKind, type Point, type Zone, type ServiceKind } from './core';
import { TREE_COST, SERVICES, newBudgets, pinFree, type SimState, type Taxes } from './sim';
import { ROAD_LEVELS, levelCost, type RoadLevel } from './roads';
import { cleanDistrictName } from './districts';
import { canUse, MILESTONES, unlockLevel } from './progress';
import { normalizeCityName, cityShown } from './goals';
import { resolveSoftEvent, forceEvent, softById, type Trace } from './events';
import { zoneRule, roadRule, bridgeRule, roadPlanRule, expandRule, cellsRule, challengeById } from './challenges';
import { BRIDGE_EXTRA, canExpand, expandPrice, expandLeft, openCount } from './terrain';
import { BLOCK } from './core';
import { cloneTaxes, isTaxes } from './taxes';
import { stopSpot, tramStopSpot, metroStopSpot, tunnelPlan, TUNNEL, planLine, TRANSIT, MODES, TRACK, STOP_KIND, colorsOf, lineMode, modeOf, isTrackRoad, trackPlan, trackRefusal, MAX_LINES, MAX_LINE_STOPS, MAX_VEHICLES, LANE_LEVEL, LANE_COST, lanePlan, lineVehicles, type BusLine } from './transit';
const validVehicles = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_VEHICLES;
import { applyStreetName } from './names';
import { DECORS } from './decor';
import { isLandmark, LANDMARKS, landmarkIn, type LandmarkKind } from './landmarks';
import { isLarge, LARGE, type LargeKind } from './large';
import { isFreight, FREIGHT_SITES, freightFrontage, hasWater, sideTouches, type FreightKind } from './freight';
import { isPassenger, PASSENGER_SITES, type PassengerKind } from './tourism';
import { airportIn } from './airport';
import { CLEAN, CULTURE, NURSERY, LIBRARY, isClean, isCulture } from './neighborhood';
import { UNIVERSITY, universityIn } from './university';
import { FUNDING_LABELS, isFundingChoice, type Funding, type FundingKey } from './funding';
// What the 公共 tool builds: a public service (2×2), a landmark or a large facility (#78, 3×3), or a freight depot or dock (#103
// step 4, 3×3). Its footprint is specs[kind].
export type Facility = WasteKind | PassengerKind | ServiceKind | LandmarkKind | LargeKind | FreightKind | CultureKind | CleanKind | 'nursery' | 'library' | 'university';
import { LOAN_TIERS, LOAN_TIER_ORDER, austerityBuildRefusal, borrowRefusal, canUndoBorrow, isConstructionEdit, noAusterity, type ActiveLoan, type LoanTier } from './loans';
import { addInstallment, canInstall, INSTALLMENT_MONTHS } from './installments';
import { chooseStory, closeMissingStories, MAX_STORIES, MAX_STORY_ENDINGS, sameKeepsake, type StoryArc, type StoryChoice, type StoryEnding } from './stories';
export type Edit = ForwardEdit | { t: 'undo' | 'redo'; rec: UndoRecord };
type ForwardEdit =
 | { t: 'road'; a: Point; b: Point; level?: RoadLevel } | { t: 'zone'; a: Point; b: Point; z: Zone } | DemolitionEdit
 | { t: 'tree'; p: Point; decor?: number } | { t: 'service'; kind: Facility; p: Point; installments?: boolean }
 // Bus (#57): a stop on a roadside tile; a line created (id 0) or replaced by id; a line removed.
 | { t: 'stop'; p: Point; mode?: 'tram' | 'metro'; installments?: boolean } | { t: 'line'; line: BusLine } | { t: 'unline'; id: number }
 // #108: a line's own vehicle count (1..MAX_VEHICLES at budget 1).
 | { t: 'vehicles'; id: number; n: number }
 // #108: paint a bus lane on the 大道 tiles of an L-shaped drag; a drag over lanes that are all there already takes them off.
 | { t: 'lane'; a: Point; b: Point }
 // #108 step 2: lay tram track on the 街道 / 大道 tiles of an L-shaped drag (a drag over track that is all there takes it up);
 // a stop with mode 'tram' is a tram stop beside a tracked road; a line with mode 'tram' joins tram stops.
 | { t: 'track'; a: Point; b: Point }
 | { t: 'tunnel'; a: Point; b: Point }
 // Map expansion (#58): buy block k (row-major over the BLOCK grid).
 | { t: 'expand'; block: number }
 | { t: 'taxes'; taxes: Taxes } | { t: 'budget'; budget: number; kind?: ServiceKind } | { t: 'tutorial'; step: number } | { t: 'day'; day: number }
 | { t: 'sorting'; on: boolean } | { t: 'landfillPark'; id: number }
 | { t: 'funding'; key: FundingKey; tier: Funding[FundingKey] }
 | { t: 'rename'; name: string } | { t: 'street'; at: number; axis: 'x' | 'y'; name: string } | { t: 'event'; choice: string }
 | { t: 'storyChoice'; building: number; started: number; act: number; choice: StoryChoice }
 | { t: 'districtName'; block: number; name: string }
 // Test hook (like 'day'): queue a city event as if a month end had drawn it.
 | { t: 'queueEvent'; id: string }
 // Test hook (like 'day'): jump to a milestone without its reward, e.g. to get expansion claims in a browser test.
 | { t: 'milestone'; level: number }
 // Loans (#112 step 2): borrow a tiered loan or repay early to waive future interest.
 | { t: 'borrow'; tier: LoanTier } | { t: 'repay'; id: number }
 // Free build (#84): turn this city into a free-build city. One way: nothing turns it back.
 | { t: 'freeBuild' }
 | { t: 'yearSeen'; day: number };
export type DemolitionEdit = ({ t: 'clear'; a: Point; b: Point } | { t: 'erase'; id: number }) & { confirmedKeepsakes?: number[] };
export function demolitionKeepsakes(city: City, e: DemolitionEdit) {
 if (e.t === 'erase') return city.buildings.get(e.id)?.keepsake ? [e.id] : [];
 const r = rect(clampCell(city, e.a), clampCell(city, e.b)), ids = new Set<number>();
 for (let y=r.y0; y<=r.y1; y++) for (let x=r.x0; x<=r.x1; x++) {
  const b = city.at(x, y);
  if (b?.keepsake) ids.add(b.id);
 }
 return [...ids];
}
// sound names a cue in audio.ts; msg is the status line.
export type EditResult = { ok: boolean; msg?: string; sound?: 'road'|'zone'|'demolish'|'plant'|'build'|'error'; n?: number };
// Undo works on cells, not whole-city snapshots: a record keeps only the roads/zones of the touched cells and the buildings
// standing on them before and after the edit, plus the money spent. Undoing is itself an edit command, applied on the main
// thread and in the worker like any other, so the day, population, milestone and every untouched lot keep running forward.
// Policy: if any touched cell changed after the edit (e.g. a house grew on a fresh zone, or a later edit reused the cells),
// the undo is refused instead of guessing. The worker's verdict is final; the main thread keeps a refused record with its reason
// (see confirm.ts) until the next Ctrl+Z gives it up.
export type UndoRecord = {
 label: string; cells: number[]; spent: number; keep: number[];
 before: CellState;
 after: CellState & { ids: number[] };
 original?: ForwardEdit;
 // Line edits (#57) touch no cells: they keep the whole line list before and after instead.
 lines?: { before: BusLine[]; after: BusLine[]; next: number; afterNext: number };
 // Bus lanes (#108), when the edit changed them: painted or taken off, or pruned because a 大道 under them went away.
 lanes?: { before: number[]; after: number[] };
 // Tram track (#108 step 2), the same way: laid or taken up, or pruned because the road under it went away or became a 小路.
 tracks?: { before: number[]; after: number[] };
 tunnels?: { before: number[]; after: number[] };
 // City event choices (#82): the event as it was pending, and what the choice changed (money, mood lift, the trace it left).
 event?: { id: string; at: number; day: number; money: number; mood: number; trace: Trace | null };
 storyLoss?: { arcs: { arc: StoryArc; index: number }[]; added: StoryEnding[]; evicted: StoryEnding[] };
 // Loans (#112 step 2): borrowed loan record to undo before month-end settlement.
 loan?: { id: number; tier: LoanTier; principal: number; yearDay?: number };
 installment?: { id: number; total: number; label: string };
 sorting?: { before: boolean; after: boolean };
 funding?: { key: FundingKey; before: Funding[FundingKey]; after: Funding[FundingKey] };
};
type CellState = { roads: number[]; zones: number[]; buildings: Building[]; savings?: [number, number][] };
// Expansion is not undoable: the purchase is final (like a milestone).
export const UNDOABLE = new Set<Edit['t']>(['road', 'zone', 'clear', 'erase', 'tree', 'service', 'stop', 'line', 'unline', 'vehicles', 'lane', 'track', 'tunnel', 'event', 'borrow', 'funding', 'sorting', 'landfillPark']);
export const UNDO_DEPTH = 30;
const UNDO_LABEL: Partial<Record<Edit['t'], string>> = { sorting: zh('垃圾分类'), landfillPark: zh('改造成公园'), road: zh('铺路'), zone: zh('划区'), clear: zh('拆除'), erase: zh('拆除'), tree: zh('种树'), service: zh('建设施'), stop: zh('建公交站'), line: zh('规划公交线'), unline: zh('删除公交线'), vehicles: zh('调整车辆'), lane: zh('公交专用道'), track: zh('铺电车轨道'), tunnel: zh('铺隧道'), event: zh('城市小事的选择'), borrow: zh('借入贷款') };
function touchedCells(city: City, e: Edit): number[] {
 const n = city.size, out: number[] = [], box = (x0: number, y0: number, x1: number, y1: number) => {
  for (let y = Math.max(0, y0); y <= Math.min(n-1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(n-1, x1); x++) out.push(y*n+x);
 };
 switch (e.t) {
  case 'road': for (const p of lPath(clampCell(city, e.a), clampCell(city, e.b))) out.push(p.y*n+p.x); break;
  case 'zone': case 'clear': { const r = rect(clampCell(city, e.a), clampCell(city, e.b)); box(r.x0, r.y0, r.x1, r.y1); break; }
  case 'landfillPark': case 'erase': { const b = city.buildings.get(e.id); if (b) box(b.x, b.y, b.x+b.w-1, b.y+b.d-1); break; }
  case 'tree': box(e.p.x, e.p.y, e.p.x, e.p.y); break;
  case 'service': { const s = specs[e.kind]; box(e.p.x, e.p.y, e.p.x+s.w-1, e.p.y+s.d-1); break; }
  case 'stop': box(e.p.x, e.p.y, e.p.x+(e.mode==='metro' ? 1 : 0), e.p.y+(e.mode==='metro' ? 1 : 0)); break;
 }
 return out;
}
const idsOn = (city: City, cells: number[]) => { const s = new Set<number>(); for (const i of cells) if (city.cells[i]) s.add(city.cells[i]); return s; };
// Call before applying an undoable edit; pass the result to finishUndo after it succeeds.
export function beginUndo(city: City, sim: SimState, e: Edit) {
 if (e.t === 'redo') e = e.rec.original ?? e;
 if ('rec' in e || !UNDOABLE.has(e.t)) return null;
 const n = city.size, set = new Set(touchedCells(city, e));
 for (const id of idsOn(city, [...set])) { const b = city.buildings.get(id)!; for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) set.add(y*n+x); }
 const cells = [...set];
 const buildingIds = idsOn(city, cells);
 const buildings = [...buildingIds].map(id => cloneBuilding(city.buildings.get(id)!));
 const arcs = sim.stories.flatMap((arc, index) => buildingIds.has(arc.building) ? [{ arc: { ...arc }, index }] : []);
 const savings: [number, number][] = [];
 for (const b of buildings) {
  const s = city.savingsOf(b.id);
  if (s > 0) savings.push([b.id, s]);
 }
 return { label: e.t==='tree' && e.decor !== undefined ? zh('摆装饰') : e.t==='service' && isLandmark(e.kind) ? zh('建地标') : e.t==='stop' && e.mode==='metro' ? zh('建地铁站') : e.t==='stop' && e.mode==='tram' ? zh('建电车站') : e.t==='funding' ? zh`调整${FUNDING_LABELS[e.key]}` : UNDO_LABEL[e.t]!, cells, money: sim.money, roads: cells.map(i => city.roads[i]), zones: cells.map(i => city.zones[i]),
  buildings, savings, installmentId: sim.nextInstallmentId, original: e,
  stories: arcs.length ? { arcs, endings: sim.storyEndings } : undefined,
  lines: e.t==='line' || e.t==='unline' || e.t==='vehicles' ? { before: copyLines(sim.lines), next: sim.nextLine } : undefined,
  lanes: [...sim.lanes], tracks: [...sim.tracks], tunnels: [...sim.tunnels],
  event: e.t==='event' && sim.pendingEvent ? { id: sim.pendingEvent, at: sim.eventAt, day: sim.eventDay, mood: sim.moodBoost, last: sim.traces[sim.traces.length-1] as Trace | undefined } : undefined,
  loanIdsBefore: e.t === 'borrow' ? sim.loans.map(l => l.id) : undefined,
  sorting: e.t === 'sorting' ? { before: sim.sorting, after: e.on } : undefined,
  funding: e.t === 'funding' ? { key: e.key, before: sim.funding[e.key], after: e.tier } : undefined };
}
// Undo an event choice only while nothing came after it: no new event pending or answered, and its trace still on the map.
function undoEvent(sim: SimState, u: UndoRecord, r: NonNullable<UndoRecord['event']>): EditResult {
 const k = r.trace ? sim.traces.findIndex(t => t.kind === r.trace!.kind && t.at === r.trace!.at && t.until === r.trace!.until) : -1;
 if (sim.pendingEvent || (r.trace && k < 0) || !softById(r.id)) return fail(zh`无法撤销${u.label}：之后城里又有了新的小事。`);
 sim.money -= r.money; sim.moodBoost = Math.max(0, sim.moodBoost-r.mood);
 if (r.money > 0 && sim.bookMore) sim.bookMore.rewards = Math.max(0, sim.bookMore.rewards-r.money);
 if (k >= 0) sim.traces = sim.traces.filter((_, i) => i !== k);
 sim.pendingEvent = r.id; sim.eventAt = r.at; sim.eventDay = r.day;
 return { ok: true, msg: zh`已撤销${u.label}。这件小事又在等你决定了。` };
}
const copyLines = (l: BusLine[]) => l.map(x => ({ ...x, stops: [...x.stops] }));
const sameLines = (a: BusLine[], b: BusLine[]) => {
 const routes = (lines: BusLine[]) => lines.map(({ riderDays: _, stopEditDay: _day, ...line }) => line);
 return JSON.stringify(routes(a))===JSON.stringify(routes(b));
};
const sameList = (a: readonly number[], b: readonly number[]) => a.length===b.length && a.every((v, k) => v===b[k]);
export function finishUndo(city: City, sim: SimState, pre: NonNullable<ReturnType<typeof beginUndo>>): UndoRecord {
 const ids = idsOn(city, pre.cells);
 // Buildings that were there before and are still there were not touched by the edit; leave them alone on undo.
 const keep = pre.buildings.filter(b => ids.has(b.id)).map(b => b.id);
 const keepSet = new Set(keep);
 const savings = pre.savings.filter(([id]) => !keepSet.has(id));
 const plan = sim.installments.find(p => p.id === pre.installmentId);
 const afterIds = [...ids].filter(id => !keepSet.has(id));
 const afterSavings = afterIds.map((id): [number, number] => [id, city.savingsOf(id)]).filter(([, value]) => value > 0);
 const arcs = pre.stories?.arcs.filter(({ arc }) => !keepSet.has(arc.building)) ?? [];
 const endingsBefore = pre.stories?.endings;
 const storyLoss = arcs.length && endingsBefore ? {
  arcs,
  added: sim.storyEndings.filter(e => !endingsBefore.includes(e)),
  evicted: endingsBefore.filter(e => !sim.storyEndings.includes(e)),
 } : undefined;
 return { label: pre.label, cells: pre.cells, keep, spent: Math.max(0, pre.money - sim.money), original: pre.original,
  installment: plan ? { id: plan.id, total: plan.total, label: plan.label } : undefined,
  before: { roads: pre.roads, zones: pre.zones, buildings: pre.buildings.filter(b => !keepSet.has(b.id)), ...(savings.length > 0 ? { savings } : {}) },
  after: { roads: pre.cells.map(i => city.roads[i]), zones: pre.cells.map(i => city.zones[i]), ids: afterIds,
   buildings: afterIds.map(id => cloneBuilding(city.buildings.get(id)!)), ...(afterSavings.length > 0 ? { savings: afterSavings } : {}) },
  lines: pre.lines ? { before: pre.lines.before, after: copyLines(sim.lines), next: pre.lines.next, afterNext: sim.nextLine } : undefined,
  lanes: sameList(pre.lanes, sim.lanes) ? undefined : { before: pre.lanes, after: [...sim.lanes] },
  tracks: sameList(pre.tracks, sim.tracks) ? undefined : { before: pre.tracks, after: [...sim.tracks] },
  tunnels: sameList(pre.tunnels, sim.tunnels) ? undefined : { before: pre.tunnels, after: [...sim.tunnels] },
  sorting: pre.sorting, funding: pre.funding,
  event: pre.event ? { id: pre.event.id, at: pre.event.at, day: pre.event.day, money: sim.money-pre.money, mood: sim.moodBoost-pre.event.mood, trace: newTrace(sim, pre.event.last) } : undefined,
  storyLoss,
  loan: pre.loanIdsBefore !== undefined
   ? (() => {
      const beforeSet = new Set(pre.loanIdsBefore);
      const added = sim.loans.find(l => !beforeSet.has(l.id));
      return added ? { id: added.id, tier: added.tier, principal: LOAN_TIERS[added.tier].principal, yearDay: sim.yearReport?.day ?? -1 } : undefined;
     })()
   : undefined };
}
// The trace a choice left: resolveSoftEvent appends a fresh object, so a last trace that is not the one from before is new.
const newTrace = (sim: SimState, before: Trace | undefined) => { const t = sim.traces[sim.traces.length-1]; return t && t !== before ? { ...t } : null; };
function undoStoryLoss(sim: SimState, { arcs, added, evicted }: NonNullable<UndoRecord['storyLoss']>) {
 const restored = [...sim.stories];
 for (const { arc, index } of arcs) restored.splice(index, 0, { ...arc });
 sim.stories = restored;

 const endings = [...sim.storyEndings];
 let at = endings.length, newer = endings.length;
 for (let i = added.length-1; i >= 0; i--) {
  const loss = added[i];
  while (--at >= 0) {
   const e = endings[at];
   if (e.building === loss.building && e.day === loss.day && e.outcome === loss.outcome && e.title === loss.title) break;
  }
  if (at < 0) break;
  if (i === added.length-1) newer = endings.length-at-1;
  endings.splice(at, 1);
 }
 // New endings can supersede evicted entries even if removing the loss opens a slot again.
 const spareBefore = added.length-evicted.length;
 const superseded = Math.max(0, newer-spareBefore);
 sim.storyEndings = [...evicted.slice(superseded).map(e => ({ ...e })), ...endings].slice(-MAX_STORY_ENDINGS);
}
function applyHistory(city: City, sim: SimState, u: UndoRecord, redo: boolean): EditResult {
 const from = redo ? 'before' : 'after', to = redo ? 'after' : 'before';
 const conflict = (undoMessage: string) => fail(redo ? zh`无法重做${u.label}：相关状态之后变了。` : undoMessage);
 const redone = (): EditResult => ({ ok: true, sound: 'build', msg: zh`已重做${u.label}。` });
 if (redo && u.original && isConstructionEdit(u.original.t)) {
  const why = austerityBuildRefusal(sim);
  if (why) return fail(why);
 }
 if (u.sorting) {
  if (sim.sorting !== u.sorting[from]) return conflict(zh('垃圾分类之后又改过了。'));
  sim.sorting = u.sorting[to]; return redo ? redone() : { ok: true };
 }
 if (u.funding) {
  const { key } = u.funding;
  if (sim.funding[key] !== u.funding[from]) return conflict(zh`无法撤销${u.label}：档位之后又改过了。`);
  const result = setFunding(sim, key, u.funding[to]);
  return result.ok ? (redo ? redone() : { ok: true, sound: 'demolish', msg: zh`已撤销${u.label}。` }) : result;
 }
 if (redo && (u.loan || u.event)) {
  if (!u.original || (u.event && (sim.pendingEvent !== u.event.id || sim.eventAt !== u.event.at || sim.eventDay !== u.event.day))) {
   return conflict('');
  }
  const result = edit(city, sim, u.original);
  return result.ok ? redone() : result;
 }
 if (u.loan) {
  const check = canUndoBorrow(sim, u.loan);
  if (!check.ok) return fail(check.reason);
  sim.loans = sim.loans.filter(l => l.id !== u.loan!.id);
  sim.money -= u.loan.principal;
  if ((u.loan.yearDay ?? -1) === (sim.yearReport?.day ?? -1)) sim.yearFlow.borrowed = Math.max(0, sim.yearFlow.borrowed - u.loan.principal);
  else if (sim.yearReport) sim.yearReport.borrowed = Math.max(0, sim.yearReport.borrowed - u.loan.principal);
  return { ok: true, sound: 'demolish', msg: zh`已撤销${u.label}，退还借款本金 ${yuan(u.loan.principal)}。` };
 }
 if (u.event) return undoEvent(sim, u, u.event);
 if (u.lines) {
  if (!sameLines(sim.lines, u.lines[from])) return conflict(zh`无法撤销${u.label}：公交线路之后又改过了。`);
  sim.lines = copyLines(u.lines[to]).map(({ riderDays: _, stopEditDay: _day, ...line }): BusLine => {
   const current = sim.lines.find(l => l.id === line.id);
   if (!current) return line;
   if (!sameList(current.stops, line.stops)) return { ...line, stopEditDay: sim.day };
   return { ...line, riderDays: current.riderDays, stopEditDay: current.stopEditDay };
  }); sim.nextLine = redo ? u.lines.afterNext : u.lines.next;
  return redo ? redone() : { ok: true, sound: 'demolish', msg: zh`已撤销${u.label}。` };
 }
 if (u.lanes && !sameList(sim.lanes, u.lanes[from])) return conflict(zh`无法撤销${u.label}：公交专用道之后又改过了。`);
 if (u.tunnels && !sameList(sim.tunnels, u.tunnels[from])) return conflict(zh`无法撤销${u.label}：隧道之后又改过了。`);
 if (u.tracks && !sameList(sim.tracks, u.tracks[from])) return conflict(zh`无法撤销${u.label}：电车轨道之后又改过了。`);
 const source = u[from], target = u[to];
 for (let k = 0; k < u.cells.length; k++) {
  const i = u.cells[k];
  if (city.roads[i] !== source.roads[k] || city.zones[i] !== source.zones[k]) return conflict(zh`无法撤销${u.label}：那片地之后又有了变化。`);
 }
 // The buildings on the touched cells must be exactly the ones the edit left there (a house that grew on a fresh zone,
 // or a lot demolished since, means the player has moved on): refuse rather than demolish or resurrect something unrelated.
 const removed = redo ? u.before.buildings.map(b => b.id) : u.after.ids;
 const now = idsOn(city, u.cells), expect = new Set([...removed, ...u.keep]);
 if (now.size !== expect.size || [...now].some(id => !expect.has(id))) return conflict(zh`无法撤销${u.label}：那里之后长出了或拆掉了建筑。`);
 if (source.buildings.some(b => !sameKeepsake(b.keepsake, city.buildings.get(b.id)?.keepsake))) return conflict(zh('那家店后来挂上了铭牌，请用拆除工具确认。'));
 const storyLoss = redo ? undefined : u.storyLoss;
 if (storyLoss && sim.stories.length + storyLoss.arcs.length > MAX_STORIES) return conflict(zh('无法撤销拆除：街坊故事的名额已满。'));
 { const rule = cellsRule(city, sim, u.cells, target.roads, target.zones); if (rule) return fail(redo ? zh`无法重做${u.label}：${rule}` : zh`无法撤销${u.label}：${rule}`); }
 if (redo && (u.lanes || u.tracks)) {
  const changedRoads = new Map(u.cells.map((i, k) => [i, target.roads[k]]));
  const roadAt = (i: number) => changedRoads.get(i) ?? city.roads[i];
  if (u.lanes?.after.some(i => roadAt(i) !== LANE_LEVEL) || u.tracks?.after.some(i => !isTrackRoad(roadAt(i)))) return conflict('');
 }
 if (redo && !sim.free && u.spent > 0 && u.spent > sim.money) return fail(zh`资金不够：需要 ${yuan(u.spent)}。`);
 for (const id of removed) city.remove(id);
 for (let k = 0; k < u.cells.length; k++) { city.roads[u.cells[k]] = target.roads[k]; city.zones[u.cells[k]] = target.zones[k]; }
 const savMap = new Map(target.savings);
 for (const b of target.buildings) city.restore(b, savMap.get(b.id) ?? 0);
 if (storyLoss) undoStoryLoss(sim, storyLoss);
 if (u.lanes) sim.lanes = [...u.lanes[to]];
 if (u.tunnels) sim.tunnels = [...u.tunnels[to]];
 if (u.tracks) sim.tracks = [...u.tracks[to]];
 if (redo) {
  sim.money -= u.spent;
  if (u.installment && !sim.free) {
   const { label, total } = u.installment;
   sim.installments = [...sim.installments, { id: sim.nextInstallmentId++, label, total, remaining: total, monthsLeft: INSTALLMENT_MONTHS }];
  }
  return redone();
 }
 let refund = u.spent;
 if (u.installment) {
  const plan = sim.installments.find(p => p.id === u.installment!.id);
  refund += u.installment.total - (plan?.remaining ?? 0);
  sim.installments = sim.installments.filter(p => p.id !== u.installment!.id);
 }
 sim.money += refund;
 return { ok: true, sound: 'demolish', msg: refund ? zh`已撤销${u.label}，退回 ${yuan(refund)}。` : zh`已撤销${u.label}。` };
}
export const clampCell = (c: City, p: Point) => ({ x: Math.max(0, Math.min(c.size-1, p.x)), y: Math.max(0, Math.min(c.size-1, p.y)) });
export const rect = (a: Point, b: Point) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
// Lay an L-shaped road of one level (#57). fresh: empty tiles to pave; changed: road tiles of another level to rebuild
// (upgrades pay the difference, downgrades are free); tiles already at this level are left alone.
export function roadPlan(city: City, money: number, a: Point, b: Point, level: RoadLevel = 1) {
 const path = lPath(clampCell(city, a), clampCell(city, b)), n = city.size;
 const fresh = path.filter(p => !city.road(p.x, p.y)), changed = path.filter(p => { const v = city.roads[p.y*n+p.x]; return v!==0 && v!==level; });
 const blocked = path.some(p => { const o = city.at(p.x, p.y); return o && o.kind!=='tree' && !city.road(p.x, p.y); });
 // #58: every new tile must be in an open block; new tiles on water are bridges and cost BRIDGE_EXTRA more.
 // #233 D.3: roads can climb or descend at most one terrace step per tile.
 const closed = fresh.some(p => !city.isOpen(p.x, p.y)), bridges = fresh.filter(p => city.water(p.x, p.y)).length;
 const steep = path.some((p, idx) => idx > 0 && Math.abs(city.step(p.x, p.y) - city.step(path[idx-1].x, path[idx-1].y)) > 1);
 let cost = fresh.length*ROAD_LEVELS[level].cost+bridges*BRIDGE_EXTRA; for (const p of changed) cost += levelCost(city.roads[p.y*n+p.x], level);
 return { path, fresh, changed, blocked, closed, bridges, steep, cost, level, ok: !blocked && !closed && !steep && cost<=money && fresh.length+changed.length>0 };
}
// Why a w×d spot can't be built on because of the map itself (#58, #233 D.3), or '' when the map allows it.
export function landReason(city: City, p: Point, w = 1, d = 1) {
 if (!city.inside(p.x, p.y) || !city.inside(p.x+w-1, p.y+d-1)) return '';
 if (!city.openRect(p.x, p.y, p.x+w-1, p.y+d-1)) return zh('这块地还没开放：在「扩张」里买下它。');
 for (let y = p.y; y < p.y+d; y++) for (let x = p.x; x < p.x+w; x++) if (city.water(x, y)) return zh('水面不能建造，只能铺桥。');
 const base = city.terrain[p.y*city.size+p.x];
 for (let y = p.y; y < p.y+d; y++) for (let x = p.x; x < p.x+w; x++) if (city.terrain[y*city.size+x] !== base) return zh('这里有台地高差，建筑需要平整的同阶地面。');
 return '';
}
export const NOT_OPEN = zh('这块地还没开放：在「扩张」里买下它。');
// A facility's spot: its whole footprint free, a road on one of its sides (corners do not count). For a landmark, also
// none of its kind standing yet (one per city): taken is the one already built. Freight (#103 step 4): a depot needs a 大道
// along one side (avenue), a dock water along one side (shore) on a map that has water at all (wet).
export function serviceSpot(city: City, sim: SimState, kind: Facility, p: Point) {
 const { w, d } = specs[kind], free = city.canPlace(p.x, p.y, w, d, true);
 const frontage = isFreight(kind) && freightFrontage(city, kind, p.x, p.y, w, d) >= 0;
 const road = isFreight(kind) ? frontage : isClean(kind) || sideTouches(p.x, p.y, w, d, (x, y) => city.road(x, y));
 const taken = kind === 'airport' ? airportIn(city) : kind === 'university' ? universityIn(city) : isLandmark(kind) ? landmarkIn(city, kind) : undefined;
 const need = isFreight(kind) ? FREIGHT_SITES[kind].need : kind === 'pier' ? 'water' : null, wet = need !== 'water' || hasWater(city);
 const avenue = need !== 'avenue' || frontage;
 const shore = need !== 'water' || sideTouches(p.x, p.y, w, d, (x, y) => city.water(x, y) && !city.road(x, y));
 const edge = kind !== 'station' || p.x === 0 || p.y === 0 || p.x+w === city.size || p.y+d === city.size;
 const cost = facilityInfo(kind).cost; return { free, road, avenue, shore, wet, edge, cost, taken, w, d, ok: edge && free && road && avenue && shore && wet && !taken && (!!sim.free || cost<=sim.money) && canUse(sim, kind) };
}
export const facilityInfo = (k: Facility): { label: string; cost: number; upkeep: number; desc: string } => isWaste(k) ? WASTE[k] : k === 'university' ? UNIVERSITY : k === 'library' ? LIBRARY : k === 'nursery' ? NURSERY : isCulture(k) ? CULTURE[k] : isClean(k) ? CLEAN[k] : isPassenger(k) ? PASSENGER_SITES[k] : isLandmark(k) ? { ...LANDMARKS[k], upkeep: 0 } : isLarge(k) ? LARGE[k] : isFreight(k) ? FREIGHT_SITES[k] : SERVICES[k];
// Why a freight site cannot stand here (#103 step 4), '' when it can. Shared by the edit and the cost tag.
export function freightReason(s: Pick<ReturnType<typeof serviceSpot>, 'avenue' | 'shore' | 'wet' | 'road'>, kind: FreightKind, short = false) {
 if (!s.wet) return short ? zh('这张地图没有水面') : zh('这张地图没有河，也没有海，建不了码头。');
 if (!s.shore) return short ? zh('要挨着水边') : zh('码头要挨着水边，船才靠得了岸。往河边或海边挪一挪。');
 if (!s.avenue) return short ? zh('要挨着大道') : zh('货运站要挨着大道：货车大，要走四车道。先把门前的路改成大道。');
 if (!s.road) return short ? zh('需要货车通行') : zh`${FREIGHT_SITES[kind].label}要挨着货车可通行的道路，货才运得进城。`;
 return '';
}
export function passengerReason(s: Pick<ReturnType<typeof serviceSpot>, 'edge' | 'wet' | 'shore' | 'road'>, kind: PassengerKind) {
 if (!s.edge) return zh('火车站必须紧贴地图边缘，列车才进得了城。');
 if (!s.wet) return zh('这张地图没有河，也没有海，建不了客运码头。');
 if (!s.shore) return zh('客运码头要沿一侧挨着水边，船才靠得了岸。');
 if (!s.road) return zh`${PASSENGER_SITES[kind].label}需要沿一侧临街，旅客才走得进城。`;
 return '';
}
const fail = (msg: string): EditResult => ({ ok: false, msg, sound: 'error' });
// A tram stop (#108 step 2): one free tile beside a road that already has track.
function tramStop(city: City, sim: SimState, p: Point): EditResult {
 const tram = MODES.tram, s = tramStopSpot(city, sim.tracks, p);
 if (!canUse(sim, 'tram')) return fail(zh`电车站在居民达到 ${MILESTONES[unlockLevel('tram')].pop} 人（街区）时解锁。`);
 const land = landReason(city, p); if (land) return fail(land);
 if (!s.free) return fail(zh('这里放不下电车站：需要一格空地。'));
 if (!s.track) return fail(s.road ? zh('电车站要挨着铺了轨道的路。先在门前的街道、大道或步行商店街上铺轨。') : zh('电车站要紧挨着铺了轨道的路。'));
 if (sim.money < tram.stopCost) return fail(zh`资金不够：需要 ${yuan(tram.stopCost)}。`);
 if (!city.place('tramstop', p.x, p.y, 2, 0, undefined, true)) return { ok: false };
 city.zones[p.y*city.size+p.x] = 0; sim.money -= tram.stopCost;
 return { ok: true, sound: 'build', msg: zh`电车站建好了。站前会慢慢热闹起来。切到「线路」把两个以上的电车站连起来。月维护 ${yuan(tram.stopUpkeep)}。` };
}
// The worker runs this too, so free build is enforced there: a free city's money is put back after every edit (nothing it
// builds can run it out, and undo refunds nothing), and canUse lets it build every facility.
export function applyEdit(city: City, sim: SimState, e: Edit): EditResult {
 if ((e.t === 'erase' || e.t === 'clear') && demolitionKeepsakes(city, e).some(id => !e.confirmedKeepsakes?.includes(id))) {
  return fail(zh('这里还有挂着铭牌的老店，请先确认。'));
 }
 const r = edit(city, sim, e); pinFree(sim);
 if (r.ok) closeMissingStories(city, sim);
 // A bus lane lives on a 大道 (#108): when the road under it goes or changes level, the lane goes with it (undo brings it back).
 if (r.ok && sim.lanes.some(i => city.roads[i] !== LANE_LEVEL)) sim.lanes = sim.lanes.filter(i => city.roads[i] === LANE_LEVEL);
 // Tram track (#108 step 2) lives on a 街道 or 大道 the same way: taken up with the road, or when the road becomes a 小路.
 if (r.ok && sim.tracks.some(i => !isTrackRoad(city.roads[i]))) sim.tracks = sim.tracks.filter(i => isTrackRoad(city.roads[i]));
 return r;
}
function setFunding(sim: SimState, key: FundingKey, tier: Funding[FundingKey]): EditResult {
 if (!isFundingChoice(key, tier)) return fail(zh('没有这个档位。'));
 if (sim.austerity.active) return fail(zh('财政紧缩期间，票价回到原价，暂停补贴与经费。'));
 if (sim.funding[key] === tier) return { ok: false };
 sim.funding = { ...sim.funding, [key]: tier };
 return { ok: true };
}

function edit(city: City, sim: SimState, e: Edit): EditResult {
 const n = city.size;
 if (isConstructionEdit(e.t)) {
  const why = austerityBuildRefusal(sim);
  if (why) return fail(why);
 }
 switch (e.t) {
  case 'road': {
   const level = e.level ?? 1, plan = roadPlan(city, sim.money, e.a, e.b, level), name = ROAD_LEVELS[level].name;
   if (plan.closed) return fail(NOT_OPEN);
   // Challenge rules (#84): a road level the map does not allow, or a bridge away from the fords.
   const rule = roadPlanRule(city, sim, plan, level); if (rule) return fail(rule);
   if (plan.steep) return fail(zh('坡度太陡：道路一次只能跨一阶台地。'));
   if (plan.blocked) return fail(zh('道路被建筑挡住了，先拆除或换一条线。'));
   if (!plan.fresh.length && !plan.changed.length) return { ok: false, msg: zh`这里已经是${name}了。` };
   if (plan.cost > sim.money) return fail(zh`资金不够：需要 ${yuan(plan.cost)}。`);
   for (const p of plan.fresh) { const o = city.at(p.x, p.y); if (o) city.remove(o.id); const i = p.y*n+p.x; city.roads[i] = level; city.zones[i] = 0; }
   for (const p of plan.changed) city.roads[p.y*n+p.x] = level;
   sim.money -= plan.cost;
   const bits = [plan.fresh.length ? zh`新铺 ${plan.fresh.length} 格${name}${plan.bridges ? zh`（其中 ${plan.bridges} 格是桥）` : ''}` : '', plan.changed.length ? zh`改建 ${plan.changed.length} 格为${name}` : ''].filter(Boolean).join(LIST);
   return { ok: true, sound: 'road', n: plan.fresh.length+plan.changed.length, msg: zh`${bits}，花费 ${yuan(plan.cost)}。` };
  }
  case 'zone': {
   { const rule = zoneRule(sim, e.z); if (rule) return fail(rule); }
   const r = rect(clampCell(city, e.a), clampCell(city, e.b)); let k = 0, water = 0, closed = 0;
   for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) { const i = y*n+x, o = city.at(x, y);
    if (city.water(x, y)) { water++; continue; } if (!city.isOpen(x, y)) { closed++; continue; }
    if (city.roads[i] || (o && o.kind!=='tree' && ZONE_OF[o.kind]!==e.z)) continue;
    if (city.zones[i]!==e.z) { if (o?.wild) city.remove(o.id); city.zones[i] = e.z; k++; } }
   const skipped = [water ? zh`跳过 ${water} 格水面` : '', closed ? zh`${closed} 格未开放` : ''].filter(Boolean).join('，');
   // Water or closed blocks are a rejection (error cue, like trees and services); a drag over roads or already-zoned land is a silent no-op, as before.
   if (!k) return water || closed ? fail(zh`没有可以划区的空地（${skipped}）。`) : { ok: false, msg: zh('没有可以划区的空地。') };
   return { ok: true, sound: 'zone', msg: zh`划出 ${k} 格${ZONE_NAME[e.z]}${skipped ? paren(skipped) : ''}。道路 3 格内的空地会慢慢长出建筑。` };
  }
  case 'clear': {
   const r = rect(clampCell(city, e.a), clampCell(city, e.b)); let k = 0;
   for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) { const i = y*n+x, o = city.at(x, y); if (o) { city.remove(o.id); k++; } if (city.roads[i] || city.zones[i]) { city.roads[i] = 0; city.zones[i] = 0; k++; } }
   return { ok: k > 0, sound: k ? 'demolish' : undefined, msg: k ? zh('清理完成。留一点空白，新的想法会在这里发生。') : zh('这里没有可以拆除的东西。') };
  }
  case 'erase': return city.remove(e.id) ? { ok: true, sound: 'demolish', msg: zh('拆除完成。') } : { ok: false };
  case 'tree': {
   // #78: the 树木 tool also places street decorations (decor = index into DECORS).
   if (e.decor !== undefined) {
    const d = Number.isInteger(e.decor) ? DECORS[e.decor] : undefined; if (!d) return { ok: false };
    if (sim.money < d.cost) return fail(zh`资金不够：${d.label}需要 ${yuan(d.cost)}。`);
    const land = landReason(city, e.p); if (land) return fail(land);
    if (!city.place('decor', e.p.x, e.p.y, 0, e.decor)) return fail(zh`这里放不下${d.label}。`);
    sim.money -= d.cost; return { ok: true, sound: 'plant', msg: zh`${d.label}摆好了。${d.line}` };
   }
   if (sim.money < TREE_COST) return fail(zh('资金不够种树了。'));
   const land = landReason(city, e.p); if (land) return fail(land);
   const p = e.p, t = city.place('tree', p.x, p.y, (p.x*7+p.y*3)%5===1 ? 1 : 3, (p.x+p.y)%3);
   if (!t) return fail(zh('这里放不下一棵树。'));
   sim.money -= TREE_COST; return { ok: true, sound: 'plant', msg: zh('种下一棵银杏，周边地价会慢慢上升。') };
  }
  case 'service': {
   if (!Object.hasOwn(specs, e.kind) || !(isWaste(e.kind) || e.kind === 'university' || e.kind === 'library' || e.kind === 'nursery' || isCulture(e.kind) || isClean(e.kind) || isLandmark(e.kind) || isLarge(e.kind) || isFreight(e.kind) || isPassenger(e.kind) || Object.hasOwn(SERVICES, e.kind))) return { ok: false };
   const s = serviceSpot(city, sim, e.kind, e.p), info = facilityInfo(e.kind), mark = isLandmark(e.kind);
   if (!canUse(sim, e.kind)) return fail(zh`${info.label}在居民达到 ${MILESTONES[unlockLevel(e.kind)].pop} 人时解锁。`);
   if (s.taken) return fail(zh`${info.label}每座城市只能有一座，已经建在 (${s.taken.x}, ${s.taken.y})。拆掉那座才能换地方。`);
   const land = landReason(city, e.p, s.w, s.d); if (land) return fail(land);
   if (isFreight(e.kind) && !s.wet) return fail(freightReason(s, e.kind));
   if (!s.free) return fail(zh`这里放不下：需要 ${s.w}×${s.d} 的空地。`);
   if (isPassenger(e.kind)) { const why = passengerReason(s, e.kind); if (why) return fail(why); }
   if (isFreight(e.kind)) { const why = freightReason(s, e.kind); if (why) return fail(why); }
   if (!s.road) return fail(mark ? zh`${info.label}需要临街，游客要能走到门口。` : e.kind === 'university' || isCulture(e.kind) ? zh`${info.label}需要临街，大家才走得到门口。` : zh`${info.label}需要临街，服务沿道路覆盖。`);
   if (e.installments && !canInstall(sim, info.cost)) return fail(zh('这项工程不用分期，按原价付就好。'));
   if (!sim.free && !e.installments && sim.money < info.cost) return fail(zh`资金不够：需要 ${yuan(info.cost)}。`);
   if (!city.place(e.kind, e.p.x, e.p.y, isWaste(e.kind) || e.kind === 'university' || e.kind === 'library' || e.kind === 'nursery' || mark || isFreight(e.kind) || isPassenger(e.kind) || isCulture(e.kind) || isClean(e.kind) ? 0 : SERVICE_COLOR[isLarge(e.kind) ? LARGE[e.kind].base : e.kind as ServiceKind], 0, undefined, true)) return { ok: false };
   for (let y = e.p.y; y < e.p.y+s.d; y++) for (let x = e.p.x; x < e.p.x+s.w; x++) city.zones[y*n+x] = 0;
   if (e.installments) addInstallment(sim, info.label, info.cost);
   else sim.money -= info.cost;
   if (mark) return { ok: true, sound: 'build', msg: zh`${info.label}落成了。${LANDMARKS[e.kind as LandmarkKind].line}` };
   if (isLarge(e.kind)) return { ok: true, sound: 'build', msg: zh`${info.label}建好了。${LARGE[e.kind].line}月维护 ${yuan(info.upkeep)}。` };
   if (isFreight(e.kind)) { const f = FREIGHT_SITES[e.kind]; return { ok: true, sound: 'build', msg: zh`${f.label}建好了。${f.line}这片路网每天多走 ${f.cap.toLocaleString(LOCALE)} 件货，运费便宜一些。月维护 ${yuan(f.upkeep)}。` }; }
   return { ok: true, sound: 'build', msg: zh`${info.label}建好了。${info.desc}。月维护 ${yuan(info.upkeep)}。` };
  }
  case 'stop': {
   if (e.mode === 'metro') {
    if (!canUse(sim, 'metro')) return fail(zh`地铁站在居民达到 ${MILESTONES[unlockLevel('metro')].pop} 人（梦城）时解锁。`);
    const land = landReason(city, e.p, 2, 2); if (land) return fail(land);
    const spot = metroStopSpot(city, sim.tunnels, e.p);
    if (!spot.free) return fail(zh('这里放不下地铁站：需要 2×2 的空地。'));
    if (!spot.road) return fail(zh('地铁站需要临街，邻居才走得到入口。'));
    if (!spot.tunnel) return fail(zh('地铁站下方需要先铺隧道。'));
    const m = MODES.metro;
    if (e.installments && !canInstall(sim, m.stopCost)) return fail(zh('自由建造不需要分期。'));
    if (!sim.free && !e.installments && sim.money < m.stopCost) return fail(zh`资金不够：需要 ${yuan(m.stopCost)}。`);
    if (!city.place('metrostation', e.p.x, e.p.y, 2, 0, undefined, true)) return { ok: false };
    for (let y = e.p.y; y < e.p.y+2; y++) for (let x = e.p.x; x < e.p.x+2; x++) city.zones[y*n+x] = 0;
    if (e.installments) addInstallment(sim, zh('地铁站'), m.stopCost);
    else sim.money -= m.stopCost;
    return { ok: true, sound: 'build', msg: zh`地铁站建好了。地下的列车，把远处的街区也带近了。月维护 ${yuan(m.stopUpkeep)}。` };
   }
   if (e.installments) return fail(zh('小站按原价付就好，不用分期。'));
   if (e.mode === 'tram') return tramStop(city, sim, e.p);
   const s = stopSpot(city, e.p);
   if (!canUse(sim, 'bus')) return fail(zh`公交站在居民达到 ${MILESTONES[unlockLevel('bus')].pop} 人时解锁。`);
   const land = landReason(city, e.p); if (land) return fail(land);
   if (!s.free) return fail(zh('这里放不下公交站：需要一格空地。'));
   if (!s.road) return fail(zh('公交站要紧挨着道路。'));
   if (sim.money < TRANSIT.stopCost) return fail(zh`资金不够：需要 ${yuan(TRANSIT.stopCost)}。`);
   if (!city.place('stop', e.p.x, e.p.y, 2, 0, undefined, true)) return { ok: false };
   city.zones[e.p.y*n+e.p.x] = 0; sim.money -= TRANSIT.stopCost;
   return { ok: true, sound: 'build', msg: zh`公交站建好了。切到「线路」把两个以上的站连成一条线。月维护 ${yuan(TRANSIT.stopUpkeep)}。` };
  }
  case 'line': {
   // A line keeps its mode (#108 step 2): an edited line takes the mode it has, a new one the mode it asks for.
   const at = sim.lines.findIndex(l => l.id===e.line.id), kind = lineMode(at >= 0 ? sim.lines[at] : e.line), metro = kind === 'metro', tram = kind === 'tram', ferry = kind === 'ferry';
   if (!canUse(sim, kind)) return fail(zh`${metro ? zh('地铁') : ferry ? zh('渡轮') : tram ? zh('电车') : zh('公交')}线路在居民达到 ${MILESTONES[unlockLevel(kind)].pop} 人时解锁。`);
   const stops = e.line.stops.filter((id, k, a) => a.indexOf(id)===k && city.buildings.get(id)?.kind===STOP_KIND[kind]).slice(0, MAX_LINE_STOPS);
   if (stops.length < 2) return fail(metro ? zh('至少要两个地铁站') : ferry ? zh('至少要两个客运码头') : tram ? zh('一条电车线路至少要连两个电车站。') : zh('一条线路至少要连两个公交站。'));
   if (e.line.id && at < 0) return fail(zh('这条线路已经不在了。'));
   if (at < 0 && sim.lines.length >= MAX_LINES) return fail(zh`最多 ${MAX_LINES} 条线路。`);
   const id = at >= 0 ? e.line.id : sim.nextLine, typed = (e.line.name || '').trim(), name = (at >= 0 && typed === sim.lines[at].name ? typed : typed.slice(0, 12)) || (metro ? zh`地铁 ${id} 号线` : ferry ? zh`渡轮 ${id} 号线` : tram ? zh`电车 ${id} 号线` : zh`${id} 路`), colors = colorsOf(kind);
   const line: BusLine = { id, name, color: colors.includes(e.line.color) ? e.line.color : colors[(id-1)%colors.length], stops };
   if (kind !== 'bus') line.mode = kind;
   if (ferry || metro) { const p = planLine(city, line, sim.budget, new Set(sim.tracks), new Set(sim.tunnels)); if (!p.ok) return fail(p.why); }
   // An edited line keeps its vehicles (#108); a new one may bring a count, else it runs the mode's default.
   const veh = at >= 0 ? sim.lines[at].vehicles : e.line.vehicles; if (veh !== undefined && validVehicles(veh)) line.vehicles = veh;
   if (at >= 0) {
    const previous = sim.lines[at];
    if (sameList(previous.stops, stops)) {
     if (previous.riderDays !== undefined) line.riderDays = previous.riderDays;
     if (previous.stopEditDay !== undefined) line.stopEditDay = previous.stopEditDay;
    } else line.stopEditDay = sim.day;
   }
   if (at >= 0) sim.lines = sim.lines.map((l, k) => k===at ? line : l); else { sim.lines = [...sim.lines, line]; sim.nextLine = id+1; }
   return { ok: true, sound: 'build', msg: zh`${line.name}${at >= 0 ? zh('已更新') : zh('开通了')}：${stops.length} 个站。${tram && at < 0 ? zh('街上又多了电车的声音。') : ''}` };
  }
  case 'vehicles': {
   const l = sim.lines.find(x => x.id===e.id); if (!l) return fail(zh('这条线路已经不在了。'));
   if (!canUse(sim, lineMode(l))) return fail(zh`${modeOf(l).name}线路在居民达到 ${MILESTONES[unlockLevel(lineMode(l))].pop} 人时解锁。`);
   if (!validVehicles(e.n)) return fail(zh`每条线 1 到 ${MAX_VEHICLES} 辆车。`);
   if (lineVehicles(l) === e.n) return { ok: false };
   const more = e.n > lineVehicles(l);
   sim.lines = sim.lines.map(x => x.id===e.id ? { ...x, stops: [...x.stops], vehicles: e.n } : x);
   return { ok: true, sound: 'build', msg: zh`${l.name}${more ? zh('加') : zh('减')}了一辆车，现在 ${e.n} 辆。每辆月维护 ${yuan(modeOf(l).vehicleUpkeep)}，随服务预算增减。` };
  }
  case 'lane': {
   if (!canUse(sim, 'bus')) return fail(zh`公交专用道在居民达到 ${MILESTONES[unlockLevel('bus')].pop} 人时解锁。`);
   const p = lanePlan(city, sim.lanes, clampCell(city, e.a), clampCell(city, e.b));
   if (!p.tiles.length) return fail(zh('公交专用道只能开在大道上。'));
   if (p.off) {
    const off = new Set(p.tiles); sim.lanes = sim.lanes.filter(i => !off.has(i));
    return { ok: true, sound: 'demolish', msg: zh`撤掉了 ${p.tiles.length} 格公交专用道。小汽车又能走满这段大道。` };
   }
   const cost = p.add.length*LANE_COST;
   if (sim.money < cost) return fail(zh`资金不够：需要 ${yuan(cost)}。`);
   sim.lanes = [...sim.lanes, ...p.add].sort((x, y) => x-y); sim.money -= cost;
   return { ok: true, sound: 'road', msg: zh`画好 ${p.add.length} 格公交专用道${p.skipped ? zh('，不是大道的格子跳过了') : ''}。公交在这里不再堵车，这段大道留给小汽车的容量少了一半。` };
  }
  case 'tunnel': {
   if (!canUse(sim, 'metro')) return fail(zh`隧道在居民达到 ${MILESTONES[unlockLevel('metro')].pop} 人（梦城）时解锁。`);
   const { tiles, add, off, closed } = tunnelPlan(city, sim.tunnels, clampCell(city, e.a), clampCell(city, e.b));
   if (closed) return fail(zh('隧道只能铺在已开放的地块下方：先在「扩张」里买下这块地。'));
   if (off) {
    const off = new Set(tiles); sim.tunnels = sim.tunnels.filter(i => !off.has(i));
    return { ok: true, sound: 'demolish', msg: zh`拆掉了 ${tiles.length} 格隧道。地面还是原来的模样。` };
   }
   const cost = add.length*TUNNEL.cost;
   if (!sim.free && sim.money < cost) return fail(zh`资金不够：需要 ${yuan(cost)}。`);
   sim.tunnels = [...sim.tunnels, ...add].sort((a, b) => a-b); sim.money -= cost;
   return { ok: true, sound: 'road', n: add.length, msg: zh`铺好 ${add.length} 格隧道。河流和街区下方，都能静静通过。月维护 ${yuan(add.length*TUNNEL.upkeep)}。` };
  }
  case 'track': {
   if (!canUse(sim, 'tram')) return fail(zh`电车轨道在居民达到 ${MILESTONES[unlockLevel('tram')].pop} 人（街区）时解锁。`);
   const p = trackPlan(city, sim.tracks, clampCell(city, e.a), clampCell(city, e.b)), why = trackRefusal(p);
   if (why) return fail(why);
   if (p.off) {
    const off = new Set(p.tiles); sim.tracks = sim.tracks.filter(i => !off.has(i));
    return { ok: true, sound: 'demolish', msg: zh`拆掉了 ${p.tiles.length} 格电车轨道。路面还在。` };
   }
   const cost = p.add.length*TRACK.cost;
   if (sim.money < cost) return fail(zh`资金不够：需要 ${yuan(cost)}。`);
   sim.tracks = [...sim.tracks, ...p.add].sort((x, y) => x-y); sim.money -= cost;
   const skip = p.lanes ? zh('，小路太窄，跳过了') : p.skipped ? zh('，没有路的格子跳过了') : '';
   const upkeep = yuan(p.add.length*TRACK.upkeep);
   const msg = p.add.every(i => city.roads[i] === 4)
    ? zh`铺好 ${p.add.length} 格电车轨道${skip}。轨道不占地，电车和行人共享步行商店街。月维护 ${upkeep}。`
    : zh`铺好 ${p.add.length} 格电车轨道${skip}。轨道不占地，电车和汽车同走一条街。月维护 ${upkeep}。`;
   return { ok: true, sound: 'road', n: p.add.length, msg };
  }
  case 'unline': {
   const l = sim.lines.find(x => x.id===e.id); if (!l) return fail(zh('这条线路已经不在了。'));
   sim.lines = sim.lines.filter(x => x.id!==e.id);
   return { ok: true, sound: 'demolish', msg: zh`${l.name}停运了。站点还在，可以连成新的线路。` };
  }
  case 'expand': {
   { const rule = expandRule(sim); if (rule) return fail(rule); }
   if (!canExpand(city, e.block)) return fail(city.open[e.block] ? zh('这块地已经开放了。') : zh('只能买和已开放区域相邻的地块。'));
   if (expandLeft(city, sim.milestone) <= 0) return fail(zh('扩张名额用完了：下一个人口里程碑会发新的名额。'));
   const price = expandPrice(city);
   if (sim.money < price) return fail(zh`资金不够：买这块地需要 ${yuan(price)}。`);
   city.open[e.block] = 1; sim.money -= price;
   return { ok: true, sound: 'build', msg: zh`买下了一块 ${BLOCK}×${BLOCK} 的新地，花费 ${yuan(price)}。已开放 ${openCount(city)} 块。` };
  }
  case 'undo': case 'redo': return applyHistory(city, sim, e.rec, e.t === 'redo');
  case 'taxes': if (!isTaxes(e.taxes)) return { ok: false }; sim.taxes = cloneTaxes(e.taxes); return { ok: true };
  case 'sorting':
   if (typeof e.on !== 'boolean') return fail(zh('垃圾分类设置无效。'));
   sim.sorting = e.on; return { ok: true };
  case 'landfillPark': {
   const b = city.buildings.get(e.id);
   if (b?.kind !== 'landfill' || (b.fill ?? 0) < GARBAGE.landfillCap) return fail(zh('填埋场填满后才能改造成公园。'));
   if (!sim.free && sim.money < GARBAGE.conversion) return fail(zh('改造资金不够。'));
   const { x, y } = b; city.remove(b.id);
   city.place('citypark', x, y, 1); sim.money -= GARBAGE.conversion;
   return { ok: true, sound: 'build', msg: zh('旧填埋场变成了街坊的公园。') };
  }
  case 'funding': return setFunding(sim, e.key, e.tier);
  case 'budget':
   if (!sim.free && sim.austerity.active && e.budget > 1) return fail(zh('紧缩状态下，公共服务预算上限为 100%。'));
   if (e.kind) sim.budgets = { ...sim.budgets, [e.kind]: e.budget };
   else { sim.budget = e.budget; sim.budgets = newBudgets(e.budget); }
   return { ok: true };
  case 'tutorial': sim.tutorial = e.step; return { ok: true };
  case 'day': sim.day = e.day; return { ok: true };
  case 'rename': {
   sim.cityName = normalizeCityName(e.name);
   return { ok: true, msg: zh`城市改名为「${cityShown(sim.cityName)}」。` };
  }
  case 'street': {
   const r = applyStreetName(city, sim.streets, e.at, e.axis, e.name);
   if (!r.ok) return fail(r.msg);
   sim.streets = r.stamps;
   return { ok: true, msg: r.msg };
  }
  case 'districtName': {
   if (!Number.isInteger(e.block) || city.open[e.block] !== 1 || typeof e.name !== 'string') return fail(zh('这里没有可以命名的街区。'));
   const name = cleanDistrictName(e.name);
   const names = sim.districtNames.filter(d => d.block !== e.block);
   if (name) names.push({ block: e.block, name });
   sim.districtNames = names.sort((a, b) => a.block-b.block);
   return { ok: true };
  }
  case 'milestone': sim.milestone = Math.max(0, Math.min(MILESTONES.length-1, Math.floor(e.level))); return { ok: true };
  case 'queueEvent': {
   if (sim.pendingEvent || !softById(e.id)) return fail(zh('已有待处理的城市小事。'));
   forceEvent(city, sim, e.id); return { ok: true };
  }
  case 'event': {
   const before = sim.money;
   const r = resolveSoftEvent(sim, e.choice, city);
   if (r.ok && !sim.free && sim.money > before && sim.bookMore) sim.bookMore.rewards += sim.money-before;
   return r.ok ? { ok: true, msg: r.note, sound: 'build' } : fail(zh('没有等待处理的城市小事。'));
  }
  case 'storyChoice': return chooseStory(city, sim, e, e.choice) ? { ok: true } : fail(zh('这幕街坊故事已经翻篇了。'));

  case 'borrow': {
   if (!LOAN_TIER_ORDER.includes(e.tier)) return { ok: false };
   const why = borrowRefusal(sim, e.tier);
   if (why) return fail(why);
   const spec = LOAN_TIERS[e.tier];
   const loan: ActiveLoan = {
    id: sim.nextLoanId++,
    tier: e.tier,
    remaining: spec.principal,
    monthsLeft: spec.months,
    borrowedDay: sim.day,
   };
   sim.loans = [...sim.loans, loan];
   sim.money += spec.principal;
   sim.yearFlow.borrowed += spec.principal;
   return { ok: true, sound: 'build', msg: zh`借入${spec.label} ${yuan(spec.principal)}。期限 ${spec.months} 个月，月利率 ${(spec.monthlyRate * 100).toFixed(1)}%。` };
  }
  case 'repay': {
   if (sim.free) return fail(zh('自由建造模式无须偿还贷款。'));
   const loan = sim.loans.find(l => l.id === e.id);
   if (!loan) return fail(zh('找不到这笔贷款，可能已经结清。'));
   if (sim.money < loan.remaining) return fail(zh`资金不够：提前还清需要 ${yuan(loan.remaining)}。`);
   const spec = LOAN_TIERS[loan.tier];
   sim.money -= loan.remaining;
   sim.yearFlow.earlyRepaid += loan.remaining;
   sim.loans = sim.loans.filter(l => l.id !== e.id);
   return { ok: true, sound: 'build', msg: zh`已提前结清${spec.label}（#${loan.id}），偿还本金 ${yuan(loan.remaining)}。` };
  }
  case 'yearSeen': {
   if (!sim.yearReport || e.day !== sim.yearReport.day) return { ok: false };
   sim.yearSeen = e.day;
   return { ok: true };
  }
  case 'freeBuild': {
   if (sim.free) return fail(zh('这座城市已经是自由建造了。'));
   if (challengeById(sim.challenge)) return fail(zh('挑战城市不能改成自由建造。'));
   sim.free = 1; city.open.fill(1);
   sim.loans = []; sim.installments = []; sim.austerity = noAusterity();
   return { ok: true, sound: 'build', msg: zh`「${cityShown(sim.cityName)}」改成了自由建造：资金不限，设施全部解锁，整张地图都开放了。` };
  }
 }
}
// Edits that change the analysis (map, taxes, budget), as opposed to bookkeeping.
export const affectsAnalysis = (e: Edit) => e.t!=='tutorial' && e.t!=='day' && e.t!=='rename' && e.t!=='street' && e.t!=='districtName' && e.t!=='queueEvent' && e.t!=='borrow' && e.t!=='repay' && e.t!=='yearSeen' && e.t!=='storyChoice';
