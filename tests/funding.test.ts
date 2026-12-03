import test from 'node:test';
import assert from 'node:assert/strict';
import { City, housesPeople, ZONE_OF } from '../src/core';
import { analyze, newState, step, targetOcc } from '../src/sim';
import { FESTIVALS, festivalOn, liveliness, stepFestival } from '../src/festivals';
import { FUNDING_KEYS, INDUSTRY_GRANTS, industryGrantOf, newFunding, noFundingSpend, totalFunding } from '../src/funding';
import { applyEdit } from '../src/edits';
import { ledgerReport } from '../src/ledger';
import { settleAnnualAge } from '../src/age';
import { encodeSaveFile, decodeSaveFile, readSave, toStored } from '../src/savefile';
import { SimHost, type FromHost } from '../src/simhost';

function district() {
 const city = new City(64), sim = newState();
 for (let x = 0; x < city.size; x++) city.roads[20*city.size+x] = 1;
 for (let x = 10; x < 28; x += 2) {
  const b = city.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 5 })!;
  b.occ = .75;
  b.age = x === 26 ? [0, 1, 0] : [.25, .65, .1];
 }
 city.place('utility', 18, 21);
 city.place('park', 27, 21);
 city.place('gallery', 30, 21);
 city.place('station', 0, 17);
 for (const [i, kind] of (['shop', 'factory', 'lab', 'farm', 'forest'] as const).entries()) {
  city.place(kind, 36+i*3, 21)!.occ = .65;
 }
 return { city, sim };
}

test('festival tiers raise liveliness, mood and actual visitors during the festival', () => {
 const { city, sim } = district();
 const festival = FESTIVALS.find(f => f.id === 'ginkgo')!;
 sim.day = Array.from({ length: 360 }, (_, day) => day).find(day => festivalOn(day)?.fest === festival)!;
 const rows = (['none', 'low', 'high'] as const).map(tier => {
  const s = { ...sim, funding: { ...sim.funding, festival: tier } };
  const live = liveliness(city, s, festival.id).live, visitors = analyze(city, s).tourists;
  stepFestival(city, s, 100, 500);
  return { live, visitors, boost: s.moodBoost };
 });
 for (const metric of ['live', 'visitors', 'boost'] as const) {
  assert.ok(rows[0][metric] < rows[1][metric] && rows[1][metric] < rows[2][metric], metric);
 }
});

test('each industry grant independently raises profit and occupation target; grants cannot exceed tax', () => {
 const { city, sim } = district(), base = analyze(city, sim);
 for (const key of Object.keys(INDUSTRY_GRANTS) as (keyof typeof INDUSTRY_GRANTS)[]) {
  const tier = (v: 'low' | 'high') => analyze(city, { ...sim, funding: { ...sim.funding, [key]: v } });
  const low = tier('low'), high = tier('high');
  for (const b of city.buildings.values()) {
   const a = base.econ.firms.get(b.id);
   if (!a) continue;
   const l = low.econ.firms.get(b.id)!, h = high.econ.firms.get(b.id)!;
   if (industryGrantOf(ZONE_OF[b.kind]) === key) {
    assert.ok(a.profit < l.profit && l.profit < h.profit, key);
    const target = targetOcc(b, base, sim), subsidized = targetOcc(b, high, sim);
    assert.ok(target === 1 ? subsidized === 1 : target < subsidized, key);
    assert.ok(h.profit - a.profit <= h.tax + 1e-9, key);
    assert.equal(h.tax, a.tax);
   } else assert.deepEqual(h, a);
  }
  sim.taxes.i = sim.taxes.c = 0;
  assert.equal(tier('high').econ.grants![key], 0);
  sim.taxes.i = sim.taxes.c = 9;
 }
});

test('childcare tiers raise only eligible households’ income, and increase annual births', () => {
 const rows = (['none', 'low', 'high'] as const).map(childcare => {
  const { city, sim } = district();
  sim.funding.childcare = childcare;
  const analysis = analyze(city, sim);
  const homes = [...city.buildings.values()].filter(b => housesPeople(ZONE_OF[b.kind]));
  const parent = analysis.econ.homes.get(homes[0].id)!;
  const noChild = analysis.econ.homes.get(homes.at(-1)!.id)!;
  analysis.happiness.fill(.9); analysis.coverage.school.fill(1);
  const births = settleAnnualAge(city, analysis, undefined, childcare).births;
  return { parent: parent.income, noChild: noChild.income, tax: parent.tax, births };
 });
 for (const key of ['parent', 'births'] as const) assert.ok(rows[0][key] < rows[1][key] && rows[1][key] < rows[2][key], key);
 for (const key of ['noChild', 'tax'] as const) assert.equal(rows[0][key], rows[2][key]);
});

test('funding settles and reconciles, survives import/export, and resets on entry to austerity', () => {
 const { city, sim } = district();
 sim.money = -1e6; sim.austerity.deficitMonths = 2; sim.day = 28;
 sim.funding = { fare: 'half', festival: 'high', works: 'high', tech: 'high', farm: 'high', forest: 'high', shops: 'high', childcare: 'high' };
 step(city, sim);
 assert.equal(sim.fundingBook.festival, 5);
 const save = { city: city.serialize(), sim, savedAt: 1 };
 const restored = decodeSaveFile(encodeSaveFile(save)).sim;
 assert.deepEqual(restored.funding, sim.funding);
 assert.deepEqual(restored.fundingBook, sim.fundingBook);
 const old = readSave({ ...toStored(save), version: 35 }).sim;
 assert.deepEqual(old.funding, newFunding());
 assert.deepEqual(old.fundingBook, noFundingSpend());
 assert.throws(() => readSave({ ...toStored(save), sim: { ...sim, funding: { ...sim.funding, fare: 'high' } } }), /funding/);

 step(city, sim);
 assert.equal(sim.ledger.funding?.festival, 10);
 assert.ok(sim.ledger.funding!.childcare > 0);
 assert.deepEqual(sim.history.at(-1)?.detail?.funding, sim.ledger.funding);
 const report = ledgerReport(city, sim);
 assert.equal(report.totalExpense, sim.lastUpkeep);
 assert.equal(report.expenseRows.find(r => r.id === 'funding-festival')?.amount, 10);
 assert.ok(totalFunding(sim.ledger.funding) > 10);
 assert.deepEqual(decodeSaveFile(encodeSaveFile(save)).sim.ledger.funding, sim.ledger.funding);
 assert.equal(sim.austerity.active, true);
 for (const key of FUNDING_KEYS) assert.equal(sim.funding[key], newFunding()[key]);
 assert.equal(applyEdit(city, sim, { t: 'funding', key: 'childcare', tier: 'high' }).ok, false);
});

test('Worker acknowledges policy edits and cloneable undo; changed tier only alters that policy', () => {
 const { city, sim } = district(), posted: FromHost[] = [];
 const host = new SimHost(m => posted.push(m), () => 0, m => posted.push(m));
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim });
 host.handle({ type: 'edit', seq: 2, edit: { t: 'funding', key: 'fare', tier: 'free' } });
 host.tick(0);
 const ack = posted.find(m => m.type === 'ack');
 assert.ok(ack?.type === 'ack' && ack.result.ok && ack.undo);
 const snap = posted.find(m => m.type === 'state');
 assert.ok(snap?.type === 'state');
 assert.deepEqual(snap.sim.funding, { ...newFunding(), fare: 'free' });
 host.handle({ type: 'edit', seq: 3, edit: { t: 'undo', rec: structuredClone(ack.undo) } });
 host.tick(0);
 host.handle({ type: 'dump', id: 99 });
 const dump = posted.find(m => m.type === 'dump');
 assert.ok(dump?.type === 'dump');
 assert.deepEqual(dump.sim.funding, newFunding());
 for (const m of posted) assert.doesNotThrow(() => structuredClone(m));
});
