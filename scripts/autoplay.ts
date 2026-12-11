import { CHAINS } from '../src/chains';
import { createNew } from '../src/terrain';
import { newState, step, utilitySupply, serviceBudget, census, computeDemand, type Analysis, type SimState } from '../src/sim';
import { spawn } from 'node:child_process';
import { applyEdit, type Edit } from '../src/edits';
import { autoStep, AUTO_BUILD_STRATEGIES, type AutoBuildStrategy } from '../src/autobuild';
import { skipReasons, type SkipReason } from '../src/autobuildneeds';
import { projectedUpkeep } from '../src/autobuildremodel';
import { MILESTONES, canUse, levelFor, type Unlock } from '../src/progress';
import { createChallenge, startChallenge, challengeById, CHALLENGES, type ChallengeId } from '../src/challenges';
import { housesPeople, ZONE_OF, occOf, uses, type City, type Preset, type ServiceKind } from '../src/core';
import { collectProblems, summarizeProblems } from '../src/inspect';

export const EXEMPT_STALLS = ['资金不足', '挑战规则不允许', '等待生长'];
const UNLOCKS = [...new Set(MILESTONES.flatMap(m => m.unlocks))] as Unlock[];
// Everything else the city can do; available from day one unless listed in `NEEDS`.
const OTHER = ['zone:1', 'zone:2', 'zone:3', 'zone:4', 'zone:5', 'zone:6', 'zone:7', 'zone:8', 'zone:9', 'road', 'road:avenue', 'bridge', 'expand',
 'lane', 'taxes', 'budget', 'funding', 'borrow', 'repay', 'sorting', 'landfillPark', 'event', 'storyChoice', 'installments', 'vehicles'] as const;
const NEEDS: Partial<Record<typeof OTHER[number], Unlock>> = { 'zone:5': 'tower', lane: 'bus', vehicles: 'bus', sorting: 'recycler', landfillPark: 'landfill' };
export const ALL_FEATURES = [...UNLOCKS, ...OTHER];

const SITE_DETAIL: Record<NonNullable<Extract<SkipReason, { kind: 'site' }>['detail']>, string> = {
 noEdge: '条件不满足（无已开放地图边缘地块）',
 noWater: '条件不满足（已开放区无临水地块）',
 noAvenue: '条件不满足（无大道临街）',
 noWaterPair: '条件不满足（无同水系第二个客运码头位）',
};

export function formatSkip(reason: SkipReason | undefined): string {
 if (!reason) return '还没轮到';
 switch (reason.kind) {
  case 'cash': return `条件不满足（可用资金 ¥${reason.have} < 需 ¥${reason.need}）`;
  case 'surplus': return `条件不满足（月结余 ¥${reason.have} < 需要 ¥${reason.need}）`;
  case 'site': return reason.detail ? SITE_DETAIL[reason.detail] : '找不到能建的位置';
  case 'condition': {
   const h = reason.have ?? 0, n = reason.need ?? 0;
   switch (reason.code) {
    case 'noRecycler': return '条件不满足（无回收中心）';
    case 'noLandfill': return '条件不满足（无填埋场）';
    case 'landfillFill': return `条件不满足（填埋场填充 ${h} < ${n}）`;
    case 'healthyMoney': return `条件不满足（财政健康 ¥${h} >= 0，无需紧缩/借贷）`;
    case 'budgetNormal': return `条件不满足（资金 ¥${h} 未达扩支线 ¥${n}）`;
    case 'cashBelowRich': return `条件不满足（资金 ¥${h} 未达提前还款线 ¥${n}）`;
    case 'noLoans': return '条件不满足（当前无在贷）';
    case 'surplus': return `条件不满足（月结余 ¥${h} < 需要 ¥${n}）`;
    case 'traffic': return `条件不满足（最大拥堵 ${h} < ${n}）`;
    case 'needPiers': return `条件不满足（客运码头 ${h} < ${n} 座）`;
    case 'commuteDist': return `条件不满足（最长通勤 ${h} < ${n} 格）`;
    case 'commuteRiders': return `条件不满足（长距通勤客流 ${h} < ${n} 人）`;
    case 'noBusLine': return '条件不满足（无运行公交线）';
    case 'noAvenue': return '条件不满足（无大道）';
    case 'noAvenueRun': return '条件不满足（公交线未经过连续 3 格大道）';
    case 'noTransitLine': return '条件不满足（无运行线路）';
    case 'transitLoad': return `条件不满足（线路最高满载 ${h}% < ${n}%）`;
    case 'roomyHomes': return `条件不满足（住宅入住 ${h}% < ${n}%，先补服务让现有住宅住满）`;
    case 'landValueMin': return `条件不满足（住宅地价 ${h} >= 低密阈值 ${n}）`;
    case 'noClaims': return '条件不满足（扩张名额已用完）';
    case 'openLandLeft': return '条件不满足（已开放区尚有可建空地）';
    case 'noBridgeNeed': return '条件不满足（无需跨水架桥）';
    case 'paidCash': return '条件不满足（现金充足，未触发分期）';
    case 'installmentGate': return `条件不满足（可用资金 ¥${h} < 0 或分期已满）`;
    case 'vacantCommute': return `空置原因（通勤过远，${h} 栋）`;
    case 'vacantJobs': return `空置原因（没有岗位，${h} 栋）`;
    case 'vacantDemand': return `空置原因（需求不足，${h} 栋）`;
    default: return `条件不满足（${reason.code}${reason.have !== undefined ? ` ${h}/${n}` : ''}）`;
   }
  }
 }
}

export function featuresOf(e: Edit, msg = ''): string[] {
 switch (e.t) {
  case 'service': return [e.kind, ...(e.installments ? ['installments'] : [])];
  case 'zone': return [`zone:${e.z}`, ...(e.z === 5 ? ['tower'] : [])];
  case 'road': return [e.level === 3 ? 'road:avenue' : 'road', ...(msg.includes('是桥') ? ['bridge'] : [])];
  case 'stop': return [e.mode ?? 'bus', ...(e.installments ? ['installments'] : [])];
  case 'line': return [e.line.mode ?? 'bus'];
  case 'track': return ['tram'];
  case 'tunnel': return ['metro'];
  default: return [e.t];
 }
}

export type Stall = { reason: string; from: number; days: number };
export type CoverShare = { school: number; clinic: number; park: number; police: number; fire: number };

export type AutoplayReport = {
 map: string; seed: number; days: number; pop: number; milestone: string; money: number; happiness: number;
 quarters: string[]; stalls: Stall[]; worstStall: Stall | null; utilityShortDays: number; failedEdits: number; failures: string[];
 usage: Record<string, number>; unused: string[]; why: Record<string, string>; locked: string[];
 abandoned?: number; cover?: CoverShare; vacancyWhy?: string; abandonedSeries?: number[];
 richStuckQuarters?: number;
 years?: ReturnType<typeof snapshotYear>[];
 monthly?: { income: number; upkeep: number; happiness: number }[];
 yearly?: { movedIn: number; movedOut: number }[];
 medianHappiness?: number; homeOccupancy?: number; shopVacancy?: number;
 // #369: days a processor was short of trucks (shortOfTrucks), summed over processors, how many processors that ever happened
 // to, and the days counted because goods stayed for lack of trucks.
 shortOfTrucks?: { days: number; processors: number; goods: number };
};

function snapshotYear(city: City, sim: SimState, a: Analysis, lowCashMonths: number) {
 const moods: number[] = [];
 const months = sim.history.slice(-12);
 const avgSurplus = months.reduce((sum, m) => sum+m.income-m.upkeep, 0) / months.length;
 let beds = 0, occupied = 0, safety = 0;
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  const i = b.y * city.size + b.x, capacity = uses(b).r, residents = occOf(b)*capacity;
  moods.push(a.happiness[i]);
  beds += capacity;
  occupied += residents;
  safety += a.needs.safety[i]*residents;
 }
 return {
  day: sim.day, pop: sim.pop, jobless: sim.jobless, money: Math.round(sim.money), lowCashMonths,
  income: sim.lastIncome, upkeep: sim.lastUpkeep, avgSurplus: Math.round(avgSurplus), ledger: { ...sim.ledger },
  medianMood: +medianFloat(moods).toFixed(3), demand: +sim.demand.r.toFixed(3),
  occupancy: beds ? +(occupied/beds).toFixed(3) : 0, beds,
  movedIn: sim.yearReport?.movedIn ?? 0, movedOut: sim.yearReport?.movedOut ?? 0, movedWithin: sim.yearReport?.movedWithin ?? 0,
  monthMoveOutReasons: { ...sim.popFlow.reasons },
  fireCover: coverShare(city, a, 'fire'), fireSkip: formatSkip(skipReasons(city).get('fire')),
  safety: occupied ? +(safety/occupied).toFixed(3) : 0,
  busRiders: sim.busRiders,
 };
}

const COVER_KINDS = ['school', 'clinic', 'park', 'police', 'fire'] as const;
const COVER_LABEL: Record<(typeof COVER_KINDS)[number], string> = {
 school: '学校', clinic: '诊所', park: '公园', police: '警察', fire: '消防',
};

export function coverShare(city: City, a: Analysis | undefined, kind: ServiceKind): number {
 if (!a) return 0;
 let homes = 0, covered = 0;
 for (const b of city.buildings.values()) {
  if (!housesPeople(ZONE_OF[b.kind])) continue;
  homes++;
  if (a.coverage[kind][b.y * city.size + b.x] >= .2) covered++;
 }
 return homes ? Math.round(covered / homes * 1000) / 10 : 0;
}

export function snapshotMood(city: City, a: Analysis | undefined) {
 const abandoned = a ? summarizeProblems(collectProblems(city, a)).abandoned : 0;
 const cover = { school: 0, clinic: 0, park: 0, police: 0, fire: 0 } as CoverShare;
 if (a) for (const k of COVER_KINDS) cover[k] = coverShare(city, a, k);
 const coverText = COVER_KINDS.map(k => `${COVER_LABEL[k]}${cover[k]}%`).join(' ');
 const have: Record<string, number> = {};
 if (a) for (const b of city.buildings.values()) have[b.kind] = (have[b.kind] ?? 0) + 1;
 const haveText = COVER_KINDS.map(k => `${COVER_LABEL[k]}${have[k] ?? 0}`).join(' ');
 let needsText = '';
 if (a) {
  const n = city.size, kinds = ['living', 'goods', 'work', 'safety', 'joy'] as const;
  const acc: Record<string, { s: number; w: number }> = Object.fromEntries(kinds.map(k => [k, { s: 0, w: 0 }]));
  for (const b of city.buildings.values()) {
   if (!housesPeople(ZONE_OF[b.kind])) continue;
   const i = b.y * n + b.x, w = Math.max(0.01, b.occ ?? 1);
   for (const k of kinds) { acc[k].s += a.needs[k][i] * w; acc[k].w += w; }
  }
  if (acc.living.w) needsText = ' 分项 ' + kinds.map(k => `${k[0]}${(acc[k].s / acc[k].w).toFixed(2)}`).join(' ');
 }
 let polText = '';
 if (a) {
  let s = 0, n = 0, dirty = 0;
  for (const b of city.buildings.values()) {
   if (!housesPeople(ZONE_OF[b.kind])) continue;
   const p = a.pollution[b.y * city.size + b.x] ?? 0;
   s += p; n++;
   if (p > .35) dirty++;
  }
  if (n) polText = ` 污染 ${(s / n).toFixed(2)}/${dirty}`;
 }
 return { abandoned, cover, text: `空置 ${abandoned} 覆盖 ${coverText} 座 ${haveText}${needsText}${polText}` };
}

// A processor is short of trucks on a day when its raw material fell short while its network left local raw material unhauled,
// or when goods its network would have taken stayed with it because its trucks were out.
function shortOfTrucks(a: Analysis) {
 const raw = new Set<number>(), goods = new Set<number>();
 for (const { id: chain } of CHAINS) {
  const bal = a[chain];
  for (const id of bal.made.keys()) {
   const g = bal.groups[bal.group.get(id)!], proc = bal.role.get(id)?.proc ?? 0, ready = (bal.share.get(id) ?? 1)*proc;
   if (ready < proc-1e-6 && g.raw-Math.min(g.raw, g.hauled) > 1) raw.add(id);
  }
  for (const [id, left] of bal.noTruck) if (left > 1) goods.add(id);
 }
 return { all: new Set([...raw, ...goods]), goods };
}
export function autoplay(city: City, sim: SimState, map: string, days: number, strategy: AutoBuildStrategy = 'standard', seed = 1): AutoplayReport {
 const usage: Record<string, number> = {}, stalls: Stall[] = [], quarters: string[] = [], failures: string[] = [];
 const abandonedSeries: number[] = [];
 const years: NonNullable<AutoplayReport['years']> = [];
 let lowCashMonths = 0;
 const monthly: NonNullable<AutoplayReport['monthly']> = [], yearly: NonNullable<AutoplayReport['yearly']> = [];
 let movedIn = 0, movedOut = 0, shortDays = 0, goodsShortDays = 0;
 const shortOnce = new Set<number>();
 let open = null as Stall | null, utilityShortDays = 0, failedEdits = 0, a: Analysis | undefined;
 let lastHappy: number | undefined, richStuckQuarters = 0, lastMood = snapshotMood(city, a);
 for (let d = 0; d < days; d++) {
  // Like the game: auto build reads the analysis the last day's step made (the worker's snapshot), not a fresh one.
  const r = autoStep(city, sim, strategy, a);
  if ('pause' in r) {
   if (open?.reason === r.pause) open.days++;
   else { open = { reason: r.pause, from: sim.day, days: 1 }; stalls.push(open); }
  } else {
   open = null;
   const erased = r.edit.t === 'erase' ? (city.buildings.get(r.edit.id)?.kind ?? '?') : '';
   const res = applyEdit(city, sim, r.edit);
   if (res.ok) {
    if (erased) usage[`erase:${erased}`] = (usage[`erase:${erased}`] ?? 0)+1;
    for (const f of featuresOf(r.edit, res.msg)) usage[f] = (usage[f] ?? 0)+1;
   }
   else { failedEdits++; failures.push(`d${sim.day} ${JSON.stringify(r.edit)} ${res.msg ?? ''}`); }
  }
  a = step(city, sim).analysis;
  const short = shortOfTrucks(a);
  for (const id of short.all) { shortDays++; shortOnce.add(id); }
  goodsShortDays += short.goods.size;
  if (sim.day % 30 === 0 && sim.money < sim.lastUpkeep) lowCashMonths++;
  if (sim.day % 360 === 0) {
   years.push(snapshotYear(city, sim, a, lowCashMonths));
   lowCashMonths = 0;
  }
  if (sim.day%30 === 0) {
   monthly.push({ income: sim.lastIncome, upkeep: sim.lastUpkeep, happiness: sim.happiness });
   movedIn += sim.popFlow.movedIn; movedOut += sim.popFlow.movedOut;
  }
  if (sim.day%360 === 0) { yearly.push({ movedIn, movedOut }); movedIn = movedOut = 0; }
  const u = utilitySupply(city, serviceBudget(sim, 'utility'));
  if (u.capacity < u.demand) utilityShortDays++;
  if (sim.day%90 === 0) {
   lastMood = snapshotMood(city, a);
   abandonedSeries.push(lastMood.abandoned);
   if (sim.money > 10000 && lastHappy !== undefined && Math.abs(sim.happiness - lastHappy) < 0.01) richStuckQuarters++;
   lastHappy = sim.happiness;
   const realized = sim.lastIncome - sim.lastUpkeep;
   const live = sim.lastIncome - Math.max(sim.lastUpkeep, projectedUpkeep(city, sim, a));
   const books = sim.day % 360 === 0 ? ` 账 维护${Math.round(sim.lastUpkeep)} 收入${Math.round(sim.lastIncome)} 实余${Math.round(realized)} 结余${Math.round(live)}` : '';
   quarters.push(`d${sim.day} 人口 ${sim.pop} 资金 ${Math.round(sim.money)} 水电 ${u.demand}/${u.capacity} 幸福 ${sim.happiness.toFixed(2)} 通勤 ${sim.commute.toFixed(1)} ${lastMood.text} 货运受阻 ${Math.round(sim.freight.heldIn)} 需求 ${['r', 'c', 'i'].map(k => k+(sim.demand as Record<string, number>)[k].toFixed(2)).join(' ')}${books}`);
  }
 }
 const unlocked = (f: string) => UNLOCKS.includes(f as Unlock) ? canUse(sim, f as Unlock) : !NEEDS[f as keyof typeof NEEDS] || canUse(sim, NEEDS[f as keyof typeof NEEDS]!);
 const worstStall = stalls.filter(s => !EXEMPT_STALLS.includes(s.reason)).sort((a, b) => b.days-a.days)[0] ?? null;
 const skips = skipReasons(city);
 lastMood = snapshotMood(city, a);
 const vacancyWhy = formatSkip(skips.get('vacant'));
 let residents = 0, housing = 0, workers = 0, retail = 0;
 for (const b of city.buildings.values()) {
  const u = uses(b), o = occOf(b);
  residents += u.r*o; housing += u.r; workers += u.c*o; retail += u.c;
 }
 return {
  map, seed, days, pop: sim.pop, milestone: MILESTONES[sim.milestone].name, money: Math.round(sim.money), happiness: +sim.happiness.toFixed(3),
  quarters, stalls: stalls.filter(s => s.days > 1), worstStall, utilityShortDays, failedEdits, failures, usage,
  unused: ALL_FEATURES.filter(f => unlocked(f) && !usage[f]), locked: ALL_FEATURES.filter(f => !unlocked(f)),
  why: Object.fromEntries(ALL_FEATURES.filter(f => unlocked(f) && !usage[f]).map(f => [f, formatSkip(skips.get(f))])),
  abandoned: lastMood.abandoned, cover: lastMood.cover, vacancyWhy: vacancyWhy === '还没轮到' ? undefined : vacancyWhy,
  abandonedSeries, richStuckQuarters, years,
  monthly, yearly, medianHappiness: medianFloat(monthly.map(m => m.happiness)),
  homeOccupancy: housing ? residents/housing : 0, shopVacancy: retail ? 1-workers/retail : 0,
  shortOfTrucks: { days: shortDays, processors: shortOnce.size, goods: goodsShortDays },
 };
}

export function freshCity(map: string, seed = 1): { city: City; sim: SimState } {
 if (challengeById(map as ChallengeId)) {
  const city = createChallenge(map as ChallengeId), sim = newState(1), k = census(city);
  sim.demand = computeDemand(k, sim.taxes, sim.happiness); sim.milestone = levelFor(k.pop);
  startChallenge(sim, map as ChallengeId);
  return { city, sim };
 }
 const city = createNew(undefined, { preset: map as Preset, seed }), sim = newState(seed);
 return { city, sim };
}

export function parseSeeds(arg: string | undefined, fallback: readonly number[]): number[] {
 if (!arg) return [...fallback];
 const out = arg.split(',').map(s => Number(s.trim()));
 if (!out.length || out.some(n => !Number.isInteger(n) || n <= 0)) throw new Error(`invalid seeds: ${arg}`);
 return out;
}

export function parseCliArgs(argv: readonly string[]) {
 let json = false;
 const pos: string[] = [];
 for (const a of argv) {
  if (a === '--json') json = true;
  else pos.push(a);
 }
 const [map = 'plain', daysRaw = '3600', third, fourth] = pos;
 const days = Number(daysRaw);
 if (!Number.isInteger(days) || days <= 0) throw new Error(`invalid days: ${daysRaw}`);
 const seedPattern = /^\d+(,\d+)*$/;
 let strategy: AutoBuildStrategy = 'standard';
 let seedsRaw = fourth;
 if (third !== undefined) {
  if (seedPattern.test(third) && fourth === undefined) seedsRaw = third;
  else {
   if (!AUTO_BUILD_STRATEGIES.includes(third as AutoBuildStrategy)) throw new Error(`strategy: ${AUTO_BUILD_STRATEGIES.join(' | ')}`);
   strategy = third as AutoBuildStrategy;
  }
 }
 const isChallenge = map === 'challenges' || !!challengeById(map as ChallengeId);
 const maps = map === 'all' ? ['plain', 'valley', 'bay', 'terrace'] : map === 'challenges' ? CHALLENGES.map(c => c.id) : [map];
 const seeds = isChallenge ? [1] : parseSeeds(seedsRaw, map === 'all' ? [1, 2, 3] : [1]);
 return { map, maps, days, strategy, seeds, json };
}

export function median(nums: readonly number[]): number {
 if (!nums.length) return 0;
 const sorted = [...nums].sort((a, b) => a - b);
 const mid = sorted.length >> 1;
 return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function medianFloat(nums: readonly number[]): number {
 if (!nums.length) return 0;
 const sorted = [...nums].sort((a, b) => a - b);
 const mid = sorted.length >> 1;
 return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export type MapAggregate = { map: string; pops: number[]; medianPop: number; happinesses: number[]; medianHappiness: number; abandoneds: number[]; maxStallDays: number; maxUtilityShortDays: number; failedEdits: number; richStuckQuarters: number };

export type FeatureCoverageRow = { feature: string; usedRuns: number; unlockedRuns: number; sampleWhy: string };

export function aggregateReports(reports: readonly AutoplayReport[]) {
 const byMapOrder: string[] = [];
 const grouped = new Map<string, AutoplayReport[]>();
 for (const r of reports) {
  let list = grouped.get(r.map);
  if (!list) { list = []; grouped.set(r.map, list); byMapOrder.push(r.map); }
  list.push(r);
 }
 const byMap: MapAggregate[] = byMapOrder.map(m => {
  const rs = grouped.get(m)!;
  const pops = rs.map(r => r.pop);
  const happinesses = rs.map(r => r.happiness);
  const abandoneds = rs.map(r => r.abandoned ?? 0);
  return {
   map: m,
   pops,
   medianPop: median(pops),
   happinesses,
   medianHappiness: Math.round(medianFloat(happinesses) * 1000) / 1000,
   abandoneds,
   maxStallDays: Math.max(0, ...rs.map(r => r.worstStall?.days ?? 0)),
   maxUtilityShortDays: Math.max(0, ...rs.map(r => r.utilityShortDays)),
   failedEdits: rs.reduce((s, r) => s + r.failedEdits, 0),
   richStuckQuarters: rs.reduce((s, r) => s + (r.richStuckQuarters ?? 0), 0),
  };
 });
 const featureCoverage: FeatureCoverageRow[] = ALL_FEATURES.map(feature => {
  let usedRuns = 0, unlockedRuns = 0;
  const whys: string[] = [];
  for (const r of reports) {
   const isLocked = r.locked.includes(feature);
   if (!isLocked) unlockedRuns++;
   if ((r.usage[feature] ?? 0) > 0) usedRuns++;
   else if (!isLocked && r.why[feature]) whys.push(r.why[feature]);
  }
  const sampleWhy = whys.find(w => w !== '还没轮到') ?? whys[0] ?? '';
  return { feature, usedRuns, unlockedRuns, sampleWhy };
 });
 const maxPop = Math.max(0, ...reports.map(r => r.pop));
 return { byMap, featureCoverage, maxPop };
}

function formatReport(r: AutoplayReport, strategy: AutoBuildStrategy): string {
 const lines: string[] = [];
 lines.push(`\n## ${r.map} (seed ${r.seed}) · ${r.days} 天 · ${strategy}`);
 for (const q of r.quarters) lines.push(q);
 for (const y of r.years ?? []) lines.push(`年 d${y.day} 人口 ${y.pop} 资金 ${y.money} 月收入 ${y.income} 月支出 ${y.upkeep} 月均结余 ${y.avgSurplus} 满意度中位数 ${y.medianMood} 年迁入/迁出 ${y.movedIn}/${y.movedOut} 市内搬家 ${y.movedWithin ?? 0} 入住率 ${(y.occupancy * 100).toFixed(1)}% 低储备 ${y.lowCashMonths} 月`);
 const cover = r.cover ? ` 覆盖 学校${r.cover.school}% 诊所${r.cover.clinic}% 公园${r.cover.park}%` : '';
 lines.push(`结果 人口 ${r.pop}（${r.milestone}） 资金 ${r.money} 幸福 ${r.happiness} 空置 ${r.abandoned ?? '—'} 栋${cover} 缺水电 ${r.utilityShortDays} 天 失败 ${r.failedEdits} 次`);
 if (r.vacancyWhy) lines.push(r.vacancyWhy);
 lines.push(`停住 ${r.stalls.map(s => `${s.reason}@d${s.from}×${s.days}`).join('，') || '无'}`);
 for (const f of r.failures) lines.push(`失败 ${f}`);
 lines.push(`最长停住 ${r.worstStall ? `${r.worstStall.reason} ${r.worstStall.days} 天` : '无'}`);
 lines.push(`用过 ${Object.entries(r.usage).map(([k, v]) => `${k}×${v}`).join(' ')}`);
 lines.push(`已解锁未用 ${r.unused.map(f => `${f}（${r.why[f]}）`).join(' ') || '无'}`);
 lines.push(`未解锁 ${r.locked.join(' ') || '无'}`);
 return lines.join('\n');
}

function formatAggregate(reports: readonly AutoplayReport[]): string {
 const { byMap, featureCoverage, maxPop } = aggregateReports(reports);
 const total = reports.length;
 const lines: string[] = ['\n## 汇总'];
 for (const row of byMap) {
  lines.push(`${row.map}: 人口 [${row.pops.join(', ')}] 中位数 ${row.medianPop} · 满意度 [${row.happinesses.join(', ')}] 中位数 ${row.medianHappiness} · 空置 [${row.abandoneds.join(', ')}] · 最长停住 ${row.maxStallDays} 天 · 最高缺水电 ${row.maxUtilityShortDays} 天 · 资金充足但满意度停滞 ${row.richStuckQuarters} 季 · 失败 ${row.failedEdits} 次`);
 }
 const unlockedAll = featureCoverage.filter(c => c.unlockedRuns > 0);
 lines.push(`功能覆盖 ${unlockedAll.map(c => `${c.feature}:${c.usedRuns}/${c.unlockedRuns}`).join(' ')}`);
 const neverUsed = unlockedAll.filter(c => c.usedRuns === 0);
 lines.push(`已解锁全未用 ${neverUsed.map(c => `${c.feature}（${c.sampleWhy}）`).join(' ') || '无'}`);
 const neverUnlocked = featureCoverage.filter(c => c.unlockedRuns === 0);
 lines.push(`全程未解锁(最高人口 ${maxPop}, 共 ${total} 次) ${neverUnlocked.map(c => c.feature).join(' ') || '无'}`);
 return lines.join('\n');
}

async function runPool<T, R>(items: readonly T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
 const results = new Array<R>(items.length);
 let next = 0;
 const worker = async () => {
  while (next < items.length) {
   const i = next++;
   results[i] = await fn(items[i]);
  }
 };
 await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
 return results;
}

async function main() {
 const { maps, days, strategy, seeds, json } = parseCliArgs(process.argv.slice(2));
 const jobs = maps.flatMap(m => seeds.map(s => ({ map: m, seed: s })));
 if (jobs.length > 1) {
  const reports = await runPool(jobs, 6, ({ map, seed }) => new Promise<AutoplayReport>((resolve, reject) => {
   let out = '', err = '';
   const child = spawn(process.execPath, [...process.execArgv, process.argv[1], map, String(days), strategy, String(seed), '--json']);
   child.stdout.on('data', b => out += b);
   child.stderr.on('data', b => err += b);
   child.on('close', code => {
    if (code !== 0) reject(new Error(`autoplay ${map} seed=${seed} exited ${code}: ${err || out}`));
    else resolve(JSON.parse(out) as AutoplayReport);
   });
  }));
  if (json) console.log(JSON.stringify(reports));
  else {
   for (const r of reports) console.log(formatReport(r, strategy));
   console.log(formatAggregate(reports));
  }
  process.exit(0);
 }
 const [{ map, seed }] = jobs;
 const { city, sim } = freshCity(map, seed);
 const r = autoplay(city, sim, map, days, strategy, seed);
 if (json) process.stdout.write(JSON.stringify(r));
 else console.log(formatReport(r, strategy));
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
