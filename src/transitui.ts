// The 公交 tool's pure helpers (#57): the line being drawn, the line list, and per-tile route colours for the layer. No DOM.
import { zh, COLON } from './i18n';
import { iso, type City } from './core';
import { MODES, transitModeCover, type ModeKind } from './transit';
import type { inspectLine } from './transitinspect';
import { planLine, lineVehicles, modeOf, LANE_COST, TRACK, colorsOf, trackRefusal, type LanePlan, type TrackPlan, MAX_LINE_STOPS, MAX_VEHICLES, type BusLine, type LinePlan, type TransitPlan } from './transit';
// tramstop / track (#108 step 2): the tram's stops and track; 'line' draws a line of either mode.
export type TransitMode = 'stop' | 'line' | 'lane' | 'tramstop' | 'track' | 'ferry' | 'metrostation' | 'tunnel';
// A line being drawn or edited: id 0 for a new line. mode 'tram' (#108 step 2): a tram line (set by the first stop clicked).
export type Draft = { id: number; stops: number[]; mode?: BusLine['mode'] };
// Clicking a stop adds it to the end of the draft; clicking one already in it takes it out.
export function toggleStop(d: Draft | null, id: number): Draft {
 const cur = d ?? { id: 0, stops: [] };
 return cur.stops.includes(id) ? { ...cur, stops: cur.stops.filter(s => s !== id) } : { ...cur, stops: [...cur.stops, id].slice(0, MAX_LINE_STOPS) };
}
// The edit a finished draft becomes: an edited line keeps its name and colour; a new one takes the next colour.
export function draftLine(d: Draft, lines: BusLine[], nextLine: number): BusLine {
 const old = lines.find(l => l.id === d.id), mode = old ? old.mode : d.mode, colors = colorsOf(mode ?? 'bus');
 const l: BusLine = { id: old ? d.id : 0, name: old?.name ?? '', color: old?.color ?? colors[(nextLine-1)%colors.length], stops: [...d.stops] };
 if (mode) l.mode = mode;
 return l;
}
export const draftPlan = (city: City, d: Draft, lines: BusLine[], nextLine: number, budget: number, tracks: readonly number[] = [], tunnels: readonly number[] = []): LinePlan => planLine(city, draftLine(d, lines, nextLine), budget, new Set(tracks), new Set(tunnels));
export function draftText(d: Draft | null, p: LinePlan | null) {
 if (!d) return '';
 const metro = d.mode === 'metro', ferry = d.mode === 'ferry', tram = d.mode === 'tram', head = d.id ? zh`编辑 ${d.id} ${tram || metro ? zh('号线') : zh('路')}` : metro ? zh('新地铁线路') : ferry ? zh('新渡轮线路') : tram ? zh('新电车线路') : zh('新线路');
 if (d.stops.length < 2 || !p) return zh`${head}：已选 ${d.stops.length} 站，再点${metro ? zh('地铁站') : ferry ? zh('客运码头') : tram ? zh('电车站') : zh('公交站')}加入（至少两站）`;
 if (!p.ok) return `${head}${COLON}${p.why}`;
 return zh`${head}：${p.stops.length} 站 · ${p.path.length} 格 · ${p.buses} 辆车 · 约 ${Math.max(1, Math.round(p.headway))} 分钟一班 · 每天可载 ${p.capacity} 人`;
}
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
// One row per line: colour, name, riders today against capacity, its vehicles with − / + (#108), edit and delete buttons.
export function lineListHtml(lines: BusLine[], plan: TransitPlan | null, riders: number[] | null) {
 return lines.map(l => {
  const k = plan?.lines.findIndex(p => p.id === l.id) ?? -1, p = k >= 0 ? plan!.lines[k] : null;
  const stat = (!p ? zh`${l.stops.length} 站` : p.ok ? zh`${riders?.[k] ?? 0} / ${p.capacity} 人 · ${p.stops.length} 站${riders && !riders[k] ? zh(' · 空驶（调整站点）') : ''}` : zh`停运：${p.why}`)+zh` · 月票 +¥${modeOf(l).fare}/段`;
  const v = lineVehicles(l), veh = `<span class="line-veh"><button type="button" class="btn-text" data-line-veh="${l.id}" data-n="${v-1}" aria-label="${zh`${esc(l.name)}减一辆车`}"${v <= 1 ? ' disabled' : ''}>−</button>${zh`${v} 辆`}<button type="button" class="btn-text" data-line-veh="${l.id}" data-n="${v+1}" aria-label="${zh`${esc(l.name)}加一辆车`}"${v >= MAX_VEHICLES ? ' disabled' : ''}>+</button></span>`;
  const tag = l.mode === 'metro' ? zh('<em class="line-mode metro">地铁</em>') : l.mode === 'ferry' ? zh('<em class="line-mode">渡轮</em>') : l.mode === 'tram' ? zh('<em class="line-mode">电车</em>') : '';
  const inspect = p?.ok && riders?.[k] === 0 ? `<button type="button" class="btn-text" data-line-inspect="${l.id}">${zh('查覆盖')}</button>` : '';
  return `<li${l.mode === 'tram' ? ' class="tram"' : ''}><i style="background:${hex(l.color)}"></i><b>${esc(l.name)}</b>${tag}<span>${stat}</span>${veh}${inspect}<button type="button" class="btn-text" data-line-edit="${l.id}">${zh`编辑`}</button><button type="button" class="btn-text" data-line-del="${l.id}">${zh`删除`}</button></li>`;
 }).join('');
}
export function emptyLineAt(plan: TransitPlan, riders: readonly number[], tile: number, building: number | undefined, selected: number | null, underground = false) {
 const matches = plan.lines.filter((l, k) => l.ok && riders[k] === 0 && (!underground || l.kind === 'metro')
  && (l.path.includes(tile) || l.stopRoad.includes(tile) || (building !== undefined && l.stops.includes(building))));
 return matches.length ? matches[(matches.findIndex(l => l.id === selected)+1)%matches.length].id : null;
}
export const CATCHMENT_INK = { road: 0x647c85, home: 0x078368, work: 0xbd6616, both: 0x8857b2 };
export const transitInspectHint = () => `<small title="${esc(zh('用浏览工具点击空驶线路，查看各站覆盖。'))}">${zh('空驶线路 · 查覆盖')}</small>`;
export function inspectionHtml({ line, stops, example, workers, jobs, unserved, editedToday }: ReturnType<typeof inspectLine>) {
 const swatch = (key: keyof typeof CATCHMENT_INK, label: string) => `<span><em style="background:${hex(CATCHMENT_INK[key])}"></em>${label}</span>`;
 const item = (label: string, detail: string) => `<span title="${esc(detail)}">${label}</span>`;
 const reasons: string[] = [], details: string[] = [];
 const reason = (label: string, detail: string) => { reasons.push(item(label, detail)); details.push(`<li>${esc(detail)}</li>`); };
 if (!workers && !jobs) reason(zh('无住宅与岗位'), zh('各站步行范围内既没有通勤居民，也没有岗位。'));
 else if (!workers) reason(zh('无通勤居民'), zh('住宅端未接到通勤居民：试着把一站移到住宅附近。'));
 else if (!jobs) reason(zh('无岗位'), zh('岗位端未接到岗位：试着把一站移到工作地附近。'));
 if (editedToday) reason(zh('刚改站 · 未过一天'), zh('调整站点后还没过一个模拟日。当前客流是重算后的估计，不代表下一天的结算结果。'));
 if (jobs > 0 && jobs < workers) reason(zh`岗位少 ${jobs}`, zh`步行范围内有 ${workers} 名潜在通勤居民，但只有 ${jobs} 个岗位，可通勤的人数有限。`);
 if (unserved) reason(zh`缺水电 ${unserved}`, zh`步行范围内有 ${unserved} 栋建筑缺水电，入住率和岗位增长受限。`);
 if (example) {
  const { from, to, minutes, direct, transit } = example;
  reason(transit ? zh`${from}→${to} · 其他线路 ${minutes}/${direct} 分` : zh`${from}→${to} · 开车 ${minutes}/${direct} 分`, transit
   ? zh`例如第 ${from} 站到第 ${to} 站，有一批通勤者可走更快的公交路线（约 ${minutes} 分钟，本线直达约 ${direct} 分钟）。`
   : zh`例如第 ${from} 站到第 ${to} 站，有一批通勤者开车更快（约 ${minutes} 分钟，本线直达约 ${direct} 分钟）。`);
 }
 if (!reasons.length) reason(zh('原因不明'), zh('现有通勤数据不足以解释为什么没有乘客。'));
 const summary = `<b>${esc(line.name)} · ${zh('空驶 · 0 人')}</b><div class="transit-keys">${swatch('road', zh('步行可达道路'))}${swatch('home', zh('住宅'))}${swatch('work', zh('岗位'))}${swatch('both', zh('住宅和岗位'))}</div><ol class="line-catchment-stops" title="${esc(zh('按道路步行距离归入本线最近的一站。'))}">${stops.map(s => `<li>${item(zh`住宅 ${s.workers} · 岗位 ${s.jobs}`, zh`通勤居民 ${s.workers} · 岗位 ${s.jobs}`)}</li>`).join('')}</ol><p class="line-catchment-reasons">${reasons.join(' · ')}</p>`;
 return { summary, details: details.join('') };
}
// Route colour per road tile for the 公共交通 layer (-1 none); a tile on several lines shows the first, trams (#108 step 2)
// before buses, so a tram line on a street that buses also use still shows its rails' colour.
export function routeColors(plan: TransitPlan, N: number) {
 const c = new Int32Array(N).fill(-1);
 for (const tram of [true, false]) for (const l of plan.lines) if (l.ok && (l.kind === 'tram') === tram) for (const i of l.path) if (c[i] < 0) c[i] = l.color;
 return c;
}
export const TRANSIT_INK: Record<ModeKind, number> = { bus: 0xb77b30, tram: 0x278e7c, metro: 0x8c60c0, ferry: 0x347fb6 };
export const FLOW_TOP = 200;
export const flowWidth = (riders: number) => 2+6*Math.min(1, Math.max(0, riders)/FLOW_TOP);
export function transitLegendHtml() {
 return `<div class="transit-keys">${(Object.keys(TRANSIT_INK) as ModeKind[]).map(k => `<span><em style="background:${hex(TRANSIT_INK[k])}"></em>${zh`${MODES[k].name} · ${MODES[k].walkReach} 格`}</span>`).join('')}</div><div class="transit-scale">${zh`线宽 · 人次/日${[0, 100, FLOW_TOP].map(n => `<span><em style="height:${flowWidth(n)}px"></em>${n}${n === FLOW_TOP ? '+' : ''}</span>`).join('')}`}</div><small>${zh`淡色：步行覆盖 · 圆点：站点 · 灰线：空驶（调整站点） · 客流双向合计`}</small>`;
}
type LayerEdge = { x0: number; y0: number; x1: number; y1: number; color: number; width: number };
export function transitLayerData(city: City, plan: TransitPlan, loads: readonly Uint32Array[], reach: number, project = iso) {
 const covers = transitModeCover(city, plan, reach), edges = new Map<number, LayerEdge[]>(), stops = new Map<number, { color: number; offset: number }[]>();
 const colors = new Int32Array(city.size*city.size).fill(-1), strength = new Float32Array(colors.length);
 // Equal-strength overlaps favour metro, then tram, ferry and bus; every mode remains visible on routes and stops.
 for (const kind of ['metro', 'tram', 'ferry', 'bus'] as const) {
  const cover = covers[kind]; if (!cover) continue;
  for (let i = 0; i < cover.length; i++) if (cover[i] > strength[i]) { strength[i] = cover[i]; colors[i] = TRANSIT_INK[kind]; }
 }
 plan.lines.forEach((l, k) => {
  if (!l.ok) return;
  const color = loads[k]?.some(n => n > 0) ? TRANSIT_INK[l.kind] : 0x9b9b9b, offset = (k%3-1)*3;
  for (const i of l.stopRoad) { const a = stops.get(i) ?? []; a.push({ color, offset }); stops.set(i, a); }
  for (let p = 0; p+1 < l.path.length; p++) {
   const i = l.path[p], j = l.path[p+1], a = project(i%city.size+.5, Math.floor(i/city.size)+.5), b = project(j%city.size+.5, Math.floor(j/city.size)+.5);
   const len = Math.hypot(b.x-a.x, b.y-a.y); if (!len) continue;
   const dx = -(b.y-a.y)/len*offset, dy = (b.x-a.x)/len*offset, rows = edges.get(i) ?? [];
   rows.push({ x0: a.x+dx, y0: a.y+dy, x1: b.x+dx, y1: b.y+dy, color, width: flowWidth(loads[k]?.[p] ?? 0) }); edges.set(i, rows);
  }
 });
 return { colors, strength, edges, stops };
}
// The cost tag under the pointer while dragging a bus lane (#108).
export function laneCostTag(p: LanePlan, money: number) {
 if (!p.tiles.length) return { text: zh('公交专用道只能开在大道上'), bad: true };
 if (p.off) return { text: zh`撤掉 ${p.tiles.length} 格专用道`, bad: false };
 const cost = p.add.length*LANE_COST;
 return { text: zh`专用道 ${p.add.length} 格 · ¥${cost}${p.skipped ? zh` · 跳过 ${p.skipped} 格非大道` : ''}`, bad: cost > money };
}
// The cost tag under the pointer while dragging tram track (#108 step 2).
export function trackCostTag(p: TrackPlan, money: number) {
 const why = trackRefusal(p); if (why) return { text: p.lanes ? zh('小路太窄，铺不了轨道') : zh('轨道要铺在街道或大道上'), bad: true };
 if (p.off) return { text: zh`拆掉 ${p.tiles.length} 格轨道`, bad: false };
 const cost = p.add.length*TRACK.cost;
 return { text: zh`电车轨道 ${p.add.length} 格 · ¥${cost}${p.lanes ? zh` · 跳过 ${p.lanes} 格小路` : p.skipped ? zh` · 跳过 ${p.skipped} 格` : ''}`, bad: cost > money };
}
