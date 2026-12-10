import test from 'node:test';
import assert from 'node:assert/strict';
import { City, ZONE_OF, type Zone } from '../src/core';
import { BASE_TAX, newState, analyze, census, computeDemand, demandOf, openDemo, step, targetOcc, type SimState } from '../src/sim';
import { applyEdit } from '../src/edits';
import { SimHost, type FromHost } from '../src/simhost';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { RES_TAX_KEYS, bizRate, blendedRes, indTaxKeyOf, setIndRate, setMaster, setResRate, type Taxes } from '../src/taxes';
import { resTaxRate, setWealthTier } from '../src/wealth';
import { ECON, residentialTaxCoefficient } from '../src/wages';
import { ledgerReport } from '../src/ledger';

const base: Taxes = { r: BASE_TAX, c: BASE_TAX, i: BASE_TAX };
test('the ledger shows effective household rates, including the wealth multiplier', () => {
 const city = openDemo(), sim = newState();
 sim.taxes = setResRate(base, 'rich', 14);
 const row = ledgerReport(city, sim).incomeRows.find(r => r.id === 'taxR')!;
 assert.match(row.items[0].meta, /小康 5\.4%.*宽裕 9\.66%/);
});

test('the city-size ramp raises residential taxes only between small and established cities', () => {
 const tax = residentialTaxCoefficient;
 const small = tax(0), rising = tax(1000), established = tax(1200);
 assert.equal(tax(800), small);
 assert.ok(small < rising && rising < established);
 assert.equal(tax(3600), established);
});

const run = (taxes: Taxes, days = 20) => {
 const city = openDemo(), sim = newState();
 sim.taxes = taxes;
 for (let d = 0; d < days; d++) step(city, sim);
 return { city, sim };
};

test('demolishing homes changes the residential tax rate for the next day’s books', () => {
 const city = new City(32), sim = newState();
 city.roads.fill(1, 16*32, 17*32);
 const standing = city.place('home', 3, 17)!;
 const towers = Array.from({ length: 8 }, (_, x) => city.place('highrise', 2*x, 14, 0, 0, { w: 2, d: 2, floors: 8 })!);
 sim.pop = census(city).pop;
 assert.ok(sim.pop >= 1200);
 const full = analyze(city, sim).econ.homes.get(standing.id)!;
 assert.equal(full.tax, full.income*resTaxRate(sim.taxes, 'mid', .0075));
 for (const tower of towers) assert.equal(applyEdit(city, sim, { t: 'erase', id: tower.id }).ok, true);
 assert.ok(census(city).pop <= 800 && sim.pop >= 1200);
 const { analysis } = step(city, sim);
 const home = analysis.econ.homes.get(standing.id)!;
 assert.equal(home.tax, home.income*resTaxRate(sim.taxes, 'mid', ECON.resTax));
 assert.equal(sim.book.r, home.tax);
});

test('master sliders move every sub-rate; matching sub-rates fold back into the master', () => {
 let t = setIndRate(base, 'farm', 4);
 assert.deepEqual(t.ind, { works: 9, tech: 9, farm: 4, forest: 9 });
 t = setMaster(t, 'i', 12);
 assert.equal(t.i, 12); assert.deepEqual(t.ind, { works: 12, tech: 12, farm: 7, forest: 12 });
 t = setMaster(t, 'i', 1);
 assert.deepEqual(t.ind, { works: 1, tech: 1, farm: 0, forest: 1 }, 'sub-rates clamp at 0');
 t = setResRate(base, 'rich', 13);
 t = setMaster(t, 'r', 11);
 assert.deepEqual(t.res, { poor: 11, mid: 11, rich: 15 });
 assert.equal(setResRate(t, 'rich', 11).res, undefined, 'all tiers back on the master: the group is dropped');
 assert.equal(setMaster(base, 'c', 14).c, 14);
 assert.equal(setMaster(base, 'c', 14).ind, undefined);
});

test('explicit sub-rates equal to the master replay the legacy city exactly', () => {
 const legacy = run({ r: 12, c: 9, i: 7 }), split = run({ r: 12, c: 9, i: 7, ind: { works: 7, tech: 7, farm: 7, forest: 7 }, res: { poor: 12, mid: 12, rich: 12 } });
 const strip = (s: SimState) => ({ ...s, taxes: null });
 assert.deepEqual(strip(split.sim), strip(legacy.sim));
 assert.deepEqual(split.city.serialize(), legacy.city.serialize());
});

test('one industrial sub-rate changes only its own kind: business tax, demand and occupancy target', () => {
 const city = openDemo(), sim = newState();
 const kinds = new Map<string, number>();
 for (const b of city.buildings.values()) { const k = indTaxKeyOf(ZONE_OF[b.kind]); if (k) kinds.set(k, b.id); }
 assert.ok(kinds.has('works') && kinds.size >= 2, 'demo has workshops and another industry');
 const other = [...kinds.keys()].find(k => k !== 'works')!;
 const z = (k: string) => ZONE_OF[city.buildings.get(kinds.get(k)!)!.kind] as Zone;
 const flat = analyze(city, sim);
 sim.taxes = setIndRate(base, 'works', 15);
 const hi = analyze(city, sim);
 const tax = (a: typeof flat, k: string) => a.econ.firms.get(kinds.get(k)!)!.tax;
 assert.ok(tax(hi, 'works') > tax(flat, 'works'), 'workshops pay more');
 assert.equal(tax(hi, other), tax(flat, other), 'the other industry pays the same');
 assert.equal(bizRate(sim.taxes, z('works')), 15); assert.equal(bizRate(sim.taxes, z(other)), BASE_TAX);
 const c = census(city), d0 = computeDemand(c, base), d1 = computeDemand(c, sim.taxes);
 assert.ok(demandOf(d1, z('works')) < demandOf(d0, z('works')), 'workshop demand falls');
 assert.ok(demandOf(d1, z(other)) >= demandOf(d0, z(other)), 'the other kind is no worse off');
 const b = city.buildings.get(kinds.get('works')!)!;
 assert.ok(targetOcc(b, hi, sim) <= targetOcc(b, flat, { ...sim, taxes: base }));
 assert.equal(d1.i, d0.i, 'the industrial base stays on the master');
 assert.equal(demandOf(d1, z(other)), demandOf(d0, z(other)));
 // Same coefficient as the old single rate, and a cut on one kind never slows another even when d.i is capped.
 const capped = { ...c, iJobs: 0 }, cut = computeDemand(capped, setIndRate(base, 'farm', 0)), flatCap = computeDemand(capped, base);
 assert.equal(cut.mill, flatCap.mill); assert.equal(cut.i, flatCap.i); assert.ok(cut.farm! > flatCap.farm!);
});

test('residential tiers pay and feel their own rate', () => {
 const t = setResRate(base, 'poor', 5);
 assert.equal(resTaxRate(t, 'poor', ECON.resTax), resTaxRate({ r: 5 }, 'poor', ECON.resTax));
 assert.equal(resTaxRate(t, 'rich', ECON.resTax), resTaxRate(base, 'rich', ECON.resTax));
 assert.equal(blendedRes(t, { poor: 10, mid: 30, rich: 0 }), (5*10+9*30)/40);
 assert.equal(blendedRes(base, { poor: 10 }), BASE_TAX);
 const city = openDemo(), sim = newState();
 const homes = [...city.buildings.values()].filter(b => ZONE_OF[b.kind] === 1);
 homes.forEach((b, i) => setWealthTier(b, (['poor', 'mid', 'rich'] as const)[i%3]));
 const flat = analyze(city, sim);
 sim.taxes = setResRate(base, 'poor', 0);
 const lo = analyze(city, sim);
 let poorTaxDrop = 0, otherSame = true;
 for (const [id, hb] of flat.econ.homes) {
  const b = city.buildings.get(id)!, after = lo.econ.homes.get(id)!;
  if ((b.wealth ?? 'mid') === 'poor') poorTaxDrop += hb.tax-after.tax; else otherSame &&= after.tax === hb.tax;
 }
 assert.ok(otherSame, 'mid and rich homes pay the same');
 assert.ok(poorTaxDrop > 0, 'poor homes pay less');
 // Satisfaction: only the poor tier feels a high poor-tier rate.
 sim.taxes = setResRate(base, 'poor', 16);
 const hiPoor = analyze(city, sim);
 let poorHurt = false, restSame = true;
 for (const b of city.buildings.values()) {
  if (!flat.econ.homes.has(b.id)) continue;
  const i = b.y*city.size+b.x, was = flat.happiness[i], now = hiPoor.happiness[i];
  if ((b.wealth ?? 'mid') === 'poor') poorHurt ||= now < was; else restSame &&= now === was;
 }
 assert.ok(poorHurt && restSame);
 assert.deepEqual(RES_TAX_KEYS, ['poor', 'mid', 'rich']);
});

test('tax edits validate sub-rates and survive the worker, saves and old versions', () => {
 const city = openDemo(), sim = newState();
 assert.equal(applyEdit(city, sim, { t: 'taxes', taxes: { ...base, ind: { works: 3 } as never } }).ok, false);
 assert.equal(applyEdit(city, sim, { t: 'taxes', taxes: { ...base, res: { poor: 1.5, mid: 9, rich: 9 } } }).ok, false);
 const taxes = setResRate(setIndRate(base, 'tech', 4), 'rich', 14);
 assert.equal(applyEdit(city, sim, { t: 'taxes', taxes }).ok, true);
 assert.deepEqual(sim.taxes, taxes); assert.notEqual(sim.taxes.ind, taxes.ind, 'edit copies the groups');
 const posted: FromHost[] = [];
 const host = new SimHost(s => posted.push(s), () => 0, m => posted.push(m));
 host.handle({ type: 'load', seq: 1, city: city.serialize(), sim: structuredClone(sim) });
 host.handle({ type: 'dump', id: 1 } as never);
 const dump = posted.find(m => m.type === 'dump') as Extract<FromHost, { type: 'dump' }>;
 assert.deepEqual(dump.sim.taxes, taxes);
 const game = { city: city.serialize(), sim, savedAt: 1 }, raw = toStored(game);
 assert.equal(SAVE_VERSION, 65); assert.equal(raw.version, SAVE_VERSION);
 assert.deepEqual(readSave(raw).sim.taxes, taxes);
 assert.deepEqual(decodeSaveFile(encodeSaveFile(game)).sim.taxes, taxes);
 const old = structuredClone(raw) as typeof raw; old.version = 41; (old.sim as SimState).taxes = { r: 11, c: 9, i: 6 };
 const up = readSave(old).sim.taxes;
 assert.deepEqual(up, { r: 11, c: 9, i: 6 }); assert.equal(bizRate(up, 8), 6, 'old saves follow the industrial master');
 assert.throws(() => readSave({ ...raw, sim: { ...raw.sim as SimState, taxes: { ...taxes, ind: { ...taxes.ind!, farm: 101 } } } }));
});
