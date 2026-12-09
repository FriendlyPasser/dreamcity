import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, step } from '../src/sim';
import { readSave, toStored, SAVE_VERSION } from '../src/savefile';
import { statMonthLabel, captureMonthStats, type MonthStats } from '../src/monthstats';
import { industryDistrict } from '../src/balance';
import { industryRows } from '../src/industry';
import { peopleReport } from '../src/people';
import { serviceRows } from '../src/services';
import { ageSummary } from '../src/age';
import { SAVINGS_DECAY, wealthSummary } from '../src/wealth';
import { garbageSummary, wasteRows } from '../src/garbageview';

test('industry snapshot keeps the closing day rates, flows and network shortages', () => {
 const { city, sim } = industryDistrict('imports');
 for (let i = 0; i < 29; i++) step(city, sim);
 const result = step(city, sim), a = result.analysis;
 assert.deepEqual(sim.monthStats?.industry, industryRows({ food: { stats: sim.food, bal: a.food }, daily: { stats: sim.daily, bal: a.daily }, appl: { stats: sim.appl, bal: a.appl } }));
 assert.ok(sim.monthStats!.industry.some(r => r.want > 0));
 assert.deepEqual(sim.monthStats!.people, peopleReport(city, sim, a));
 assert.deepEqual(sim.monthStats!.age, ageSummary(city, sim).city);
 assert.deepEqual(sim.monthStats!.wealth, wealthSummary(city));
 assert.deepEqual(sim.monthStats!.services, serviceRows(city, sim, a));
 const copy = structuredClone(sim.monthStats);
 sim.food.sold = 0; a.food.stats.sold = 0;
 assert.deepEqual(sim.monthStats, copy);
});

test('monthly wealth uses settled savings alongside the closing day wealth tiers', () => {
 const city = new City(32), sim = newState(7), home = city.place('home', 2, 2)!;
 home.occ = 1;
 city.setSavings(home.id, 21.99);
 sim.day = 29;
 const { analysis } = step(city, sim);
 assert.equal(home.wealth, 'rich');
 const before = analysis.econ.homes.get(home.id)!;
 assert.equal(before.savings, 21.99);
 assert.equal(city.savingsOf(home.id), Math.round((before.savings * (1 - SAVINGS_DECAY) + before.net) * 1000) / 1000);
 const wealth = sim.monthStats!.wealth;
 assert.equal(wealth.rich, wealth.pop);
 assert.ok(wealth.pop > 0);
 assert.equal(wealth.avgSavings, city.savingsOf(home.id));
 assert.deepEqual(wealth, wealthSummary(city));
 assert.notEqual(wealth.avgSavings, wealthSummary(city, analysis.econ.homes).avgSavings);
 const frozen = structuredClone(wealth);
 step(city, sim);
 assert.notEqual(city.savingsOf(home.id), frozen.avgSavings);
 assert.deepEqual(sim.monthStats!.wealth, frozen);
});

test('monthly migration survives the next day reset; captured garbage is compact and independent of buildings', () => {
 const { city, sim } = industryDistrict('imports');
 const station = [...city.buildings.values()].find(b => b.kind === 'garbage')!;
 const landfill = [...city.buildings.values()].find(b => b.kind === 'landfill')!;
 station.store = 600; landfill.fill = 100;
 for (let i = 0; i < 30; i++) step(city, sim);
 assert.equal(sim.monthStats!.people.movedIn, Math.round(sim.popFlow.movedIn));
 const snapshot = structuredClone(sim.monthStats);
 const a = step(city, sim).analysis;
 assert.deepEqual(sim.monthStats, snapshot);
 const stats = captureMonthStats(city, sim, a), g = garbageSummary(city, sim, a);
 assert.equal(stats.garbage.stored, g.stored);
 assert.equal(stats.garbage.remaining, g.remaining);
 assert.equal(stats.garbage.facilities.length, g.facilities.length);
 assert.ok(stats.garbage.facilities.length > 1);
 assert.deepEqual(stats.garbage.facilities[0].rows, wasteRows(g.facilities[0], sim, a).filter(([k]) => k !== '月维护').map(([k,v]) => [k.replace('今天','结算日'),v]));
 assert.equal('kind' in stats.garbage.facilities[0], false);
 assert.ok(JSON.stringify(snapshot).length < 20000, 'no city grids, buildings, or district index in snapshot');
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
 assert.equal(SAVE_VERSION, 64);
 assert.deepEqual(readSave(saved).sim.monthStats, s.monthStats);
 assert.equal(readSave({ ...saved, version: 44 }).sim.monthStats, null);
 assert.equal(readSave({ ...saved, version: 45 }).sim.monthStats, null);
 assert.equal(readSave({ ...saved, version: 46 }).sim.monthStats, null);
 assert.equal(readSave({ ...saved, version: 47 }).sim.monthStats, null);
 for (const mutate of [
  (m: any) => { m.day = 31; },
  (m: any) => { m.industry = []; },
  (m: any) => { m.industry[0].fed = 2; },
  (m: any) => { m.industry[0].unit = '<invalid>'; },
  (m: any) => { m.industry[0].nodes[0].value = -1; },
  (m: any) => { m.industry[0].nodes = null; },
  (m: any) => { m.people = null; },
  (m: any) => { m.people.needs[0].score = 2; },
  (m: any) => { m.people.needs[0].worst = { name: 'bad', score: 0, pop: 1, spot: null }; },
  (m: any) => { m.people.reasons = [{ kind: 'invalid', label: '', count: 1 }]; },
  (m: any) => { m.wealth.avgSavings = -1; },
  (m: any) => { m.age.share = [1]; },
  (m: any) => { m.services = []; },
  (m: any) => { m.services[0].capacity = Infinity; },
  (m: any) => { m.garbage = null; },
  (m: any) => { m.garbage.facilities = [{ id: 1, label: '', rows: [['bad']] }]; },
 ]) {
  const bad = structuredClone(saved); mutate(bad.sim.monthStats);
  assert.throws(() => readSave(bad), /monthStats/);
 }
});
