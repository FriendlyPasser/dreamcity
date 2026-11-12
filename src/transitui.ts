// The 公交 tool's pure helpers (#57): the line being drawn, the line list, and per-tile route colours for the layer. No DOM.
import type { City } from './core';
import { planLine, lineVehicles, LANE_COST, type LanePlan, LINE_COLORS, MAX_LINE_STOPS, MAX_VEHICLES, type BusLine, type LinePlan, type TransitPlan } from './transit';
export type TransitMode = 'stop' | 'line' | 'lane';
// A line being drawn or edited: id 0 for a new line.
export type Draft = { id: number; stops: number[] };
// Clicking a stop adds it to the end of the draft; clicking one already in it takes it out.
export function toggleStop(d: Draft | null, id: number): Draft {
 const cur = d ?? { id: 0, stops: [] };
 return cur.stops.includes(id) ? { ...cur, stops: cur.stops.filter(s => s !== id) } : { ...cur, stops: [...cur.stops, id].slice(0, MAX_LINE_STOPS) };
}
// The edit a finished draft becomes: an edited line keeps its name and colour; a new one takes the next colour.
export function draftLine(d: Draft, lines: BusLine[], nextLine: number): BusLine {
 const old = lines.find(l => l.id === d.id);
 return { id: old ? d.id : 0, name: old?.name ?? '', color: old?.color ?? LINE_COLORS[(nextLine-1)%LINE_COLORS.length], stops: [...d.stops] };
}
export const draftPlan = (city: City, d: Draft, lines: BusLine[], nextLine: number, budget: number): LinePlan => planLine(city, draftLine(d, lines, nextLine), budget);
export function draftText(d: Draft | null, p: LinePlan | null) {
 if (!d) return '';
 const head = d.id ? `编辑 ${d.id} 路` : '新线路';
 if (d.stops.length < 2 || !p) return `${head}：已选 ${d.stops.length} 站，再点公交站加入（至少两站）`;
 if (!p.ok) return `${head}：${p.why}`;
 return `${head}：${p.stops.length} 站 · ${p.path.length} 格 · ${p.buses} 辆车 · 约 ${Math.max(1, Math.round(p.headway))} 分钟一班 · 每天可载 ${p.capacity} 人`;
}
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
// One row per line: colour, name, riders today against capacity, its vehicles with − / + (#108), edit and delete buttons.
export function lineListHtml(lines: BusLine[], plan: TransitPlan | null, riders: number[] | null) {
 return lines.map(l => {
  const k = plan?.lines.findIndex(p => p.id === l.id) ?? -1, p = k >= 0 ? plan!.lines[k] : null;
  const stat = !p ? `${l.stops.length} 站` : p.ok ? `${riders?.[k] ?? 0} / ${p.capacity} 人 · ${p.stops.length} 站` : `停运：${p.why}`;
  const v = lineVehicles(l), veh = `<span class="line-veh"><button type="button" class="btn-text" data-line-veh="${l.id}" data-n="${v-1}" aria-label="${esc(l.name)}减一辆车"${v <= 1 ? ' disabled' : ''}>−</button>${v} 辆<button type="button" class="btn-text" data-line-veh="${l.id}" data-n="${v+1}" aria-label="${esc(l.name)}加一辆车"${v >= MAX_VEHICLES ? ' disabled' : ''}>+</button></span>`;
  return `<li><i style="background:${hex(l.color)}"></i><b>${esc(l.name)}</b><span>${stat}</span>${veh}<button type="button" class="btn-text" data-line-edit="${l.id}">编辑</button><button type="button" class="btn-text" data-line-del="${l.id}">删除</button></li>`;
 }).join('');
}
// Route colour per road tile for the 公交覆盖 layer (-1 none); a tile on several lines shows the first.
export function routeColors(plan: TransitPlan, N: number) {
 const c = new Int32Array(N).fill(-1);
 for (const l of plan.lines) if (l.ok) for (const i of l.path) if (c[i] < 0) c[i] = l.color;
 return c;
}
// The cost tag under the pointer while dragging a bus lane (#108).
export function laneCostTag(p: LanePlan, money: number) {
 if (!p.tiles.length) return { text: '公交专用道只能开在大道上', bad: true };
 if (p.off) return { text: `撤掉 ${p.tiles.length} 格专用道`, bad: false };
 const cost = p.add.length*LANE_COST;
 return { text: `专用道 ${p.add.length} 格 · ¥${cost}${p.skipped ? ` · 跳过 ${p.skipped} 格非大道` : ''}`, bad: cost > money };
}
