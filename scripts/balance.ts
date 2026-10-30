// Prints density scenarios (#27): `npm run balance` (add `-- --seeds 5` to average more seeds, `--months 24` for longer runs, `--service-months` for the service-limited block).
import { densityScenario, runScenario, type Housing, type MonthRow, type ScenarioOpts } from '../src/balance';
const arg = (k: string, d: number) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i+1]) || d : d; };
const seeds = arg('--seeds', 3), months = arg('--months', 12), serviceMonths = arg('--service-months', 24);
const f = (v: number, d = 0) => v.toFixed(d);
const avg = (rows: MonthRow[], k: keyof MonthRow) => rows.reduce((t, r) => t+r[k], 0)/rows.length;
const run = (h: Housing, o: ScenarioOpts, m: number) => Array.from({ length: seeds }, (_, i) => { const { city, sim } = densityScenario(h, { ...o, seed: 7+i*11 }); return runScenario(city, sim, m)[m-1]; });
const head = '| 类型 | 人口 | 岗位 | 就业 | 待业 | 通勤(分) | 满意度 | 水电负荷 | 小学负荷 | 诊所负荷 | 资金 | 月收入 | 平均层数 | 入住率 | 废弃 | 食物满足 | 进口 | 出口 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
const line = (name: string, r: MonthRow[]) => `| ${name} | ${f(avg(r, 'pop'))} | ${f(avg(r, 'jobs'))} | ${f(avg(r, 'employed'))} | ${f(avg(r, 'jobless'))} | ${f(avg(r, 'commute'), 1)} | ${f(avg(r, 'happiness')*100)}% | ${f(avg(r, 'utility')*100)}% | ${f(avg(r, 'school')*100)}% | ${f(avg(r, 'clinic')*100)}% | ${f(avg(r, 'money'))} | ${f(avg(r, 'income'))} | ${f(avg(r, 'floors'), 1)} | ${f(avg(r, 'occ')*100)}% | ${f(avg(r, 'removed'), 1)} | ${f(avg(r, 'fed')*100)}% | ${f(avg(r, 'imports'))} | ${f(avg(r, 'exports'))} |`;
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
