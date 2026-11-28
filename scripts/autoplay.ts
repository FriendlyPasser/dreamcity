// Auto build, headless (#262, #264): a fresh city runs with only 自动建设 on, one autoStep a day like the toolbar button, and the
// report says where it stalled and which unlocked features it never used.
// Usage: `npm run autoplay -- <preset|all|challenges> <days> [strategy] [seeds]`.
import { createNew } from '../src/terrain';
import { newState, step, utilitySupply, serviceBudget, census, computeDemand, type Analysis, type SimState } from '../src/sim';
import { spawn } from 'node:child_process';
import { applyEdit, type Edit } from '../src/edits';
import { autoStep, AUTO_BUILD_STRATEGIES, type AutoBuildStrategy } from '../src/autobuild';
import { skipReasons, type SkipReason } from '../src/autobuildneeds';
import { MILESTONES, canUse, levelFor, type Unlock } from '../src/progress';
import { createChallenge, startChallenge, challengeById, CHALLENGES, type ChallengeId } from '../src/challenges';
import type { City, Preset } from '../src/core';

export const EXEMPT_STALLS = ['资金不足', '挑战规则不允许', '等待生长'];
const UNLOCKS = [...new Set(MILESTONES.flatMap(m => m.unlocks))] as Unlock[];
// Everything else the city can do; available from day one unless listed in `needs`.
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
    case 'landValueMin': return `条件不满足（住宅地价 ${h} >= 低密阈值 ${n}）`;
    case 'noClaims': return '条件不满足（扩张名额已用完）';
    case 'openLandLeft': return '条件不满足（已开放区尚有可建空地）';
    case 'noBridgeNeed': return '条件不满足（无需跨水架桥）';
    case 'paidCash': return '条件不满足（现金充足，未触发分期）';
    case 'installmentGate': return `条件不满足（可用资金 ¥${h} < 0 或分期已满）`;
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
export type AutoplayReport = {
 map: string; seed: number; days: number; pop: number; milestone: string; money: number; happiness: number;
 quarters: string[]; stalls: Stall[]; worstStall: Stall | null; utilityShortDays: number; failedEdits: number; failures: string[];
 usage: Record<string, number>; unused: string[]; why: Record<string, string>; locked: string[];
};

export function autoplay(city: City, sim: SimState, map: string, days: number, strategy: AutoBuildStrategy = 'standard', seed = 1): AutoplayReport {
 const usage: Record<string, number> = {}, stalls: Stall[] = [], quarters: string[] = [], failures: string[] = [];
 let open = null as Stall | null, utilityShortDays = 0, failedEdits = 0, a: Analysis | undefined;
 for (let d = 0; d < days; d++) {
  // Like the game: auto build reads the analysis the last day's step made (the worker's snapshot), not a fresh one.
  const r = autoStep(city, sim, strategy, a);
  if ('pause' in r) {
   if (open?.reason === r.pause) open.days++;
   else { open = { reason: r.pause, from: sim.day, days: 1 }; stalls.push(open); }
  } else {
   open = null;
   const res = applyEdit(city, sim, r.edit);
   if (res.ok) for (const f of featuresOf(r.edit, res.msg)) usage[f] = (usage[f] ?? 0)+1;
   else { failedEdits++; failures.push(`d${sim.day} ${JSON.stringify(r.edit)} ${res.msg ?? ''}`); }
  }
  a = step(city, sim).analysis;
  const u = utilitySupply(city, serviceBudget(sim, 'utility'));
  if (u.capacity < u.demand) utilityShortDays++;
  if (sim.day%90 === 0) quarters.push(`d${sim.day} 人口 ${sim.pop} 资金 ${Math.round(sim.money)} 水电 ${u.demand}/${u.capacity} 幸福 ${sim.happiness.toFixed(2)} 需求 ${['r', 'c', 'i'].map(k => k+(sim.demand as Record<string, number>)[k].toFixed(2)).join(' ')}`);
 }
 const unlocked = (f: string) => UNLOCKS.includes(f as Unlock) ? canUse(sim, f as Unlock) : !NEEDS[f as keyof typeof NEEDS] || canUse(sim, NEEDS[f as keyof typeof NEEDS]!);
 const worstStall = stalls.filter(s => !EXEMPT_STALLS.includes(s.reason)).sort((a, b) => b.days-a.days)[0] ?? null;
 const skips = skipReasons(city);
 return {
  map, seed, days, pop: sim.pop, milestone: MILESTONES[sim.milestone].name, money: Math.round(sim.money), happiness: +sim.happiness.toFixed(2),
  quarters, stalls: stalls.filter(s => s.days > 1), worstStall, utilityShortDays, failedEdits, failures, usage,
  unused: ALL_FEATURES.filter(f => unlocked(f) && !usage[f]), locked: ALL_FEATURES.filter(f => !unlocked(f)),
  why: Object.fromEntries(ALL_FEATURES.filter(f => unlocked(f) && !usage[f]).map(f => [f, formatSkip(skips.get(f))])),
 };
}

export function freshCity(map: string, seed = 1): { city: City; sim: SimState } {
 if (challengeById(map as ChallengeId)) {
  const city = createChallenge(map as ChallengeId), sim = newState(1), k = census(city);
  sim.demand = computeDemand(k, sim.taxes, sim.happiness); sim.milestone = levelFor(k.pop); sim.tutorial = 99;
  startChallenge(sim, map as ChallengeId);
  return { city, sim };
 }
 const city = createNew(undefined, { preset: map as Preset, seed }), sim = newState(seed);
 sim.tutorial = 99;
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

export type MapAggregate = { map: string; pops: number[]; medianPop: number; maxStallDays: number; maxUtilityShortDays: number; failedEdits: number };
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
  return {
   map: m,
   pops,
   medianPop: median(pops),
   maxStallDays: Math.max(0, ...rs.map(r => r.worstStall?.days ?? 0)),
   maxUtilityShortDays: Math.max(0, ...rs.map(r => r.utilityShortDays)),
   failedEdits: rs.reduce((s, r) => s + r.failedEdits, 0),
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
 lines.push(`结果 人口 ${r.pop}（${r.milestone}） 资金 ${r.money} 幸福 ${r.happiness} 缺水电 ${r.utilityShortDays} 天 失败 ${r.failedEdits} 次`);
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
  lines.push(`${row.map}: 人口 [${row.pops.join(', ')}] 中位数 ${row.medianPop} · 最长停住 ${row.maxStallDays} 天 · 最高缺水电 ${row.maxUtilityShortDays} 天 · 失败 ${row.failedEdits} 次`);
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
  for (const r of reports) console.log(formatReport(r, strategy));
  console.log(formatAggregate(reports));
  process.exit(0);
 }
 const [{ map, seed }] = jobs;
 const { city, sim } = freshCity(map, seed);
 const r = autoplay(city, sim, map, days, strategy, seed);
 if (json) process.stdout.write(JSON.stringify(r));
 else console.log(formatReport(r, strategy));
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
