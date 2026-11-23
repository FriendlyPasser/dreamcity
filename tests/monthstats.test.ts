import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, step } from '../src/sim';
import { readSave, toStored, SAVE_VERSION } from '../src/savefile';
import { statMonthLabel, type MonthStats } from '../src/monthstats';
import { industryDistrict } from '../src/balance';
import { industryRows } from '../src/industry';

test('industry snapshot keeps the closing day rates, flows and network shortages', () => {
 const { city, sim } = industryDistrict('imports');
 for (let i = 0; i < 29; i++) step(city, sim);
 const result = step(city, sim), a = result.analysis;
 assert.deepEqual(sim.monthStats?.industry, industryRows({ food: { stats: sim.food, bal: a.food }, daily: { stats: sim.daily, bal: a.daily }, appl: { stats: sim.appl, bal: a.appl } }));
 assert.ok(sim.monthStats!.industry.some(r => r.want > 0));
 const copy = structuredClone(sim.monthStats);
 sim.food.sold = 0; a.food.stats.sold = 0;
 assert.deepEqual(sim.monthStats, copy);
});

test('month statistics capture only on settlement and remain independent through the next month', () => {
 const city = new City(), s = newState();
 for (let i = 0; i < 29; i++) step(city, s);
 assert.equal(s.monthStats, null);
 step(city, s);
 const first = s.monthStats as MonthStats | null, copy = structuredClone(first);
 assert.equal(first?.day, 30);
 assert.equal(statMonthLabel(30), '建城第 1 年 · 9 月');
 for (let i = 0; i < 29; i++) { s.food.sold = 12345; step(city, s); assert.equal(s.monthStats, first); }
 assert.deepEqual(first, copy);
 step(city, s);
 assert.notEqual(s.monthStats, first);
 assert.equal((s.monthStats as MonthStats | null)?.day, 60);
 assert.equal(statMonthLabel(60), '建城第 1 年 · 10 月');
 assert.equal(statMonthLabel(360), '建城第 1 年 · 8 月');
 assert.equal(statMonthLabel(390), '建城第 2 年 · 9 月');
});

test('monthly statistics persist, migrate without invented data, and reject corrupt content', () => {
 const city = new City(), s = newState();
 for (let i = 0; i < 30; i++) step(city, s);
 const saved = toStored({ city: city.serialize(), sim: s, savedAt: 0 });
 assert.equal(SAVE_VERSION, 45);
 assert.deepEqual(readSave(saved).sim.monthStats, s.monthStats);
 assert.equal(readSave({ ...saved, version: 44 }).sim.monthStats, null);
 for (const mutate of [
  (m: any) => { m.day = 31; },
  (m: any) => { m.industry = []; },
  (m: any) => { m.industry[0].fed = 2; },
  (m: any) => { m.industry[0].unit = '<invalid>'; },
  (m: any) => { m.industry[0].nodes[0].value = -1; },
  (m: any) => { m.industry[0].nodes = null; },
 ]) {
  const bad = structuredClone(saved); mutate(bad.sim.monthStats);
  assert.throws(() => readSave(bad), /monthStats/);
 }
});
