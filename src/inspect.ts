// Pure helpers for M6 batch-2 UI: cost tags, building cards, erase/zone plans. No DOM.
import { City, ZONE_OF, specs, type Building, type Point, type Zone, type ServiceKind } from './core';
import { ROAD_COST, TREE_COST, SERVICES, BASE_TAX, type SimState, type Analysis } from './sim';
import { dateLabel } from './seasons';
import { isUnlocked, MILESTONES, unlockLevel } from './progress';
import { clampCell, rect, roadPlan, serviceSpot } from './edits';

const yuan = (n: number) => `¥${Math.round(n).toLocaleString('zh-CN')}`;
const pct = (v: number) => `${Math.round(Math.max(0, Math.min(1, v))*100)}%`;

export type CostTag = { text: string; bad: boolean };
export type ClearPlan = { buildings: number; roads: number; zones: number; total: number };
export type ZonePlan = { cells: number; label: string };

export function clearPlan(city: City, a: Point, b: Point): ClearPlan {
 const r = rect(clampCell(city, a), clampCell(city, b)), seen = new Set<number>();
 let buildings = 0, roads = 0, zones = 0;
 for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
  const i = y*city.size+x, o = city.at(x, y);
  if (o && !seen.has(o.id)) { seen.add(o.id); buildings++; }
  if (city.roads[i]) roads++;
  if (city.zones[i]) zones++;
 }
 return { buildings, roads, zones, total: buildings+roads+zones };
}

export function zonePlan(city: City, a: Point, b: Point, z: Zone): ZonePlan {
 const r = rect(clampCell(city, a), clampCell(city, b));
 let cells = 0;
 for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
  const i = y*city.size+x, o = city.at(x, y);
  if (city.roads[i] || (o && o.kind!=='tree' && ZONE_OF[o.kind]!==z)) continue;
  if (city.zones[i]!==z) cells++;
 }
 return { cells, label: ['', '住宅区', '商业区', '工业区'][z] };
}

export function roadCostTag(city: City, money: number, a: Point, b: Point): CostTag {
 const plan = roadPlan(city, money, a, b);
 if (plan.blocked) return { text: '被建筑挡住', bad: true };
 if (!plan.fresh.length) return { text: '已是道路', bad: true };
 if (plan.cost > money) return { text: `${plan.fresh.length} 格 · 资金不够（需 ${yuan(plan.cost)}）`, bad: true };
 return { text: `${plan.fresh.length} 格 · ${yuan(plan.cost)}`, bad: false };
}

export function zoneCostTag(city: City, a: Point, b: Point, z: Zone): CostTag {
 const p = zonePlan(city, a, b, z);
 if (!p.cells) return { text: '没有可划空地', bad: true };
 return { text: `${p.cells} 格${p.label}`, bad: false };
}

export function eraseCostTag(city: City, a: Point, b: Point, building?: Building): CostTag {
 if (building) return { text: `拆除 1 栋 · ${specs[building.kind].label}`, bad: false };
 const p = clearPlan(city, a, b);
 if (!p.total) return { text: '没有可拆的', bad: true };
 const bits: string[] = [];
 if (p.buildings) bits.push(`${p.buildings} 栋`);
 if (p.roads) bits.push(`${p.roads} 格路`);
 if (p.zones && !p.roads && !p.buildings) bits.push(`${p.zones} 格分区`);
 else if (p.zones && (p.buildings || p.roads)) { /* roads/buildings dominate the label */ }
 return { text: bits.join(' · ') || `${p.total} 处`, bad: false };
}

export function serviceCostTag(city: City, sim: SimState, kind: ServiceKind, p: Point): CostTag {
 const s = serviceSpot(city, sim, kind, p), info = SERVICES[kind];
 if (!isUnlocked(sim.milestone, kind)) return { text: `${info.label} · 居民 ${MILESTONES[unlockLevel(kind)].pop} 人解锁`, bad: true };
 if (!s.free) return { text: `${info.label} · 需要 2×2 空地`, bad: true };
 if (!s.road) return { text: `${info.label} · 需要临街`, bad: true };
 if (info.cost > sim.money) return { text: `${info.label} · 资金不够（需 ${yuan(info.cost)}）`, bad: true };
 return { text: `${info.label} · ${yuan(info.cost)} · 月 ${yuan(info.upkeep)}`, bad: false };
}

export function treeCostTag(city: City, money: number, p: Point): CostTag {
 if (money < TREE_COST) return { text: `种树 · 资金不够（需 ${yuan(TREE_COST)}）`, bad: true };
 if (!city.canPlace(p.x, p.y, 1, 1)) return { text: '这里放不下一棵树', bad: true };
 return { text: `种树 · ${yuan(TREE_COST)}`, bad: false };
}

export type BuildingReport = {
 label: string; kind: Building['kind']; floors: number; occ: number; zone: number;
 coverage: Record<ServiceKind, number>;
 landValue: number; pollution: number; noise: number; happiness: number;
 commute: number | null; reasons: string[];
};

export function inspectBuilding(city: City, sim: SimState, analysis: Analysis | null, b: Building): BuildingReport {
 const n = city.size, idx = b.y*n+b.x, z = ZONE_OF[b.kind], occ = b.occ ?? 1;
 const zero = { utility: 0, police: 0, fire: 0, school: 0, clinic: 0, park: 0 };
 const coverage = analysis ? {
  utility: analysis.coverage.utility[idx], police: analysis.coverage.police[idx], fire: analysis.coverage.fire[idx],
  school: analysis.coverage.school[idx], clinic: analysis.coverage.clinic[idx], park: analysis.coverage.park[idx],
 } : zero;
 const landValue = analysis?.landValue[idx] ?? 0, pollution = analysis?.pollution[idx] ?? 0, noise = analysis?.noise[idx] ?? 0;
 const happiness = analysis?.happiness[idx] ?? 0;
 const commute = analysis && z===1 ? (analysis.traffic.commute.get(b.id) ?? null) : null;
 const reasons: string[] = [];
 if (z > 0) {
  if (coverage.utility <= 0) reasons.push('没有水电覆盖：入住率上不去，附近同区空地也不会生长');
  if (z===1) {
   if (coverage.police < .2 && coverage.fire < .2) reasons.push('治安与消防覆盖不足');
   else { if (coverage.police < .2) reasons.push('缺少派出所覆盖'); if (coverage.fire < .2) reasons.push('缺少消防站覆盖'); }
   if (coverage.school < .2 && coverage.clinic < .2) reasons.push('教育与医疗覆盖不足');
   else { if (coverage.school < .2) reasons.push('缺少小学覆盖'); if (coverage.clinic < .2) reasons.push('缺少诊所覆盖'); }
   if (coverage.park < .15) reasons.push('附近缺少公园');
   if (pollution > .35) reasons.push('污染偏高，居民不愿久留');
   if (noise > .4) reasons.push('噪音偏高');
   if (commute !== null && !isFinite(commute)) reasons.push('通勤不到岗位');
   else if (commute !== null && commute > 25) reasons.push(`通勤偏长（约 ${Math.round(commute)} 分钟）`);
   if (sim.taxes.r > BASE_TAX+3) reasons.push(`住宅税率偏高（${sim.taxes.r}%）`);
   if (occ < .45 && happiness < .45) reasons.push('满意度偏低，入住率难以上升');
  } else if (z===2) {
   if (landValue < .35) reasons.push('地价偏低，店铺难开张');
   if (pollution > .4) reasons.push('污染影响客流');
   if (sim.taxes.c > BASE_TAX+3) reasons.push(`商业税率偏高（${sim.taxes.c}%）`);
  } else if (z===3) {
   if (landValue < .3) reasons.push('周边吸引力不足');
   if (sim.taxes.i > BASE_TAX+3) reasons.push(`工业税率偏高（${sim.taxes.i}%）`);
  }
  if (occ < .35 && !reasons.length) reasons.push('暂时空置：再等等，或改善周边服务与需求');
 }
 return {
  label: specs[b.kind].label, kind: b.kind, floors: b.floors, occ, zone: z,
  coverage, landValue, pollution, noise, happiness, commute: commute !== null && isFinite(commute) ? commute : (commute === null ? null : Infinity),
  reasons,
 };
}

export function formatBuildingCard(r: BuildingReport): string {
 const lines: string[] = [];
 lines.push(`<div class="card-head"><b>${r.label}</b><span>${r.floors ? `${r.floors} 层` : '地景'}</span></div>`);
 if (r.zone > 0) {
  lines.push(`<div class="stat"><span>入住率</span><b>${pct(r.occ)}</b></div>`);
  lines.push(`<div class="stat"><span>满意度</span><b>${pct(r.happiness)}</b></div>`);
 }
 lines.push(`<div class="eyebrow">服务覆盖</div><div class="cov-grid">
  <span>水电 ${pct(r.coverage.utility)}</span><span>治安 ${pct(r.coverage.police)}</span>
  <span>消防 ${pct(r.coverage.fire)}</span><span>教育 ${pct(r.coverage.school)}</span>
  <span>医疗 ${pct(r.coverage.clinic)}</span><span>公园 ${pct(r.coverage.park)}</span></div>`);
 lines.push(`<div class="stat"><span>地价</span><b>${pct(r.landValue)}</b></div>`);
 lines.push(`<div class="stat"><span>污染 / 噪音</span><b>${pct(r.pollution)} / ${pct(r.noise)}</b></div>`);
 if (r.commute !== null) lines.push(`<div class="stat"><span>通勤</span><b>${isFinite(r.commute) ? `${Math.round(r.commute)} 分钟` : '无路'}</b></div>`);
 if (r.reasons.length) lines.push(`<div class="eyebrow">空置或不生长</div><ul class="reasons">${r.reasons.map(s => `<li>${s}</li>`).join('')}</ul>`);
 else if (r.zone > 0) lines.push(`<p class="ok-line">状态尚可：继续改善周边会更好。</p>`);
 return lines.join('');
}

// Re-export ROAD_COST for callers that only need inspect.
export { ROAD_COST, TREE_COST, yuan, pct };

// Settings-drawer line for the safety slot (written only right before 新城市 / 示例街区 / 读档 replace the city).
export function safetyLabel(save: { sim: { day: number }; savedAt: number } | undefined): string {
 if (!save) return '应急档：暂无（替换城市前会自动存一份）';
 const t = new Date(save.savedAt), pad = (n: number) => String(n).padStart(2, '0');
 return `应急档：${dateLabel(save.sim.day)} · 存于 ${t.getMonth()+1} 月 ${t.getDate()} 日 ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

// Hover preview for a planned facility: existing coverage combined with the new facility's own reach (coverage from several
// sources is the max of each), and the cells where it adds noticeably (> .08) so the UI repaints only the chunks they fall in.
export function mergePreview(base: Float32Array | null, fresh: Float32Array) {
 const cov = base ? base.slice() : new Float32Array(fresh.length), gain: number[] = [];
 for (let i = 0; i < fresh.length; i++) { const f = fresh[i]; if (f <= 0) continue; const b = base ? base[i] : 0; if (f > cov[i]) cov[i] = f; if (f > b+.08) gain.push(i); }
 return { cov, gain };
}
