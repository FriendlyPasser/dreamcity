// Pure helpers for M6 batch-2 UI: cost tags, building cards, erase/zone plans. No DOM.
import { wasteRows } from './garbageview';
import { DECORS, decorOf } from './decor';
import { GARBAGE, WASTE, isWaste, trashSource } from './garbage';
import { City, ZONE_OF, ZONE_NAME, housesPeople, offersJobs, isIndustry, specs, yuan, type AgeShare, type Building, type Point, type Zone, type ServiceKind } from './core';
import { ROAD_LEVELS, type RoadLevel } from './roads';
import { ROAD_COST, TREE_COST, SERVICES, SERVICE_LOAD, UTILITY_CAPACITY, BASE_TAX, DEMAND, demandWorkers, uses, effectiveCoverage, loadAt, buildingEntry, serviceBudget, type DemandCensus, type SimState, type Analysis } from './sim';
import { dateLabel } from './seasons';
import { canUse, MILESTONES, unlockLevel } from './progress';
import { roadPlanRule } from './challenges';
import { clampCell, rect, roadPlan, serviceSpot, landReason, facilityInfo, freightReason, passengerReason, type Facility } from './edits';
import { isFreight, FREIGHT_SITES, LANE_CARGO, type FreightKind } from './freight';
import { isLandmark, LANDMARKS, type LandmarkKind } from './landmarks';
import { UNIVERSITY, universityCustom, workingUniversity } from './university';
import { isLarge, LARGE, largeOf, serviceOf } from './large';
import { attendanceOf, healthOf, healthTarget } from './health';
import { CLEAN, CULTURE, NURSERY, LIBRARY, libraryCoverage, libraryGrowthMultiplier, libraryLayer, nurseryCoverage, cleanCapacity, cultureOpen, isClean, isCulture, SHRINE_ATTRACTION, WIND_EXPOSED } from './neighborhood';
import { EDUCATION, educationOf, techWorkers } from './education';
import { festivalOn } from './festivals';
import type { JobGap, Employment } from './traffic';
import { FOOD_CHAIN } from './food';
import { supplyShort, importShare, FREIGHT_SHARE, type ChainBalance, type Commodity } from './goods';
import { DAILY_CHAIN, APPL_CHAIN, CHAINS } from './chains';
import { WAGE, type HomeBook } from './wages';
import { stopRoad, stopSpot, tramStopSpot, TRANSIT, MODES } from './transit';
import { isPassenger, PASSENGER_SITES, TOURIST, touristCap, type PassengerKind } from './tourism';
import { AIRPORT, airportAir } from './airport';
import { buildingAccess, roadAccess } from './traffic';
import { voiceLine, touristVoice } from './voice';
import { NEED_KINDS, NEED_LABEL, WHY_NEED, needsAt, worstNeed, type NeedKind } from './people';
import { participationOf, readAge, workersOf } from './age';
import { explainWealth, wealthTierOf, type WealthCardInfo } from './wealth';
import { IND_TAX, IND_TAX_KEYS, RES_TAX, RES_TAX_KEYS, bizRate, indTaxKeyOf, resRate, type Taxes } from './taxes';
import { shopOf } from './shops';
import { cityNames, type Address, type CityNames } from './names';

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
  if (city.terrain[i]) { water++; continue; } if (!city.isOpen(x, y)) { closed++; continue; }
  if (city.roads[i] || (o && o.kind!=='tree' && ZONE_OF[o.kind]!==z)) continue;
  if (city.zones[i]!==z) cells++;
 }
 return { cells, label: ZONE_NAME[z], water, closed };
}

// `rules`: the city's challenge, so a drag that breaks a map rule says so before it is let go (#84).
export function roadCostTag(city: City, money: number, a: Point, b: Point, level: RoadLevel = 1, austerity = false, rules?: Pick<SimState, 'challenge'>): CostTag {
 const name = ROAD_LEVELS[level].name;
 if (austerity) return { text: `${name} · 紧缩中暂停新建`, bad: true };
 const plan = roadPlan(city, money, a, b, level);
 if (plan.closed) return { text: '未开放的地块：先在「扩张」里买下', bad: true };
 const rule = rules ? roadPlanRule(city, rules, plan, level) : ''; if (rule) return { text: rule, bad: true };
 if (plan.blocked) return { text: '被建筑挡住', bad: true };
 if (!plan.fresh.length && !plan.changed.length) return { text: `已是${name}`, bad: true };
 const what = [plan.fresh.length ? `${plan.fresh.length} 格${name}` : '', plan.bridges ? `含 ${plan.bridges} 格桥` : '', plan.changed.length ? `改建 ${plan.changed.length} 格` : ''].filter(Boolean).join(' · ');
 if (plan.cost > money) return { text: `${what} · 资金不够（需 ${yuan(plan.cost)}）`, bad: true };
 return { text: `${what} · ${yuan(plan.cost)}`, bad: false };
}

export function zoneCostTag(city: City, a: Point, b: Point, z: Zone, austerity = false): CostTag {
 const p = zonePlan(city, a, b, z);
 if (austerity) return { text: `${p.label} · 紧缩中暂停新建`, bad: true };
 const skip = [p.water ? `${p.water} 格水面不能划区` : '', p.closed ? `${p.closed} 格未开放` : ''].filter(Boolean).join(' · ');
 if (!p.cells) return { text: skip || '没有可划空地', bad: true };
 return { text: `${p.cells} 格${p.label}${skip ? ` · ${skip}` : ''}`, bad: false };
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

export function serviceCostTag(city: City, sim: SimState, kind: Facility, p: Point): CostTag {
 const s = serviceSpot(city, sim, kind, p), info = facilityInfo(kind);
 if (!canUse(sim, kind)) return { text: `${info.label} · 居民 ${MILESTONES[unlockLevel(kind)].pop} 人解锁`, bad: true };
 if (!sim.free && sim.austerity?.active) return { text: `${info.label} · 紧缩中暂停新建`, bad: true };
 if (s.taken) return { text: `${info.label} · 每城一座，已建成`, bad: true };
 const land = landReason(city, p, s.w, s.d); if (land) return { text: `${info.label} · ${land.split('：')[0].replace(/。$/, '')}`, bad: true };
 if (isFreight(kind) && !s.wet) return { text: `${info.label} · ${freightReason(s, kind, true)}`, bad: true };
 if (!s.free) return { text: `${info.label} · 需要 ${s.w}×${s.d} 空地`, bad: true };
 if (isFreight(kind)) { const why = freightReason(s, kind, true); if (why) return { text: `${info.label} · ${why}`, bad: true }; }
 if (isPassenger(kind)) { const why = passengerReason(s, kind); if (why) return { text: `${info.label} · ${why}`, bad: true }; }
 if (!s.road) return { text: `${info.label} · 需要临街`, bad: true };
 const supply = isClean(kind) ? ` · 供给 ${Math.round(cleanCapacity(city, kind, p)*serviceBudget(sim, 'utility'))}` : '';
 if (sim.free && (kind === 'university' || kind === 'library' || kind === 'nursery' || isPassenger(kind) || isWaste(kind) || isClean(kind) || isCulture(kind))) return { text: `${info.label}${supply} · 自由建造 · 免费`, bad: false };
 if (info.cost > sim.money) return { text: `${info.label} · 资金不够（需 ${yuan(info.cost)}）`, bad: true };
 return { text: info.upkeep ? `${info.label}${supply} · ${yuan(info.cost)} · 月 ${yuan(info.upkeep)}` : `${info.label} · ${yuan(info.cost)}`, bad: false };
}

export function treeCostTag(city: City, money: number, p: Point, decor?: number, austerity = false): CostTag {
 const d = decor === undefined ? null : DECORS[decor];
 if (austerity) return { text: `${d ? d.label : '种树'} · 紧缩中暂停新建`, bad: true };
 if (d) {
  if (money < d.cost) return { text: `${d.label} · 资金不够（需 ${yuan(d.cost)}）`, bad: true };
  const land = landReason(city, p); if (land) return { text: `${d.label} · ${land.split('：')[0].replace(/。$/, '')}`, bad: true };
  if (!city.canPlace(p.x, p.y, 1, 1)) return { text: `这里放不下${d.label}`, bad: true };
  return { text: `${d.label} · ${yuan(d.cost)}`, bad: false };
 }
 if (money < TREE_COST) return { text: `种树 · 资金不够（需 ${yuan(TREE_COST)}）`, bad: true };
 const land = landReason(city, p); if (land) return { text: `种树 · ${land.split('：')[0].replace(/。$/, '')}`, bad: true };
 if (!city.canPlace(p.x, p.y, 1, 1)) return { text: '这里放不下一棵树', bad: true };
 return { text: `种树 · ${yuan(TREE_COST)}`, bad: false };
}

export function stopCostTag(city: City, sim: SimState, p: Point): CostTag {
 if (!canUse(sim, 'bus')) return { text: `公交站 · 居民 ${MILESTONES[unlockLevel('bus')].pop} 人解锁`, bad: true };
 if (!sim.free && sim.austerity?.active) return { text: '公交站 · 紧缩中暂停新建', bad: true };
 const s = stopSpot(city, p), land = landReason(city, p);
 if (land) return { text: `公交站 · ${land.split('：')[0].replace(/。$/, '')}`, bad: true };
 if (!s.free) return { text: '公交站 · 需要一格空地', bad: true };
 if (!s.road) return { text: '公交站 · 要紧挨道路', bad: true };
 if (sim.money < TRANSIT.stopCost) return { text: `公交站 · 资金不够（需 ${yuan(TRANSIT.stopCost)}）`, bad: true };
 return { text: `公交站 · ${yuan(TRANSIT.stopCost)} · 月维护 ${yuan(TRANSIT.stopUpkeep)}`, bad: false };
}
// Tram stop (#108 step 2): beside a road that already has track.
export function tramStopCostTag(city: City, sim: SimState, p: Point): CostTag {
 const tram = MODES.tram;
 if (!canUse(sim, 'tram')) return { text: `电车站 · 居民 ${MILESTONES[unlockLevel('tram')].pop} 人解锁`, bad: true };
 if (!sim.free && sim.austerity?.active) return { text: '电车站 · 紧缩中暂停新建', bad: true };
 const s = tramStopSpot(city, sim.tracks, p), land = landReason(city, p);
 if (land) return { text: `电车站 · ${land.split('：')[0].replace(/。$/, '')}`, bad: true };
 if (!s.free) return { text: '电车站 · 需要一格空地', bad: true };
 if (!s.track) return { text: '电车站 · 要挨着铺了轨道的路', bad: true };
 if (sim.money < tram.stopCost) return { text: `电车站 · 资金不够（需 ${yuan(tram.stopCost)}）`, bad: true };
 return { text: `电车站 · ${yuan(tram.stopCost)} · 月维护 ${yuan(tram.stopUpkeep)}`, bad: false };
}
// Bus card rows (#57): for a stop, each line serving it; for a home, how many of its workers ride.
export function transitRows(city: City, analysis: Analysis | null, b: Building, reasons: string[]): [string, string][] {
 if (!analysis) return [];
 if (b.kind === 'stop' || b.kind === 'tramstop' || b.kind === 'metrostation') {
  const t = analysis.transit, rows: [string, string][] = [], tram = b.kind === 'tramstop', metro = b.kind === 'metrostation';
  if (stopRoad(city, b.id, new Set(t.plan.tracks)) < 0) reasons.push(metro ? '旁边没有道路了：邻居走不到地铁入口' : tram ? '门前的路上没有轨道了：电车停不了这个站' : '旁边没有道路了：公交车停不了这个站');
  t.plan.lines.forEach((l, k) => { if (!l.stops.includes(b.id)) return;
   rows.push([l.name, l.ok ? `今日 ${t.riders[k] ?? 0} / ${l.capacity} 人 · ${l.buses} 辆车 · 约 ${Math.max(1, Math.round(l.headway))} 分钟一班 · 月票附加 ¥${l.mode.fare}/段（基础票只收一次）` : `停运：${l.why}`]); });
  if (!rows.length) reasons.push(metro ? '还没有地铁线路经过这里：用「线路」把两个以上的地铁站连起来' : tram ? '还没有电车线路经过这里：用「公交」工具的「线路」把两个以上的电车站连起来' : '还没有线路经过这里：用「公交」工具的「线路」把两个以上的站连起来');
  return rows;
 }
 const h = analysis.traffic.employment.homes.get(b.id);
 return h?.bus ? [['公交通勤', `${h.bus} 人`]] : [];
}

// What each card reason is about, so the card can open with a sentence about the first one (#81). Parallel to reasons.
export type Why = 'noFood' | 'noStock' | 'noCrops' | 'surplus' | 'noDaily' | 'noWood' | 'noAppl' | 'noParts' | 'noPower' | 'lowPower' | 'cutoff' | 'noMigrants'
 | 'safety' | 'police' | 'fire' | 'care' | 'school' | 'clinic' | 'overload' | 'park' | 'smog' | 'noise'
 | 'stranded' | 'noJob' | 'commute' | 'tax' | 'gloomy' | 'quiet' | 'smogShop' | 'taxShop' | 'movingIn' | 'vacant' | 'poor' | 'loss';
export type BuildingReport = {
 id: number; label: string; kind: Building['kind'];
 // The kind of shop (#81) of a shop or of a mixed-use building's ground floor; null for other buildings.
 shop: string | null;
 // #81: generated shop name and house address; not saved.
 shopName: string | null; address: Address | null;
 // #78: a street decoration's or a landmark's one-line description; null for other buildings.
 decor: string | null; floors: number; occ: number; zone: number; residents: number; jobs: number;
 coverage: Record<ServiceKind, number>;
 landValue: number; pollution: number; noise: number; happiness: number;
 // The tax rate on this building's own trade (commercial for shops and mixed-use, industrial for workshops); null for homes.
 tax: { label: string; rate: number } | null;
 commute: number | null; reasons: string[]; why: Why[];
 // Homes: how many of its workers have a job (internal = in their own building's shops) and why the rest do not.
 employment: { workers: number; employed: number; internal: number; jobless: number; gap: JobGap | null } | null;
 // Workplaces: jobs actually taken by commuting or in-house workers.
 filled: number | null;
 // Its place in the food chain (#53): label and value of one card row, and how well it is supplied (0..1).
 food: { label: string; value: string; share: number; purchase?: { good: string; demand: string; bought: number; short: number; poor: number } } | null;
 // Its rows in the newer chains (#103): daily goods, then appliances; empty when it takes part in neither.
 goods: NonNullable<BuildingReport['food']>[];
 homeMoney?: { income: number; wages: number; tax: number };
 library?: number;
 // Money (#103 step 3): a home's income and tax; a business's turnover and profit today. Empty without an analysis.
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

export function inspectBuilding(city: City, sim: SimState, analysis: Analysis | null, b: Building, names?: CityNames): BuildingReport {
 const n = city.size, idx = b.y*n+b.x, z = ZONE_OF[b.kind], occ = b.occ ?? 1;
 const zero = { garbage: 0, utility: 0, police: 0, fire: 0, school: 0, clinic: 0, park: 0 };
 const age = housesPeople(z) ? readAge(b) : undefined;
 const hasChildren = age ? age[0] >= 0.02 : true;
 const coverage = analysis ? {
  garbage: analysis.coverage.garbage[idx], utility: analysis.coverage.utility[idx], police: analysis.coverage.police[idx], fire: analysis.coverage.fire[idx],
  school: analysis.coverage.school[idx], clinic: analysis.coverage.clinic[idx], park: analysis.coverage.park[idx],
 } : zero;
 const landValue = analysis?.landValue[idx] ?? 0, pollution = analysis?.pollution[idx] ?? 0, noise = analysis?.noise[idx] ?? 0;
 const happiness = analysis?.happiness[idx] ?? 0;
 const commute = analysis && housesPeople(z) ? (analysis.traffic.commute.get(b.id) ?? null) : null;
 const job = analysis && housesPeople(z) ? analysis.traffic.employment.homes.get(b.id) : undefined;
 const named = names ?? cityNames(city, sim.streets);
 const reasons: string[] = [], why: Why[] = [], say = (w: Why, s: string) => { why.push(w); reasons.push(s); };
 // Bus stops are not zoned and get no sentence, so their untagged reasons never reach the voice line.
 const hb = analysis?.econ?.homes.get(b.id), fb = analysis?.econ?.firms.get(b.id);
 const food = chainLine(FOOD_CHAIN, 0, analysis?.food, sim, b, say, hb);
 const goods = [chainLine(DAILY_CHAIN, 1, analysis?.daily, sim, b, say, hb), chainLine(APPL_CHAIN, 2, analysis?.appl, sim, b, say, hb)].filter(l => l !== null), transit = transitRows(city, analysis, b, reasons);
 const books: [string, string][] = [];
 if (hb && hb.income > 0) books.push(['收入', `每天 ${money(hb.income)}（工资 ${money(hb.wages)}）· 交税 ${money(hb.tax)}`]);
 if (housesPeople(z)) {
  const edu = educationOf(b), nursery = nurseryCoverage(city).get(idx) ?? 0, workforce = workersOf(b, nursery);
  const library = analysis?.library.get(idx) ?? libraryCoverage(city, serviceBudget(sim, 'school')).get(idx) ?? 0;
  books.push(['图书馆助学', `覆盖 ${pct(library)} · 教育增长 ${(100*EDUCATION.rise*libraryGrowthMultiplier(library)).toFixed(1)}% 差距 / 天（${libraryGrowthMultiplier(library).toFixed(2)}×）；只加快上升，不改变学校目标或回落速度 · 满意度 +${(100*LIBRARY.bonus*library).toFixed(1)} 个百分点`]);
  books.push(['受教育程度', `${edu < .3 ? '低' : edu < .7 ? '中等' : '高'} · ${pct(edu)}`]);
  books.push(['健康度', `${pct(healthOf(b))} · 出勤系数 ${pct(attendanceOf(b))}（工资最多减少 15%，基本收入不变）`]);
  if (analysis) {
   const factors = [coverage.clinic < .2 ? '缺少诊所 / 医院覆盖' : `医疗覆盖 ${pct(coverage.clinic)}`, coverage.park < .15 ? '缺少公园' : `公园覆盖 ${pct(coverage.park)}`, `污染 ${pct(pollution)}`, `噪音 ${pct(noise)}`];
   books.push(['健康因素', `${factors.join(' · ')}；当前环境目标 ${pct(healthTarget(coverage.clinic, coverage.park, pollution, noise))}，每天向目标恢复 / 调整 2.5% 差距`]);
   if (hb) books.push(['健康与收入', `今日工资系数 ${pct(hb.attendance ?? attendanceOf(b))} · 工资减少 ${money(hb.wages/(hb.attendance ?? attendanceOf(b))-hb.wages)} / 天（在购买和积蓄结算前计入）`]);
  }
  books.push(['教育与收入', `科技园在岗 ${job?.by[7] ?? 0} 人 · 最多 ${techWorkers(workforce, edu)} / ${workforce} 劳动力（未受教育 ${techWorkers(workforce, 0)} 人）；科技园日薪 ¥${WAGE[7].toFixed(2)}，工坊 ¥${WAGE[3].toFixed(2)}（通勤前）`]);
  if (nursery > 0) books.push(['保育园托育', `覆盖 ${pct(nursery)} · 成人出勤意愿 ${pct(participationOf(0))} → ${pct(participationOf(nursery))} · 劳动力 +${workforce-workersOf(b)} 人`]);
 }
 if (fb && offersJobs(z)) {
  books.push(['今天营业额', money(fb.turnover)], ['今天利润', `${fb.profit < 0 ? '−' : '+'}${money(Math.abs(fb.profit))}`]);
  const campus = workingUniversity(city);
  if (campus && (z === 2 || z === 6)) books.push(['大学客流', `营业额 +${(universityCustom(campus, b)*100).toFixed(1)}% · 周边 ${UNIVERSITY.reach} 格内距离衰减`]);
  if (campus && z === 7) books.push(['大学研究', `电器产能 +${UNIVERSITY.output*100}% · 仍需零件与货运容量`]);
  if (analysis) books.push(...sourceRows(analysis, b.id));
  if (fb.profit < 0 && z !== 6) say('loss', '最近在亏本：进货、工资和税比卖出去的多，入住率会慢慢降下来；生意好转就会回升');
 }
 if(trashSource(b))books.push(['楼前垃圾',`${(b.trash??0).toFixed(1)} / ${GARBAGE.trashCap} · 等待沿街收运`]);
 if (z > 0) {
  if (coverage.utility <= 0) say('noPower', '没有水电：需要临街并建好水电站，否则入住率上不去，附近同区空地也不会生长');
  else if (coverage.utility < 1) say('lowPower', `水电供给不足（只够 ${pct(coverage.utility)}）：再建一座水电站`);
  if (housesPeople(z)) {
   // #53: residents only arrive from outside, over a road that reaches the map edge.
   const cut = analysis ? buildingEntry(analysis.entry, n, b) < 0 : false;
   if (cut) say('cutoff', '不通城外：这片路网没有通往地图边缘的道路，没人能搬进来');
   else if (analysis && occ < .9 && sim.migrants <= 0) say('noMigrants', '暂无新居民迁入：住宅需求不足（缺岗位、税率或满意度），城外的人不来');
   if (coverage.police < .2 && coverage.fire < .2) say('safety', '治安与消防覆盖不足');
   else { if (coverage.police < .2) say('police', '缺少派出所覆盖'); if (coverage.fire < .2) say('fire', '缺少消防站覆盖'); }
   if (hasChildren) {
    if (coverage.school < .2 && coverage.clinic < .2) say('care', '教育与医疗覆盖不足');
    else { if (coverage.school < .2) say('school', '缺少小学覆盖'); if (coverage.clinic < .2) say('clinic', '缺少诊所覆盖'); }
   } else if (coverage.clinic < .2) {
    say('clinic', '缺少诊所覆盖');
   }
   // Over-capacity facilities (#27): name the overloaded service and the fix, for homes inside its catchment.
   if (analysis) for (const k of ['school', 'clinic', 'police', 'fire'] as const) {
    if (k === 'school' && !hasChildren) continue;
    // Only the catchment this home lies in (PR #38 review): an overload across town is not this home's problem.
    const l = analysis.serviceLoad[k], g = l && l.share < 1 ? loadAt(l, analysis.coverage[k], n, idx) : undefined;
    // Once the large kind is unlocked, the fix may also be one big facility instead of more small ones (#78).
    const big = k !== 'school' && canUse(sim, largeOf(k)) ? `，或换成一座${LARGE[largeOf(k)].label}` : '';
    if (g && g.share < 1) say('overload', `${SERVICES[k].label}超负荷：覆盖约 ${g.residents} 人，容量 ${g.capacity} 人，服务被摊薄，再建一座${SERVICES[k].label}${big}`);
   }
   if (coverage.park < .15) say('park', '附近缺少公园');
   if (pollution > .35) say('smog', '污染偏高，居民不愿久留');
   if (noise > .4) say('noise', '噪音偏高');
   if (job?.gap === 'noRoad') say('stranded', `不临路：${job.jobless} 名劳动力无法通勤上班`);
   else if (job?.gap === 'noRoute') say('stranded', `道路不连通：${job.jobless} 名劳动力到不了任何岗位，把道路接到商业 / 工业区`);
   else if (job?.gap === 'noJob') say('noJob', `岗位不足：${job.jobless} 名劳动力待业，可达岗位已满，可增建商业 / 工业区`);
   else if (commute !== null && !isFinite(commute)) say('stranded', '通勤不到岗位');
   if (commute !== null && isFinite(commute) && commute > 25) say('commute', `通勤偏长（约 ${Math.round(commute)} 分钟）`);
   { const t = wealthTierOf(b), r = resRate(sim.taxes, t); if (r > BASE_TAX+3) say('tax', sim.taxes.res ? `住宅税率偏高（${RES_TAX[t]}档 ${r}%）` : `住宅税率偏高（${r}%）`); }
   if (occ < .45 && happiness < .45) say('gloomy', '满意度偏低，入住率难以上升');
  }
  if (z===2 || z===6) {
   if (landValue < .35) say('quiet', z===6 ? '地价偏低，底层商铺难开张' : '地价偏低，店铺难开张');
   if (pollution > .4) say('smogShop', '污染影响客流');
   if (sim.taxes.c > BASE_TAX+3) say('taxShop', `商业税率偏高（${sim.taxes.c}%）`);
  } else if (isIndustry(z)) {
   if (landValue < .3) say('quiet', '周边吸引力不足');
   if (z!==3 && pollution > .4) say('smog', z===8 ? '污染影响收成' : '污染偏高，科技企业不愿入驻');
   { const k = indTaxKeyOf(z), r = bizRate(sim.taxes, z); if (r > BASE_TAX+3) say('tax', sim.taxes.ind && k ? `${IND_TAX[k]}税率偏高（${r}%）` : `工业税率偏高（${r}%）`); }
  }
  if (occ < .35 && !reasons.length) say(housesPeople(z) ? 'movingIn' : 'vacant', housesPeople(z) ? '正在入住：新居民从城外陆续搬来' : '暂时空置：再等等，或提高周边地价');
 }
 const u = uses(b);
 const needs = analysis && housesPeople(z) ? needsAt(analysis.needs, idx) : undefined;
 const worst = analysis && housesPeople(z) ? worstNeed(analysis.needs, idx, age) : undefined;
 if (worst && why.length > 1) {
  const paired = why.map((w, k) => ({ w, r: reasons[k] }));
  paired.sort((p, q) => (WHY_NEED[p.w] === worst ? 0 : 1) - (WHY_NEED[q.w] === worst ? 0 : 1));
  why.splice(0, why.length, ...paired.map(p => p.w));
  reasons.splice(0, reasons.length, ...paired.map(p => p.r));
 }
 return {
  id: b.id, label: decorOf(b)?.label ?? specs[b.kind].label, decor: decorOf(b)?.line ?? (b.kind === 'university' ? UNIVERSITY.line : isLandmark(b.kind) ? LANDMARKS[b.kind].line : isLarge(b.kind) ? LARGE[b.kind].line : isFreight(b.kind) ? FREIGHT_SITES[b.kind].line : isPassenger(b.kind) ? touristVoice(analysis?.tourists ?? sim.tourists) : null), shop: shopOf(b)?.name ?? null, shopName: named.shops.get(b.id) ?? null,
  address: named.addr.get(b.id) ?? null, kind: b.kind, floors: b.floors, occ, zone: z, residents: Math.round(u.r*occ), jobs: Math.round((u.c+u.i)*occ),
  coverage, landValue, pollution, noise, happiness, age,
  recentMoveIn: !!(age && age[1] >= .7 && analysis?.moves.length && (() => {
   const access = buildingAccess(city, b, roadAccess(city, 3));
   return analysis.moves.some(t => t.n > 0 && t.to === access);
  })()),
  tax: z===2 || z===6 ? { label: '商业税', rate: sim.taxes.c } : isIndustry(z) ? { label: sim.taxes.ind && indTaxKeyOf(z) ? `${IND_TAX[indTaxKeyOf(z)!]}税` : '工业税', rate: bizRate(sim.taxes, z) } : null,
  commute: commute !== null && isFinite(commute) ? commute : (commute === null ? null : Infinity),
  reasons, why, tourists: analysis?.tourists ?? sim.tourists,
  employment: job ? { workers: job.workers, employed: job.workers-job.jobless, internal: job.internal, jobless: job.jobless, gap: job.gap } : null,
  filled: analysis && offersJobs(z) ? analysis.traffic.employment.filled.get(b.id) ?? 0 : null,
  food, goods, books, transit, facility: facilityRows(city, sim, analysis, b),
  homeMoney: hb ? { income: hb.income, wages: hb.wages, tax: hb.tax } : undefined,
  library: housesPeople(z) ? analysis?.library.get(idx) ?? libraryCoverage(city, serviceBudget(sim, 'school')).get(idx) ?? 0 : undefined,
  needs, worstNeed: worst,
  wealth: housesPeople(z) ? explainWealth(b, city, analysis, sim) : undefined,
 };
}
// Where a business's goods come from and go to (#103 step 5), per chain it takes part in, from its network's balance: a shop's
// stock (made in town or brought from outside), a processor's raw material, and where a processor's goods and a raw site's
// harvest are sold. 本地 / 城外 alone when it is all one or the other.
const split = (outside: number) => outside < .01 ? '本地' : outside > .99 ? '城外' : `本地 ${pct(1-outside)} · 城外 ${pct(outside)}`;
export function sourceRows(a: Pick<Analysis, 'food' | 'daily' | 'appl'>, id: number): [string, string][] {
 const stock: string[] = [], raw: string[] = [], sold: string[] = [];
 for (const k of CHAINS) {
  const bal = a[k.id], gi = bal.group.get(id), r = bal.role.get(id); if (gi === undefined || !r) continue;
  const g = bal.groups[gi], w = k.words;
  if (r.retail && g.sold > 0) stock.push(`${w.goods} ${split(importShare(g))}`);
  if (r.proc && g.local > 0) {
   const bought = g.local-Math.min(g.raw, g.local);
   raw.push(`${w.raw} ${k.raw ? split(bought/g.local) : '城外'}`);
   const out = g.exported/(Math.min(g.sold, g.local)+g.exported || 1);
   if (Math.min(g.sold, g.local)+g.exported > 0) sold.push(`${w.goods} ${out < .01 ? '本城商店' : out > .99 ? '运到城外' : `本城商店 ${pct(1-out)} · 运到城外 ${pct(out)}`}`);
  }
  if (r.raw && g.raw > 0) {
   const used = Math.min(g.raw, g.proc), out = g.rawOut/g.raw;
   sold.push(`${w.raw} ${out < .01 ? `本城${w.procSite}` : used < 1e-6 && out > .99 ? '运到城外' : `本城${w.procSite} ${pct(1-out)} · 运到城外 ${pct(out)}`}`);
  }
 }
 const rows: [string, string][] = [];
 if (stock.length) rows.push(['货从哪里来', stock.join('；')]);
 if (raw.length) rows.push(['原料从哪里来', raw.join('；')]);
 if (sold.length) rows.push(['货卖到哪里', sold.join('；')]);
 return rows;
}
// Card rows of a facility (#78): coverage reach at today's budget, its own capacity, and its catchment's residents against the
// capacity of every facility sharing it (the same numbers the overload reason uses); for a plant, its supply and the city's.
function facilityRows(city: City, sim: SimState, a: Analysis | null, b: Building): [string, string][] | null {
 if(isWaste(b.kind))return wasteRows(b,sim,a);
 if (b.kind === 'university') {
  const open = !!workingUniversity(city);
  return [
   ['校园', open ? '临街开放 · 每城一座 · 4×4' : '没有临街 · 研究与客流暂停'],
   ['科技研究', `全城科技园电器产能 +${open ? UNIVERSITY.output*100 : 0}%（需原料与货运容量）`],
   ['商店街客流', `周边 ${UNIVERSITY.reach} 格商业客流营业额最高 +${open ? UNIVERSITY.custom*100 : 0}% · 随距离线性递减`],
   ['月维护', sim.free ? '自由建造 · 免费' : `${yuan(UNIVERSITY.upkeep*serviceBudget(sim, 'school'))} · 教育预算`],
   ['教学', '不代替小学和中学，不直接提高住宅教育程度'],
  ];
 }
 if (b.kind === 'library') return [
  ['覆盖', cultureOpen(city, b) ? `周边 ${(LIBRARY.reach*Math.sqrt(serviceBudget(sim, 'school'))).toFixed(1)} 格 · 距离衰减 · 按教育经费调整` : '没有临街，暂未开放'],
  ['助学', '教育增长速度最高 2×（3.5% → 7% 差距 / 天）；不改变教育目标或回落速度，没有学校不会提高教育程度'],
  ['街坊心情', '满意度最高 +2 个百分点 · 重叠不叠加'],
  ['月维护', sim.free ? '自由建造 · 免费' : yuan(LIBRARY.upkeep*serviceBudget(sim, 'school'))],
 ];
 if (b.kind === 'nursery') return [
  ['覆盖', cultureOpen(city, b) ? `周边 ${NURSERY.reach} 格 · 越近托育越足` : '没有临街，暂未开放'],
  ['托育', '成人劳动参与率从 91.7% 逐渐提高，最多 99% · 不代替小学'],
  ['月维护', sim.free ? '自由建造 · 免费' : yuan(NURSERY.upkeep*serviceBudget(sim, 'school'))],
 ];
 if (isCulture(b.kind)) {
  const f = CULTURE[b.kind], open = cultureOpen(city, b), rows: [string, string][] = [
   ['覆盖', open ? `周边 ${f.reach} 格` : '没有临街，暂未开放'],
   ['月维护', sim.free ? '自由建造 · 免费' : yuan(f.upkeep*serviceBudget(sim, 'park'))],
  ];
  if (b.kind === 'shrine') {
   rows.push(['节日会场', !open ? '等门前接上路再开张' : festivalOn(sim.day)?.fest.name ?? '等下一场节日，鸟居前再挂灯笼']);
   rows.push(['游客吸引力', open ? `+${SHRINE_ATTRACTION}` : '0']);
  } else if (open) rows.push(['街坊心情', '离得越近，满意度加成越高']);
  return rows;
 }
 if (isClean(b.kind)) {
  const cap = cleanCapacity(city, b.kind, b), budget = serviceBudget(sim, 'utility'), rows: [string, string][] = [
   ['水电供给', String(Math.round(cap*budget))],
   ['月维护', sim.free ? '自由建造 · 免费' : yuan(CLEAN[b.kind].upkeep*budget)],
   ['环境', '无污染 · 无噪音'],
  ];
  if (b.kind === 'windmill') rows.push(['风况', cap > CLEAN.windmill.capacity ? '水边或地图边缘 · 迎风' : '内陆 · 普通']);
  if (a) rows.push(['全城用量 / 供给', `${a.utility.demand} / ${a.utility.capacity}`]);
  return rows;
 }
 if (isFreight(b.kind)) return freightRows(a, b.id, b.kind);
 if (isPassenger(b.kind)) {
  const access = roadAccess(city, 3), road = b.kind === 'airport' && !cultureOpen(city, b) ? -1 : buildingAccess(city, b, access), cap = touristCap(city, access);
  const arrivals = road >= 0 && cap ? Math.round((a?.tourists ?? sim.tourists)*PASSENGER_SITES[b.kind].cap/cap) : 0;
  const rows: [string, string][] = [['游客 / 天', `约 ${arrivals} 人 · 上限 ${PASSENGER_SITES[b.kind].cap}`]];
  if (b.kind === 'station') rows.push(['新增迁入容量', `${road >= 0 ? TOURIST.migrants : 0} 人/天`]);
  else if (b.kind === 'airport') {
   const air = a ? airportAir(city, a.appl) : null;
   rows.push(['机场', '6×6 · 临街 · 每城一座'], ['精选空运', `从本路网已出口电器中优先空运，最多 ${AIRPORT.cargo} 台/天 · 每台额外 ¥${AIRPORT.premium.toFixed(2)}`],
    ['今天空运', `${(air?.amount ?? 0).toFixed(1)} 台 · 出口溢价 ¥${(air?.premium ?? 0).toFixed(2)}`],
    ['噪音', `周边 ${AIRPORT.noiseReach} 格 · 最高 ${Math.round(AIRPORT.noise*100)}% · 降低地价和心情`],
    ['月维护', sim.free ? '自由建造 · 免费' : yuan(AIRPORT.upkeep)]);
  } else rows.push(['渡轮线路', sim.lines.filter(l => l.mode === 'ferry' && l.stops.includes(b.id)).map(l => l.name.replace(/[<>&"]/g, '')).join('、') || '还没有线路']);
  return rows;
 }
 const base = serviceOf(b.kind); if (!base) return null;
 const big = isLarge(b.kind) ? LARGE[b.kind] : null, rows: [string, string][] = [];
 if (base==='utility') {
  rows.push(['供给', `${Math.round((big ? big.capacity : UTILITY_CAPACITY)*serviceBudget(sim, base))}`]);
  if (a) rows.push(['全城用量 / 供给', `${a.utility.demand} / ${a.utility.capacity}`]);
  return rows;
 }
 rows.push(['覆盖', `沿道路 ${Math.round((big ? big.radius : SERVICES[base].radius)*Math.sqrt(serviceBudget(sim, base)))} 格`]);
 const per = big ? big.capacity : SERVICE_LOAD[base];
 if (per) {
  rows.push(['本座容量', `${per} 人`]);
  const channel = b.kind === 'highschool' ? 'highschool' : base;
  const n = city.size, l = a?.serviceLoad[channel], g = a && l ? loadAt(l, a.coverage[channel], n, b.y*n+b.x) : undefined;
  if (g) rows.push(['片区服务 / 容量', `${g.residents} / ${g.capacity} 人`]);
 }
 return rows;
}
// Card rows of a freight depot or dock (#103 step 4): what it adds, and its road network's freight today against the cap.
function freightRows(a: Analysis | null, id: number, kind: FreightKind): [string, string][] {
 const f = FREIGHT_SITES[kind], rows: [string, string][] = [['货运量', `路网每天 +${f.cap.toLocaleString('zh-CN')} 件`], ['运费', `进口便宜 ${Math.round(f.ship*FREIGHT_SHARE*100)}%，出口多卖 ${Math.round(f.ship*FREIGHT_SHARE*100)}%`]];
 const c = a?.freight.sites.get(id), net = c === undefined ? undefined : a!.freight.nets.get(c), load = c === undefined ? undefined : a!.freight.cargo.get(c);
 if (!a) return rows;
 if (!net) { rows.push(['路网', c === undefined || c < 0 ? '还没临街：货运不进来' : '这片路网不通城外：没有货可运']); return rows; }
 const n = (v: number) => Math.round(v).toLocaleString('zh-CN');
 rows.push(['今天进城 / 上限', `${n(load?.in ?? 0)} / ${n(net.cap)} 件`], ['今天出城 / 上限', `${n(load?.out ?? 0)} / ${n(net.cap)} 件`]);
 if (load && load.heldIn+load.heldOut >= 1) rows.push(['货运满了', `${n(load.heldIn)} 件进不来，${n(load.heldOut)} 件运不出去`]);
 return rows;
}
// The card's row for one commodity chain (#53, #103) and, when its stage is short, why (said as a reason). null for buildings
// outside the chain, and for a workshop whose whole capacity went to the other chain it processes.
// Reasons per chain: [home short, processor short of raw material]; shops out of stock and raw sites with no buyer read alike.
const CHAIN_WHY: Record<string, [Why, Why]> = { food: ['noFood', 'noCrops'], daily: ['noDaily', 'noWood'], appl: ['noAppl', 'noParts'] };
// Money on a card: whole yuan from ¥10, one decimal below.
const money = (v: number) => `¥${v >= 10 ? Math.round(v).toLocaleString('zh-CN') : v.toFixed(1)}`;
// ci: the chain's index in CHAINS (its slot in a home's book). hb: the home's book (#103 step 3), to tell 买不到 from 买不起.
function chainLine(k: Commodity, ci: number, bal: ChainBalance | undefined, sim: SimState, b: Building, say: (w: Why, s: string) => void, hb?: HomeBook): BuildingReport['food'] {
 const gi = bal?.group.get(b.id), r = bal?.role.get(b.id); if (!bal || gi === undefined || !r) return null;
 const g = bal.groups[gi], share = bal.share.get(b.id) ?? 1, n = (v: number) => Math.round(v), low = share < .95, w = k.words, u = w.unit;
 const [home, raw] = CHAIN_WHY[k.id] ?? CHAIN_WHY.food, fix = !k.raw || g.raw > g.proc ? `加工跟不上，增建${w.procSite}` : `缺${w.raw}，划${w.rawZone}`;
 if (r.need) {
  // Money (#103 step 3): what the shops had but the home could not pay for is 买不起, said apart from 买不到.
  const want = hb?.want[ci] ?? 0, noFind = want > 0 ? (want-hb!.find[ci])/want : 1-share, noPay = want > 0 ? (hb!.find[ci]-hb!.bought[ci])/want : 0;
  const bought = 1-noFind-noPay;
  const parts = [`买到 ${pct(bought)}`, ...(noFind >= .01 ? [`买不到 ${pct(noFind)}`] : []), ...(noPay >= .01 ? [`买不起 ${pct(noPay)}`] : [])];
  if (noPay >= .05) say('poor', `买不起足够的${w.name}（差 ${pct(noPay)}）：收入不够。附近有岗位、通勤短一些，就买得起了`);
  // Supply first: shops can only sell what the network has. Only when they sell all they can is it a shortage of shops.
  if (noFind >= .05) say(home, !supplyShort(g) && g.retail < g.need ? `买不到足够的${w.name}（${pct(1-noFind)}）：附近商店不够，增建商业区`
   : !g.outside ? (k.raw ? `${w.out}（${pct(1-noFind)}）：这片路网不通城外，${w.name}只能靠本地${g.raw > g.proc ? `${w.procSite}加工（增建${w.procSite}）` : `${w.rawSite}（划${w.rawZone}）`}`
    : `${w.out}（${pct(1-noFind)}）：这片路网不通城外，${w.raw}运不进来`)
   : sim.money <= 0 ? `${w.out}（${pct(1-noFind)}）：城市资金为负，进口不起${w.name}` : `${w.name}不足（${pct(1-noFind)}）`);
  return { label: w.name, value: `想买 ${n(r.need)} ${u}/天 · ${parts.join(' · ')}`, share, purchase: { good: k.id, demand: `${n(r.need)}${u}/天`, bought, short: noFind, poor: noPay } };
 }
 if (r.retail) {
  // Freight (#103 step 4): imports the cap kept out are a full road out of town, said as that.
  if (low && g.heldIn >= 1) say('noStock', `${w.goods}缺货（${pct(share)}）：出入口的货运满了，进城的货排不上。把出城的路改成大道，或建一座货运站`);
  else if (low) say('noStock', `${w.goods}缺货（${pct(share)}）：这片路网的${w.goods}不够卖，${fix}${g.outside ? '' : '，或连通城外进口'}`);
  return { label: `${w.goods}零售`, value: `最多 ${n(r.retail)} ${u}/天 · 货源 ${pct(share)}`, share };
 }
 if (r.proc) {
  if (low) say(raw, k.raw ? `缺原料（${pct(share)}）：同一路网的${w.rawSite}不够${g.outside ? '' : `，连通城外可进口${w.raw}`}`
   : `缺${w.raw}（${pct(share)}）：${w.raw}只能从城外运来，这片路网不通城外`);
  return { label: `${k.raw ? '加工' : '组装'}${w.goods}`, value: `${n(r.proc)} ${u}/天 · ${w.raw} ${pct(share)}${g.heldOut >= 1 ? ' · 出城货运满了，有货运不出去' : ''}`, share };
 }
 if (!r.raw) return null;
 if (low) say('surplus', `${w.raw}用不完（${pct(share)}）：同一路网没有足够的${w.procSite}加工，也不通城外出口`);
 return { label: `${w.raw}产出`, value: `${n(r.raw)} ${u}/天${g.outside && g.raw > g.proc ? ` · 富余${w.raw}出口` : ''}`, share };
}

/** One labelled bar for the building card; low coverage turns warm so gaps stand out. */
function meterRow(label: string, v: number): string {
 const t = Math.max(0, Math.min(1, v)), tone = t < .3 ? ' low' : t < .6 ? ' mid' : '';
 return `<div class="meter-row"><span>${label}</span><span class="meter${tone}"><i style="width:${Math.round(t*100)}%"></i></span><b>${pct(v)}</b></div>`;
}

const GAP_TEXT: Record<JobGap, string> = { noRoad: '不临路', noRoute: '无路可达', noJob: '无空缺岗位' };

function cardTitle(r: BuildingReport) {
 if (r.shopName) return r.shopName;
 if (r.address && (r.residents || r.zone===1 || r.zone===4 || r.zone===5)) return r.address.text;
 return r.label;
}
function cardSub(r: BuildingReport) {
 if (r.kind==='university') return '大型公共设施 · 4×4 · 每城一座';
 if (r.kind==='stop') return '公共交通';
 if (r.kind==='tramstop') return '公共交通 · 路面电车';
 if (r.kind==='metrostation') return '公共交通 · 地铁 · 2×2';
 if (isLandmark(r.kind)) return '地标';
 if (isFreight(r.kind)) return '货运 · 3×3';
 if (r.facility) return isLarge(r.kind) ? '大型公共设施 · 3×3' : '公共设施';
 if (!r.floors) return '地景';
 const bits: string[] = [];
 if (!r.shopName && r.address && r.label!==cardTitle(r)) bits.push(r.label);
 bits.push(`${r.floors} 层`);
 if (r.shop) bits.push(r.zone===6 ? `底层${r.shop}` : r.shop);
 return bits.join(' · ');
}
export function formatBuildingCard(r: BuildingReport): string {
 const lines: string[] = [], work = r.zone===2 || isIndustry(r.zone as Zone);
 lines.push(`<div class="panel-title">${cardTitle(r)}<small>${cardSub(r)}</small></div>`);
 if (r.needs) {
  const cells = NEED_KINDS.map(k => {
   const v = r.needs![k], cls = v < .55 ? (k === r.worstNeed ? 'need-cell low worst' : 'need-cell low') : 'need-cell ok';
   return `<span class="${cls}" title="${NEED_LABEL[k]} ${Math.round(v*100)}%"><em>${NEED_LABEL[k]}</em><b>${Math.round(v*100)}%</b></span>`;
  }).join('');
  lines.push(`<div class="needs-bar" aria-label="居民需求满足度">${cells}</div>`);
 }
 if (r.kind==='stop' || r.kind==='tramstop' || r.kind==='metrostation') {
  lines.push(...r.transit.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`));
  if (r.reasons.length) lines.push(`<ul class="reasons">${r.reasons.map(s => `<li>${s}</li>`).join('')}</ul>`);
  return lines.join('');
 }
 // #81: a sentence from whoever lives or works here, about the card's first reason (or a good day); the numbers follow.
 const voice = r.decor ?? voiceLine(r);
 if (voice) lines.push(`<p class="voice">${voice}</p>`);
 // A decoration (#78) serves nobody: its card is its line and the land value where it stands.
 if (r.kind==='decor') { lines.push(`<div class="stat"><span>地价</span><b>${pct(r.landValue)}</b></div>`); return lines.join(''); }
 // A landmark (#78) neither: how far it reaches and the land value at its door.
 // A facility (#78): its reach and load, then the land value at its door.
 if (r.facility) { lines.push(...r.facility.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`), `<div class="stat"><span>地价</span><b>${pct(r.landValue)}</b></div>`); return lines.join(''); }
 if (isLandmark(r.kind)) { const l = LANDMARKS[r.kind]; lines.push(`<div class="stat"><span>影响范围</span><b>周边 ${l.reach} 格的地价与满意度</b></div>`, `<div class="stat"><span>地价</span><b>${pct(r.landValue)}</b></div>`); return lines.join(''); }
 if (r.zone > 0) {
  lines.push(`<div class="stat"><span>入住率</span><b>${pct(r.occ)}</b></div>`);
  lines.push(`<div class="stat"><span>${r.residents && r.jobs ? '居民 / 岗位' : r.residents ? '居民' : '岗位'}</span><b>${r.residents && r.jobs ? `${r.residents} / ${r.jobs}` : r.residents || r.jobs}</b></div>`);
  // Job supply is not employment: show who actually works (#26).
  const e = r.employment;
  if (e && e.workers) lines.push(`<div class="stat"><span>劳动力就业</span><b>${e.employed} / ${e.workers}${e.internal ? `（楼内 ${e.internal}）` : ''}${e.jobless ? ` · 待业 ${e.jobless}` : ''}</b></div>`);
  if (r.filled !== null && r.jobs) lines.push(`<div class="stat"><span>在岗 / 岗位</span><b>${r.filled} / ${r.jobs}</b></div>`);
  const chains = [r.food, ...(r.goods ?? [])].filter(l => l !== null);
  if (chains.some(l => l.purchase)) {
   lines.push(`<div class="purchase-grid">${chains.filter(l => l.purchase).map(l => {
    const p = l.purchase!, labels = { bought: '买到', short: '缺货（买不到）', poor: '钱不够（买不起）' };
    const description = (Object.keys(labels) as (keyof typeof labels)[]).map(k => `${labels[k]} ${pct(p[k])}`).join(' · ');
    return `<div class="purchase-row" data-good="${p.good}"><span>${l.label}</span><div class="purchase-bar" role="img" aria-label="${l.label}：${description}" title="${description}">${(Object.keys(labels) as (keyof typeof labels)[]).map(k => `<i data-seg="${k}" style="width:${Math.max(0, Math.min(1, p[k]))*100}%"></i>`).join('')}</div><b>${p.demand}</b></div>`;
   }).join('')}</div><div class="purchase-legend"><span data-seg="bought">买到</span><span data-seg="short">缺货</span><span data-seg="poor">钱不够</span></div>`);
  }
  for (const l of chains) if (!l.purchase) lines.push(`<div class="stat"><span>${l.label}</span><b>${l.value}</b></div>`);
  if (r.homeMoney) lines.push(`<div class="home-money">${([['收入', '◈', r.homeMoney.income], ['工资', '⚒', r.homeMoney.wages], ['税款', '▤', r.homeMoney.tax]] as const).map(([label, icon, amount]) => `<span title="${label} / 天"><small>${icon} ${label}</small><b>${money(amount)}</b></span>`).join('')}</div>`);
  for (const [k, v] of r.books ?? []) {
   if (k === '收入' && r.homeMoney) continue;
   if (k === '图书馆助学' && r.library !== undefined) {
    lines.push(`<section class="home-library" data-library><div class="stat"><span>图书馆助学</span><b>覆盖 ${pct(r.library)}</b></div><progress aria-label="图书馆助学覆盖率" max="1" value="${r.library}"></progress><div class="library-bonus"><span>增长 <b>${libraryGrowthMultiplier(r.library).toFixed(2)}×</b></span><span>满意度 <b>+${(100*LIBRARY.bonus*r.library).toFixed(1)} 点</b></span></div><details><summary>计算说明</summary><p>${v}</p></details></section>`);
   } else lines.push(`<div class="stat"><span>${k}</span><b>${v}</b></div>`);
  }
  if (r.wealth) lines.push(`<div class="stat"><span>富裕程度</span><b><span class="wealth-pill ${r.wealth.tier}">${r.wealth.label}</span>人均 ¥${r.wealth.savings.toFixed(1)} · ${r.wealth.reason}</b></div>`);
  for (const [k, v] of r.transit) lines.push(`<div class="stat"><span>${k}</span><b>${v}</b></div>`);
  if (!work) lines.push(`<div class="stat"><span>满意度</span><b>${pct(r.happiness)}</b></div>`);
 }
 // Shops and workshops fill by land value, their tax and (shops) pollution only (sim targetOcc); mood and the other
 // services reach them at most through land value, so their card shows just what moves them.
 if (work) {
  lines.push(`<div class="coverage">${meterRow('水电', r.coverage.utility)}</div>`);
  lines.push(`<div class="stat"><span>地价</span><b>${pct(r.landValue)}</b></div>`);
  if (r.zone===2 || r.zone===7 || r.zone===8 || r.zone===9) lines.push(`<div class="stat"><span>污染</span><b>${pct(r.pollution)}</b></div>`);
  lines.push(`<div class="stat"><span>${r.tax!.label}</span><b>${r.tax!.rate}%</b></div>`);
  pushReasons(lines, r);
  return lines.join('');
 }
 const cov = ([['水电', r.coverage.utility], ['治安', r.coverage.police], ['消防', r.coverage.fire], ['教育', r.coverage.school], ['医疗', r.coverage.clinic], ['公园', r.coverage.park]] as const)
  .map(([n, v]) => meterRow(n, v)).join('');
 lines.push(`<div class="eyebrow">服务覆盖</div><div class="coverage">${cov}</div>`);
 lines.push(`<div class="stat"><span>地价</span><b>${pct(r.landValue)}</b></div>`);
 lines.push(`<div class="stat"><span>污染 / 噪音</span><b>${pct(r.pollution)} / ${pct(r.noise)}</b></div>`);
 if (r.tax) lines.push(`<div class="stat"><span>${r.tax.label}</span><b>${r.tax.rate}%</b></div>`);
 if (r.commute !== null) lines.push(`<div class="stat"><span>通勤</span><b>${isFinite(r.commute) ? `${Math.round(r.commute)} 分钟` : GAP_TEXT[r.employment?.gap ?? 'noRoute']}</b></div>`);
 pushReasons(lines, r);
 return lines.join('');
}
function pushReasons(lines: string[], r: BuildingReport) {
 if (r.reasons.length) lines.push(`<div class="eyebrow">空置或不生长</div><ul class="reasons">${r.reasons.map(s => `<li>${s}</li>`).join('')}</ul>`);
 else if (r.zone > 0) lines.push(`<p class="ok-line">状态尚可：继续改善周边会更好。</p>`);
}

// Re-export ROAD_COST for callers that only need inspect.
export { ROAD_COST, TREE_COST, yuan, pct };

// —— M6 batch 3: problem markers and demand hover copy ——

export type ProblemKind = 'noUtility' | 'abandoned';
export type Problem = { kind: ProblemKind; id: number; x: number; y: number; w: number; d: number; label: string };

/** Zoned buildings missing utilities, or nearly empty (abandoned-looking). Prefer「没有水电」over「已废弃」. A nearly empty home
 * that is still filling (it reaches a city gate and its mood would fill it, #53) is moving in, not abandoned. */
export function collectProblems(city: City, analysis: Analysis | null): Problem[] {
 const out: Problem[] = [];
 if (!analysis) return out;
 for (const b of city.buildings.values()) {
  const z = ZONE_OF[b.kind];
  if (z <= 0) continue;
  const idx = b.y * city.size + b.x;
  const o = b.occ ?? 1;
  if (analysis.coverage.utility[idx] <= 0)
   out.push({ kind: 'noUtility', id: b.id, x: b.x, y: b.y, w: b.w, d: b.d, label: specs[b.kind].label });
  else if (o < .25 && !(housesPeople(z) && buildingEntry(analysis.entry, city.size, b) >= 0 && .15+analysis.happiness[idx]*1.15 >= .25))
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
 const workers = demandWorkers(c), jobs = c.cJobs + c.iJobs;
 const names = { 1: '住宅', 2: '商业', 3: '工业' } as const;
 const value = zone === 1 ? demand.r : zone === 2 ? demand.c : demand.i;
 const lines: string[] = [];
 if (zone === 1) {
  const gap = jobs - workers;
  if (gap < -8) lines.push(`缺岗位：劳动力约 ${Math.round(workers)} 人，岗位供给约 ${Math.round(jobs)}`);
  else if (gap > 8) lines.push(`岗位充裕：岗位供给约 ${Math.round(jobs)}，劳动力约 ${Math.round(workers)}，吸引迁入`);
  else lines.push(`岗位供给与劳动力大致平衡（约 ${Math.round(jobs)} / ${Math.round(workers)}）`);
  if (emp && emp.jobless > 0) lines.push(`实际就业 ${emp.employed} 人，待业 ${emp.jobless} 人（岗位已满、道路不通或不临路）`);
  else if (emp && emp.employed) lines.push(`实际就业 ${emp.employed} 人，暂无待业`);
  if (happiness < DEMAND.happyPivot - .05) lines.push(`满意度偏低（${Math.round(happiness * 100)}%），压低住宅需求`);
  else if (happiness > DEMAND.happyPivot + .15) lines.push(`满意度较好（${Math.round(happiness * 100)}%），抬高住宅需求`);
  else lines.push(`满意度中等（${Math.round(happiness * 100)}%）`);
  if (taxes.r > BASE_TAX) lines.push(`住宅税率 ${taxes.r}%（基准 ${BASE_TAX}%），每高 1 点需求约降 ${DEMAND.tax}`);
  else if (taxes.r < BASE_TAX) lines.push(`住宅税率 ${taxes.r}% 低于基准，有利于迁入`);
  else lines.push(`住宅税率 ${taxes.r}%（基准）`);
  if (taxes.res) lines.push(`按富裕程度细分：${RES_TAX_KEYS.map(t => `${RES_TAX[t]} ${taxes.res![t]}%`).join(' · ')}`);
 } else if (zone === 2) {
  const shoppers = c.pop * DEMAND.shoppers, gap = shoppers - c.cJobs;
  if (gap > 5) lines.push(`客流大于店铺岗位（约 ${Math.round(shoppers)} 对 ${Math.round(c.cJobs)}），商业需求偏高`);
  else if (gap < -5) lines.push(`店铺偏多或居民偏少（客流约 ${Math.round(shoppers)}，商业岗位 ${Math.round(c.cJobs)}）`);
  else lines.push(`商业岗位与客流大致匹配`);
  if (taxes.c > BASE_TAX) lines.push(`商业税率 ${taxes.c}% 偏高，压低开店意愿`);
  else if (taxes.c < BASE_TAX) lines.push(`商业税率 ${taxes.c}% 低于基准，利于开店`);
  else lines.push(`商业税率 ${taxes.c}%（基准）`);
  lines.push(`满意度主要影响住宅；商业更看客流与地价`);
 } else {
  const need = workers * DEMAND.industry, gap = need - c.iJobs;
  if (gap > 5) lines.push(`劳动力富余于工业岗位（约 ${Math.round(need)} 对 ${Math.round(c.iJobs)}），工业需求偏高`);
  else if (gap < -5) lines.push(`工业岗位偏多或劳动力不足（约 ${Math.round(c.iJobs)} 岗位 / ${Math.round(need)} 劳力）`);
  else lines.push(`工业岗位与劳动力大致匹配`);
  if (taxes.i > BASE_TAX) lines.push(`工业税率 ${taxes.i}% 偏高，压低建厂意愿`);
  else if (taxes.i < BASE_TAX) lines.push(`工业税率 ${taxes.i}% 低于基准，利于建厂`);
  else lines.push(`工业税率 ${taxes.i}%（基准）`);
  if (taxes.ind) lines.push(`按产业细分：${IND_TAX_KEYS.map(k => `${IND_TAX[k]} ${taxes.ind![k]}%`).join(' · ')}（各自需求随自身税率增减）`);
  lines.push(`工业带来岗位，但会拉高污染与噪音`);
 }
 const tone = value > .15 ? '偏强' : value < -.05 ? '偏弱 / 负需求' : '平稳';
 return { zone, value, title: `${names[zone]}需求 ${tone}（${value >= 0 ? '+' : ''}${value.toFixed(2)}）`, lines };
}

// Settings-drawer line for the safety slot (written only right before 新城市 / 示例街区 / 读档 replace the city).
export function safetyLabel(save: { sim: { day: number }; savedAt: number } | undefined): string {
 if (!save) return '应急档：暂无（替换城市前会自动存一份）';
 const t = new Date(save.savedAt), pad = (n: number) => String(n).padStart(2, '0');
 return `应急档：${dateLabel(save.sim.day)} · 存于 ${t.getMonth()+1} 月 ${t.getDate()} 日 ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

// Hover preview for a planned facility: existing coverage combined with the new facility's own reach (coverage from several
// sources is the max of each), and the cells where it adds noticeably (> .08) so the UI repaints only the chunks they fall in.
// Placement preview (#27 review): the same load-scaled coverage the simulation will compute once the facility stands, with
// its capacity and the residents it adds. gain lists cells that improve noticeably (old facilities' areas too, when the new one
// relieves an overload); changed lists every cell whose value moves, so the caller repaints exactly those chunks.
// kind may be a large facility (#78): the preview is its base service's coverage with a 3×3 planned site of the large reach.
export function servicePreview(city: City, kind: Facility, budget: number, dist: Uint8Array, at: Point, current?: Float32Array | null) {
 if (kind === 'library') {
  const cur = current ?? libraryLayer(city, budget), cov = libraryLayer(city, budget, { ...at, ...specs.library });
  const gain: number[] = [], changed: number[] = [];
  for (let i = 0; i < cov.length; i++) { const delta = cov[i]-cur[i]; if (delta > .08) gain.push(i); if (Math.abs(delta) > 1e-4) changed.push(i); }
  return { kind: 'library', cov, gain, changed, load: undefined } as const;
 }
 const base = kind === 'highschool' ? 'highschool' : serviceOf(kind)!, big = isLarge(kind) && kind !== 'highschool', { w, d } = specs[kind];
 const cur = current ?? effectiveCoverage(city, base, budget, dist).cov;
 const { cov, load } = effectiveCoverage(city, base, budget, dist, [{ x: at.x, y: at.y, w, d, big }]);
 const gain: number[] = [], changed: number[] = [];
 for (let i = 0; i < cov.length; i++) { const d = cov[i]-cur[i]; if (d > .08) gain.push(i); if (Math.abs(d) > 1e-4) changed.push(i); }
 return { kind: base, cov, gain, changed, load } as const;
}

/** HUD tooltip for 居民 / 岗位供给: keeps job supply apart from actual employment (#26). Workforce, supply and employment
 * come from one commute analysis so they always add up (employed ≤ supply, employed + jobless = workforce). */
export function jobsTip(pop: number, e: Pick<Employment, 'workers' | 'jobs' | 'employed' | 'noJob' | 'noRoute' | 'noRoad'> | null | undefined): string {
 if (!e) return `居民 ${pop} · 岗位供给统计中`;
 return `居民 ${pop} · 劳动力 ${e.workers} · 岗位供给 ${e.jobs} · 实际就业 ${e.employed} · 待业 ${e.noJob+e.noRoute+e.noRoad}`;
}

// The tool hint of a freight button (#103 step 4): what it needs, what it adds, price and upkeep.
export function freightHint(k: FreightKind): string {
 const f = FREIGHT_SITES[k];
 return [f.desc, '3×3', f.need === 'avenue' ? `要挨着大道（出城每条车道每天：${laneCargoText()} 件）` : '要挨着水边，也要临街', `路网货运量 +${f.cap.toLocaleString('zh-CN')} 件/天`, `运费 −${Math.round(f.ship*FREIGHT_SHARE*100)}%`, `¥${f.cost.toLocaleString('zh-CN')}`, `月维护 ¥${f.upkeep}`].join(' · ');
}
// What each map-edge lane carries a day (#103 step 4), for hints: 小路 / 街道 / 大道.
export const laneCargoText = () => ([2, 1, 3] as RoadLevel[]).map(l => `${ROAD_LEVELS[l].name} ${LANE_CARGO[l].toLocaleString('zh-CN')}`).join(' · ');
// The tool hint of a facility button (#78): what it does, its reach or supply, capacity, price and upkeep. Large ones say 3×3.
export function passengerHint(k: PassengerKind): string {
 const f = PASSENGER_SITES[k];
 if (k === 'airport') return `${f.desc} · 6×6 · 临街 · 每城一座 · 游客上限 ${f.cap} 人/天 · 电器精选空运 ≤${AIRPORT.cargo} 台/天，每台溢价 ¥${AIRPORT.premium.toFixed(2)} · 噪音 ${AIRPORT.noiseReach} 格 · ¥${f.cost.toLocaleString('zh-CN')} · 月维护 ¥${f.upkeep}`;
 return `${f.desc} · ${k === 'station' ? '3×3 · 贴地图边缘并临街' : '2×2 · 临水也临街'} · 游客上限 ${f.cap} 人/天 · ¥${f.cost.toLocaleString('zh-CN')} · 月维护 ¥${f.upkeep}`;
}
export function facilityHint(k: Exclude<Facility, LandmarkKind | FreightKind | PassengerKind>, budget: number, free = false): string {
 if (isWaste(k)) { const info = WASTE[k], { w, d } = specs[k]; return `${info.desc} · ${w}×${d} · 临街 · ${free ? '自由建造 · 免费' : `${yuan(info.cost)} · 月维护 ${yuan(info.upkeep*budget)}`}`; }
 if (k === 'university') return `${UNIVERSITY.desc} · 4×4 · 临街 · 每城一座 · 全城科技园电器产能 +${UNIVERSITY.output*100}% · 周边 ${UNIVERSITY.reach} 格商业客流营业额最高 +${UNIVERSITY.custom*100}% · ${free ? '自由建造 · 免费' : `${yuan(UNIVERSITY.cost)} · 月维护 ${yuan(UNIVERSITY.upkeep*budget)}`}`;
 if (k === 'library') return `${LIBRARY.desc} · 2×2 · 临街 · 周边 ${(LIBRARY.reach*Math.sqrt(budget)).toFixed(1)} 格 · 教育增长最高 2× · 满意度最高 +2 个百分点 · ${free ? '自由建造 · 免费' : `${yuan(LIBRARY.cost)} · 月维护 ${yuan(LIBRARY.upkeep*budget)}`}`;
 if (k === 'nursery') return `${NURSERY.desc} · 2×2 · 临街 · 周边 ${NURSERY.reach} 格 · 成人劳动参与率最高 99% · ${free ? '自由建造 · 免费' : `${yuan(NURSERY.cost)} · 月维护 ${yuan(NURSERY.upkeep*budget)}`}`;
 if (isCulture(k) || isClean(k)) {
  const info = facilityInfo(k), { w, d } = specs[k];
  const effect = isCulture(k) ? `临街 · 周边 ${CULTURE[k].reach} 格 · 公园预算`
   : `供给 ${Math.round(CLEAN[k].capacity*budget)}${k === 'windmill' ? `（迎风 ${Math.round(CLEAN[k].capacity*WIND_EXPOSED*budget)}）` : ''} · 水电预算`;
  return [info.desc, `${w}×${d}`, effect, free ? '自由建造 · 免费' : `${yuan(info.cost)} · 月维护 ${yuan(info.upkeep*budget)}`].join(' · ');
 }
 const big = isLarge(k) ? LARGE[k] : null, base = serviceOf(k)!, info = facilityInfo(k), cap = big ? big.capacity : SERVICE_LOAD[base] ?? 0;
 const reach = base==='utility' ? `供给 ${Math.round((big ? cap : UTILITY_CAPACITY)*budget)} · 沿道路送到所有临街建筑`
  : `覆盖沿道路 ${big ? big.radius : SERVICES[base].radius} 格${cap ? ` · 容量 ${cap} 人` : ''}`;
 return [info.desc, big ? '3×3' : '', reach, `¥${info.cost.toLocaleString('zh-CN')}`, `月维护 ¥${info.upkeep}`].filter(Boolean).join(' · ');
}
