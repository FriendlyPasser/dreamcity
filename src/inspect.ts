// Pure helpers for M6 batch-2 UI: cost tags, building cards, erase/zone plans. No DOM.
import { zh, LOCALE, shown, SEMI, ENUM, COLON, unitOf } from './i18n';
import { wasteRows } from './garbageview';
import { DECORS, decorOf } from './decor';
import { GARBAGE, WASTE, isWaste, trashSource } from './garbage';
import { districtName } from './districts';
import { City, ZONE_OF, ZONE_NAME, housesPeople, offersJobs, isIndustry, jobsOf, occOf, specs, yuan, type AgeShare, type Building, type Point, type Zone, type ServiceKind } from './core';
import { ROAD_LEVELS, type RoadLevel } from './roads';
import { ROAD_EXHAUST, ROAD_TRAFFIC_NOISE } from './roadenvironment';
import { ROAD_COST, TREE_COST, SERVICES, SERVICE_LOAD, UTILITY_CAPACITY, BASE_TAX, DEMAND, demandWorkers, uses, effectiveCoverage, loadAt, buildingEntry, serviceBudget, type DemandCensus, type SimState, type AnalysisView, type ServiceLoad } from './sim';
import { dateLabel } from './seasons';
import { canUse, MILESTONES, unlockLevel } from './progress';
import { roadPlanRule } from './challenges';
import { clampCell, rect, roadPlan, serviceSpot, landReason, facilityInfo, freightReason, passengerReason, portWaterReason, type Facility } from './edits';
import { isFreight, FREIGHT_SITES, LANE_CARGO, outsideShore, type FreightKind } from './freight';
import { isLandmark, LANDMARKS, type LandmarkKind } from './landmarks';
import { UNIVERSITY, universityCustom, workingUniversity } from './university';
import { isLarge, LARGE, serviceOf } from './large';
import { attendanceOf, healthOf, healthTarget } from './health';
import { INCIDENT_KINDS, isIncidentKind, type Incident, type IncidentKind } from './incidents';
import { INCIDENT_LABEL, RESPONSE_LABEL, responseMinutes } from './incidentlabels';
import { CLEAN, CULTURE, NURSERY, LIBRARY, libraryCoverage, libraryGrowthMultiplier, libraryLayer, nurseryCoverage, cleanCapacity, cultureOpen, isClean, isCulture, SHRINE_ATTRACTION, WIND_EXPOSED } from './neighborhood';
import { EDUCATION, educationOf, techWorkers } from './education';
import { transitWorkLine } from './publicwork';
import { festivalOn } from './festivals';
import type { JobGap, Employment } from './traffic';
import { FOOD_CHAIN } from './food';
import { importShare, stockOrders, FREIGHT_SHARE, type ChainBalance, type Commodity } from './goods';
import { DAILY_CHAIN, APPL_CHAIN, CHAINS } from './chains';
import { WAGE, type HomeBook } from './wages';
import { stopRoad, stopSpot, tramStopSpot, TRANSIT, MODES } from './transit';
import { isPassenger, PASSENGER_SITES, TOURIST, touristCap, type PassengerKind } from './tourism';
import { AIRPORT, airportAir } from './airport';
import { buildingAccess, roadAccess } from './traffic';
import { voiceLine, touristVoice } from './voice';
import { ICON } from './icons';
import { NEED_KINDS, NEED_LABEL, WHY_NEED, needsAt, worstNeed, type NeedKind } from './people';
import { participationOf, readAge, workersOf } from './age';
import { explainWealth, wealthTierOf, type WealthCardInfo } from './wealth';
import { IND_TAX, IND_TAX_KEYS, RES_TAX, RES_TAX_KEYS, bizRate, indTaxKeyOf, resRate, type Taxes } from './taxes';
import { shopOf } from './shops';
import { cityNames, type Address, type CityNames } from './names';
import type { BuildingMonth, BuildingMonthSum } from './buildinghistory';

const pct = (v: number) => `${Math.round(Math.max(0, Math.min(1, v))*100)}%`;

export type CostTag = { text: string; bad: boolean };
export type ClearPlan = { buildings: number; roads: number; zones: number; total: number };
export type ZonePlan = { cells: number; label: string; water: number; closed: number };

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

// Would clearing this box remove every road on the map edge (#53)? Then nobody could move in any more: ask first.
export function clearCutsOutside(city: City, a: Point, b: Point) {
 const r = rect(clampCell(city, a), clampCell(city, b)), n = city.size; let inside = 0;
 for (let i = 0; i < n; i++) for (const [x, y] of [[i, 0], [i, n-1], [0, i], [n-1, i]]) {
  if (!city.roads[y*n+x]) continue;
  if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) return false;
  inside++;
 }
 return inside > 0;
}

export function zonePlan(city: City, a: Point, b: Point, z: Zone): ZonePlan {
 const r = rect(clampCell(city, a), clampCell(city, b));
 let cells = 0, water = 0, closed = 0;
 for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
  const i = y*city.size+x, o = city.at(x, y);
  if (city.water(x, y)) { water++; continue; } if (!city.isOpen(x, y)) { closed++; continue; }
  if (city.roads[i] || (o && o.kind!=='tree' && ZONE_OF[o.kind]!==z)) continue;
  if (city.zones[i]!==z) cells++;
 }
 return { cells, label: ZONE_NAME[z], water, closed };
}

// `rules`: the city's challenge, so a drag that breaks a map rule says so before it is let go (#84).
export function roadCostTag(city: City, money: number, a: Point, b: Point, level: RoadLevel = 1, austerity = false, rules?: Pick<SimState, 'challenge'>): CostTag {
 const name = ROAD_LEVELS[level].name;
 if (austerity) return { text: zh`${name} · 紧缩中暂停新建`, bad: true };
 const plan = roadPlan(city, money, a, b, level);
 if (plan.closed) return { text: zh('未开放的地块：先在「扩张」里买下'), bad: true };
 const rule = rules ? roadPlanRule(city, rules, plan, level) : ''; if (rule) return { text: rule, bad: true };
 if (plan.steep) return { text: zh('坡度太陡，一次只能跨一阶'), bad: true };
 if (plan.blocked) return { text: zh('被建筑挡住'), bad: true };
 if (!plan.fresh.length && !plan.changed.length) return { text: zh`已是${name}`, bad: true };
 const what = [plan.fresh.length ? zh`${plan.fresh.length} 格${name}` : '', plan.bridges ? zh`含 ${plan.bridges} 格桥` : '', plan.changed.length ? zh`改建 ${plan.changed.length} 格` : ''].filter(Boolean).join(' · ');
 if (plan.cost > money) return { text: zh`${what} · 资金不够（需 ${yuan(plan.cost)}）`, bad: true };
 return { text: `${what} · ${yuan(plan.cost)}`, bad: false };
}

export function zoneCostTag(city: City, a: Point, b: Point, z: Zone, austerity = false): CostTag {
 const p = zonePlan(city, a, b, z);
 if (austerity) return { text: zh`${p.label} · 紧缩中暂停新建`, bad: true };
 const skip = [p.water ? zh`${p.water} 格水面不能划区` : '', p.closed ? zh`${p.closed} 格未开放` : ''].filter(Boolean).join(' · ');
 if (!p.cells) return { text: skip || zh('没有可划空地'), bad: true };
 return { text: zh`${p.cells} 格${p.label}${skip ? ` · ${skip}` : ''}`, bad: false };
}

export function eraseCostTag(city: City, a: Point, b: Point, building?: Building): CostTag {
 if (building) return { text: zh`拆除 1 栋 · ${specs[building.kind].label}`, bad: false };
 const p = clearPlan(city, a, b);
 if (!p.total) return { text: zh('没有可拆的'), bad: true };
 const bits: string[] = [];
 if (p.buildings) bits.push(zh`${p.buildings} 栋`);
 if (p.roads) bits.push(zh`${p.roads} 格路`);
 if (p.zones && !p.roads && !p.buildings) bits.push(zh`${p.zones} 格分区`);
 else if (p.zones && (p.buildings || p.roads)) { /* roads/buildings dominate the label */ }
 return { text: bits.join(' · ') || zh`${p.total} 处`, bad: false };
}

export function serviceCostTag(city: City, sim: SimState, kind: Facility, p: Point): CostTag {
 const s = serviceSpot(city, sim, kind, p), info = facilityInfo(kind);
 if (!canUse(sim, kind)) return { text: zh`${info.label} · 居民 ${MILESTONES[unlockLevel(kind)].pop} 人解锁`, bad: true };
 if (!sim.free && sim.austerity?.active) return { text: zh`${info.label} · 紧缩中暂停新建`, bad: true };
 if (s.taken) return { text: zh`${info.label} · 每城一座，已建成`, bad: true };
 const land = landReason(city, p, s.w, s.d); if (land) return { text: `${info.label} · ${land.split(/：|: /)[0].replace(/[。.]$/, '')}`, bad: true };
 if (isFreight(kind) && !s.wet) return { text: `${info.label} · ${freightReason(s, kind, true)}`, bad: true };
 if (!s.free) return { text: zh`${info.label} · 需要 ${s.w}×${s.d} 空地`, bad: true };
 if (isFreight(kind)) { const why = freightReason(s, kind, true); if (why) return { text: `${info.label} · ${why}`, bad: true }; }
 if (isPassenger(kind)) { const why = passengerReason(s, kind); if (why) return { text: `${info.label} · ${why}`, bad: true }; }
 if (!s.road) return { text: zh`${info.label} · 需要临街`, bad: true };
 const supply = isClean(kind) ? zh` · 供给 ${Math.round(cleanCapacity(city, kind, p)*serviceBudget(sim, 'utility'))}` : '';
 if (sim.free && (kind === 'university' || kind === 'library' || kind === 'nursery' || isPassenger(kind) || isWaste(kind) || isClean(kind) || isCulture(kind))) return { text: zh`${info.label}${supply} · 自由建造 · 免费`, bad: false };
 if (info.cost > sim.money) return { text: zh`${info.label} · 资金不够（需 ${yuan(info.cost)}）`, bad: true };
 return { text: info.upkeep ? zh`${info.label}${supply} · ${yuan(info.cost)} · 月 ${yuan(info.upkeep)}` : `${info.label} · ${yuan(info.cost)}`, bad: false };
}

export function treeCostTag(city: City, money: number, p: Point, decor?: number, austerity = false): CostTag {
 const d = decor === undefined ? null : DECORS[decor];
 if (austerity) return { text: zh`${d ? d.label : zh('种树')} · 紧缩中暂停新建`, bad: true };
 if (d) {
  if (money < d.cost) return { text: zh`${d.label} · 资金不够（需 ${yuan(d.cost)}）`, bad: true };
  const land = landReason(city, p); if (land) return { text: `${d.label} · ${land.split(/：|: /)[0].replace(/[。.]$/, '')}`, bad: true };
  if (!city.canPlace(p.x, p.y, 1, 1)) return { text: zh`这里放不下${d.label}`, bad: true };
  return { text: `${d.label} · ${yuan(d.cost)}`, bad: false };
 }
 if (money < TREE_COST) return { text: zh`种树 · 资金不够（需 ${yuan(TREE_COST)}）`, bad: true };
 const land = landReason(city, p); if (land) return { text: zh`种树 · ${land.split(/：|: /)[0].replace(/[。.]$/, '')}`, bad: true };
 if (!city.canPlace(p.x, p.y, 1, 1)) return { text: zh('这里放不下一棵树'), bad: true };
 return { text: zh`种树 · ${yuan(TREE_COST)}`, bad: false };
}

export function stopCostTag(city: City, sim: SimState, p: Point): CostTag {
 if (!canUse(sim, 'bus')) return { text: zh`公交站 · 居民 ${MILESTONES[unlockLevel('bus')].pop} 人解锁`, bad: true };
 if (!sim.free && sim.austerity?.active) return { text: zh('公交站 · 紧缩中暂停新建'), bad: true };
 const s = stopSpot(city, p), land = landReason(city, p);
 if (land) return { text: zh`公交站 · ${land.split(/：|: /)[0].replace(/[。.]$/, '')}`, bad: true };
 if (!s.free) return { text: zh('公交站 · 需要一格空地'), bad: true };
 if (!s.road) return { text: zh('公交站 · 要紧挨道路'), bad: true };
 if (sim.money < TRANSIT.stopCost) return { text: zh`公交站 · 资金不够（需 ${yuan(TRANSIT.stopCost)}）`, bad: true };
 return { text: zh`公交站 · ${yuan(TRANSIT.stopCost)} · 月维护 ${yuan(TRANSIT.stopUpkeep)}`, bad: false };
}
// Tram stop (#108 step 2): beside a road that already has track.
export function tramStopCostTag(city: City, sim: SimState, p: Point): CostTag {
 const tram = MODES.tram;
 if (!canUse(sim, 'tram')) return { text: zh`电车站 · 居民 ${MILESTONES[unlockLevel('tram')].pop} 人解锁`, bad: true };
 if (!sim.free && sim.austerity?.active) return { text: zh('电车站 · 紧缩中暂停新建'), bad: true };
 const s = tramStopSpot(city, sim.tracks, p), land = landReason(city, p);
 if (land) return { text: zh`电车站 · ${land.split(/：|: /)[0].replace(/[。.]$/, '')}`, bad: true };
 if (!s.free) return { text: zh('电车站 · 需要一格空地'), bad: true };
 if (!s.track) return { text: zh('电车站 · 要挨着铺了轨道的路'), bad: true };
 if (sim.money < tram.stopCost) return { text: zh`电车站 · 资金不够（需 ${yuan(tram.stopCost)}）`, bad: true };
 return { text: zh`电车站 · ${yuan(tram.stopCost)} · 月维护 ${yuan(tram.stopUpkeep)}`, bad: false };
}
// Bus card rows (#57): for a stop, each line serving it; for a home, how many of its workers ride.
export function transitRows(city: City, analysis: AnalysisView | null, b: Building, reasons: string[]): [string, string][] {
 if (!analysis) return [];
 if (b.kind === 'stop' || b.kind === 'tramstop' || b.kind === 'metrostation') {
  const t = analysis.transit, rows: [string, string][] = [], tram = b.kind === 'tramstop', metro = b.kind === 'metrostation';
  if (stopRoad(city, b.id, new Set(t.plan.tracks)) < 0) reasons.push(metro ? zh('旁边没有道路了：邻居走不到地铁入口') : tram ? zh('门前的路上没有轨道了：电车停不了这个站') : zh('旁边没有道路了：公交车停不了这个站'));
  t.plan.lines.forEach((l, k) => { if (!l.stops.includes(b.id)) return;
   rows.push([l.name, l.ok ? zh`今日 ${t.riders[k] ?? 0} / ${l.capacity} 人 · ${l.buses} 辆车 · 约 ${Math.max(1, Math.round(l.headway))} 分钟一班 · 月票附加 ¥${l.mode.fare}/段（基础票只收一次）` : zh`停运：${l.why}`]); });
  if (!rows.length) reasons.push(metro ? zh('还没有地铁线路经过这里：用「线路」把两个以上的地铁站连起来') : tram ? zh('还没有电车线路经过这里：用「公交」工具的「线路」把两个以上的电车站连起来') : zh('还没有线路经过这里：用「公交」工具的「线路」把两个以上的站连起来'));
  return rows;
 }
 const h = analysis.traffic.employment.homes.get(b.id);
 return h?.bus ? [[zh('公交通勤'), zh`${h.bus} 人`]] : [];
}

// Conditions used by the opening voice line (#81).
export type Why = 'noFood' | 'noStock' | 'noCrops' | 'surplus' | 'noDaily' | 'noWood' | 'noAppl' | 'noParts' | 'noPower' | 'lowPower' | 'cutoff' | 'noMigrants'
 | 'safety' | 'police' | 'fire' | 'care' | 'school' | 'clinic' | 'overload' | 'park' | 'smog' | 'noise'
 | 'stranded' | 'noJob' | 'commute' | 'tax' | 'gloomy' | 'quiet' | 'farmWorkers' | 'smogShop' | 'taxShop' | 'movingIn' | 'vacant' | 'poor' | 'loss';
export type BuildingReport = {
 id: number; label: string; kind: Building['kind'];
 // The kind of shop (#81) of a shop or of a mixed-use building's ground floor; null for other buildings.
 shop: string | null;
 // #81: generated shop name and house address; not saved.
 shopName: string | null; address: Address | null;
 // #78: a street decoration's or a landmark's one-line description; null for other buildings.
 decor: string | null; floors: number; occ: number; zone: number; residents: number; jobs: number;
 coverage: Record<ServiceKind, number>;
 response?: Record<IncidentKind, number | null>;
 landValue: number; pollution: number; noise: number; trafficEnvironment: number; happiness: number;
 // The tax rate on this building's own trade (commercial for shops and mixed-use, industrial for workshops); null for homes.
 tax: { label: string; rate: number } | null;
 commute: number | null;
 // Transit stop notices; zoned building conditions only feed the voice line.
 reasons: string[]; why: Why[];
 // Homes: how many of its workers have a job (internal = in their own building's shops) and why the rest do not.
 employment: { workers: number; employed: number; internal: number; jobless: number; gap: JobGap | null } | null;
 // #355: a home's main workplaces (most workers first; id 0 for jobs in its own building) and the districts a workplace's
 // workers live in. Absent in month reports saved before them.
 workplaces?: { id: number; name: string; n: number }[];
 staffFrom?: { name: string; n: number }[];
 // Workplaces: jobs actually taken by commuting or in-house workers.
 filled: number | null;
 // Its place in the food chain (#53): label and value of one card row, and how well it is supplied (0..1).
 food: { label: string; value: string; share: number; purchase?: { good: string; demand: string; bought: number; short: number; poor: number } } | null;
 // Its rows in the newer chains (#103): daily goods, then appliances; empty when it takes part in neither.
 goods: NonNullable<BuildingReport['food']>[];
 homeMoney?: { income: number; wages: number; tax: number };
 library?: number;
 // Money: a home's daily income and tax; a business's daily or settled monthly books.
 books: [string, string][];
 // Bus rows (#57), see transitRows.
 transit: [string, string][];
 // A facility's rows (#78): its reach, its own capacity and how full its catchment is; null for other buildings.
 facility: [string, string][] | null;
 tourists?: number;
 needs?: Record<NeedKind, number>; worstNeed?: NeedKind;
 wealth?: WealthCardInfo;
 age?: Readonly<AgeShare>; recentMoveIn?: boolean;
};


export type ProblemChip = { icon: string; label: string; value: string };
const chainsOf = (r: BuildingReport) => [r.food, ...(r.goods ?? [])].filter(l => l !== null);
const chainLineValue = (l: NonNullable<BuildingReport['food']>) => pct(l.purchase?.bought ?? l.share);
const chainFor = (r: BuildingReport, good: 'food' | 'daily' | 'appl') => good === 'food' ? r.food : r.goods?.[good === 'daily' ? 0 : 1] ?? null;
const chainValue = (r: BuildingReport, good?: 'food' | 'daily' | 'appl') => {
 const lines = good ? [chainFor(r, good)].filter(l => l !== null) : chainsOf(r);
 if (!lines.length) return '—';
 return chainLineValue(lines.reduce((a, b) => (a.share <= b.share ? a : b)));
};
const worstPurchase = (r: BuildingReport, key: 'short' | 'poor') => pct(Math.max(0, ...chainsOf(r).map(l => l.purchase?.[key] ?? 0)));
const fillRate = (r: BuildingReport) => r.jobs ? pct((r.filled ?? 0)/r.jobs) : pct(r.occ);
const serviceLow = (r: BuildingReport, kinds: ServiceKind[]) => pct(Math.min(...kinds.map(k => r.coverage[k])));
const bookSigned = (r: BuildingReport) => r.books.find(([, v]) => v.startsWith('−') || v.startsWith('+'))?.[1] ?? fillRate(r);
const PROBLEM_CHIP: Record<Why, (r: BuildingReport) => ProblemChip> = {
 noFood: r => ({ icon: ICON.bread, label: zh('食物不足'), value: chainValue(r, 'food') }),
 noStock: r => ({ icon: ICON.bread, label: zh('货源不足'), value: chainValue(r) }),
 noCrops: r => ({ icon: ICON.factory, label: zh('原料不足'), value: chainValue(r, 'food') }),
 surplus: r => ({ icon: ICON.tree, label: zh('销路不足'), value: chainValue(r, 'food') }),
 noDaily: r => ({ icon: ICON.factory, label: zh('日用品不足'), value: chainValue(r, 'daily') }),
 noWood: r => ({ icon: ICON.tree, label: zh('木材不足'), value: chainValue(r, 'daily') }),
 noAppl: r => ({ icon: ICON.bolt, label: zh('电器不足'), value: chainValue(r, 'appl') }),
 noParts: r => ({ icon: ICON.bolt, label: zh('零件不足'), value: chainValue(r, 'appl') }),
 noPower: r => ({ icon: ICON.bolt, label: zh('没有水电'), value: pct(r.coverage.utility) }),
 lowPower: r => ({ icon: ICON.bolt, label: zh('水电不足'), value: pct(r.coverage.utility) }),
 cutoff: r => ({ icon: ICON.swap, label: zh('不通城外'), value: pct(r.occ) }),
 noMigrants: r => ({ icon: ICON.people, label: zh('无人迁入'), value: pct(r.occ) }),
 safety: r => ({ icon: ICON.shield, label: zh('治安消防不足'), value: serviceLow(r, ['police', 'fire']) }),
 police: r => ({ icon: ICON.shield, label: zh('缺少派出所'), value: pct(r.coverage.police) }),
 fire: r => ({ icon: ICON.flame, label: zh('缺少消防站'), value: pct(r.coverage.fire) }),
 care: r => ({ icon: ICON.cross, label: zh('缺少学校诊所'), value: serviceLow(r, ['school', 'clinic']) }),
 school: r => ({ icon: ICON.book, label: zh('缺少学校'), value: pct(r.coverage.school) }),
 clinic: r => ({ icon: ICON.cross, label: zh('缺少诊所'), value: pct(r.coverage.clinic) }),
 overload: r => ({ icon: ICON.people, label: zh('服务超载'), value: serviceLow(r, ['school', 'clinic', 'police', 'fire']) }),
 park: r => ({ icon: ICON.tree, label: zh('缺少公园'), value: pct(r.coverage.park) }),
 smog: r => ({ icon: ICON.cloud, label: zh('污染偏高'), value: pct(r.pollution) }),
 noise: r => ({ icon: ICON.sound, label: zh('噪音偏高'), value: pct(r.noise) }),
 stranded: r => ({ icon: ICON.swap, label: zh('通勤断绝'), value: String(r.employment?.jobless ?? 0) }),
 noJob: r => ({ icon: ICON.factory, label: zh('待业'), value: String(r.employment?.jobless ?? 0) }),
 commute: r => ({ icon: ICON.bus, label: zh('通勤过久'), value: r.commute !== null && isFinite(r.commute) ? zh`${Math.round(r.commute)} 分钟` : '—' }),
 tax: r => ({ icon: ICON.wealth, label: zh('税率偏高'), value: r.tax ? `${r.tax.rate}%` : r.homeMoney ? money(r.homeMoney.tax) : '—' }),
 gloomy: r => ({ icon: ICON.heart, label: zh('心情低落'), value: pct(r.happiness) }),
 quiet: r => ({ icon: ICON.eye, label: zh('地价偏低'), value: pct(r.landValue) }),
 farmWorkers: r => ({ icon: ICON.people, label: zh('缺少工人'), value: `${r.filled} / ${r.jobs}` }),
 smogShop: r => ({ icon: ICON.cloud, label: zh('污染偏高'), value: pct(r.pollution) }),
 taxShop: r => ({ icon: ICON.wealth, label: zh('商业税偏高'), value: `${r.tax?.rate ?? 0}%` }),
 movingIn: r => ({ icon: ICON.people, label: zh('正在迁入'), value: pct(r.occ) }),
 vacant: r => ({ icon: '⌂', label: zh('空置'), value: pct(r.occ) }),
 poor: r => ({ icon: ICON.wealth, label: zh('买不起'), value: worstPurchase(r, 'poor') }),
 loss: r => ({ icon: ICON.wealth, label: zh('亏损'), value: bookSigned(r) }),
};
export function topProblem(r: BuildingReport): ProblemChip | null {
 const why = r.why[0];
 return why ? PROBLEM_CHIP[why](r) : null;
}
const farmNeedsWorkers = ({ coverage, filled, jobs }: Pick<BuildingReport, 'coverage' | 'filled' | 'jobs'>) =>
 coverage.utility >= 1 && filled != null && filled < jobs;

export function buildingInspectionContext(city: City) {
 const libraries = new Map<number, ReturnType<typeof libraryCoverage>>();
 const library = (budget: number) => {
  let coverage = libraries.get(budget);
  if (!coverage) { coverage = libraryCoverage(city, budget); libraries.set(budget, coverage); }
  return coverage;
 };
 const catchments = new WeakMap<Float32Array, Int32Array>();
 const catchment = (load: ServiceLoad, coverage: Float32Array, i: number) => {
  let names = catchments.get(coverage);
  if (!names) { names = new Int32Array(coverage.length); catchments.set(coverage, names); }
  return loadAt(load, coverage, city.size, i, names);
 };
 const staffs = new WeakMap<object, ReturnType<typeof staffBlocks>>();
 const staff = (a: AnalysisView) => {
  let s = staffs.get(a.traffic.employment.homes);
  if (!s) { s = staffBlocks(city, a); staffs.set(a.traffic.employment.homes, s); }
  return s;
 };
 return { nursery: nurseryCoverage(city), campus: workingUniversity(city), library, catchment, staff };
}
// Workers per home block, by the workplace they hold their job at (#355).
function staffBlocks(city: City, a: AnalysisView) {
 const out = new Map<number, Map<number, number>>();
 for (const [id, h] of a.traffic.employment.homes) {
  const home = city.buildings.get(id); if (!home || !h.places) continue;
  const block = city.blockOf(home.x, home.y);
  for (const p of h.places) {
   if (p.id === id) continue;
   let m = out.get(p.id); if (!m) out.set(p.id, m = new Map());
   m.set(block, (m.get(block) ?? 0)+p.n);
  }
 }
 return out;
}
type BuildingInspectionContext = ReturnType<typeof buildingInspectionContext>;

export function inspectBuilding(city: City, sim: SimState, analysis: AnalysisView | null, b: Building, names?: CityNames, month?: BuildingMonthSum, context?: BuildingInspectionContext): BuildingReport {
 const n = city.size, idx = b.y*n+b.x, z = ZONE_OF[b.kind], occ = occOf(b);
 const zero = { garbage: 0, utility: 0, police: 0, fire: 0, school: 0, clinic: 0, park: 0 };
 const age = housesPeople(z) ? readAge(b) : undefined;
 const hasChildren = age ? age[0] >= 0.02 : true;
 const coverage = analysis ? {
  garbage: analysis.coverage.garbage[idx], utility: analysis.coverage.utility[idx], police: analysis.coverage.police[idx], fire: analysis.coverage.fire[idx],
  school: analysis.coverage.school[idx], clinic: analysis.coverage.clinic[idx], park: analysis.coverage.park[idx],
 } : zero;
 const minutes = analysis?.responseAtBuilding.get(b.id);
 const landValue = analysis?.landValue[idx] ?? 0, pollution = analysis?.pollution[idx] ?? 0, noise = analysis?.noise[idx] ?? 0;
 const happiness = analysis?.happiness[idx] ?? 0;
 const commute = analysis && housesPeople(z) ? (analysis.traffic.commute.get(b.id) ?? null) : null;
 const job = analysis && housesPeople(z) ? analysis.traffic.employment.homes.get(b.id) : undefined;
 const publicPost = analysis?.publicStaff.get(b.id);
 const jobs = publicPost?.jobs ?? jobsOf(b);
 const assigned = publicPost?.filled ?? (analysis && offersJobs(z) ? analysis.traffic.employment.filled.get(b.id) ?? 0 : null);
 const filled = b.kind === 'farm' && assigned !== null ? Math.min(jobs, assigned) : assigned;
 const named = names ?? cityNames(city, sim.streets);
 const reasons: string[] = [], why: Why[] = [], say = (w: Why) => { why.push(w); };
 if (b.kind === 'farm' && farmNeedsWorkers({ coverage, filled, jobs })) say('farmWorkers');
 // Bus stops are not zoned and get no sentence, so their untagged reasons never reach the voice line.
 const hb = analysis?.econ?.homes.get(b.id), fb = analysis?.econ?.firms.get(b.id);
 const waiting = analysis?.rawInTransit.get(b.id);
 const food = chainLine(FOOD_CHAIN, 0, analysis?.food, b, say, hb, month, waiting?.food);
 const goods = [chainLine(DAILY_CHAIN, 1, analysis?.daily, b, say, hb, month, waiting?.daily), chainLine(APPL_CHAIN, 2, analysis?.appl, b, say, hb, month, waiting?.appl)].filter(l => l !== null), transit = transitRows(city, analysis, b, reasons);
 const books: [string, string][] = [];
 let library: number | undefined;
 if (hb && hb.income > 0) books.push([zh('收入'), zh`每天 ${money(hb.income)}（工资 ${money(hb.wages)}）· 交税 ${money(hb.tax)}`]);
 if (housesPeople(z)) {
  const edu = educationOf(b), nursery = (context?.nursery ?? nurseryCoverage(city)).get(idx) ?? 0, workforce = workersOf(b, nursery);
  library = analysis?.library.get(idx);
  if (library === undefined) {
   const budget = serviceBudget(sim, 'school');
   library = (context ? context.library(budget) : libraryCoverage(city, budget)).get(idx) ?? 0;
  }
  books.push([zh('图书馆助学'), zh`覆盖 ${pct(library)} · 教育增长 ${(100*EDUCATION.rise*libraryGrowthMultiplier(library)).toFixed(1)}% 差距 / 天（${libraryGrowthMultiplier(library).toFixed(2)}×）；只加快上升，不改变学校目标或回落速度 · 满意度 +${(100*LIBRARY.bonus*library).toFixed(1)} 个百分点`]);
  books.push([zh('受教育程度'), `${edu < .3 ? zh('低') : edu < .7 ? zh('中等') : zh('高')} · ${pct(edu)}`]);
  books.push([zh('健康度'), zh`${pct(healthOf(b))} · 出勤系数 ${pct(attendanceOf(b))}（工资最多减少 15%，基本收入不变）`]);
  if (analysis) {
   const factors = [`${RESPONSE_LABEL.clinic} ${responseMinutes(minutes?.[2] ?? null)}`, coverage.park < .15 ? zh('缺少公园') : zh`公园覆盖 ${pct(coverage.park)}`, zh`污染 ${pct(pollution)}`, zh`噪音 ${pct(noise)}`];
   books.push([zh('健康因素'), zh`${factors.join(' · ')}；当前环境目标 ${pct(healthTarget(coverage.clinic, coverage.park, pollution, noise))}，每天向目标恢复 / 调整 2.5% 差距`]);
   if (hb) books.push([zh('健康与收入'), zh`今日工资系数 ${pct(hb.attendance ?? attendanceOf(b))} · 工资减少 ${money(hb.wages/(hb.attendance ?? attendanceOf(b))-hb.wages)} / 天（在购买和积蓄结算前计入）`]);
  }
  books.push([zh('教育与收入'), zh`科技园在岗 ${job?.by[7] ?? 0} 人 · 最多 ${techWorkers(workforce, edu)} / ${workforce} 劳动力（未受教育 ${techWorkers(workforce, 0)} 人）；科技园日薪 ¥${WAGE[7].toFixed(2)}，工坊 ¥${WAGE[3].toFixed(2)}（通勤前）`]);
  if (nursery > 0) books.push([zh('保育园托育'), zh`覆盖 ${pct(nursery)} · 成人出勤意愿 ${pct(participationOf(0))} → ${pct(participationOf(nursery))} · 劳动力 +${workforce-workersOf(b)} 人`]);
 }
 if ((fb || month) && offersJobs(z)) {
  const turnover = month?.turnover ?? fb!.turnover, profit = month?.profit ?? fb!.profit;
  books.push([month ? zh('上月营业额') : zh('今天营业额'), money(turnover)], [month ? zh('上月利润') : zh('今天利润'), `${profit < 0 ? '−' : '+'}${money(Math.abs(profit))}`]);
  const campus = context ? context.campus : workingUniversity(city);
  if (campus && (z === 2 || z === 6)) books.push([zh('大学客流'), zh`营业额 +${(universityCustom(campus, b)*100).toFixed(1)}% · 周边 ${UNIVERSITY.reach} 格内距离衰减`]);
  if (campus && z === 7) books.push([zh('大学研究'), zh`电器产能 +${UNIVERSITY.output*100}% · 仍需零件与货运容量`]);
  if (analysis) books.push(...sourceRows(analysis, b.id));
  if (profit < 0 && z !== 6) say('loss');
 }
 if(trashSource(b))books.push([zh('楼前垃圾'),zh`${(b.trash??0).toFixed(1)} / ${GARBAGE.trashCap} · 等待沿街收运`]);
 if (z > 0) {
  if (coverage.utility <= 0) say('noPower');
  else if (coverage.utility < 1) say('lowPower');
  if (housesPeople(z)) {
   // #53: residents only arrive from outside, over a road that reaches the map edge.
   const cut = analysis ? buildingEntry(analysis.entry, n, b) < 0 : false;
   if (cut) say('cutoff');
   else if (analysis && occ < .9 && sim.migrants <= 0) say('noMigrants');
   if (coverage.police < .2 && coverage.fire < .2) say('safety');
   else { if (coverage.police < .2) say('police'); if (coverage.fire < .2) say('fire'); }
   if (hasChildren) {
    if (coverage.school < .2 && coverage.clinic < .2) say('care');
    else { if (coverage.school < .2) say('school'); if (coverage.clinic < .2) say('clinic'); }
   } else if (coverage.clinic < .2) {
    say('clinic');
   }
   // Over-capacity facilities (#27), for homes inside the catchment.
   if (analysis) for (const k of ['school'] as const) {
    if (k === 'school' && !hasChildren) continue;
    // Only the catchment this home lies in (PR #38 review): an overload across town is not this home's problem.
    const l = analysis.serviceLoad[k], cov = analysis.coverage[k];
    const g = l && l.share < 1 ? (context ? context.catchment(l, cov, idx) : loadAt(l, cov, n, idx)) : undefined;
    if (g && g.share < 1) say('overload');
   }
   if (coverage.park < .15) say('park');
   if (pollution > .35) say('smog');
   if (noise > .4) say('noise');
   if (job?.gap === 'noRoad') say('stranded');
   else if (job?.gap === 'noRoute') say('stranded');
   else if (job?.gap === 'noJob') say('noJob');
   else if (commute !== null && !isFinite(commute)) say('stranded');
   if (commute !== null && isFinite(commute) && commute > 25) say('commute');
   { const t = wealthTierOf(b), r = resRate(sim.taxes, t); if (r > BASE_TAX+3) say('tax'); }
   if (occ < .45 && happiness < .45) say('gloomy');
  }
  if (z===2 || z===6) {
   if (landValue < .35) say('quiet');
   if (pollution > .4) say('smogShop');
   if (sim.taxes.c > BASE_TAX+3) say('taxShop');
  } else if (isIndustry(z)) {
   if (b.kind !== 'farm' && landValue < .3) say('quiet');
   if (z!==3 && pollution > .4) say('smog');
   if (bizRate(sim.taxes, z) > BASE_TAX+3) say('tax');
  }
  if (occ < .35 && !why.length) say(housesPeople(z) ? 'movingIn' : 'vacant');
 }
 const u = uses(b);
 const needs = analysis && housesPeople(z) ? needsAt(analysis.needs, idx) : undefined;
 const worst = analysis && housesPeople(z) ? worstNeed(analysis.needs, idx, age) : undefined;
 if (worst && why.length > 1) {
  why.sort((p, q) => (WHY_NEED[p] === worst ? 0 : 1) - (WHY_NEED[q] === worst ? 0 : 1));
 }
 return {
  id: b.id, label: decorOf(b)?.label ?? specs[b.kind].label, decor: decorOf(b)?.line ?? (b.kind === 'university' ? UNIVERSITY.line : isLandmark(b.kind) ? LANDMARKS[b.kind].line : isLarge(b.kind) ? LARGE[b.kind].line : isFreight(b.kind) ? FREIGHT_SITES[b.kind].line : isPassenger(b.kind) ? touristVoice(analysis?.tourists ?? sim.tourists) : null), shop: shopOf(b)?.name ?? null, shopName: named.shops.get(b.id) ?? null,
  address: named.addr.get(b.id) ?? null, kind: b.kind, floors: b.floors, occ, zone: z, residents: Math.round(u.r*occ), jobs,
  coverage, landValue, pollution, noise, trafficEnvironment: analysis?.trafficEnvironment[idx] ?? 0, happiness, age,
  ...(analysis && housesPeople(z) ? { response: { fire: minutes?.[0] ?? null, police: minutes?.[1] ?? null, clinic: minutes?.[2] ?? null } } : {}),
  recentMoveIn: !!(age && age[1] >= .7 && analysis?.moves.length && (() => {
   const access = buildingAccess(city, b, roadAccess(city, 3));
   return analysis.moves.some(t => t.n > 0 && t.to === access);
  })()),
  tax: z===2 || z===6 ? { label: zh('商业税'), rate: sim.taxes.c } : isIndustry(z) ? { label: sim.taxes.ind && indTaxKeyOf(z) ? zh`${IND_TAX[indTaxKeyOf(z)!]}税` : zh('工业税'), rate: bizRate(sim.taxes, z) } : null,
  commute: commute !== null && isFinite(commute) ? commute : (commute === null ? null : Infinity),
  reasons, why, tourists: analysis?.tourists ?? sim.tourists,
  employment: job ? { workers: job.workers, employed: job.workers-job.jobless, internal: job.internal, jobless: job.jobless, gap: job.gap } : null,
  ...(job?.places ? { workplaces: [...job.places].sort((p, q) => q.n-p.n || p.id-q.id).slice(0, 3).map(p => {
   const w = city.buildings.get(p.id);
   const line = !w ? sim.lines.find(l => l.id === transitWorkLine(p.id)) : undefined;
   return { id: p.id === b.id || !w ? 0 : p.id, name: p.id === b.id ? zh('楼内') : w ? named.shops.get(w.id) ?? named.addr.get(w.id)?.text ?? specs[w.kind].label : line?.name.replace(/[<>&"]/g, '') ?? zh('未命名'), n: p.n };
  }) } : {}),
  ...(analysis && offersJobs(z) ? (() => {
   const blocks = (context ?? buildingInspectionContext(city)).staff(analysis).get(b.id);
   if (!blocks) return {};
   const byName = new Map<string, number>();
   for (const [block, n] of blocks) { const name = districtName(block, analysis.districts, sim.districtNames) || zh('未命名'); byName.set(name, (byName.get(name) ?? 0)+n); }
   return { staffFrom: [...byName].sort((p, q) => q[1]-p[1] || (p[0] < q[0] ? -1 : 1)).slice(0, 3).map(([name, n]) => ({ name, n })) };
  })() : {}),
  filled,
  food, goods, books, transit, facility: facilityRows(city, sim, analysis, b, context),
  homeMoney: hb ? { income: hb.income, wages: hb.wages, tax: hb.tax } : undefined,
  library,
  needs, worstNeed: worst,
  wealth: housesPeople(z) ? explainWealth(b, city, analysis, sim, context?.nursery) : undefined,
 };
}
// Where a business's goods come from and go to (#103 step 5), per chain it takes part in, from its network's balance: a shop's
// stock (made in town or brought from outside), a processor's raw material, and where a processor's goods and a raw site's
// harvest are sold. 本地 / 城外 alone when it is all one or the other.
const split = (outside: number) => outside < .01 ? zh('本地') : outside > .99 ? zh('城外') : zh`本地 ${pct(1-outside)} · 城外 ${pct(outside)}`;
export function sourceRows(a: Pick<AnalysisView, 'food' | 'daily' | 'appl'>, id: number): [string, string][] {
 const stock: string[] = [], raw: string[] = [], sold: string[] = [];
 for (const k of CHAINS) {
  const bal = a[k.id], gi = bal.group.get(id), r = bal.role.get(id); if (gi === undefined || !r) continue;
  const g = bal.groups[gi], w = k.words;
  if (r.retail && stockOrders(g) > 0) stock.push(`${w.goods} ${split(importShare(g))}`);
  const ordered = Math.min(g.raw, g.hauled)+g.rawIn;
  if (bal.orders.has(id) && ordered > 0) raw.push(`${w.raw} ${split(g.rawIn/ordered)}`);
  if (bal.made.get(id)) {
   const total = g.sold*(1-importShare(g))+g.exported, out = g.exported/(total || 1);
   if (total > 0) sold.push(`${w.goods} ${out < .01 ? zh('本城商店') : out > .99 ? zh('运到城外') : zh`本城商店 ${pct(1-out)} · 运到城外 ${pct(out)}`}`);
  }
  if (r.raw && g.raw > 0) {
   const used = Math.min(g.raw, g.rawOrder), out = g.rawOut/g.raw;
   sold.push(`${w.raw} ${out < .01 ? zh`本城${w.procSite}` : used < 1e-6 && out > .99 ? zh('运到城外') : zh`本城${w.procSite} ${pct(1-out)} · 运到城外 ${pct(out)}`}`);
  }
 }
 const rows: [string, string][] = [];
 if (stock.length) rows.push([zh('货从哪里来'), stock.join(SEMI)]);
 if (raw.length) rows.push([zh('原料从哪里来'), raw.join(SEMI)]);
 if (sold.length) rows.push([zh('货卖到哪里'), sold.join(SEMI)]);
 return rows;
}
// Card rows of a facility (#78): coverage reach at today's budget, its own capacity, and its catchment's residents against the
// capacity of every facility sharing it (the same numbers the overload reason uses); for a plant, its supply and the city's.
function facilityRows(city: City, sim: SimState, a: AnalysisView | null, b: Building, context?: BuildingInspectionContext): [string, string][] | null {
 const staff = (id: number) => a?.publicStaff.get(id)?.factor ?? 1, factor = staff(b.id);
 if(isWaste(b.kind))return wasteRows(b,sim,a);
 if (b.kind === 'university') {
  const open = !!(context ? context.campus : workingUniversity(city));
  return [
   [zh('校园'), open ? zh('临街开放 · 每城一座 · 4×4') : zh('没有临街 · 研究与客流暂停')],
   [zh('科技研究'), zh`全城科技园电器产能 +${open ? UNIVERSITY.output*100 : 0}%（需原料与货运容量）`],
   [zh('商店街客流'), zh`周边 ${UNIVERSITY.reach} 格商业客流营业额最高 +${open ? UNIVERSITY.custom*100 : 0}% · 随距离线性递减`],
   [zh('月维护'), sim.free ? zh('自由建造 · 免费') : zh`${yuan(UNIVERSITY.upkeep*serviceBudget(sim, 'school'))} · 教育预算`],
   [zh('教学'), zh('不代替小学和中学，不直接提高住宅教育程度')],
  ];
 }
 if (b.kind === 'library') return [
  [zh('覆盖'), cultureOpen(city, b) ? zh`周边 ${(LIBRARY.reach*Math.sqrt(serviceBudget(sim, 'school'))).toFixed(1)} 格 · 距离衰减 · 按教育经费调整` : zh('没有临街，暂未开放')],
  [zh('助学'), zh('教育增长速度最高 2×（3.5% → 7% 差距 / 天）；不改变教育目标或回落速度，没有学校不会提高教育程度')],
  [zh('街坊心情'), zh('满意度最高 +2 个百分点 · 重叠不叠加')],
  [zh('月维护'), sim.free ? zh('自由建造 · 免费') : yuan(LIBRARY.upkeep*serviceBudget(sim, 'school'))],
 ];
 if (b.kind === 'nursery') return [
  [zh('覆盖'), cultureOpen(city, b) ? zh`周边 ${NURSERY.reach} 格 · 越近托育越足` : zh('没有临街，暂未开放')],
  [zh('托育'), zh('成人劳动参与率从 91.7% 逐渐提高，最多 99% · 不代替小学')],
  [zh('月维护'), sim.free ? zh('自由建造 · 免费') : yuan(NURSERY.upkeep*serviceBudget(sim, 'school'))],
 ];
 if (isCulture(b.kind)) {
  const f = CULTURE[b.kind], open = cultureOpen(city, b), rows: [string, string][] = [
   [zh('覆盖'), open ? zh`周边 ${f.reach} 格` : zh('没有临街，暂未开放')],
   [zh('月维护'), sim.free ? zh('自由建造 · 免费') : yuan(f.upkeep*serviceBudget(sim, 'park'))],
  ];
  if (b.kind === 'shrine') {
   rows.push([zh('节日会场'), !open ? zh('等门前接上路再开张') : festivalOn(sim.day)?.fest.name ?? zh('等下一场节日，鸟居前再挂灯笼')]);
   rows.push([zh('游客吸引力'), open ? `+${SHRINE_ATTRACTION}` : '0']);
  } else if (open) rows.push([zh('街坊心情'), zh('离得越近，满意度加成越高')]);
  return rows;
 }
 if (isClean(b.kind)) {
  const cap = cleanCapacity(city, b.kind, b), budget = serviceBudget(sim, 'utility'), rows: [string, string][] = [
   [zh('水电供给'), String(Math.round(cap*budget))],
   [zh('月维护'), sim.free ? zh('自由建造 · 免费') : yuan(CLEAN[b.kind].upkeep*budget)],
   [zh('环境'), zh('无污染 · 无噪音')],
  ];
  if (b.kind === 'windmill') rows.push([zh('风况'), cap > CLEAN.windmill.capacity ? zh('水边或地图边缘 · 迎风') : zh('内陆 · 普通')]);
  if (a) rows.push([zh('全城用量 / 供给'), `${a.utility.demand} / ${a.utility.capacity}`]);
  return rows;
 }
 if (isFreight(b.kind)) {
  if (b.kind === 'dock' && !outsideShore(city, b.x, b.y, b.w, b.d)) return [[zh('货运量'), '0'], [zh('路网'), portWaterReason()]];
  return freightRows(a, b.id, b.kind);
 }
 if (isPassenger(b.kind)) {
  const access = roadAccess(city, 3), road = b.kind === 'airport' && !cultureOpen(city, b) ? -1 : buildingAccess(city, b, access), cap = touristCap(city, access, staff);
  const outside = b.kind !== 'pier' || outsideShore(city, b.x, b.y, b.w, b.d), max = outside ? Math.round(PASSENGER_SITES[b.kind].cap*factor) : 0;
  const arrivals = road >= 0 && cap ? Math.round((a?.tourists ?? sim.tourists)*max/cap) : 0;
  const rows: [string, string][] = [[zh('游客 / 天'), zh`约 ${arrivals} 人 · 上限 ${max}`]];
  if (!outside) rows.push([zh('路网'), portWaterReason()]);
  if (b.kind === 'station') rows.push([zh('新增迁入容量'), zh`${road >= 0 ? Math.round(TOURIST.migrants*factor) : 0} 人/天`]);
  else if (b.kind === 'airport') {
   const air = a ? airportAir(city, a.appl, undefined, staff) : null;
   rows.push([zh('机场'), zh('6×6 · 临街 · 每城一座')], [zh('精选空运'), zh`从本路网已出口电器中优先空运，最多 ${AIRPORT.cargo} 台/天 · 每台额外 ¥${AIRPORT.premium.toFixed(2)}`],
    [zh('今天空运'), zh`${(air?.amount ?? 0).toFixed(1)} 台 · 出口溢价 ¥${(air?.premium ?? 0).toFixed(2)}`],
    [zh('噪音'), zh`周边 ${AIRPORT.noiseReach} 格 · 最高 ${Math.round(AIRPORT.noise*100)}% · 降低地价和心情`],
    [zh('月维护'), sim.free ? zh('自由建造 · 免费') : yuan(AIRPORT.upkeep)]);
  } else rows.push([zh('渡轮线路'), sim.lines.filter(l => l.mode === 'ferry' && l.stops.includes(b.id)).map(l => l.name.replace(/[<>&"]/g, '')).join(ENUM) || zh('还没有线路')]);
  return rows;
 }
 const base = serviceOf(b.kind); if (!base) return null;
 const big = isLarge(b.kind) ? LARGE[b.kind] : null, rows: [string, string][] = [];
 if (base==='utility') {
  rows.push([zh('供给'), `${Math.round((big ? big.capacity : UTILITY_CAPACITY)*serviceBudget(sim, base)*factor)}`]);
  if (a) rows.push([zh('全城用量 / 供给'), `${a.utility.demand} / ${a.utility.capacity}`]);
  return rows;
 }
 if (isIncidentKind(base)) return rows;
 rows.push([zh('覆盖'), zh`沿道路 ${Math.round((big ? big.radius : SERVICES[base].radius)*Math.sqrt(serviceBudget(sim, base)))} 格`]);
 const per = big ? big.capacity : SERVICE_LOAD[base];
 if (per) {
  rows.push([zh('本座容量'), zh`${Math.round(per*factor)} 人`]);
  const channel = b.kind === 'highschool' ? 'highschool' : base;
  const n = city.size, l = a?.serviceLoad[channel], i = b.y*n+b.x;
  const g = a && l ? (context ? context.catchment(l, a.coverage[channel], i) : loadAt(l, a.coverage[channel], n, i)) : undefined;
  if (g) rows.push([zh('片区服务 / 容量'), zh`${g.residents} / ${g.capacity} 人`]);
 }
 return rows;
}
// Card rows of a freight depot or dock (#103 step 4): what it adds, and its road network's freight today against the cap.
function freightRows(a: AnalysisView | null, id: number, kind: FreightKind): [string, string][] {
 const f = FREIGHT_SITES[kind], rows: [string, string][] = [[zh('货运量'), zh`路网每天 +${Math.round(f.cap*(a?.publicStaff.get(id)?.factor ?? 1)).toLocaleString(LOCALE)} 件`], [zh('运费'), zh`进口便宜 ${Math.round(f.ship*FREIGHT_SHARE*100)}%，出口多卖 ${Math.round(f.ship*FREIGHT_SHARE*100)}%`]];
 const c = a?.freight.sites.get(id), net = c === undefined ? undefined : a!.freight.nets.get(c), load = c === undefined ? undefined : a!.freight.cargo.get(c);
 if (!a) return rows;
 if (!net) { rows.push([zh('路网'), c === undefined || c < 0 ? zh('还没临街：货运不进来') : zh('这片路网不通城外：没有货可运')]); return rows; }
 const n = (v: number) => Math.round(v).toLocaleString(LOCALE);
 rows.push([zh('今天进城 / 上限'), zh`${n(load?.in ?? 0)} / ${n(net.cap)} 件`], [zh('今天出城 / 上限'), zh`${n(load?.out ?? 0)} / ${n(net.cap)} 件`]);
 if (load && load.heldIn+load.heldOut >= 1) rows.push([zh('货运满了'), zh`${n(load.heldIn)} 件进不来，${n(load.heldOut)} 件运不出去`]);
 return rows;
}
// The card's row for one commodity chain (#53, #103) and, when its stage is short, why (said as a reason). null for buildings
// outside the chain, and for a workshop whose whole capacity went to the other chain it processes.
// Reasons per chain: [home short, processor short of raw material]; shops out of stock and raw sites with no buyer read alike.
const CHAIN_WHY: Record<string, [Why, Why]> = { food: ['noFood', 'noCrops'], daily: ['noDaily', 'noWood'], appl: ['noAppl', 'noParts'] };
// Money on a card: whole yuan from ¥10, one decimal below.
const money = (v: number) => `¥${v >= 10 ? Math.round(v).toLocaleString(LOCALE) : v.toFixed(1)}`;
// ci: the chain's index in CHAINS (its slot in a home's book). hb: the home's book (#103 step 3), to tell 买不到 from 买不起.
function chainLine(k: Commodity, ci: number, bal: ChainBalance | undefined, b: Building, say: (w: Why) => void, hb?: HomeBook, month?: BuildingMonthSum, inTransit = 0): BuildingReport['food'] {
 const gi = bal?.group.get(b.id), r = bal?.role.get(b.id); if (!bal || gi === undefined || !r) return null;
 const g = bal.groups[gi], share = bal.share.get(b.id) ?? 1, n = (v: number) => Math.round(v), low = share < .95, w = k.words, u = w.unit;
 const [home, raw] = CHAIN_WHY[k.id] ?? CHAIN_WHY.food;
 if (r.need) {
  // Money (#103 step 3): what the shops had but the home could not pay for is 买不起, said apart from 买不到.
  const want = hb?.want[ci] ?? 0, noFind = want > 0 ? (want-hb!.find[ci])/want : 1-share, noPay = want > 0 ? (hb!.find[ci]-hb!.bought[ci])/want : 0;
  const bought = 1-noFind-noPay;
  const parts = [zh`买到 ${pct(bought)}`, ...(noFind >= .01 ? [zh`买不到 ${pct(noFind)}`] : []), ...(noPay >= .01 ? [zh`买不起 ${pct(noPay)}`] : [])];
  if (noPay >= .05) say('poor');
  if (noFind >= .05) say(home);
  return { label: w.name, value: zh`想买 ${n(r.need)} ${unitOf(r.need, u)}/天 · ${parts.join(' · ')}`, share, purchase: { good: k.id, demand: zh`${n(r.need)}${unitOf(r.need, u)}/天`, bought, short: noFind, poor: noPay } };
 }
 if (r.retail) {
  if (low) say('noStock');
  return { label: zh`${w.goods}零售`, value: zh`最多 ${n(r.retail)} ${unitOf(r.retail, u)}/天 · 货源 ${pct(share)}`, share };
 }
 if (r.proc) {
  const made = bal.made.get(b.id) ?? 0, waiting = !month && inTransit > 1e-6;
  if (low && !waiting) say(raw);
  const label = `${k.raw ? zh('加工') : zh('组装')}${w.goods}`, exports = g.heldOut >= 1 ? zh(' · 出城货运满了，有货运不出去') : '';
  if (month) return { label, value: zh`${n(r.proc)} ${unitOf(r.proc, u)}/天 · ${w.raw} ${pct(share)}${exports}`, share };
  const production = zh`已产 ${n(made)} / 产能 ${n(r.proc)} ${unitOf(r.proc, u)}/天`;
  const supply = waiting
   ? `${made > 0 ? '' : zh('等货车到厂 · ')}${zh`${w.raw}在途 ${n(inTransit)} ${unitOf(inTransit, u)}`}`
   : `${w.raw} ${pct(share)}`;
  return { label, value: `${production} · ${supply}${exports}`, share };
 }
 if (!r.raw && k.raw?.zone !== ZONE_OF[b.kind]) return null;
 if (r.raw && low) say('surplus');
 const output = month ? (month.days ? month.raw[ci]/month.days : 0) : r.raw;
 return { label: zh`${w.raw}产出`, value: zh`${n(output)} ${u}/天${r.raw > 0 && g.rawOut > 0 ? zh` · 富余${w.raw}出口` : ''}`, share };
}

export function rawDeliveryRows(b: Building, a: AnalysisView | null): string {
 if (!a) return '';
 const waiting = a.rawInTransit.get(b.id), rows: string[] = [];
 let active = 0;
 const shortages: string[] = [];
 for (const [i, k] of CHAINS.entries()) {
  const bal = a[k.id];
  if (!bal.role.get(b.id)?.proc) continue;
  const line = chainLine(k, i, bal, b, () => {}, undefined, undefined, waiting?.[k.id]);
  if (!line) continue;
  rows.push(`<div class="stat"><span>${line.label}</span><b>${line.value}</b></div>`);
  if ((bal.made.get(b.id) ?? 0) > 1e-6) active++;
  if (line.share < .95) shortages.push(`${k.words.raw} ${pct(1-line.share)}`);
 }
 if (b.kind === 'factory') {
  rows.unshift(`<div class="stat"><span>${zh('今日开工产线')}</span><b>${active}</b></div>`);
  if (shortages.length) rows.push(`<div class="stat"><span>${zh('原料不足')}</span><b>${shortages.join(' · ')}</b></div>`);
 }
 return rows.join('');
}

export function settledBuildingCard(b: Building, month: BuildingMonth | null, a: AnalysisView | null = null): string {
 const report = month?.reports[b.id];
 const live = b.kind === 'lab' || b.kind === 'factory' ? `<section data-raw-delivery>${rawDeliveryRows(b, a)}</section>` : '';
 if (!report) return `<div class="panel-title">${specs[b.kind].label}</div>${live}<p>${zh`暂无上月记录`}</p>`;
 const monthly = b.kind === 'factory' ? { ...report, why: report.why.filter(w => w !== 'noCrops' && w !== 'noWood') } : report;
 return `${live}<p class="eyebrow">${zh`${escapeCardText(month!.label)} 统计`}</p>${formatBuildingCard(escapeCardText(monthly) as BuildingReport)}`;
}

export function incidentRows(b: Building, incidents: readonly Incident[]) {
 let event: Incident | undefined;
 for (let i = incidents.length-1; i >= 0; i--) if (incidents[i].id === b.id) { event = incidents[i]; break; }
 const repair = b.damagedDays ? `<div class="stat"><span>${zh('修复中')}</span><b>${zh`${b.damagedDays} 天`}</b></div>` : '';
 return repair+(event ? `<div class="stat" data-recent-incident><span>${zh('最近事件')}</span><b>${INCIDENT_LABEL[event.kind]} · ${responseMinutes(event.minutes)}</b></div>` : '');
}

function escapeCardText(value: unknown): unknown {
 if (typeof value === 'string') return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
 if (Array.isArray(value)) return value.map(escapeCardText);
 if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, escapeCardText(v)]));
 return value;
}

/** One labelled bar for the building card; low coverage turns warm so gaps stand out. */
function meterRow(label: string, v: number): string {
 const t = Math.max(0, Math.min(1, v)), tone = t < .3 ? ' low' : t < .6 ? ' mid' : '';
 return `<div class="meter-row"><span>${label}</span><span class="meter${tone}"><i style="width:${Math.round(t*100)}%"></i></span><b>${pct(v)}</b></div>`;
}

const GAP_TEXT: Record<JobGap, string> = { noRoad: zh('不临路'), noRoute: zh('无路可达'), noJob: zh('无空缺岗位') };

function cardTitle(r: BuildingReport) {
 if (r.shopName) return r.shopName;
 if (r.address && (r.residents || r.zone===1 || r.zone===4 || r.zone===5)) return r.address.text;
 return r.label;
}
function cardSub(r: BuildingReport) {
 if (r.kind==='university') return zh('大型公共设施 · 4×4 · 每城一座');
 if (r.kind==='stop') return zh('公共交通');
 if (r.kind==='tramstop') return zh('公共交通 · 路面电车');
 if (r.kind==='metrostation') return zh('公共交通 · 地铁 · 2×2');
 if (isLandmark(r.kind)) return zh('地标');
 if (isFreight(r.kind)) return zh('货运 · 3×3');
 if (r.facility) return isLarge(r.kind) ? zh('大型公共设施 · 3×3') : zh('公共设施');
 if (!r.floors) return zh('地景');
 const bits: string[] = [];
 if (!r.shopName && r.address && r.label!==cardTitle(r)) bits.push(r.label);
 bits.push(zh`${r.floors} 层`);
 if (r.shop) bits.push(r.zone===6 ? zh`底层${shown(r.shop)}` : shown(r.shop));
 return bits.join(' · ');
}
export function formatBuildingCard(report: BuildingReport): string {
 let r = report;
 // Earlier saves can still have a farm's low-land-value warning in their last settled month.
 if (r.kind === 'farm' && r.why.includes('quiet')) {
  const why = r.why.filter(w => w !== 'quiet');
  if (farmNeedsWorkers(r)) why.unshift('farmWorkers');
  r = { ...r, why };
 }
 const lines: string[] = [], work = r.zone===2 || isIndustry(r.zone as Zone);
 lines.push(`<div class="panel-title">${cardTitle(r)}<small>${cardSub(r)}</small></div>`);
 if (r.needs) {
  const cells = NEED_KINDS.map(k => {
   const v = r.needs![k], cls = v < .55 ? (k === r.worstNeed ? 'need-cell low worst' : 'need-cell low') : 'need-cell ok';
   return `<span class="${cls}" title="${NEED_LABEL[k]} ${Math.round(v*100)}%"><em>${NEED_LABEL[k]}</em><b>${Math.round(v*100)}%</b></span>`;
  }).join('');
  lines.push(`<div class="needs-bar" aria-label="${zh`居民需求满足度`}">${cells}</div>`);
 }
 if (r.kind==='stop' || r.kind==='tramstop' || r.kind==='metrostation') {
  lines.push(...r.transit.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`));
  if (r.reasons.length) lines.push(`<ul class="reasons">${r.reasons.map(s => `<li>${s}</li>`).join('')}</ul>`);
  return lines.join('');
 }
 // #81: a sentence from whoever lives or works here, about the card's first reason (or a good day); the numbers follow.
 const voice = r.decor ?? voiceLine(r);
 const problem = r.zone > 0 ? topProblem(r) : null;
 if (problem) {
  const tip = (voice ?? `${problem.label} ${problem.value}`).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  lines.push(`<div class="top-problem" title="${tip}"><span class="problem-icon">${problem.icon}</span><span>${problem.label}</span><b>${problem.value}</b></div>`);
 }
 if (voice) lines.push(`<p class="voice">${voice}</p>`);
 // A decoration (#78) serves nobody: its card is its line and the land value where it stands.
 if (r.kind==='decor') { lines.push(`<div class="stat"><span>${zh`地价`}</span><b>${pct(r.landValue)}</b></div>`); return lines.join(''); }
 // A landmark (#78) neither: how far it reaches and the land value at its door.
 // A facility (#78): its reach and load, then the land value at its door.
 const staffingRow = r.filled != null && (r.jobs || r.kind === 'farm')
  ? `<div class="stat"><span>${zh`在岗 / 岗位`}</span><b>${!r.zone && r.filled < r.jobs ? ICON.people + ' ' : ''}${r.filled} / ${r.jobs}</b></div>` : '';
 if (r.facility) { if (staffingRow) lines.push(staffingRow); lines.push(...r.facility.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`), `<div class="stat"><span>${zh`地价`}</span><b>${pct(r.landValue)}</b></div>`); return lines.join(''); }
 if (isLandmark(r.kind)) { const l = LANDMARKS[r.kind]; lines.push(`<div class="stat"><span>${zh`影响范围`}</span><b>${zh`周边 ${l.reach} 格的地价与满意度`}</b></div>`, `<div class="stat"><span>${zh`地价`}</span><b>${pct(r.landValue)}</b></div>`); return lines.join(''); }
 const detail: string[] = [];
 if (r.zone > 0) {
  if (r.kind !== 'farm') detail.push(`<div class="stat"><span>${zh`入住率`}</span><b>${pct(r.occ)}</b></div>`);
  if (r.kind !== 'farm' || r.filled == null) detail.push(`<div class="stat"><span>${r.residents && r.jobs ? zh('居民 / 岗位') : r.residents ? zh('居民') : zh('岗位')}</span><b>${r.residents && r.jobs ? `${r.residents} / ${r.jobs}` : r.residents || r.jobs}</b></div>`);
  // Job supply is not employment: show who actually works (#26).
  const e = r.employment;
  if (e && e.workers) detail.push(`<div class="stat"><span>${zh`劳动力就业`}</span><b>${e.employed} / ${e.workers}${e.internal ? zh`（楼内 ${e.internal}）` : ''}${e.jobless ? zh` · 待业 ${e.jobless}` : ''}</b></div>`);
  if (r.workplaces?.length) detail.push(`<div class="stat"><span>${zh`工作单位`}</span><b class="workplaces">${r.workplaces.map(w => w.id ? `<button type="button" class="btn-text" data-locate="${w.id}">${zh`${w.name} ${w.n} 人`}</button>` : `<span>${zh`${w.name} ${w.n} 人`}</span>`).join('')}</b></div>`);
  if (r.staffFrom?.length) detail.push(`<div class="stat"><span>${zh`员工来自`}</span><b>${r.staffFrom.map(d => zh`${d.name} ${d.n} 人`).join(' · ')}</b></div>`);
  if (staffingRow) detail.push(staffingRow);
  const chains = [r.food, ...(r.goods ?? [])].filter(l => l !== null);
  if (chains.some(l => l.purchase)) {
   detail.push(`<div class="purchase-grid">${chains.filter(l => l.purchase).map(l => {
    const p = l.purchase!, labels = { bought: zh('买到'), short: zh('缺货（买不到）'), poor: zh('钱不够（买不起）') };
    const description = (Object.keys(labels) as (keyof typeof labels)[]).map(k => `${labels[k]} ${pct(p[k])}`).join(' · ');
    return `<div class="purchase-row" data-good="${p.good}"><span>${l.label}</span><div class="purchase-bar" role="img" aria-label="${l.label}${COLON}${description}" title="${description}">${(Object.keys(labels) as (keyof typeof labels)[]).map(k => `<i data-seg="${k}" style="width:${Math.max(0, Math.min(1, p[k]))*100}%"></i>`).join('')}</div><b>${p.demand}</b></div>`;
   }).join('')}</div><div class="purchase-legend"><span data-seg="bought">${zh`买到`}</span><span data-seg="short">${zh`缺货`}</span><span data-seg="poor">${zh`钱不够`}</span></div>`);
  }
  for (const l of chains) if (!l.purchase) detail.push(`<div class="stat"><span>${l.label}</span><b>${l.value}</b></div>`);
  if (r.homeMoney) detail.push(`<div class="home-money">${([[zh('收入'), '◈', r.homeMoney.income], [zh('工资'), '⚒', r.homeMoney.wages], [zh('税款'), '▤', r.homeMoney.tax]] as const).map(([label, icon, amount]) => `<span title="${zh`${label} / 天`}"><small>${icon} ${label}</small><b>${money(amount)}</b></span>`).join('')}</div>`);
  for (const [k, v] of r.books ?? []) {
   if (k === zh('收入') && r.homeMoney) continue;
   if (k === zh('图书馆助学') && r.library !== undefined) {
    detail.push(`<section class="home-library" data-library><div class="stat"><span>${zh`图书馆助学`}</span><b>${zh`覆盖 ${pct(r.library)}`}</b></div><progress aria-label="${zh`图书馆助学覆盖率`}" max="1" value="${r.library}"></progress><div class="library-bonus"><span>${zh`增长`} <b>${libraryGrowthMultiplier(r.library).toFixed(2)}×</b></span><span>${zh`满意度`} <b>${zh`+${(100*LIBRARY.bonus*r.library).toFixed(1)} 点`}</b></span></div><details><summary>${zh`计算说明`}</summary><p>${v}</p></details></section>`);
   } else detail.push(`<div class="stat${v.replace(/<[^>]*>/g, '').length > 28 ? ' note' : ''}"><span>${k}</span><b>${v}</b></div>`);
  }
  if (r.wealth) detail.push(`<div class="stat"><span>${zh`富裕程度`}</span><b><span class="wealth-pill ${r.wealth.tier}">${r.wealth.label}</span>${zh`人均 ¥${r.wealth.savings.toFixed(1)} · ${r.wealth.reason}`}</b></div>`);
  for (const [k, v] of r.transit) detail.push(`<div class="stat"><span>${k}</span><b>${v}</b></div>`);
  if (!work) detail.push(`<div class="stat"><span>${zh`满意度`}</span><b>${pct(r.happiness)}</b></div>`);
 }
 const trafficSource = (mask: number) => r.trafficEnvironment & mask
  ? ` <span class="traffic-source" data-traffic-source>${ICON.swap} ${zh('车流')}</span>` : '';
 // Show the conditions that affect a workplace's capacity, including land value where it affects hiring.
 if (work) {
  detail.push(`<div class="coverage">${meterRow(zh('水电'), r.coverage.utility)}</div>`);
  if (r.kind !== 'farm') detail.push(`<div class="stat"><span>${zh`地价`}</span><b>${pct(r.landValue)}</b></div>`);
  if (r.zone===2 || r.zone===7 || r.zone===8 || r.zone===9) detail.push(`<div class="stat"><span>${zh`污染`}${trafficSource(ROAD_EXHAUST)}</span><b>${pct(r.pollution)}</b></div>`);
  detail.push(`<div class="stat"><span>${r.tax!.label}</span><b>${r.tax!.rate}%</b></div>`);
 } else {
  const cov = ([[zh('水电'), r.coverage.utility], [zh('教育'), r.coverage.school], [zh('公园'), r.coverage.park]] as const)
   .map(([n, v]) => meterRow(n, v)).join('');
  detail.push(`<div class="eyebrow">${zh`服务覆盖`}</div><div class="coverage">${cov}</div>`);
  if (r.response) for (const kind of INCIDENT_KINDS) detail.push(`<div class="stat"><span>${RESPONSE_LABEL[kind]}</span><b>${responseMinutes(r.response[kind])}</b></div>`);
  detail.push(`<div class="stat"><span>${zh`地价`}</span><b>${pct(r.landValue)}</b></div>`);
  detail.push(`<div class="stat"><span>${zh`污染 / 噪音`}${trafficSource(ROAD_EXHAUST | ROAD_TRAFFIC_NOISE)}</span><b>${pct(r.pollution)} / ${pct(r.noise)}</b></div>`);
  if (r.tax) detail.push(`<div class="stat"><span>${r.tax.label}</span><b>${r.tax.rate}%</b></div>`);
  if (r.commute !== null) detail.push(`<div class="stat"><span>${zh`通勤`}</span><b>${isFinite(r.commute) ? zh`${Math.round(r.commute)} 分钟` : GAP_TEXT[r.employment?.gap ?? 'noRoute']}</b></div>`);
 }
 if (r.zone > 0) lines.push(`<details class="card-more"><summary>${zh('详情')}</summary>${detail.join('')}</details>`);
 else lines.push(...detail);
 return lines.join('');
}

// Re-export ROAD_COST for callers that only need inspect.
export { ROAD_COST, TREE_COST, yuan, pct };

// —— M6 batch 3: problem markers and demand hover copy ——

export type ProblemKind = 'noUtility' | 'abandoned';
export type Problem = { kind: ProblemKind; id: number; x: number; y: number; w: number; d: number; label: string };

/** Zoned buildings missing utilities, or nearly empty (abandoned-looking). Prefer「没有水电」over「已废弃」. A nearly empty home
 * that is still filling (it reaches a city gate and its mood would fill it, #53) is moving in, not abandoned. */
/** A powered, nearly empty zoned building that is not still filling. Used by the HUD and by vacant art (#270). */
export function looksAbandoned(b: Building, analysis: AnalysisView | null, size: number): boolean {
 const z = ZONE_OF[b.kind];
 if (z <= 0 || (b.occ ?? 1) >= .25 || !analysis) return false;
 const idx = b.y * size + b.x;
 if (analysis.coverage.utility[idx] <= 0) return false;
 if (housesPeople(z) && buildingEntry(analysis.entry, size, b) >= 0 && .15+analysis.happiness[idx]*1.15 >= .25) return false;
 return true;
}

export function collectProblems(city: City, analysis: AnalysisView | null): Problem[] {
 const out: Problem[] = [];
 if (!analysis) return out;
 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind];
  if (z <= 0) continue;
  const idx = b.y * city.size + b.x;
  if (analysis.coverage.utility[idx] <= 0)
   out.push({ kind: 'noUtility', id: b.id, x: b.x, y: b.y, w: b.w, d: b.d, label: specs[b.kind].label });
  else if (looksAbandoned(b, analysis, city.size))
   out.push({ kind: 'abandoned', id: b.id, x: b.x, y: b.y, w: b.w, d: b.d, label: specs[b.kind].label });
 }
 return out;
}

export function summarizeProblems(problems: Problem[]) {
 let noUtility = 0, abandoned = 0;
 for (const p of problems) if (p.kind === 'noUtility') noUtility++; else abandoned++;
 return { noUtility, abandoned, total: problems.length };
}

export type DemandTip = { zone: 1 | 2 | 3; value: number; title: string; lines: string[] };

/** Explain residential / commercial / industrial demand drivers (jobs, tax, happiness). */
export function explainDemand(
 zone: 1 | 2 | 3,
 c: DemandCensus,
 taxes: Taxes,
 happiness: number,
 demand: { r: number; c: number; i: number },
 // Actual employment from the commute model; job supply alone does not mean everyone has a job.
 emp?: { employed: number; jobless: number },
): DemandTip {
 const workers = demandWorkers(c), jobs = c.cJobs + c.iJobs + (c.publicJobs ?? 0);
 const names = { 1: zh('住宅'), 2: zh('商业'), 3: zh('工业') } as const;
 const value = zone === 1 ? demand.r : zone === 2 ? demand.c : demand.i;
 const lines: string[] = [];
 if (zone === 1) {
  const gap = jobs - workers;
  if (gap < -8) lines.push(zh`缺岗位：劳动力约 ${Math.round(workers)} 人，岗位供给约 ${Math.round(jobs)}`);
  else if (gap > 8) lines.push(zh`岗位充裕：岗位供给约 ${Math.round(jobs)}，劳动力约 ${Math.round(workers)}，吸引迁入`);
  else lines.push(zh`岗位供给与劳动力大致平衡（约 ${Math.round(jobs)} / ${Math.round(workers)}）`);
  if (emp && emp.jobless > 0) lines.push(zh`实际就业 ${emp.employed} 人，待业 ${emp.jobless} 人（岗位已满、道路不通或不临路）`);
  else if (emp && emp.employed) lines.push(zh`实际就业 ${emp.employed} 人，暂无待业`);
  if (happiness < DEMAND.happyPivot - .05) lines.push(zh`满意度偏低（${Math.round(happiness * 100)}%），压低住宅需求`);
  else if (happiness > DEMAND.happyPivot + .15) lines.push(zh`满意度较好（${Math.round(happiness * 100)}%），抬高住宅需求`);
  else lines.push(zh`满意度中等（${Math.round(happiness * 100)}%）`);
  if (taxes.r > BASE_TAX) lines.push(zh`住宅税档位 ${taxes.r}（基准 ${BASE_TAX}），每高 1 点需求约降 ${DEMAND.tax}`);
  else if (taxes.r < BASE_TAX) lines.push(zh`住宅税档位 ${taxes.r} 低于基准，有利于迁入`);
  else lines.push(zh`住宅税档位 ${taxes.r}（基准）`);
  if (taxes.res) lines.push(zh`按富裕程度细分：${RES_TAX_KEYS.map(t => `${RES_TAX[t]} ${zh`${taxes.res![t]} 点`}`).join(' · ')}`);
 } else if (zone === 2) {
  const shoppers = c.pop * DEMAND.shoppers, gap = shoppers - c.cJobs;
  if (gap > 5) lines.push(zh`客流大于店铺岗位（约 ${Math.round(shoppers)} 对 ${Math.round(c.cJobs)}），商业需求偏高`);
  else if (gap < -5) lines.push(zh`店铺偏多或居民偏少（客流约 ${Math.round(shoppers)}，商业岗位 ${Math.round(c.cJobs)}）`);
  else lines.push(zh(`商业岗位与客流大致匹配`));
  if (taxes.c > BASE_TAX) lines.push(zh`商业税率 ${taxes.c}% 偏高，压低开店意愿`);
  else if (taxes.c < BASE_TAX) lines.push(zh`商业税率 ${taxes.c}% 低于基准，利于开店`);
  else lines.push(zh`商业税率 ${taxes.c}%（基准）`);
  lines.push(zh(`满意度主要影响住宅；商业更看客流与地价`));
 } else {
  const need = workers * DEMAND.industry, gap = need - c.iJobs;
  if (gap > 5) lines.push(zh`劳动力富余于工业岗位（约 ${Math.round(need)} 对 ${Math.round(c.iJobs)}），工业需求偏高`);
  else if (gap < -5) lines.push(zh`工业岗位偏多或劳动力不足（约 ${Math.round(c.iJobs)} 岗位 / ${Math.round(need)} 劳力）`);
  else lines.push(zh(`工业岗位与劳动力大致匹配`));
  if (taxes.i > BASE_TAX) lines.push(zh`工业税率 ${taxes.i}% 偏高，压低建厂意愿`);
  else if (taxes.i < BASE_TAX) lines.push(zh`工业税率 ${taxes.i}% 低于基准，利于建厂`);
  else lines.push(zh`工业税率 ${taxes.i}%（基准）`);
  if (taxes.ind) lines.push(zh`按产业细分：${IND_TAX_KEYS.map(k => `${IND_TAX[k]} ${taxes.ind![k]}%`).join(' · ')}（各自需求随自身税率增减）`);
  lines.push(zh(`工业带来岗位，但会拉高污染与噪音`));
 }
 const tone = value > .15 ? zh('偏强') : value < -.05 ? zh('偏弱 / 负需求') : zh('平稳');
 return { zone, value, title: zh`${names[zone]}需求 ${tone}（${value >= 0 ? '+' : ''}${value.toFixed(2)}）`, lines };
}

// Settings-drawer line for the safety slot (written only right before 新城市 / 示例街区 / 读档 replace the city).
export function safetyLabel(save: { sim: { day: number }; savedAt: number } | undefined): string {
 if (!save) return zh('应急档：暂无（替换城市前会自动存一份）');
 const t = new Date(save.savedAt), pad = (n: number) => String(n).padStart(2, '0');
 return zh`应急档：${dateLabel(save.sim.day)} · 存于 ${t.getMonth()+1} 月 ${t.getDate()} 日 ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

// Hover preview for a planned facility: existing coverage combined with the new facility's own reach (coverage from several
// sources is the max of each), and the cells where it adds noticeably (> .08) so the UI repaints only the chunks they fall in.
// Placement preview (#27 review): the same load-scaled coverage the simulation will compute once the facility stands, with
// its capacity and the residents it adds. gain lists cells that improve noticeably (old facilities' areas too, when the new one
// relieves an overload); changed lists every cell whose value moves, so the caller repaints exactly those chunks.
// kind may be a large facility (#78): the preview is its base service's coverage with a 3×3 planned site of the large reach.
export function servicePreview(city: City, kind: Facility, budget: number, dist: Uint8Array, at: Point, current?: Float32Array | null, roadCost: Float32Array = new Float32Array(0)) {
 if (kind === 'library') {
  const cur = current ?? libraryLayer(city, budget), cov = libraryLayer(city, budget, { ...at, ...specs.library });
  const gain: number[] = [], changed: number[] = [];
  for (let i = 0; i < cov.length; i++) { const delta = cov[i]-cur[i]; if (delta > .08) gain.push(i); if (Math.abs(delta) > 1e-4) changed.push(i); }
  return { kind: 'library', cov, gain, changed, load: undefined } as const;
 }
 const base = kind === 'highschool' ? 'highschool' : serviceOf(kind)!, big = isLarge(kind) && kind !== 'highschool', { w, d } = specs[kind];
 const cur = current ?? effectiveCoverage(city, base, budget, dist, [], undefined, roadCost).cov;
 const { cov, load } = effectiveCoverage(city, base, budget, dist, [{ x: at.x, y: at.y, w, d, big }], undefined, roadCost);
 const gain: number[] = [], changed: number[] = [];
 for (let i = 0; i < cov.length; i++) { const d = cov[i]-cur[i]; if (d > .08) gain.push(i); if (Math.abs(d) > 1e-4) changed.push(i); }
 return { kind: base, cov, gain, changed, load } as const;
}

/** HUD tooltip for 居民 / 岗位供给: keeps job supply apart from actual employment (#26). Workforce, supply and employment
 * come from one commute analysis so they always add up (employed ≤ supply, employed + jobless = workforce). */
export function jobsTip(pop: number, e: Pick<Employment, 'workers' | 'jobs' | 'employed' | 'noJob' | 'noRoute' | 'noRoad'> | null | undefined): string {
 if (!e) return zh`居民 ${pop} · 岗位供给统计中`;
 return zh`居民 ${pop} · 劳动力 ${e.workers} · 岗位供给 ${e.jobs} · 实际就业 ${e.employed} · 待业 ${e.noJob+e.noRoute+e.noRoad}`;
}

// The tool hint of a freight button (#103 step 4): what it needs, what it adds, price and upkeep.
export function freightHint(k: FreightKind): string {
 const f = FREIGHT_SITES[k];
 return [f.label, '3×3', f.need === 'avenue' ? zh`要挨着大道（出城每条车道每天：${laneCargoText()} 件）` : zh('要挨着水边，也要临街'), zh`路网货运量 +${f.cap.toLocaleString(LOCALE)} 件/天`, zh`运费 −${Math.round(f.ship*FREIGHT_SHARE*100)}%`, `¥${f.cost.toLocaleString(LOCALE)}`, zh`月维护 ¥${f.upkeep}`].join(' · ');
}
// What each map-edge lane carries a day (#103 step 4), for hints: 小路 / 街道 / 大道.
export const laneCargoText = () => ([2, 1, 3] as RoadLevel[]).map(l => `${ROAD_LEVELS[l].name} ${LANE_CARGO[l].toLocaleString(LOCALE)}`).join(' · ');
// The tool hint of a facility button (#78): what it does, its reach or supply, capacity, price and upkeep. Large ones say 3×3.
export function passengerHint(k: PassengerKind): string {
 const f = PASSENGER_SITES[k];
 if (k === 'airport') return zh`${f.label} · 6×6 · 临街 · 每城一座 · 游客上限 ${f.cap} 人/天 · 电器精选空运 ≤${AIRPORT.cargo} 台/天，每台溢价 ¥${AIRPORT.premium.toFixed(2)} · 噪音 ${AIRPORT.noiseReach} 格 · ¥${f.cost.toLocaleString(LOCALE)} · 月维护 ¥${f.upkeep}`;
 return zh`${f.label} · ${k === 'station' ? zh('3×3 · 贴地图边缘并临街') : zh('2×2 · 临水也临街')} · 游客上限 ${f.cap} 人/天 · ¥${f.cost.toLocaleString(LOCALE)} · 月维护 ¥${f.upkeep}`;
}
export function facilityHint(k: Exclude<Facility, LandmarkKind | FreightKind | PassengerKind>, budget: number, free = false): string {
 if (isWaste(k)) { const info = WASTE[k], { w, d } = specs[k]; return zh`${info.label} · ${w}×${d} · 临街 · ${free ? zh('自由建造 · 免费') : zh`${yuan(info.cost)} · 月维护 ${yuan(info.upkeep*budget)}`}`; }
 if (k === 'university') return zh`${UNIVERSITY.label} · 4×4 · 临街 · 每城一座 · 全城科技园电器产能 +${UNIVERSITY.output*100}% · 周边 ${UNIVERSITY.reach} 格商业客流营业额最高 +${UNIVERSITY.custom*100}% · ${free ? zh('自由建造 · 免费') : zh`${yuan(UNIVERSITY.cost)} · 月维护 ${yuan(UNIVERSITY.upkeep*budget)}`}`;
 if (k === 'library') return zh`${LIBRARY.label} · 2×2 · 临街 · 周边 ${(LIBRARY.reach*Math.sqrt(budget)).toFixed(1)} 格 · 教育增长最高 2× · 满意度最高 +2 个百分点 · ${free ? zh('自由建造 · 免费') : zh`${yuan(LIBRARY.cost)} · 月维护 ${yuan(LIBRARY.upkeep*budget)}`}`;
 if (k === 'nursery') return zh`${NURSERY.label} · 2×2 · 临街 · 周边 ${NURSERY.reach} 格 · 成人劳动参与率最高 99% · ${free ? zh('自由建造 · 免费') : zh`${yuan(NURSERY.cost)} · 月维护 ${yuan(NURSERY.upkeep*budget)}`}`;
 if (isCulture(k) || isClean(k)) {
  const info = facilityInfo(k), { w, d } = specs[k];
  const effect = isCulture(k) ? zh`临街 · 周边 ${CULTURE[k].reach} 格 · 公园预算`
   : zh`供给 ${Math.round(CLEAN[k].capacity*budget)}${k === 'windmill' ? zh`（迎风 ${Math.round(CLEAN[k].capacity*WIND_EXPOSED*budget)}）` : ''} · 水电预算`;
  return [info.label, `${w}×${d}`, effect, free ? zh('自由建造 · 免费') : zh`${yuan(info.cost)} · 月维护 ${yuan(info.upkeep*budget)}`].join(' · ');
 }
 const big = isLarge(k) ? LARGE[k] : null, base = serviceOf(k)!, info = facilityInfo(k), cap = big ? big.capacity : SERVICE_LOAD[base] ?? 0;
 const reach = isIncidentKind(base) ? RESPONSE_LABEL[base] : base==='utility' ? zh`供给 ${Math.round((big ? cap : UTILITY_CAPACITY)*budget)} · 沿道路送到所有临街建筑`
  : zh`覆盖沿道路 ${big ? big.radius : SERVICES[base].radius} 格${cap ? zh` · 容量 ${cap} 人` : ''}`;
 return [info.label, big ? '3×3' : '', reach, `¥${info.cost.toLocaleString(LOCALE)}`, zh`月维护 ¥${info.upkeep}`].filter(Boolean).join(' · ');
}
