// Player edits as plain commands. Pure and deterministic: the main thread applies them at once to its mirror for instant feedback,
// the simulation worker applies the same command to the authoritative city, so both stay identical.
import { City, lPath, ZONE_OF, SERVICE_COLOR, type Point, type Zone, type ServiceKind } from './core';
import { ROAD_COST, TREE_COST, SERVICES, type SimState, type Taxes } from './sim';
import { isUnlocked, MILESTONES, unlockLevel } from './progress';
export type Edit =
 | { t: 'road'; a: Point; b: Point } | { t: 'zone'; a: Point; b: Point; z: Zone } | { t: 'clear'; a: Point; b: Point }
 | { t: 'erase'; id: number } | { t: 'tree'; p: Point } | { t: 'service'; kind: ServiceKind; p: Point }
 | { t: 'taxes'; taxes: Taxes } | { t: 'budget'; budget: number } | { t: 'tutorial'; step: number } | { t: 'day'; day: number };
// sound names a cue in audio.ts; msg is the status line.
export type EditResult = { ok: boolean; msg?: string; sound?: 'road'|'zone'|'demolish'|'plant'|'build'|'error'; n?: number };
const yuan = (n: number) => `¥${Math.round(n).toLocaleString('zh-CN')}`;
export const clampCell = (c: City, p: Point) => ({ x: Math.max(0, Math.min(c.size-1, p.x)), y: Math.max(0, Math.min(c.size-1, p.y)) });
export const rect = (a: Point, b: Point) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
export function roadPlan(city: City, money: number, a: Point, b: Point) {
 const path = lPath(clampCell(city, a), clampCell(city, b)), fresh = path.filter(p => !city.road(p.x, p.y));
 const blocked = path.some(p => { const o = city.at(p.x, p.y); return o && o.kind!=='tree'; });
 const cost = fresh.length*ROAD_COST; return { path, fresh, blocked, cost, ok: !blocked && cost<=money && fresh.length>0 };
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
   const plan = roadPlan(city, sim.money, e.a, e.b);
   if (plan.blocked) return fail('道路被建筑挡住了，先拆除或换一条线。');
   if (!plan.fresh.length) return { ok: false, msg: '这里已经是道路了。' };
   if (plan.cost > sim.money) return fail(`资金不够：需要 ${yuan(plan.cost)}。`);
   for (const p of plan.fresh) { const o = city.at(p.x, p.y); if (o) city.remove(o.id); const i = p.y*n+p.x; city.roads[i] = 1; city.zones[i] = 0; }
   sim.money -= plan.cost; return { ok: true, sound: 'road', n: plan.fresh.length, msg: `新铺 ${plan.fresh.length} 格道路，花费 ${yuan(plan.cost)}。` };
  }
  case 'zone': {
   const r = rect(clampCell(city, e.a), clampCell(city, e.b)); let k = 0;
   for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) { const i = y*n+x, o = city.at(x, y); if (city.roads[i] || (o && o.kind!=='tree' && ZONE_OF[o.kind]!==e.z)) continue; if (city.zones[i]!==e.z) { city.zones[i] = e.z; k++; } }
   return { ok: k > 0, sound: k ? 'zone' : undefined, msg: k ? `划出 ${k} 格${['', '住宅区', '商业区', '工业区'][e.z]}。道路 3 格内的空地会慢慢长出建筑。` : '没有可以划区的空地。' };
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
  case 'taxes': sim.taxes = { ...e.taxes }; return { ok: true };
  case 'budget': sim.budget = e.budget; return { ok: true };
  case 'tutorial': sim.tutorial = e.step; return { ok: true };
  case 'day': sim.day = e.day; return { ok: true };
 }
}
// Edits that change the analysis (map, taxes, budget), as opposed to bookkeeping.
export const affectsAnalysis = (e: Edit) => e.t!=='tutorial' && e.t!=='day';
