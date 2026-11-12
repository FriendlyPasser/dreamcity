// Prints density scenarios (#27): `npm run balance` (add `-- --seeds 5` to average more seeds, `--months 24` for longer runs, `--service-months` for the service-limited block).
import { densityScenario, runScenario, type Housing, type MonthRow, type ScenarioOpts } from '../src/balance';
const arg = (k: string, d: number) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i+1]) || d : d; };
const seeds = arg('--seeds', 3), months = arg('--months', 12), serviceMonths = arg('--service-months', 24);
const f = (v: number, d = 0) => v.toFixed(d);
const avg = (rows: MonthRow[], k: keyof MonthRow) => rows.reduce((t, r) => t+r[k], 0)/rows.length;
const run = (h: Housing, o: ScenarioOpts, m: number) => Array.from({ length: seeds }, (_, i) => { const { city, sim } = densityScenario(h, { ...o, seed: 7+i*11 }); return runScenario(city, sim, m)[m-1]; });
const head = '| 类型 | 人口 | 岗位 | 就业 | 待业 | 通勤(分) | 满意度 | 水电负荷 | 小学负荷 | 诊所负荷 | 资金 | 月收入 | 平均层数 | 入住率 | 废弃 | 食物满足 | 日用品满足 | 电器满足 | 进口 | 出口 | 月结余 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
const line = (name: string, r: MonthRow[]) => `| ${name} | ${f(avg(r, 'pop'))} | ${f(avg(r, 'jobs'))} | ${f(avg(r, 'employed'))} | ${f(avg(r, 'jobless'))} | ${f(avg(r, 'commute'), 1)} | ${f(avg(r, 'happiness')*100)}% | ${f(avg(r, 'utility')*100)}% | ${f(avg(r, 'school')*100)}% | ${f(avg(r, 'clinic')*100)}% | ${f(avg(r, 'money'))} | ${f(avg(r, 'income'))} | ${f(avg(r, 'floors'), 1)} | ${f(avg(r, 'occ')*100)}% | ${f(avg(r, 'removed'), 1)} | ${f(avg(r, 'fed')*100)}% | ${f(avg(r, 'daily')*100)}% | ${f(avg(r, 'appl')*100)}% | ${f(avg(r, 'imports'))} | ${f(avg(r, 'exports'))} | ${f(avg(r, 'income')-avg(r, 'upkeep'))} |`;
for (const [title, o] of [['同条件', {}], ['加一条后街', { extraRoad: true }]] as [string, ScenarioOpts][]) {
 console.log(`\n### ${title}（${seeds} 个种子平均，第 ${months} 个月末）\n${head}`);
 for (const h of ['low', 'medium', 'high', 'mixed'] as Housing[]) console.log(line(h, run(h, o, months)));
}
console.log(`\n### 服务受限：大道两侧都是住宅、只有一所小学和诊所（${seeds} 个种子平均，第 ${serviceMonths} 个月末），以及加建后\n${head}`);
for (const h of ['medium', 'high'] as Housing[]) {
 console.log(line(h, run(h, { twoSided: true, extraRoad: true }, serviceMonths)));
 console.log(line(`${h}+小学+诊所`, run(h, { twoSided: true, extraRoad: true, extra: ['school', 'clinic'] }, serviceMonths)));
}
// Food chain (#53): imports only / self-sufficient / no workshops / cut off from the map edge.
import { foodScenario, cutOff, type FoodPlan } from '../src/balance';
const FOOD_NAME: Record<FoodPlan, string> = { imports: '只有住宅和商店（靠进口）', self: '农田 + 工坊 + 商店', noMill: '有农田、没有工坊', cut: '全链条，半年后断开出入口' };
console.log(`\n### 食物产业链（${seeds} 个种子平均，第 ${months} 个月末）\n${head}`);
for (const p of ['imports', 'self', 'noMill', 'cut'] as FoodPlan[]) console.log(line(FOOD_NAME[p], Array.from({ length: seeds }, (_, i) => { const { city, sim } = foodScenario(p, 7+i*11); if (p !== 'cut') return runScenario(city, sim, months)[months-1]; const half = months>>1; runScenario(city, sim, half); cutOff(city); return runScenario(city, sim, months-half)[months-half-1]; })));
// Large facilities (#78): the same district served by small facilities only, large ones only, or a mix picked by gain per
// upkeep; placed greedily until each service reaches a mean coverage of 60% with no overload. Then 6 months of play.
import { facilityScenario, SERVED_TARGET, type FacilityPlan, type FacilityRow } from '../src/balance';
const PLAN_NAME: Record<FacilityPlan, string> = { small: '只用小设施', large: '只用大型设施', mixed: '混合（按每元维护的收益挑）' };
const facMonths = arg('--facility-months', 6);
const fhead = '| 方案 | 居民 | 设施（大型） | 造价 | 月维护 | 每千人月维护 | 占地（格） | 治安 / 消防 / 教育 / 医疗 / 公园 | 超负荷 | 满意度 | 地价 | 水电负荷 | 6 个月后人口 / 满意度 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|';
const pc = (v: number) => `${f(v*100)}%`;
const fline = (r: FacilityRow) => `| ${PLAN_NAME[r.plan]} | ${r.pop} | ${r.facilities}（${r.large}） | ¥${r.cost.toLocaleString('zh-CN')} | ¥${r.upkeep.toLocaleString('zh-CN')} | ¥${f(r.upkeep/r.pop*1000)} | ${r.tiles} | ${[r.served.police, r.served.fire, r.served.school, r.served.clinic, r.served.park].map(pc).join(' / ')} | ${r.overloaded} | ${pc(r.happiness)} | ${pc(r.landValue)} | ${pc(r.utility)} | ${r.popAfter} / ${pc(r.happinessAfter)} |`;
for (const [title, blocks] of [['约 8000 人（7×7 街区）', 7], ['约 2600 人（4×4 街区）', 4]] as const) {
 const rows = (['small', 'large', 'mixed'] as FacilityPlan[]).map(p => facilityScenario(blocks, p, facMonths));
 console.log(`\n### 大型设施：${title}，每项服务平均覆盖到 ${pc(SERVED_TARGET)} 且不超负荷为止\n${fhead}`);
 for (const r of rows) console.log(fline(r));
 console.log(''); for (const r of rows) console.log(`- ${PLAN_NAME[r.plan]}：${r.kinds}`);
}
// Industry chains (#103 step 2): a ~2000-resident district on pure imports, self-sufficient, and the self-sufficient one cut off
// from the map edge (no parts: no appliances) and also without forestry (no daily goods either).
import { industryScenario, oldSaveRun, industryDistrict, type IndustryPlan } from '../src/balance';
import { openDemo, newState } from '../src/sim';
import { playWishes } from './wishplay';
const indMonths = arg('--industry-months', 6);
const IND_NAME: Record<IndustryPlan, string> = { imports: '纯进口（没有农田、林场、工坊）', self: '完全自给（农田、林场、工坊、科技园）', cut: '自给，但不通城外（没有零件）', cutNoWood: '不通城外，也没有林场' };
console.log(`\n### 产业链：约 2000 人的街区（${seeds} 个种子平均，第 ${indMonths} 个月末）\n${head}`);
for (const p of ['imports', 'self', 'cut', 'cutNoWood'] as IndustryPlan[]) console.log(line(IND_NAME[p], Array.from({ length: seeds }, (_, i) => industryScenario(p, indMonths, 7+i*11).rows[indMonths-1])));
// The standard opening (wishes' scripted player, #82): new needs must not keep an empty lot from becoming a town.
{ const { rows } = playWishes(12); console.log(`\n### 标准开局：从空地开始的脚本玩家（每月末人口 / 阶段）\n${rows.map(r => `${r.month} 月 ${r.pop}（${r.milestone}）`).join(' · ')}`); }
// Old saves: loaded on day 30, then 4 months; ramp is what loading does.
console.log('\n### 旧存档读入后（第 30 天读入，之后每月末人口 · 最后满意度）');
for (const [name, make] of [['示例街区', () => ({ city: openDemo(), sim: newState(7) })], ['密集街区（2000 人，不通城外）', () => industryDistrict('cutNoWood')]] as const)
 for (const mode of ['ramp', 'full', 'none'] as const) { const r = oldSaveRun(make as () => ReturnType<typeof industryDistrict>, mode); console.log(`- ${name} · ${{ ramp: '90 天缓冲', full: '不缓冲', none: '没有新需求' }[mode]}：${r.pops.join(' → ')} · ${f(r.moods.at(-1)!*100, 1)}%`); }
