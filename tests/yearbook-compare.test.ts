import test from 'node:test';
import assert from 'node:assert/strict';
import { compareYears, type YearReport } from '../src/yearbook';

const report = (values: Partial<YearReport> = {}): YearReport => ({
 day: 540, births: 0, entrants: 0, grewUp: 0, left: 0, movedIn: 0, movedOut: 0,
 population: 0, income: 0, spend: 0, borrowed: 0, repaid: 0, months: 0,
 biggestIncome: { label: '暂无', amount: 0 }, biggestSpend: { label: '暂无', amount: 0 }, ...values,
});

test('comparison keeps shared scales, signed migration, populations, periods and top items', () => {
 const now = report({ movedIn: 630, movedOut: 602, population: 722, income: 800, spend: 990, months: 12,
  biggestIncome: { label: '住宅税', amount: 700 }, biggestSpend: { label: '公共设施', amount: 900 } });
 const prev = report({ movedIn: 176, movedOut: 192, population: 735, income: 1200, spend: 1000, months: 10 });
 const before = JSON.stringify([now, prev]);
 const data = compareYears(now, prev);
 assert.deepEqual(data.years.map(y => y.net), [28, -16]);
 assert.deepEqual(data.populationChange, { from: 735, to: 722 });
 assert.deepEqual(data.years.map(y => y.months), [12, 10]);
 assert.equal(data.migration[0].values[0].percent, 100);
 assert.equal(data.migration[1].values[1].percent, 192 / 630 * 100);
 assert.equal(data.finance[0].values[1].percent, 100);
 assert.equal(data.finance[1].values[0].percent, 990 / 1200 * 100);
 assert.deepEqual(data.years[0].topIncome, now.biggestIncome);
 assert.deepEqual(data.years[0].topSpend, now.biggestSpend);
 assert.deepEqual(data.years.map(y => [y.borrowed, y.repaid]), [[0, 0], [0, 0]]);
 assert.equal(JSON.stringify([now, prev]), before);
});

test('empty first year has finite zero bars and no invented previous population', () => {
 const data = compareYears(report(), null);
 assert.equal(data.years.length, 1);
 assert.equal(data.populationChange.from, null);
 for (const row of [...data.population, ...data.migration, ...data.finance]) {
  assert.deepEqual(row.values, [{ value: 0, percent: 0 }]);
 }
 assert.equal(data.years[0].net, 0);
 assert.deepEqual(data.years[0].topIncome, { label: '暂无', amount: 0 });
});
