import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { compare, median, sharedHarness } = await import(new URL('../scripts/perf-interleaved.mjs', import.meta.url).href);

test('round median averages the middle pair and rejects empty/invalid samples', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  for (const values of [[], [NaN], [Infinity]]) assert.throws(() => median(values));
});

test('paired bootstrap detects a fixed slowdown, equality, and speedup reproducibly', () => {
  const a = [10, 11, 12, 13, 14, 15, 16, 17];
  const slower = compare(a, a.map(v => v * 1.2));
  assert.ok(Math.abs(slower.deltaPercent - 20) < 1e-10);
  assert.ok(slower.ci95Percent.every((v: number) => Math.abs(v - 20) < 1e-10));
  assert.deepEqual(compare(a, a).ci95Percent, [0, 0]);
  assert.ok(compare(a, a.map(v => v / 2)).ci95Percent[1] < 0);
  assert.deepEqual(compare(a, a.map(v => v * 1.2)), slower);
  assert.deepEqual(slower.old, { median: 13.5, min: 10, max: 17 });
});

test('bootstrap rejects unpaired, empty, nonpositive and nonfinite timing inputs', () => {
  for (const [a, b] of [[[], []], [[1], [1]], [[1, 2], [1]], [[0, 1], [1, 2]], [[1, 2], [NaN, 1]]]) {
    assert.throws(() => compare(a, b));
  }
  assert.throws(() => compare([1, 2], [1, 2], 0));
});

test('shared worker extracts main measurement code verbatim and excludes line-bearing scenarios', () => {
  const source = readFileSync(new URL('../src/perf.ts', import.meta.url), 'utf8');
  const worker = sharedHarness(source);
  const measure = source.slice(source.indexOf('export function measureSim('), source.indexOf('export type BreakdownMeasure'));
  assert.ok(worker.includes(measure));
  assert.ok(worker.includes("if (name === 'demo')"));
  assert.ok(worker.includes("if (name === 'stress')"));
  assert.ok(worker.includes('const city = createMixed()'));
  assert.ok(!worker.includes('transitDistrict('));
  assert.ok(!worker.includes('addBusLines('));
  assert.ok(worker.includes("name !== 'multimodal' && s.sim.lines.length"));
  assert.throws(() => sharedHarness(''));
});

test('optional multimodal extraction keeps the fixed fixture and the same timing body', () => {
  const source = readFileSync(new URL('../src/perf.ts', import.meta.url), 'utf8');
  const worker = sharedHarness(source, true);
  assert.ok(worker.includes("transitDistrict(5000, 'metro')"));
  assert.ok(worker.includes('fixed: true'));
  assert.ok(worker.includes(source.slice(source.indexOf('export function measureSim('), source.indexOf('export type BreakdownMeasure'))));
  assert.ok(!worker.includes('addBusLines('));
  assert.ok(worker.includes("name === 'multimodal' && !s.sim.lines.length"));
  assert.deepEqual(compare([1, 2, 3, 4], [1, 2, 3, 4]).ci95Percent, [0, 0]);
});
