#!/usr/bin/env npx tsx
// `npm run perf` — Node baseline for #29. Prints markdown tables; re-run after #26/#27 land to compare.
import { hostname } from 'node:os';
import { cpus, totalmem, arch } from 'node:os';
import { measureSim, measureBreakdown, measurePaths, measureTextureKeys, measureCacheChurn, loadScenario, type ScenarioName } from '../src/perf.ts';

const names: ScenarioName[] = ['demo', 'mixed', 'real', 'stress', 'bus', 'multimodal'];
const cpu = cpus()[0]?.model?.trim() ?? 'unknown';
const mem = (totalmem() / 1e9).toFixed(1);
const when = new Date().toISOString();

console.log(`# 性能基线（自动）\n`);
console.log(`- 时间：${when}`);
console.log(`- 主机：${hostname()} · ${arch()} · ${cpu} · ${mem} GB`);
console.log(`- 运行时：Node ${process.version}（不含浏览器渲染 / WebGL）`);
console.log(`- 脚本：\`scripts/perf.ts\` / \`src/perf.ts\``);
console.log(`- 样本：预热 10 天，采样 40 天；寻路 200 次\n`);
console.log('- multimodal：每个单日样本重置到相同 5000 人快照并预分析，重置不计时；避免自然流失把换乘负载变成空线。其它场景仍连续运行。\n');

console.log(`## 场景规模\n`);
console.log(`| 场景 | 建筑 | 人口 | 岗位 |`);
console.log(`|---|---:|---:|---:|`);
for (const name of names) {
  const s = loadScenario(name);
  console.log(`| ${s.label} | ${s.city.buildings.size} | ${s.sim.pop} | ${s.sim.jobs} |`);
}

console.log(`\n## 单日模拟（ms）\n`);
console.log(`| 场景 | step p50 / p95 | analyze p50 / p95 | host.advance p50 / p95 | 快照发布 p50 / p95 | mirror合并 p50 | 快照里的建筑 | 分析缓冲 |`);
console.log(`|---|---|---|---|---|---:|---:|---:|`);
for (const name of names) {
  const m = measureSim(name);
  const mb = (m.snap.analysisBytes / 1e6).toFixed(2);
  console.log(`| ${name} | ${m.step.p50} / ${m.step.p95} | ${m.analyze.p50} / ${m.analyze.p95} | ${m.advance.p50} / ${m.advance.p95} | ${m.publish.p50} / ${m.publish.p95} | ${m.merge.p50} | ${m.snap.buildings} | ${mb} MB |`);
}

console.log(`\n## analyze 分项 p50（ms，无缓存 / 缓存）\n`);
console.log(`| 场景 | roads | services | utility | stamps | transit | shore | chains1 | traffic | chains2 | total |`);
console.log(`|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|`);
for (const name of ['real', 'stress', 'bus'] as ScenarioName[]) {
  const off = measureBreakdown(name, false), on = measureBreakdown(name, true);
  const f = (a: number, b: number) => `${a} / ${b}`;
  console.log(`| ${name} | ${f(off.roads.p50, on.roads.p50)} | ${f(off.services.p50, on.services.p50)} | ${f(off.utility.p50, on.utility.p50)} | ${f(off.stamps.p50, on.stamps.p50)} | ${f(off.transit.p50, on.transit.p50)} | ${f(off.shore.p50, on.shore.p50)} | ${f(off.chains1.p50, on.chains1.p50)} | ${f(off.traffic.p50, on.traffic.p50)} | ${f(off.chains2.p50, on.chains2.p50)} | ${f(off.total.p50, on.total.p50)} |`);
}

console.log(`\n## 车辆寻路 findPath（ms / 次）\n`);
console.log(`| 场景 | trips | 无缓存 p50 / p95 | 有缓存 p50 / p95 | 命中 |`);
console.log(`|---|---:|---|---|---:|`);
for (const name of names) {
  const m = measurePaths(name);
  console.log(`| ${name} | ${m.trips} | ${m.uncached.p50} / ${m.uncached.p95} | ${m.cached.p50} / ${m.cached.p95} | ${m.hits} |`);
}

console.log(`\n## 纹理键（四季合计，换城回收）\n`);
for (const name of names) {
  const t = measureTextureKeys(name);
  console.log(`- **${name}**：${t.buildings} 栋 → 单季键 ${t.keysPerSeason.join('/')}，四季去重 ${t.uniqueKeys}`);
}
const churn = measureCacheChurn(6);
console.log(`- 反复换城键数（不回收）：${churn.withoutClear.join(' → ')}`);
console.log(`- 反复换城键数（每次清空）：${churn.withClear.join(' → ')}`);

console.log(`\n## 说明\n`);
console.log(`- \`host.advance\` ≈ 权威一天 + 全量建筑克隆 + 道路/分区/分析 TypedArray 转移准备。`);
console.log(`- 浏览器帧时间请用 \`?debug\` 面板或 \`dreamcity.frames\`；建议桌面参考：中位 60 FPS、p95 帧 ≤20ms。`);
console.log(`- #26 / #27 合入后请用同一命令重测，把结果贴进 \`docs/perf-baseline.md\`。`);
