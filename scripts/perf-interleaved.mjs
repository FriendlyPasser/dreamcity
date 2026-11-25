#!/usr/bin/env node
// node scripts/perf-interleaved.mjs [--multimodal] OLD_TREE MAIN_TREE OUTPUT_DIR [ROUNDS=8]
// Add --profile before the paths to capture one CPU profile per revision/scenario instead.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { arch, cpus, hostname, loadavg, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function median(values) {
  assert.ok(values.length && values.every(Number.isFinite), 'expected finite, nonempty samples');
  const a = [...values].sort((x, y) => x - y), mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

export function compare(a, b, draws = 20000) {
  assert.ok(a.length === b.length && a.length >= 2, 'expected at least two paired rounds');
  assert.ok([...a, ...b].every(v => Number.isFinite(v) && v > 0), 'expected positive timings');
  assert.ok(Number.isInteger(draws) && draws >= 100, 'expected at least 100 bootstrap draws');
  let seed = 108;
  const deltas = [];
  for (let i = 0; i < draws; i++) {
    const aa = [], bb = [];
    for (let j = 0; j < a.length; j++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const k = Math.floor(seed / 2 ** 32 * a.length);
      aa.push(a[k]); bb.push(b[k]);
    }
    deltas.push((median(bb) / median(aa) - 1) * 100);
  }
  deltas.sort((x, y) => x - y);
  const spread = values => ({ median: median(values), min: Math.min(...values), max: Math.max(...values) });
  return { old: spread(a), main: spread(b), deltaPercent: (median(b) / median(a) - 1) * 100,
    ci95Percent: [deltas[Math.floor(draws * .025)], deltas[Math.floor(draws * .975)]] };
}

export function sharedHarness(source, multimodal = false) {
  const between = (from, to) => {
    const a = source.indexOf(from), b = source.indexOf(to, a + from.length);
    assert.ok(a >= 0 && b > a, `main perf harness changed: ${from}`);
    return source.slice(a, b);
  };
  const loader = between('export function loadScenario(', 'export type SimMeasure');
  const demoStart = loader.indexOf("  if (name === 'demo')"), busStart = loader.indexOf("  if (name === 'bus')");
  const mixedStart = loader.indexOf('  const city = createMixed()');
  assert.ok(demoStart > 0 && busStart > demoStart && mixedStart > busStart, 'no-line scenario definitions changed');
  return [
    between('export type Stats', '/** Same footprint'),
    between('export function createMixed(', '/** Realistic'),
    `function loadBaseScenario(name: ScenarioName): Scenario {\n${multimodal ? loader.slice(loader.indexOf("  if (name === 'multimodal')"), demoStart) : ''}${loader.slice(demoStart, busStart)}${loader.slice(mixedStart)}`,
    `let initial;
function loadScenario(name) {
  const s = loadBaseScenario(name);
  if (name !== 'multimodal' && s.sim.lines.length) throw new Error('no-lines scenario contains transit lines');
  if (name === 'multimodal' && !s.sim.lines.length) throw new Error('multimodal scenario has no lines');
  initial = { size: s.city.size, buildings: s.city.buildings.size, pop: s.sim.pop, jobs: s.sim.jobs,
    day: s.sim.day, lines: s.sim.lines.length };
  return s;
}`,
    between('export type SimMeasure', '/** Warm then sample'),
    between('export function measureSim(', 'export type BreakdownMeasure'),
    `const result = measureSim(process.argv[2], 10, 40); console.log(JSON.stringify({ initial, ...result }));`,
  ].join('\n');
}

function run(args) {
  const profile = args.includes('--profile'), multimodal = args.includes('--multimodal');
  args = args.filter(a => a !== '--profile' && a !== '--multimodal');
  assert.ok(args.length >= 3 && args.length <= 4,
    'usage: node scripts/perf-interleaved.mjs [--profile] [--multimodal] OLD_TREE MAIN_TREE OUTPUT_DIR [ROUNDS=8]');
  const [old, main, output] = args.slice(0, 3).map(p => resolve(p)), rounds = Number(args[3] ?? 8);
  assert.ok(Number.isInteger(rounds) && rounds >= 4, 'expected at least four rounds per revision');
  mkdirSync(output, { recursive: true });
  const source = readFileSync(join(main, 'src/perf.ts'), 'utf8'), body = sharedHarness(source, multimodal);
  const scenarios = ['demo', 'mixed', 'stress', ...(multimodal ? ['multimodal'] : [])];
  if (multimodal) assert.equal(readFileSync(join(old, 'src/balance.ts'), 'utf8'), readFileSync(join(main, 'src/balance.ts'), 'utf8'), 'multimodal fixture source differs');
  const sha256 = s => createHash('sha256').update(s).digest('hex');
  const git = (root, ...argv) => execFileSync('git', ['-C', root, ...argv], { encoding: 'utf8' }).trim();
  const metadata = { started: new Date().toISOString(), node: process.version, hostname: hostname(), arch: arch(),
    cpu: cpus()[0]?.model, memoryBytes: totalmem(), old: git(old, 'rev-parse', 'HEAD'), main: git(main, 'rev-parse', 'HEAD'),
    sourcePerfSha256: sha256(source), sharedHarnessSha256: sha256(body), warm: 10, samples: 40, rounds,
    runtimeSources: Object.fromEntries([['old', old], ['main', main]].map(([side, root]) => [side,
      Object.fromEntries(['tourism', 'traffic', 'people', 'simhost', 'transit', 'balance'].map(name => [name, existsSync(join(root, `src/${name}.ts`)) ? sha256(readFileSync(join(root, `src/${name}.ts`))) : null]))])),
    order: `for each round: ${scenarios.map(s => `${s} A/B`).join(', ')}; A=old, B=main`, bootstrapDraws: 20000, bootstrapSeed: 108,
    processBefore: execFileSync('ps', ['-eo', 'pid,pcpu,comm,args', '--sort=-pcpu'], { encoding: 'utf8' }).split('\n').slice(0, 16) };
  const workers = [old, main].map((root, i) => {
    const module = name => JSON.stringify(pathToFileURL(join(root, `src/${name}.ts`)).href);
    const worker = join(output, `${i ? 'main' : 'old'}-worker.ts`);
    writeFileSync(worker, `import { createDemo, City, ZONE_OF, isService, housesPeople, type Kind } from ${module('core')};
import { zh } from ${JSON.stringify(pathToFileURL(join(main, 'src/i18n/index.ts')).href)};
import { newState, step, analyze, type SimState } from ${module('sim')};
import { SimHost, BuildingMirror } from ${module('simhost')};
import { zh } from ${module('i18n/index')};
${multimodal ? `import { transitDistrict } from ${module('balance')};` : ''}\n${body}`);
    return worker;
  });
  const results = [], summaries = {};
  const persist = () => writeFileSync(join(output, profile ? 'profiles.json' : 'results.json'), JSON.stringify({ metadata, results, summaries }, null, 2) + '\n');
  for (let round = 1; round <= (profile ? 1 : rounds); round++) {
    for (const scenario of scenarios) {
      for (const [i, root] of [old, main].entries()) {
        const side = i ? 'main' : 'old', started = new Date().toISOString(), load = loadavg();
        console.log(`${started} round=${round} ${scenario} ${side} starting`);
        const flags = profile ? ['--cpu-prof', `--cpu-prof-dir=${output}`, `--cpu-prof-name=${scenario}-${side}.cpuprofile`] : [];
        const stdout = execFileSync(process.execPath, [...flags, '--import', 'tsx', workers[i], scenario],
          { cwd: root, encoding: 'utf8', timeout: 600000, maxBuffer: 8 * 1024 * 1024 });
        const result = JSON.parse(stdout.trim());
        results.push({ round, scenario, side, started, finished: new Date().toISOString(), load, result });
        console.log(`round=${round} ${scenario} ${side} step=${result.step.p50} advance=${result.advance.p50} ms`);
        persist();
      }
    }
  }
  if (!profile) for (const scenario of scenarios) {
    summaries[scenario] = {};
    for (const metric of ['step', 'analyze', 'advance']) {
      const values = side => results.filter(r => r.scenario === scenario && r.side === side).map(r => r.result[metric].p50);
      summaries[scenario][metric] = compare(values('old'), values('main'));
    }
  }
  metadata.finished = new Date().toISOString();
  persist();
  console.log(JSON.stringify(summaries, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run(process.argv.slice(2));
