import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { City, createDemo } from '../src/core';
import { newState, step } from '../src/sim';
import { Vehicles } from '../src/vehicles';
import { analysisBuffers } from '../src/simhost';
import { artKey } from '../src/art';
import { loadScenario, measureSim, measurePaths, measureCacheChurn, createMixed, statsOf } from '../src/perf';
import { Graphics } from 'pixi.js';

test('three baseline scenarios are deterministic in size and larger than an empty map', () => {
  const demo = loadScenario('demo'), stress = loadScenario('stress'), mixed = loadScenario('mixed');
  assert.equal(demo.city.buildings.size, loadScenario('demo').city.buildings.size);
  assert.ok(stress.city.buildings.size > 10000, 'the stress city is dense'); // exact count follows createDemo, not pinned here
  assert.ok(demo.city.buildings.size > 50);
  assert.ok(mixed.city.buildings.size > 80);
  assert.ok(stress.city.buildings.size > mixed.city.buildings.size);
  assert.ok(demo.sim.pop > 0);
});

test('mixed city places low/medium/high/mixed housing plus jobs on one map', () => {
  const city = createMixed();
  const kinds = new Set([...city.buildings.values()].map(b => b.kind));
  for (const k of ['cottage', 'home', 'highrise', 'mixed', 'shop', 'factory', 'utility', 'school'] as const) assert.ok(kinds.has(k), k);
});

test('measureSim returns finite stats and a transferred analysis buffer on stress', () => {
 const m = measureSim('demo', 2, 5);
 assert.equal(m.name, 'demo');
 assert.ok(m.step.p50 > 0 && m.step.p95 >= m.step.p50);
 assert.equal(m.stepDays.reused.n, 0);
 assert.equal(m.stepDays.recompute.n+m.stepDays.monthEnd.n, m.step.n);
 assert.equal(m.stepDays.ordinary.n+m.stepDays.monthEnd.n, m.step.n);
  assert.ok(m.snap.analysisBytes > 1_000_000);
  // roads + zones + building ids + packed numeric delta + every analysis buffer
  assert.equal(m.snap.transfer, 4 + analysisBuffers(step(createDemo(false), newState(7)).analysis).length);
});

test('stress counters include packed changes before transfer without counting their bytes as analysis', () => {
  const m = measureSim('stress', 2, 2);
  const buffers = analysisBuffers(step(createDemo(true), newState(7)).analysis);
  assert.ok(m.snap.buildings > 1000);
  assert.equal(m.snap.analysisBytes, buffers.reduce((sum, b) => sum+b.byteLength, 0));
  assert.equal(m.snap.transfer, 4+buffers.length);
});

test('real city day-one commute differs by no more than 5% in exact and dense mode', () => {
 const { city, sim } = loadScenario('real'), saved = city.serialize();
 const average = (mode: 'exact' | 'dense') =>
  step(City.from(saved), structuredClone(sim), true, mode).analysis.traffic.avgCommute;
 const exact = average('exact'), dense = average('dense');
 assert.ok(exact > 0 && Math.abs(dense-exact)/exact <= .05, `${exact} vs ${dense} minutes`);
});

test('dense commute: 30-day stress fingerprint and same-seed replay', () => {
 const fingerprint = () => {
  const { city, sim } = loadScenario('stress'), hash = createHash('sha256');
  for (let day = 0; day < 30; day++) {
   const { analysis: { traffic, food } } = step(city, sim, true, undefined, () => 0);
   hash.update([sim.pop, sim.jobs, sim.money, sim.rng, sim.commute, sim.happiness, traffic.employment.employed, food.stats.fed].join('|')+'\n');
  }
  return hash.digest('hex');
 };
 // Dense uses the same successive averaging as exact and reprices reused assignments for daily freight.
 // Rotating emergency response estimates changes the daily happiness series (#358).
 assert.equal(fingerprint(), '46522227002fbfe856c49444e879db7fa1404655291d6f74f59e5a426be7ca07');
 assert.equal(fingerprint(), '46522227002fbfe856c49444e879db7fa1404655291d6f74f59e5a426be7ca07');
});

test('path cache in Vehicles reuses findPath results while Traffic is unchanged', () => {
  const city = createDemo(false), sim = newState(7);
  let last = step(city, sim);
  for (let i = 0; i < 4; i++) last = step(city, sim);
  const g = new Graphics();
  const v = new Vehicles(g);
  // Drive updates long enough to spawn cars (and miss, then hit).
  for (let i = 0; i < 120; i++) v.update(city, last.analysis.traffic, 1 / 60, 1);
  const a = v.pathStats;
  assert.ok(a.misses > 0, 'first paths miss');
  assert.ok(a.hits > 0, 'repeats hit the cache');
  assert.ok(a.hits >= a.misses, 'hits dominate once the popular trips are cached');
  const sizeBefore = a.size;
  // New analysis object clears the cache.
  last = step(city, sim);
  v.update(city, last.analysis.traffic, 1 / 60, 1);
  assert.ok(v.pathStats.size <= 3, 'cache resets with a new Traffic object');
  assert.ok(v.pathStats.misses >= 1);
  assert.notEqual(v.pathStats.size, sizeBefore);
  g.destroy();
});

test('measurePaths shows cached lookups faster or equal on demo trips', () => {
  const m = measurePaths('demo', 80);
  assert.ok(m.trips > 0);
  assert.ok(m.hits > 0);
  assert.ok(m.cached.mean <= m.uncached.mean + 0.05);
});

test('cache churn without clear grows across city swaps; with clear it resets', () => {
  const { withoutClear, withClear } = measureCacheChurn(4);
  assert.ok(withoutClear[withoutClear.length - 1] > withoutClear[0]);
  assert.ok(Math.max(...withClear) < withoutClear[withoutClear.length - 1]);
});

test('statsOf sorts percentiles', () => {
  assert.deepEqual(statsOf([1, 2, 3, 4, 100]), { n: 5, mean: 22, p50: 3, p95: 100, p99: 100, max: 100 });
});

test('day step on demo stays deterministic after path-cache code (same seed → same pop)', () => {
  const run = () => {
    const c = createDemo(false), s = newState(7);
    for (let d = 0; d < 60; d++) step(c, s);
    return { pop: s.pop, jobs: s.jobs, money: s.money, buildings: c.buildings.size };
  };
  assert.deepEqual(run(), run());
});

test('a home shares one texture from spring to autumn and gets a second, snowy one in winter (#276)', () => {
  const b = [...createDemo(false).buildings.values()].find(x => x.kind === 'home')!;
  assert.equal(artKey(b, 'spring'), artKey(b, 'autumn'));
  assert.notEqual(artKey(b, 'spring'), artKey(b, 'winter'));
});
