import test from 'node:test';
import assert from 'node:assert/strict';
import {
 aggregateReports, formatSkip, freshCity, median, parseCliArgs, parseSeeds,
 type AutoplayReport,
} from '../scripts/autoplay';
import { City } from '../src/core';

test('parseSeeds and parseCliArgs resolve default and explicit multi-seed invocations', () => {
 assert.deepEqual(parseSeeds(undefined, [1, 2, 3]), [1, 2, 3]);
 assert.deepEqual(parseSeeds('1, 4, 7', [1]), [1, 4, 7]);
 assert.throws(() => parseSeeds('0', [1]));

 const allDefault = parseCliArgs(['all', '3600']);
 assert.deepEqual(allDefault.maps, ['plain', 'valley', 'bay', 'terrace']);
 assert.equal(allDefault.days, 3600);
 assert.equal(allDefault.strategy, 'standard');
 assert.deepEqual(allDefault.seeds, [1, 2, 3]);

 const mapWithSeeds = parseCliArgs(['plain', '1800', '2,5,9']);
 assert.deepEqual(mapWithSeeds.maps, ['plain']);
 assert.equal(mapWithSeeds.strategy, 'standard');
 assert.deepEqual(mapWithSeeds.seeds, [2, 5, 9]);

 const withStrategy = parseCliArgs(['bay', '900', 'green', '3,4', '--json']);
 assert.equal(withStrategy.strategy, 'green');
 assert.deepEqual(withStrategy.seeds, [3, 4]);
 assert.equal(withStrategy.json, true);

 const challenges = parseCliArgs(['challenges', '720', '1,2,3']);
 assert.equal(challenges.maps.length, 5);
 assert.deepEqual(challenges.seeds, [1]);
});

test('freshCity varies map terrain deterministically across seeds', () => {
 const s1 = freshCity('plain', 1);
 const s2 = freshCity('plain', 2);
 assert.equal(s1.sim.rng, 1);
 assert.equal(s2.sim.rng, 2);
 assert.notDeepEqual(s1.city.terrain, s2.city.terrain);
 assert.deepEqual(freshCity('plain', 2).city.terrain, s2.city.terrain);
});

test('median and formatSkip report concrete numeric gaps and never-reached labels', () => {
 assert.equal(median([3000, 1800, 4200]), 3000);
 assert.equal(median([1000, 2000, 3000, 4000]), 2500);
 assert.equal(formatSkip(undefined), '还没轮到');
 assert.equal(formatSkip({ kind: 'surplus', have: 120, need: 310 }), '条件不满足（月结余 ¥120 < 需要 ¥310）');
 assert.equal(formatSkip({ kind: 'cash', have: 1500, need: 6500 }), '条件不满足（可用资金 ¥1500 < 需 ¥6500）');
 assert.equal(formatSkip({ kind: 'site', detail: 'noEdge' }), '条件不满足（无已开放地图边缘地块）');
 assert.equal(formatSkip({ kind: 'condition', code: 'commuteRiders', have: 5, need: 8 }), '条件不满足（长距通勤客流 5 < 8 人）');
});

test('aggregateReports computes per-map medians and cross-run feature coverage', () => {
 const base = (map: string, seed: number, pop: number, usage: Record<string, number>, unused: string[] = []): AutoplayReport => ({
  map, seed, days: 3600, pop, milestone: '城区', money: 1000, happiness: 0.4,
  quarters: [], stalls: [], worstStall: null, utilityShortDays: seed, failedEdits: 0, failures: [],
  usage, unused, why: Object.fromEntries(unused.map(u => [u, '还没轮到'])), locked: [],
 });
 const reports = [
  base('plain', 1, 3000, { utility: 2, hospital: 1 }, ['metro']),
  base('plain', 2, 4200, { utility: 2, metro: 1 }, ['hospital']),
  base('plain', 3, 3600, { utility: 2 }, ['hospital', 'metro']),
 ];
 const agg = aggregateReports(reports);
 assert.equal(agg.byMap.length, 1);
 assert.equal(agg.byMap[0].medianPop, 3600);
 assert.equal(agg.byMap[0].maxUtilityShortDays, 3);
 const metro = agg.featureCoverage.find(c => c.feature === 'metro')!;
 assert.equal(metro.usedRuns, 1);
 assert.equal(metro.unlockedRuns, 3);
 assert.ok(new City(16).size === 16);
});
