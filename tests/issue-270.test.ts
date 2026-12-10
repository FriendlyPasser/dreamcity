import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState, analyze } from '../src/sim';
import { applyEdit } from '../src/edits';
import { autoStep } from '../src/autobuild';
import { projectedUpkeep } from '../src/autobuildremodel';
import { levelFor } from '../src/progress';
import { skipReasons } from '../src/autobuildneeds';
import { artKey, drawBuilding, type Look } from '../src/art';
import { formatSkip, snapshotMood, medianFloat } from '../scripts/autoplay';
import { collectProblems } from '../src/inspect';

const edit = (r: ReturnType<typeof autoStep>) => { assert.ok('edit' in r, JSON.stringify(r)); return r.edit; };

function coreTown() {
 const city = new City(48), sim = newState(1);
 sim.day = 101; sim.money = 20000; sim.demand = { r: 0, c: 0, i: 0 };
 sim.pop = 1600; sim.milestone = levelFor(400); sim.sorting = true;
 for (let x = 0; x < 48; x++) { city.roads[24 * 48 + x] = 1; city.roads[20 * 48 + x] = 1; }
 for (let y = 20; y <= 24; y++) city.roads[y * 48 + 0] = 1;
 city.place('powerplant', 0, 21, 1);
 city.place('police', 4, 22, 1); city.place('fire', 7, 22, 1);
 city.place('clinic', 10, 22, 1); city.place('school', 13, 22, 1);
 city.place('garbage', 16, 22, 1); city.place('park', 19, 22, 1);
 let bx = 1;
 for (const k of ['shrine', 'bathhouse', 'community', 'nursery', 'library', 'landfill', 'solar', 'recycler', 'windmill'] as const) {
  assert.ok(city.place(k, bx, 17, 1), `place ${k}`);
  bx += 3;
 }
 // Homes far down the road, outside the first ring of coverage.
 for (let x = 28; x <= 44; x += 2) {
  city.zones[25 * 48 + x] = 1; city.zones[25 * 48 + x + 1] = 1;
  city.place('home', x, 25, 1)!.occ = 1;
 }
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 800;
 return { city, sim };
}

test('low happiness with spare cash builds the biggest coverage gap instead of saving for a unique', () => {
 const { city, sim } = coreTown();
 sim.happiness = 0.4;
 const built = edit(autoStep(city, sim));
 assert.equal(built.t, 'service', JSON.stringify(built));
 assert.ok(['school', 'clinic', 'park', 'police', 'fire', 'garbage'].includes(built.kind), `expected a coverage service, got ${JSON.stringify(built)}`);
 assert.ok(applyEdit(city, sim, built).ok);
});

test('coverage still grows after stationCap when happiness is low', () => {
 const { city, sim } = coreTown();
 sim.happiness = 0.4;
 sim.pop = 400; // usual cap = 1, heal cap = 2, and the town already has one of each
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 800;
 const built = edit(autoStep(city, sim));
 assert.equal(built.t, 'service', JSON.stringify(built));
 assert.ok(['school', 'clinic', 'park', 'police', 'fire', 'garbage'].includes(built.kind), JSON.stringify(built));
});

test('rising vacant buildings are cleared and the report records a reason', () => {
 const { city, sim } = coreTown();
 // Mood at the heal cutoff so coverage-heal does not take the step; a second ring of
 // services closes remaining gaps so the vacancy policy can run instead of another station.
 sim.happiness = 0.6;
 sim.money = 7000;
 city.place('police', 34, 22, 1); city.place('fire', 37, 22, 1);
 city.place('clinic', 40, 22, 1); city.place('school', 28, 22, 1);
 city.place('garbage', 31, 22, 1); city.place('park', 43, 22, 1);
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 300;
 const homes = [...city.buildings.values()].filter(b => b.kind === 'home');
 for (const b of homes) b.occ = 0;
 const a = analyze(city, sim);
 for (const b of homes) {
  const i = b.y * city.size + b.x;
  a.happiness[i] = 0;
  for (const k of ['police', 'fire', 'clinic'] as const) a.coverage[k][i] = 1;
 }
 const abandoned = collectProblems(city, a).filter(p => p.kind === 'abandoned');
 assert.ok(abandoned.length >= 3, `need a pile of vacant homes, got ${abandoned.length}`);
 const r = autoStep(city, sim, 'standard', a);
 const e = edit(r);
 assert.equal(e.t, 'clear', JSON.stringify(e));
 assert.ok(applyEdit(city, sim, e).ok);
 const why = skipReasons(city).get('vacant');
 assert.ok(why && why.kind === 'condition' && why.code.startsWith('vacant'), JSON.stringify(why));
 assert.match(formatSkip(why), /空置原因（(通勤过远|没有岗位|需求不足)/);
});

test('long-vacant buildings get a distinct art key, curtains, and no night lights', () => {
 const home: Look = { kind: 'home', w: 2, d: 2, floors: 2, color: 1, variant: 0 };
 assert.notEqual(artKey(home, 'autumn'), artKey({ ...home, vacant: true }, 'autumn'));
 assert.match(artKey({ ...home, vacant: true }, 'autumn'), /vacant/);
 const occupied = drawBuilding(home, 'autumn');
 const vacant = drawBuilding({ ...home, vacant: true }, 'autumn');
 assert.ok(occupied.glow.getLocalBounds().width > 0, 'an occupied house keeps night windows');
 assert.equal(vacant.glow.getLocalBounds().width, 0, 'a vacant house does not light up at night');
});

test('autoplay mood snapshot and formatSkip name vacancy and coverage', () => {
 const { city, sim } = coreTown();
 const a = analyze(city, sim);
 const snap = snapshotMood(city, a);
 assert.ok(snap.text.includes('空置'));
 assert.ok(snap.text.includes('覆盖'));
 assert.ok(snap.text.includes('学校'));
 assert.equal(typeof snap.cover.school, 'number');
 assert.equal(medianFloat([0.4, 0.55, 0.7]), 0.55);
 assert.equal(formatSkip({ kind: 'condition', code: 'vacantCommute', have: 12, need: 0 }), '空置原因（通勤过远，12 栋）');
});

test('low happiness clears a house in a packed neighbourhood to plant a coverage service', () => {
 const { city, sim } = coreTown();
 sim.happiness = 0.4;
 sim.money = 20000;
 // Fill every street-front lot around the far homes so a station cannot sit on empty land.
 for (let x = 26; x <= 46; x += 2) {
  for (const y of [21, 25]) {
   if (city.at(x, y)) continue;
   city.zones[y * 48 + x] = 1; city.zones[y * 48 + x + 1] = 1;
   const h = city.place('home', x, y, 1);
   if (h) h.occ = 1;
  }
 }
 const beforeHomes = [...city.buildings.values()].filter(b => b.kind === 'home').length;
 const upk = projectedUpkeep(city, sim, analyze(city, sim));
 sim.lastUpkeep = upk; sim.lastIncome = upk + 80; // thin monthly surplus; treasury is fat
 const r = autoStep(city, sim);
 const e = edit(r);
 assert.ok(e.t === 'clear' || e.t === 'service', JSON.stringify(e));
 if (e.t === 'clear') {
  assert.ok(applyEdit(city, sim, e).ok);
  const afterHomes = [...city.buildings.values()].filter(b => b.kind === 'home').length;
  assert.ok(afterHomes < beforeHomes, 'should free a house lot for a station');
 }
});

test('does not retire coverage stations while happiness is low, even in austerity', () => {
 const { city, sim } = coreTown();
 sim.happiness = 0.4;
 sim.austerity.active = true;
 sim.money = 8000;
 let hq = false;
 for (let x = 2; x <= 40 && !hq; x += 3) for (const y of [14, 26]) {
  if (city.place('policehq', x, y, 1)) { hq = true; break; }
 }
 assert.ok(hq, 'need a police HQ so retireSuperseded would otherwise fire');
 const r = autoStep(city, sim);
 if ('edit' in r && r.edit.t === 'erase') {
  const b = city.buildings.get(r.edit.id);
  assert.ok(b && !['police', 'fire', 'clinic', 'school', 'park'].includes(b.kind),
   `must not retire a coverage station while unhappy: ${JSON.stringify(r.edit)} ${b?.kind}`);
 }
});

test('sitting treasury above ¥10k still buys a coverage gap when spare() is emptied by lastUpkeep', () => {
 const { city, sim } = coreTown();
 sim.happiness = 0.4;
 sim.money = 20000;
 // A fat treasury whose spare() is smaller than a school/clinic after withholding a full month of upkeep.
 sim.lastUpkeep = 18000;
 sim.lastIncome = 18080; // black month, but thinner than a clinic's needSurplus
 const r = autoStep(city, sim);
 const e = edit(r);
 assert.equal(e.t, 'service', JSON.stringify(e));
 assert.ok(['school', 'clinic', 'park', 'police', 'fire', 'garbage'].includes(e.kind), JSON.stringify(e));
});
