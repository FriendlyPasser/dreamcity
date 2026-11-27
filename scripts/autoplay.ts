// Auto build, headless (#262): a fresh city runs with only 自动建设 on, one autoStep a day like the toolbar button, and the
// report says where it stalled and which unlocked features it never used. `npm run autoplay -- <preset> <days> [strategy]`.
import { createNew } from '../src/terrain';
import { newState, step, utilitySupply, serviceBudget, type Analysis, type SimState } from '../src/sim';
import { spawn } from 'node:child_process';
import { applyEdit, type Edit } from '../src/edits';
import { autoStep, AUTO_BUILD_STRATEGIES, type AutoBuildStrategy } from '../src/autobuild';
import { skipReasons } from '../src/autobuildneeds';
import { MILESTONES, canUse, type Unlock } from '../src/progress';
import { createChallenge, startChallenge, challengeById, CHALLENGES, type ChallengeId } from '../src/challenges';
import { census, computeDemand } from '../src/sim';
import { levelFor } from '../src/progress';
import type { City, Preset } from '../src/core';

const WHY: Record<string, string> = { cash: '钱不够', surplus: '月结余养不起维护费', site: '找不到能建的位置' };
export const EXEMPT_STALLS = ['资金不足', '挑战规则不允许', '等待生长'];
const UNLOCKS = [...new Set(MILESTONES.flatMap(m => m.unlocks))] as Unlock[];
// Everything else the city can do; available from day one unless listed in `needs`.
const OTHER = ['zone:1', 'zone:2', 'zone:3', 'zone:4', 'zone:5', 'zone:6', 'zone:7', 'zone:8', 'zone:9', 'road', 'road:avenue', 'bridge', 'expand',
 'lane', 'taxes', 'budget', 'funding', 'borrow', 'repay', 'sorting', 'landfillPark', 'event', 'storyChoice', 'installments', 'vehicles'] as const;
const NEEDS: Partial<Record<typeof OTHER[number], Unlock>> = { 'zone:5': 'tower', lane: 'bus', vehicles: 'bus', sorting: 'recycler', landfillPark: 'landfill' };

export function featuresOf(e: Edit, msg = ''): string[] {
 switch (e.t) {
  case 'service': return [e.kind, ...(e.installments ? ['installments'] : [])];
  case 'zone': return [`zone:${e.z}`, ...(e.z === 5 ? ['tower'] : [])];
  case 'road': return [e.level === 3 ? 'road:avenue' : 'road', ...(msg.includes('是桥') ? ['bridge'] : [])];
  case 'stop': return [e.mode ?? 'bus'];
  case 'line': return [e.line.mode ?? 'bus'];
  case 'track': return ['tram'];
  case 'tunnel': return ['metro'];
  default: return [e.t];
 }
}

export type Stall = { reason: string; from: number; days: number };
export type AutoplayReport = {
 map: string; days: number; pop: number; milestone: string; money: number; happiness: number;
 quarters: string[]; stalls: Stall[]; worstStall: Stall | null; utilityShortDays: number; failedEdits: number; failures: string[];
 usage: Record<string, number>; unused: string[]; why: Record<string, string>; locked: string[];
};

export function autoplay(city: City, sim: SimState, map: string, days: number, strategy: AutoBuildStrategy = 'standard'): AutoplayReport {
 const usage: Record<string, number> = {}, stalls: Stall[] = [], quarters: string[] = [], failures: string[] = [];
 let open: Stall | null = null, utilityShortDays = 0, failedEdits = 0, a: Analysis | undefined;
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
 const all = [...UNLOCKS, ...OTHER];
 const worstStall = stalls.filter(s => !EXEMPT_STALLS.includes(s.reason)).sort((a, b) => b.days-a.days)[0] ?? null;
 return {
  map, days, pop: sim.pop, milestone: MILESTONES[sim.milestone].name, money: Math.round(sim.money), happiness: +sim.happiness.toFixed(2),
  quarters, stalls: stalls.filter(s => s.days > 1), worstStall, utilityShortDays, failedEdits, failures, usage,
  unused: all.filter(f => unlocked(f) && !usage[f]), locked: all.filter(f => !unlocked(f)),
  why: Object.fromEntries(all.filter(f => unlocked(f) && !usage[f]).map(f => [f, WHY[skipReasons(city).get(f) ?? ''] ?? '没有触发'])),
 };
}

export function freshCity(map: string): { city: City; sim: SimState } {
 if (challengeById(map as ChallengeId)) {
  const city = createChallenge(map as ChallengeId), sim = newState(1), k = census(city);
  sim.demand = computeDemand(k, sim.taxes, sim.happiness); sim.milestone = levelFor(k.pop); sim.tutorial = 99;
  startChallenge(sim, map as ChallengeId);
  return { city, sim };
 }
 const city = createNew(undefined, { preset: map as Preset, seed: 1 }), sim = newState(1);
 sim.tutorial = 99;
 return { city, sim };
}

async function main() {
 const [map = 'plain', days = '3600', strategy = 'standard'] = process.argv.slice(2);
 if (!AUTO_BUILD_STRATEGIES.includes(strategy as AutoBuildStrategy)) throw new Error(`strategy: ${AUTO_BUILD_STRATEGIES.join(' | ')}`);
 const maps = map === 'all' ? ['plain', 'valley', 'bay', 'terrace'] : map === 'challenges' ? CHALLENGES.map(c => c.id) : [map];
 // Several maps run side by side, one process each, and print in order.
 if (maps.length > 1) {
  const runs = maps.map(m => new Promise<string>(done => {
   let out = '';
   const child = spawn(process.execPath, [...process.execArgv, process.argv[1], m, days, strategy]);
   child.stdout.on('data', b => out += b); child.stderr.on('data', b => out += b);
   child.on('close', () => done(out));
  }));
  for (const out of await Promise.all(runs)) process.stdout.write(out);
  process.exit(0);
 }
 for (const m of maps) {
  const { city, sim } = freshCity(m), r = autoplay(city, sim, m, +days, strategy as AutoBuildStrategy);
  console.log(`\n## ${m} · ${r.days} 天 · ${strategy}`);
  for (const q of r.quarters) console.log(q);
  console.log(`结果 人口 ${r.pop}（${r.milestone}） 资金 ${r.money} 幸福 ${r.happiness} 缺水电 ${r.utilityShortDays} 天 失败 ${r.failedEdits} 次`);
  console.log(`停住 ${r.stalls.map(s => `${s.reason}@d${s.from}×${s.days}`).join('，') || '无'}`);
  for (const f of r.failures) console.log(`失败 ${f}`);
  console.log(`最长停住 ${r.worstStall ? `${r.worstStall.reason} ${r.worstStall.days} 天` : '无'}`);
  console.log(`用过 ${Object.entries(r.usage).map(([k, v]) => `${k}×${v}`).join(' ')}`);
  console.log(`已解锁未用 ${r.unused.map(f => `${f}（${r.why[f]}）`).join(' ') || '无'}`);
  console.log(`未解锁 ${r.locked.join(' ') || '无'}`);
 }
}
if (import.meta.url === `file://${process.argv[1]}`) void main();
