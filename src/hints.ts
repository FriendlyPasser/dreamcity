// Contextual hints & shared help copy (#77): pure rules driving mid-play nudges ("带我去") and the ? help dialog from one source.
import { zh } from './i18n';
import { City, ZONE_OF, housesPeople, WATER, type ServiceKind, type Building } from './core';
import { ROAD_REACH, POLLUTED_LOT, SERVICE_LOAD, type AnalysisView, type SimState } from './sim';
import { growthBlockers, type Spot } from './blockers';
import { ROAD_LEVELS } from './roads';
import { BRIDGE_EXTRA, expandLeft } from './terrain';
import { expandRule } from './challenges';
import { canUse, MILESTONES, unlockLevel, TUTORIAL } from './progress';
import { carCapacity } from './traffic';
import { TRACK } from './transit';
import type { Layer, Tool } from './tools';

export type HintId = 'outside' | 'expand' | 'food' | 'road' | 'bus' | 'bridge' | 'highrise' | 'pollution';
export type HintTarget = { spot?: Spot; tool?: Tool; layer?: Layer; service?: ServiceKind; expand?: boolean; what: string };
export type Hint = { id: HintId; title: string; body: string; goLabel: string; target: HintTarget };
export type HintContext = { city: City; sim: SimState; analysis: AnalysisView | null; seen?: ReadonlySet<string>; foodLowDays?: number; demo?: boolean };

export const HINT_GAP_DAYS = 30;
export const HINT_QUIET_MS = 5 * 60_000;
export type HintPace = { loadedAt: number; closedDay: number | null; closedAt: number | null };
export function hintReady(p: HintPace, day: number, now: number): boolean {
 if (p.closedDay === null) return true;
 return day-p.closedDay >= HINT_GAP_DAYS && now-p.loadedAt >= HINT_QUIET_MS;
}

export const HINT_ORDER: HintId[] = ['outside', 'expand', 'food', 'road', 'bus', 'bridge', 'highrise', 'pollution'];

const tileSpot = (x: number, y: number, id?: number): Spot => ({ x, y, w: 1, d: 1, tx: x, ty: y, tiles: 1, ...(id != null ? { id } : {}) });
const buildingSpot = (b: Building): Spot => ({ x: b.x, y: b.y, w: b.w, d: b.d, tx: b.x, ty: b.y, tiles: b.w * b.d, id: b.id });

function openRatio(city: City): number {
 let dry = 0, used = 0;
 const n = city.size;
 for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
  if (!city.isOpen(x, y)) continue;
  const i = y * n + x;
  if (city.terrain[i] === WATER) continue;
  dry++;
  if (city.roads[i] || city.zones[i] || city.cells[i]) used++;
 }
 return dry > 0 ? used / dry : 0;
}

function disconnectedHome(city: City, a: AnalysisView): Building | undefined {
 const n = city.size;
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  let reached = false;
  for (let y = b.y; y < b.y + b.d && !reached; y++) for (let x = b.x; x < b.x + b.w; x++) {
   if (a.entry[y * n + x] >= 0) { reached = true; break; }
  }
  if (!reached) return b;
 }
 return undefined;
}

function crowdedRoadTile(city: City, a: AnalysisView, maxLevel = 3): { i: number; ratio: number } | null {
 let best: { i: number; ratio: number } | null = null;
 const flow = a.traffic.flow;
 for (let i = 0; i < city.roads.length; i++) {
  const lv = city.roads[i];
  if (!lv || lv >= maxLevel) continue;
  const cap = carCapacity(lv);
  if (cap <= 0 || flow[i] <= cap * 1.1) continue;
  const ratio = flow[i] / cap;
  if (!best || ratio > best.ratio) best = { i, ratio };
 }
 return best;
}

function bridgeCandidate(city: City): Spot | null {
 const n = city.size;
 let hasBridge = false;
 const waterTiles: number[] = [];
 const roadTiles: number[] = [];
 for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
  if (!city.isOpen(x, y)) continue;
  const i = y * n + x;
  if (city.terrain[i] === WATER) {
   if (city.roads[i]) hasBridge = true;
   else waterTiles.push(i);
  } else if (city.roads[i]) {
   roadTiles.push(i);
  }
 }
 if (hasBridge || !waterTiles.length || !roadTiles.length) return null;
 const waterSet = new Set(waterTiles);
 let nearRoad = -1, nearDist = Infinity;
 for (const r of roadTiles) {
  const rx = r % n, ry = (r / n) | 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
   const d = Math.abs(dx) + Math.abs(dy);
   if (d > 2) continue;
   const x = rx + dx, y = ry + dy;
   if (x < 0 || y < 0 || x >= n || y >= n) continue;
   if (waterSet.has(y * n + x) && d < nearDist) { nearDist = d; nearRoad = r; }
  }
 }
 return nearRoad >= 0 ? tileSpot(nearRoad % n, (nearRoad / n) | 0) : null;
}

/** Return unmet contextual hints in fixed priority order (suppressed during tutorial, demo, or missing analysis). */
export function dueHints(ctx: HintContext): Hint[] {
 const { city, sim, analysis: a, seen, foodLowDays = 0, demo = false } = ctx;
 if (demo || !a || (sim.tutorial >= 0 && sim.tutorial < TUTORIAL.length)) return [];
 const n = city.size;
 const out: Hint[] = [];
 const push = (h: Hint) => { if (!seen?.has(h.id)) out.push(h); };

 // 1. Outside connection (roads reaching map edge)
 if (!seen?.has('outside')) {
  const blockers = growthBlockers(city, sim, a);
  const noGate = blockers.find(x => x.key === 'outside');
  const cutHome = disconnectedHome(city, a);
  if (noGate || cutHome) {
   const spot = noGate?.spots[0] ?? (cutHome ? buildingSpot(cutHome) : tileSpot(n - 2, Math.floor(n / 2)));
   push({
    id: 'outside',
    title: zh('道路要连着城外'),
    body: zh('通到地图边缘的道路是城外出入口，只有连着它的街区，新居民才搬得进来、货车才进出得了。把这段路连回通往边缘的大道吧。'),
    goLabel: zh('带我去'),
    target: { spot, tool: 'road', what: zh('不通城外的街区') },
   });
  }
 }

 // 2. Map expansion
 if (!seen?.has('expand')) {
  if (!sim.free && !expandRule(sim) && expandLeft(city, sim.milestone) > 0 && openRatio(city) >= 0.7) {
   push({
    id: 'expand',
    title: zh('可以买下旁边的地块了'),
    body: zh('人口里程碑发了扩张名额。点「去扩张」或「设置 → ⊞ 扩张地图」，花钱买下相邻的 32×32 地块继续扩建。'),
    goLabel: zh('去扩张'),
    target: { expand: true, what: zh('扩张地图') },
   });
  }
 }

 // 3. Food chain
 if (!seen?.has('food')) {
  const low = sim.food.need > 0 && sim.food.sold / sim.food.need < 0.8;
  if (sim.pop >= 80 && (foodLowDays >= 3 || (low && sim.day >= 3))) {
   let spot: Spot | undefined;
   let fallback: Spot | undefined;
   for (const b of city.buildings.values()) {
    if (!housesPeople(ZONE_OF[b.kind])) continue;
    if (!fallback) fallback = buildingSpot(b);
    const v = a.supply[b.y * n + b.x];
    if (v >= 0 && v < 0.8) { spot = buildingSpot(b); break; }
   }
   push({
    id: 'food',
    title: zh('城里食物有点紧'),
    body: zh('居民每天都要吃饭：农田种粮 → 工坊加工 → 商店卖给居民（连通城外也会进口补缺，但资金不足或超出货运上限时会不够）。'),
    goLabel: zh('看食物供应'),
    target: { spot: spot ?? fallback, layer: 'supply', tool: 'zoneI', what: zh('缺粮的街区') },
   });
  }
 }

 // 4. Road levels & upgrade
 const jam = crowdedRoadTile(city, a, 3);
 if (!seen?.has('road') && jam) {
  const rx = jam.i % n, ry = (jam.i / n) | 0;
  push({
   id: 'road',
   title: zh('这条路有点堵了'),
   body: zh`能通汽车的小路、街道、大道容量分别是 ${ROAD_LEVELS[2].capacity} / ${ROAD_LEVELS[1].capacity} / ${ROAD_LEVELS[3].capacity}。选「道路」切到「大道」，直接拖过旧路就能升级，只收差价（¥${ROAD_LEVELS[3].cost - ROAD_LEVELS[1].cost}–¥${ROAD_LEVELS[3].cost - ROAD_LEVELS[2].cost}/格）。`,
   goLabel: zh('带我去'),
   target: { spot: tileSpot(rx, ry), layer: 'traffic', tool: 'road', what: zh('拥堵路段') },
  });
 }

 // 5. Buses
 if (!seen?.has('bus') && canUse(sim, 'bus') && sim.lines.length === 0) {
  const anyJam = crowdedRoadTile(city, a, 4);
  if (sim.commute >= 22 || anyJam) {
   let spot: Spot | undefined;
   if (anyJam) spot = tileSpot(anyJam.i % n, (anyJam.i / n) | 0);
   else for (const b of city.buildings.values()) if (housesPeople(ZONE_OF[b.kind])) { spot = buildingSpot(b); break; }
   push({
    id: 'bus',
    title: zh('试试开通一条公交线'),
    body: zh('小镇解锁了「公交」：先在住宅和工作区路边各建一个公交站（¥300），再切到「线路」依次点击站点并「开通」，能分流小汽车、缩短通勤。'),
    goLabel: zh('去建公交'),
    target: { spot, tool: 'transit', layer: 'transit', what: zh('开通第一条公交线') },
   });
  }
 }

 // 6. Bridges
 if (!seen?.has('bridge')) {
  const spot = bridgeCandidate(city);
  if (spot) {
   push({
    id: 'bridge',
    title: zh('道路可以直接架桥过河'),
    body: zh`河对岸也能开发：直接用「道路」拖过水面就会自动架成桥，每格比旱地多收 ¥${BRIDGE_EXTRA}，交通上和普通道路一样。`,
    goLabel: zh('带我去'),
    target: { spot, tool: 'road', what: zh('水边渡口') },
   });
  }
 }

 // 7. High-rise density & service capacity
 if (!seen?.has('highrise')) {
  let hasHighrise = false;
  let highSpot: Spot | undefined;
  for (const b of city.buildings.values()) {
   if (ZONE_OF[b.kind] === 5) { hasHighrise = true; highSpot = buildingSpot(b); break; }
  }
  let overloadedKind: Exclude<ServiceKind, 'utility' | 'park'> | undefined;
  let svcSpot: Spot | undefined;
  for (const k of ['school', 'clinic', 'police', 'fire'] as const) {
   if ((a.serviceLoad[k]?.share ?? 1) < 0.85) {
    overloadedKind = k;
    for (const b of city.buildings.values()) if (b.kind === k) { svcSpot = buildingSpot(b); break; }
    break;
   }
  }
  if (hasHighrise || (sim.pop >= 300 && overloadedKind)) {
   push({
    id: 'highrise',
    title: zh('高密度住宅与服务容量'),
    body: zh`高层公寓住的人多，小学（${SERVICE_LOAD.school} 人）、诊所（${SERVICE_LOAD.clinic} 人）、派出所（${SERVICE_LOAD.police} 人）、消防站（${SERVICE_LOAD.fire} 人）各有服务上限；超负荷时覆盖会打折，可增设一座或到城区后换 3×3 大型设施。`,
    goLabel: zh('看服务覆盖'),
    target: { spot: svcSpot ?? highSpot, layer: overloadedKind ?? 'school', ...(overloadedKind ? { service: overloadedKind } : {}), what: zh('高密度街区服务负荷') },
   });
  }
 }

 // 8. Workshop pollution buffer
 if (!seen?.has('pollution')) {
  let dirtyHome: Building | undefined;
  for (const b of city.buildings.values()) {
   if (housesPeople(ZONE_OF[b.kind]) && a.pollution[b.y * n + b.x] >= POLLUTED_LOT) { dirtyHome = b; break; }
  }
  if (dirtyHome) {
   push({
    id: 'pollution',
    title: zh('工坊烟尘吹到住宅了'),
    body: zh('小工坊会向周边 6 格散发污染，拉低地价和满意度。在工坊与住宅之间种树、留出距离，或划农田、林场、科技园当隔离带吧。'),
    goLabel: zh('带我去'),
    target: { spot: buildingSpot(dirtyHome), layer: 'pollution', tool: 'tree', what: zh('受烟尘影响的住宅') },
   });
  }
 }

 return out;
}

/** Shared help dialog paragraphs built from live simulation constants so rules and guide never drift apart. */
export function helpParagraphs(): { lead: string; items: { title: string; body: string }[]; foot: string } {
 const busPop = MILESTONES[unlockLevel('bus')].pop;
 const tramPop = MILESTONES[unlockLevel('tram')].pop;
 const busName = MILESTONES[unlockLevel('bus')].name;
 const tramName = MILESTONES[unlockLevel('tram')].name;
 const tramTrackCost = TRACK.cost;
 return {
  lead: zh('这是一款慢慢看的城市模拟：你负责铺路、划区、摆公共设施，居民和产业会自己长起来。'),
  items: [
   {
    title: zh('道路与城外连接'),
    body: zh`建筑在道路 ${ROAD_REACH} 格以内生长；通到地图边缘的道路是城外出入口。小路（¥${ROAD_LEVELS[2].cost}/格）、街道（¥${ROAD_LEVELS[1].cost}/格）和大道（¥${ROAD_LEVELS[3].cost}/格）可通汽车与货车；步行商店街（¥${ROAD_LEVELS[4].cost}/格）可铺电车轨道。拖过已有道路改建只收差价，拖过水面会自动架桥（每格多 ¥${BRIDGE_EXTRA}）。`,
   },
   {
    title: zh('分区、食物与三条产业链'),
    body: zh('住宅分低 / 中 / 高密度和商住一体，工业分小工坊、科技园、农田和林场。农田种粮 → 工坊加工 → 商店供食物（断粮最伤满意度）；中高密度还要林场 → 工坊做的日用品，高密度还要科技园用城外零件组装的电器。小工坊有烟尘，用农田、林场或树木隔开住宅。'),
   },
   {
    title: zh('水电、公共设施与容量'),
    body: zh`水电站按路网送到所有临街建筑，没有水电不会生长；派出所、消防站（各 ${SERVICE_LOAD.police} 人）、小学、社区诊所（各 ${SERVICE_LOAD.school} 人）和街心公园沿道路网覆盖，超负荷时覆盖率会打折。到「城区」里程碑后可在面板切「大型」建 3×3 设施。`,
   },
   {
    title: zh('公交与路面电车'),
    body: zh`${busName}（${busPop} 人）解锁公交：路边建公交站，切「线路」点击各站开通即可分流通勤；${tramName}（${tramPop} 人）解锁路面电车，在街道或大道上铺轨（¥${tramTrackCost}/格，小路铺不了）再建电车站连线，电车不怕堵车。`,
   },
   {
    title: zh('扩张、图层与查看原因'),
    body: zh('开局开放中间 2×2 块，里程碑发扩张名额，在「设置 → ⊞ 扩张地图」买下相邻地块。左侧栏切换交通、食物供应、污染与各项服务覆盖图；浏览工具下点击任何建筑或空分区，左侧会说明入住率、供需或长不起来的原因。'),
   },
  ],
  foot: zh('操作提示：浏览模式下拖动平移，其他工具按住空格 / 右键 / 中键拖动；滚轮围绕光标缩放，触屏双指捏合缩放，Q / E 旋转镜头。数字键 1–9 选工具，P 暂停，G 网格，U 地下视图，按住 X 透视高楼，M 静音，Ctrl+Z 撤销，Ctrl+Y 或 Ctrl/⌘+Shift+Z 重做。'),
 };
}
