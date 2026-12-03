// Prints density scenarios (#27): `npm run balance` (add `-- --seeds 5` to average more seeds, `--months 24` for longer runs, `--service-months` for the service-limited block).
import { commuteDistrict, densityScenario, fundingScenario, garbageScenario, loanScenario, runScenario, transitBalance, transitMonth, TRANSIT_POPULATIONS, TRANSIT_SETUPS, TRANSIT_SETUP_NAMES, type GarbageStrategy, type Housing, type MonthRow, type ScenarioOpts } from '../src/balance';
import { FUNDING_KEYS, fundingExpenseLabel } from '../src/funding';
import { step } from '../src/sim';
const arg = (k: string, d: number) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i+1]) || d : d; };
const seeds = arg('--seeds', 3), months = arg('--months', 12), serviceMonths = arg('--service-months', 24);
const f = (v: number, d = 0) => v.toFixed(d);
function printGrowth() {
 console.log('\n### 通勤与增长（#199；调整前基准：05e2437，同一布局、种子 7）');
 const { city, sim } = densityScenario('low', { maintainedGarbage: true });
 console.log('| 小城人口 | 第 1 月 | 第 2 月 | 第 3 月 | 第 4 月 | 第 5 月 | 第 6 月 |\n|---|---:|---:|---:|---:|---:|---:|');
 console.log('| 调整前 | 44 | 165 | 234 | 301 | 325 | 350 |');
 console.log(`| 调整后 | ${runScenario(city, sim, 6).map(r => r.pop).join(' | ')} |`);
 console.log('\n同一座 3,600 人的城：三个东西向通勤走廊，有公交时每个走廊设四站、六辆车。比较首日，人口和用地从同一状态起步。');
 console.log('| 版本 | 公交线 | 通勤(分) | 满意度 | 公交乘客/天 | 首日迁入名额 |\n|---|---:|---:|---:|---:|---:|');
 console.log('| 调整前 | 0 | 57.74 | 30.50% | 0 | 26 |\n| 调整前 | 3 | 47.50 | 30.79% | 588 | 26 |');
 for (const bus of [false, true]) {
  const { city, sim } = commuteDistrict(bus);
  step(city, sim);
  console.log(`| 调整后 | ${sim.lines.length} | ${f(sim.commute, 2)} | ${f(sim.happiness*100, 2)}% | ${sim.busRiders} | ${sim.migrants} |`);
 }
}
if (process.argv.includes('--growth-only')) { printGrowth(); process.exit(0); }
function printGarbage() {
 console.log('\n### 垃圾三策略：同一约 2400 人产业街区，种子 7，经营 12 个月（正常税率 / 预算，垃圾设施建设费已扣）');
 console.log('| 策略 | 期末人口 | 造价 | 垃圾月维护 | 最低月结余 | 第12月结余 | 全图污染 Σ | 产生/收运/处理 每天 | 填埋 每天/累计 | 木材/零件 每天 | 余热水电 |');
 console.log('|---|---:|---:|---:|---:|---:|---:|---|---|---|---:|');
 for (const [strategy,label] of [['landfill','只填埋'],['incinerator','焚烧'],['sorting','回收加分类']] as [GarbageStrategy,string][]) {
  const r=garbageScenario(strategy), last=r.rows.at(-1)!, min=Math.min(...r.rows.map(m=>m.income-m.upkeep));
  console.log(`| ${label} | ${last.pop} | ${r.cost} | ${r.wasteUpkeep} | ${min} | ${last.income-last.upkeep} | ${f(r.pollution,2)} | ${[r.generated,r.collected,r.processed].map(n=>f(n,1)).join('/')} | ${f(r.landfill,1)}/${f(r.fill)} | ${f(r.wood,1)}/${f(r.parts,1)} | ${f(r.power,1)} |`);
  if (min<=0 || last.pop<1800) throw new Error(`${label}: must keep a monthly surplus and a populated district`);
 }
}
if (process.argv.includes('--garbage-only')) { printGarbage(); process.exit(0); }
function printTransit() {
 console.log('\n### 公共交通：固定人口与用地的月度预测（#108）');
 console.log('同一网格城，西侧住宅、东侧就业；公交接驳，主干升级电车，再加地铁。固定占用率，不推进日历；月结余是财政抽屉的 30 日预测，非自然增长后的实结。');
 console.log('| 人口 | 方案 | 车辆 | 通勤人数 | 日乘客 | 换乘 | 分担率 | 平均通勤(分) | PCU·格 | 最大负荷 | 超容量路格 | 月维护 | 月票收 | 交通月净额 | 全城月结余预测 | 建设费 |');
 console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
 for (const population of TRANSIT_POPULATIONS) for (const setup of TRANSIT_SETUPS) {
  const r = transitBalance(population, setup);
  console.log(`| ${r.population} | ${TRANSIT_SETUP_NAMES[setup]} | ${r.vehicles} | ${f(r.commuters)} | ${f(r.riders)} | ${f(r.transfers)} | ${f(r.share*100, 1)}% | ${f(r.commute, 2)} | ${f(r.pcuTiles)} | ${f(r.peakLoad, 2)} | ${r.congested} | ${f(r.upkeep)} | ${f(r.fares)} | ${f(r.operatingNet)} | ${r.monthlyNet} | ${r.capital} |`);
 }
 console.log('\n### 公共交通：自然运行首月（每日样本平均，不固定入住率）');
 console.log('| 初始人口 | 方案 | 月末人口 | 平均通勤(分) | 日均乘客 | 日均换乘 | 实结月维护 | 实结月票收 | 全城实结月结余 |');
 console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|');
 for (const population of TRANSIT_POPULATIONS) for (const setup of TRANSIT_SETUPS) {
  const r = transitMonth(population, setup);
  console.log(`| ${r.population} | ${TRANSIT_SETUP_NAMES[setup]} | ${r.endPopulation} | ${f(r.commute, 2)} | ${f(r.riders, 1)} | ${f(r.transfers, 1)} | ${r.upkeep} | ${r.fares} | ${r.monthlyNet} |`);
 }
 console.log('\n### 公共交通：±10% 人口探针（固定人口预测，非额外通过条件）');
 console.log('| 人口 | 只有公交 | 加电车 | 加地铁 | 最佳方案 |\n|---|---:|---:|---:|---|');
 for (const population of [1800, 2200, 4500, 5500, 7200, 8800]) {
  const rows = TRANSIT_SETUPS.map(setup => transitBalance(population, setup));
  const winner = rows.reduce((a, b) => a.monthlyNet > b.monthlyNet ? a : b);
  console.log(`| ${population} | ${rows.map(r => r.monthlyNet).join(' | ')} | ${TRANSIT_SETUP_NAMES[winner.setup]} |`);
 }
}
if (process.argv.includes('--transit-only')) { printTransit(); process.exit(0); }
function printFunding() {
 console.log('\n### 补贴与经费：同一产业街区，默认档 vs 最高支出档（12 个月）');
 const base = fundingScenario(false), high = fundingScenario(true);
 console.log('| 建城月 | 默认月结余 | 最高支出档月结余 | 差额 |\n|---|---:|---:|---:|');
 for (const [i, net] of base.net.entries()) console.log(`| ${i+1} | ${net} | ${high.net[i]} | ${high.net[i]-net} |`);
 console.log('\n| 支出项目 | 12 个月累计 |\n|---|---:|');
 for (const k of FUNDING_KEYS) console.log(`| ${fundingExpenseLabel(k)} | ${high.spend[k]} |`);
 console.log('\n| 效果 | 默认 | 最高支出档 |\n|---|---:|---:|');
 for (const [key, name] of Object.entries({ bus: '公交日客流', tourists: '日游客', happiness: '平均满意度（0–1）', attendance: '节日到访', profit: '企业日利润', income: '家庭日收入', births: '年度出生' }) as [keyof Omit<typeof base, 'net' | 'spend'>, string][]) {
  console.log(`| ${name} | ${f(base[key], 2)} | ${f(high[key], 2)} |`);
 }
}
if (process.argv.includes('--funding-only')) { printFunding(); process.exit(0); }
const avg = (rows: MonthRow[], k: keyof MonthRow) => rows.reduce((t, r) => t+r[k], 0)/rows.length;
const run = (h: Housing, o: ScenarioOpts, m: number) => Array.from({ length: seeds }, (_, i) => { const { city, sim } = densityScenario(h, { ...o, seed: 7+i*11 }); return runScenario(city, sim, m)[m-1]; });
const head = '| 类型 | 人口 | 岗位 | 就业 | 待业 | 通勤(分) | 满意度 | 水电负荷 | 小学负荷 | 诊所负荷 | 资金 | 月收入 | 平均层数 | 入住率 | 废弃 | 食物满足 | 日用品满足 | 电器满足 | 进口 | 出口 | 月结余 | 游客/天 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
const line = (name: string, r: MonthRow[]) => `| ${name} | ${f(avg(r, 'pop'))} | ${f(avg(r, 'jobs'))} | ${f(avg(r, 'employed'))} | ${f(avg(r, 'jobless'))} | ${f(avg(r, 'commute'), 1)} | ${f(avg(r, 'happiness')*100)}% | ${f(avg(r, 'utility')*100)}% | ${f(avg(r, 'school')*100)}% | ${f(avg(r, 'clinic')*100)}% | ${f(avg(r, 'money'))} | ${f(avg(r, 'income'))} | ${f(avg(r, 'floors'), 1)} | ${f(avg(r, 'occ')*100)}% | ${f(avg(r, 'removed'), 1)} | ${f(avg(r, 'fed')*100)}% | ${f(avg(r, 'daily')*100)}% | ${f(avg(r, 'appl')*100)}% | ${f(avg(r, 'imports'))} | ${f(avg(r, 'exports'))} | ${f(avg(r, 'income')-avg(r, 'upkeep'))} | ${f(avg(r, 'tourists'), 1)} |`;
printGrowth();
console.log('\n密度比较采用充足垃圾维护：150% 垃圾预算、现有产业后街增设三个站点；不改变道路或住宅分区。');
for (const [title, o] of [['同条件', { maintainedGarbage: true }], ['加一条后街', { extraRoad: true, maintainedGarbage: true }]] as [string, ScenarioOpts][]) {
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
import { industryScenario, oldSaveTax, industryDistrict, ageScenario, type IndustryPlan } from '../src/balance';
import type { City } from '../src/core';
import type { SimState } from '../src/sim';
import { openDemo, newState } from '../src/sim';
const indMonths = arg('--industry-months', 6);
const IND_NAME: Record<IndustryPlan, string> = { imports: '纯进口（没有农田、林场、工坊）', self: '完全自给（农田、林场、工坊、科技园）', cut: '自给，但不通城外（没有零件）', cutNoWood: '不通城外，也没有林场' };
console.log(`\n### 产业链：约 2000 人的街区（${seeds} 个种子平均，第 ${indMonths} 个月末）\n${head}`);
for (const p of ['imports', 'self', 'cut', 'cutNoWood'] as IndustryPlan[]) console.log(line(IND_NAME[p], Array.from({ length: seeds }, (_, i) => industryScenario(p, indMonths, 7+i*11).rows[indMonths-1])));
// Wages (#103 step 3): the same districts' money. Tax and its residential part (last month), what the old rule (by head and by
// job) charges the same city, residents' daily income, shops' and workshops' daily profit, and goods found but not paid for.
const mhead = '| 方案 | 月税收 | 其中住宅税 | 旧算法（同一座城） | 居民日收入 | 店铺和工厂日利润 | 买不起（件/天） | 月结余 |\n|---|---|---|---|---|---|---|---|';
const mline = (name: string, r: MonthRow[]) => `| ${name} | ${f(avg(r, 'tax'))} | ${f(avg(r, 'taxR'))} | ${f(avg(r, 'oldTax'))} | ${f(avg(r, 'earn'))} | ${f(avg(r, 'profit'))} | ${f(avg(r, 'noAfford'))} | ${f(avg(r, 'income')-avg(r, 'upkeep'))} |`;
console.log(`\n### 产业链的钱：工资、税和利润（${seeds} 个种子平均，第 ${indMonths} 个月末）\n${mhead}`);
for (const p of ['imports', 'self', 'cut', 'cutNoWood'] as IndustryPlan[]) console.log(mline(IND_NAME[p], Array.from({ length: seeds }, (_, i) => industryScenario(p, indMonths, 7+i*11).rows[indMonths-1])));
// Tax on income against the old rule (#103 step 3): the same city, months 3–12 summed (the first two are a new district filling
// up), and month 12 on its own.
{
 const calRuns: [string, () => { city: City; sim: SimState }][] = [['示例街区', () => ({ city: openDemo(), sim: newState(7) })], ...(['low', 'medium', 'high', 'mixed'] as Housing[]).map(h => [`密度 · ${h}`, () => densityScenario(h, { seed: 7 })] as [string, () => { city: City; sim: SimState }])];
 console.log(`\n### 按收入收税：和旧算法比（同一座城，种子 7，第 3–12 个月合计）\n| 城市 | 新税收 | 旧算法 | 差 | 第 12 个月 新 / 旧 |\n|---|---|---|---|---|`);
 for (const [name, make] of calRuns) {
  const { city, sim } = make(), rows = runScenario(city, sim, 12).slice(2), now = rows.reduce((t, r) => t+r.tax, 0), then = rows.reduce((t, r) => t+r.oldTax, 0);
  console.log(`| ${name} | ${f(now)} | ${f(then)} | ${now >= then ? '+' : ''}${f((now/then-1)*100, 1)}% | ${f(rows.at(-1)!.tax)} / ${f(rows.at(-1)!.oldTax)} |`);
 }
 console.log('\n旧存档（第 45 天读入，账本从空开始）：读入后第一个月的税收，和旧算法在读入当天、月末的数字比');
 for (const [name, make] of [['示例街区', () => ({ city: openDemo(), sim: newState(7) })], ['产业街区（纯进口）', () => industryDistrict('imports')], ['密度 · high', () => densityScenario('high', { seed: 7 })]] as [string, () => { city: City; sim: SimState }][]) {
  const r = oldSaveTax(make); console.log(`- ${name}：${r.first}，旧算法 ${f(r.atLoad)} → ${f(r.atEnd)}（差 ${f((r.first/r.atEnd-1)*100, 1)}%）`);
 }
}

{
 const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
 console.log('\n### 年龄结构 20 年跟踪：约 2,000 人街区（有小学 vs 无小学，每年 3 月 1 日结算后）');
 for (const withSchool of [true, false]) {
  const rows = ageScenario({ withSchool, years: 20 });
  console.log(`\n${withSchool ? '有小学覆盖' : '无小学覆盖'}：\n| 年份 | 人口 | 满意度 | 儿童 | 成年 | 老人 | 出生 | 长大 | 老人离开 |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|`);
  for (const r of rows) {
   console.log(`| 第 ${r.year} 年 | ${r.pop} | ${pct(r.happy)} | ${pct(r.children)} | ${pct(r.adults)} | ${pct(r.seniors)} | +${r.births} | ${r.grewUp} | -${r.left} |`);
  }
 }
}

// # --- #112 step 2: credit treasury loan calibration ---
{
 console.log('\n# --- #112 step 2: credit treasury loan calibration ---');
 const res = loanScenario();
 console.log('\n### 场景 A：12 个月对照（约 2,000 人街区 · 不借 vs 借 1 笔小额 ¥5,000）');
 console.log('| 方案 | 借入本金 | 借入时授信 | 跟踪月数 | 期末人口 | 期末资金 | 期末授信 | 剩余贷款 | 累计利息 | 累计还本 | 紧缩月数 | 按期结清 |');
 console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|');
 const rowA = (label: string, r: typeof res.scenarioA.baseline) =>
  `| ${label} | ${r.borrowedPrincipal} | ${r.creditLimitAtBorrow} | ${r.months} | ${r.pop} | ${r.money} | ${r.creditLimit} | ${r.loansLeft} | ${r.totalInterest} | ${r.totalPrincipalRepaid} | ${r.austerityMonths} | ${r.clearedWithinTerm ? '是' : '否'} |`;
 console.log(rowA('对照组（不借款）', res.scenarioA.baseline));
 console.log(rowA('试验组（借小额）', res.scenarioA.borrowSmall));

 console.log('\n### 场景 B：满额授信承压测试（约 2,000 人街区 · 3 个月预热后借满授信，跟踪 36 个月）');
 console.log('| 方案 | 借入本金 | 借入时授信 | 跟踪月数 | 期末人口 | 期末资金 | 期末授信 | 剩余贷款 | 累计利息 | 累计还本 | 紧缩月数 | 无紧缩且结清 |');
 console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|:---:|');
 const rB = res.scenarioB;
 console.log(`| 借满额度（${rB.borrowedTiers.join('+')}） | ${rB.borrowedPrincipal} | ${rB.creditLimitAtBorrow} | ${rB.months} | ${rB.pop} | ${rB.money} | ${rB.creditLimit} | ${rB.loansLeft} | ${rB.totalInterest} | ${rB.totalPrincipalRepaid} | ${rB.austerityMonths} | ${rB.clearedWithinTerm && !rB.austerityTriggered ? '是' : '否'} |`);
}

printFunding();
printGarbage();
printTransit();
