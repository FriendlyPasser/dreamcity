// Player edits as plain commands. Pure and deterministic: the main thread applies them at once to its mirror for instant feedback,
// the simulation worker applies the same command to the authoritative city, so both stay identical.
import { City, lPath, type Building, ZONE_OF, ZONE_NAME, SERVICE_COLOR, type Point, type Zone, type ServiceKind } from './core';
import { TREE_COST, SERVICES, type SimState, type Taxes } from './sim';
import { ROAD_LEVELS, levelCost, type RoadLevel } from './roads';
import { isUnlocked, MILESTONES, unlockLevel } from './progress';
import { normalizeCityName, resolveSoftEvent, softById } from './goals';
export type Edit =
 | { t: 'road'; a: Point; b: Point; level?: RoadLevel } | { t: 'zone'; a: Point; b: Point; z: Zone } | { t: 'clear'; a: Point; b: Point }
 | { t: 'erase'; id: number } | { t: 'tree'; p: Point } | { t: 'service'; kind: ServiceKind; p: Point }
 | { t: 'undo'; rec: UndoRecord }
 | { t: 'taxes'; taxes: Taxes } | { t: 'budget'; budget: number } | { t: 'tutorial'; step: number } | { t: 'day'; day: number }
 | { t: 'rename'; name: string } | { t: 'event'; choice: string }
 // Test hook (like 'day'): queue a city event as if a month end had drawn it.
 | { t: 'queueEvent'; id: string };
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
 before: { roads: number[]; zones: number[]; buildings: Building[] };
 after: { roads: number[]; zones: number[]; ids: number[] };
};
export const UNDOABLE = new Set<Edit['t']>(['road', 'zone', 'clear', 'erase', 'tree', 'service']);
export const UNDO_DEPTH = 30;
const UNDO_LABEL: Partial<Record<Edit['t'], string>> = { road: '铺路', zone: '划区', clear: '拆除', erase: '拆除', tree: '种树', service: '建设施' };
function touchedCells(city: City, e: Edit): number[] {
 const n = city.size, out: number[] = [], box = (x0: number, y0: number, x1: number, y1: number) => {
  for (let y = Math.max(0, y0); y <= Math.min(n-1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(n-1, x1); x++) out.push(y*n+x);
 };
 switch (e.t) {
  case 'road': for (const p of lPath(clampCell(city, e.a), clampCell(city, e.b))) out.push(p.y*n+p.x); break;
  case 'zone': case 'clear': { const r = rect(clampCell(city, e.a), clampCell(city, e.b)); box(r.x0, r.y0, r.x1, r.y1); break; }
  case 'erase': { const b = city.buildings.get(e.id); if (b) box(b.x, b.y, b.x+b.w-1, b.y+b.d-1); break; }
  case 'tree': box(e.p.x, e.p.y, e.p.x, e.p.y); break;
  case 'service': box(e.p.x, e.p.y, e.p.x+1, e.p.y+1); break;
 }
 return out;
}
const idsOn = (city: City, cells: number[]) => { const s = new Set<number>(); for (const i of cells) if (city.cells[i]) s.add(city.cells[i]); return s; };
// Call before applying an undoable edit; pass the result to finishUndo after it succeeds.
export function beginUndo(city: City, sim: SimState, e: Edit) {
 if (!UNDOABLE.has(e.t)) return null;
 const n = city.size, set = new Set(touchedCells(city, e));
 for (const id of idsOn(city, [...set])) { const b = city.buildings.get(id)!; for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) set.add(y*n+x); }
 const cells = [...set];
 return { label: UNDO_LABEL[e.t]!, cells, money: sim.money, roads: cells.map(i => city.roads[i]), zones: cells.map(i => city.zones[i]),
  buildings: [...idsOn(city, cells)].map(id => ({ ...city.buildings.get(id)! })) };
}
export function finishUndo(city: City, sim: SimState, pre: NonNullable<ReturnType<typeof beginUndo>>): UndoRecord {
 const ids = idsOn(city, pre.cells);
 // Buildings that were there before and are still there were not touched by the edit; leave them alone on undo.
 const keep = pre.buildings.filter(b => ids.has(b.id)).map(b => b.id);
 return { label: pre.label, cells: pre.cells, keep, spent: Math.max(0, pre.money - sim.money),
  before: { roads: pre.roads, zones: pre.zones, buildings: pre.buildings.filter(b => !keep.includes(b.id)) },
  after: { roads: pre.cells.map(i => city.roads[i]), zones: pre.cells.map(i => city.zones[i]), ids: [...ids].filter(id => !keep.includes(id)) } };
}
function applyUndo(city: City, sim: SimState, u: UndoRecord): EditResult {
 for (let k = 0; k < u.cells.length; k++) {
  const i = u.cells[k];
  if (city.roads[i] !== u.after.roads[k] || city.zones[i] !== u.after.zones[k]) return fail(`无法撤销${u.label}：那片地之后又有了变化。`);
 }
 // The buildings on the touched cells must be exactly the ones the edit left there (a house that grew on a fresh zone,
 // or a lot demolished since, means the player has moved on): refuse rather than demolish or resurrect something unrelated.
 const now = idsOn(city, u.cells), expect = new Set([...u.after.ids, ...u.keep]);
 if (now.size !== expect.size || [...now].some(id => !expect.has(id))) return fail(`无法撤销${u.label}：那里之后长出了或拆掉了建筑。`);
 for (const id of u.after.ids) city.remove(id);
 for (let k = 0; k < u.cells.length; k++) { city.roads[u.cells[k]] = u.before.roads[k]; city.zones[u.cells[k]] = u.before.zones[k]; }
 for (const b of u.before.buildings) city.restore(b);
 sim.money += u.spent;
 return { ok: true, sound: 'demolish', msg: u.spent ? `已撤销${u.label}，退回 ${yuan(u.spent)}。` : `已撤销${u.label}。` };
}
const yuan = (n: number) => `¥${Math.round(n).toLocaleString('zh-CN')}`;
export const clampCell = (c: City, p: Point) => ({ x: Math.max(0, Math.min(c.size-1, p.x)), y: Math.max(0, Math.min(c.size-1, p.y)) });
export const rect = (a: Point, b: Point) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
// Lay an L-shaped road of one level (#57). fresh: empty tiles to pave; changed: road tiles of another level to rebuild
// (upgrades pay the difference, downgrades are free); tiles already at this level are left alone.
export function roadPlan(city: City, money: number, a: Point, b: Point, level: RoadLevel = 1) {
 const path = lPath(clampCell(city, a), clampCell(city, b)), n = city.size;
 const fresh = path.filter(p => !city.road(p.x, p.y)), changed = path.filter(p => { const v = city.roads[p.y*n+p.x]; return v!==0 && v!==level; });
 const blocked = path.some(p => { const o = city.at(p.x, p.y); return o && o.kind!=='tree' && !city.road(p.x, p.y); });
 let cost = fresh.length*ROAD_LEVELS[level].cost; for (const p of changed) cost += levelCost(city.roads[p.y*n+p.x], level);
 return { path, fresh, changed, blocked, cost, level, ok: !blocked && cost<=money && fresh.length+changed.length>0 };
}
export function serviceSpot(city: City, sim: SimState, kind: ServiceKind, p: Point) {
 const free = city.canPlace(p.x, p.y, 2, 2); let road = false;
 for (let y = p.y-1; y <= p.y+2; y++) for (let x = p.x-1; x <= p.x+2; x++) { const edge = (x===p.x-1||x===p.x+2)!==(y===p.y-1||y===p.y+2); if (edge && city.road(x, y)) road = true; }
 const cost = SERVICES[kind].cost; return { free, road, cost, ok: free && road && cost<=sim.money && isUnlocked(sim.milestone, kind) };
}
const fail = (msg: string): EditResult => ({ ok: false, msg, sound: 'error' });
export function applyEdit(city: City, sim: SimState, e: Edit): EditResult {
 const n = city.size;
 switch (e.t) {
  case 'road': {
   const level = e.level ?? 1, plan = roadPlan(city, sim.money, e.a, e.b, level), name = ROAD_LEVELS[level].name;
   if (plan.blocked) return fail('道路被建筑挡住了，先拆除或换一条线。');
   if (!plan.fresh.length && !plan.changed.length) return { ok: false, msg: `这里已经是${name}了。` };
   if (plan.cost > sim.money) return fail(`资金不够：需要 ${yuan(plan.cost)}。`);
   for (const p of plan.fresh) { const o = city.at(p.x, p.y); if (o) city.remove(o.id); const i = p.y*n+p.x; city.roads[i] = level; city.zones[i] = 0; }
   for (const p of plan.changed) city.roads[p.y*n+p.x] = level;
   sim.money -= plan.cost;
   const bits = [plan.fresh.length ? `新铺 ${plan.fresh.length} 格${name}` : '', plan.changed.length ? `改建 ${plan.changed.length} 格为${name}` : ''].filter(Boolean).join('，');
   return { ok: true, sound: 'road', n: plan.fresh.length+plan.changed.length, msg: `${bits}，花费 ${yuan(plan.cost)}。` };
  }
  case 'zone': {
   const r = rect(clampCell(city, e.a), clampCell(city, e.b)); let k = 0;
   for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) { const i = y*n+x, o = city.at(x, y); if (city.roads[i] || (o && o.kind!=='tree' && ZONE_OF[o.kind]!==e.z)) continue; if (city.zones[i]!==e.z) { city.zones[i] = e.z; k++; } }
   return { ok: k > 0, sound: k ? 'zone' : undefined, msg: k ? `划出 ${k} 格${ZONE_NAME[e.z]}。道路 3 格内的空地会慢慢长出建筑。` : '没有可以划区的空地。' };
  }
  case 'clear': {
   const r = rect(clampCell(city, e.a), clampCell(city, e.b)); let k = 0;
   for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) { const i = y*n+x, o = city.at(x, y); if (o) { city.remove(o.id); k++; } if (city.roads[i] || city.zones[i]) { city.roads[i] = 0; city.zones[i] = 0; k++; } }
   return { ok: k > 0, sound: k ? 'demolish' : undefined, msg: k ? '清理完成。留一点空白，新的想法会在这里发生。' : '这里没有可以拆除的东西。' };
  }
  case 'erase': return city.remove(e.id) ? { ok: true, sound: 'demolish', msg: '拆除完成。' } : { ok: false };
  case 'tree': {
   if (sim.money < TREE_COST) return fail('资金不够种树了。');
   const p = e.p, t = city.place('tree', p.x, p.y, (p.x*7+p.y*3)%5===1 ? 1 : 3, (p.x+p.y)%3);
   if (!t) return fail('这里放不下一棵树。');
   sim.money -= TREE_COST; return { ok: true, sound: 'plant', msg: '种下一棵银杏，周边地价会慢慢上升。' };
  }
  case 'service': {
   const s = serviceSpot(city, sim, e.kind, e.p), info = SERVICES[e.kind];
   if (!isUnlocked(sim.milestone, e.kind)) return fail(`${info.label}在居民达到 ${MILESTONES[unlockLevel(e.kind)].pop} 人时解锁。`);
   if (!s.free) return fail('这里放不下：需要 2×2 的空地。');
   if (!s.road) return fail(`${info.label}需要临街，服务沿道路覆盖。`);
   if (!s.ok) return fail(`资金不够：需要 ${yuan(info.cost)}。`);
   if (!city.place(e.kind, e.p.x, e.p.y, SERVICE_COLOR[e.kind])) return { ok: false };
   for (let y = e.p.y; y < e.p.y+2; y++) for (let x = e.p.x; x < e.p.x+2; x++) city.zones[y*n+x] = 0;
   sim.money -= info.cost; return { ok: true, sound: 'build', msg: `${info.label}建好了。${info.desc}。月维护 ${yuan(info.upkeep)}。` };
  }
  case 'undo': return applyUndo(city, sim, e.rec);
  case 'taxes': sim.taxes = { ...e.taxes }; return { ok: true };
  case 'budget': sim.budget = e.budget; return { ok: true };
  case 'tutorial': sim.tutorial = e.step; return { ok: true };
  case 'day': sim.day = e.day; return { ok: true };
  case 'rename': {
   sim.cityName = normalizeCityName(e.name);
   return { ok: true, msg: `城市改名为「${sim.cityName}」。` };
  }
  case 'queueEvent': {
   if (sim.pendingEvent || !softById(e.id)) return fail('已有待处理的城市小事。');
   sim.pendingEvent = e.id; return { ok: true };
  }
  case 'event': {
   const r = resolveSoftEvent(sim, e.choice);
   return r.ok ? { ok: true, msg: r.note, sound: 'build' } : fail('没有等待处理的城市小事。');
  }
 }
}
// Edits that change the analysis (map, taxes, budget), as opposed to bookkeeping.
export const affectsAnalysis = (e: Edit) => e.t!=='tutorial' && e.t!=='day' && e.t!=='rename' && e.t!=='queueEvent';
