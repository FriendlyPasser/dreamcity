import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, type Edit } from '../src/edits';
import { MAP_SIZE, TERRACE1, TERRACE2, WATER } from '../src/core';
import { createScenario, scenarioIds, SCENARIOS, stepScenario, type ScenarioId } from '../src/scenarios';
import { analyze, step } from '../src/sim';
import { decodeSaveFile, encodeSaveFile, readSave, toStored } from '../src/savefile';
import { MESSAGES } from '../src/i18n/messages';
import { SCENARIO_NAMES } from '../src/goals';
import { roadComponents } from '../src/traffic';

function setup(id: ScenarioId) {
 const { city, sim } = createScenario(id);
 const check = () => stepScenario(city, sim, analyze(city, sim, false));
 const edit = (e: Edit) => { const r = applyEdit(city, sim, e); assert.ok(r.ok, r.msg); };
 const road = (x0: number, y0: number, x1: number, y1: number) => edit({ t:'road', a:{ x:x0,y:y0 }, b:{ x:x1,y:y1 } });
 return { city, sim, check, edit, road };
}

test('the five starts are deterministic, legal saves, and begin with an unmet first goal', () => {
 assert.equal(scenarioIds.length, 5);
 for (const id of scenarioIds) {
  const { city, sim } = createScenario(id), second = createScenario(id);
  assert.ok(MESSAGES[SCENARIO_NAMES[id]]?.en, id);
  assert.deepEqual(city.serialize(), second.city.serialize(), id);
  assert.deepEqual(sim, second.sim, id);
  assert.ok(sim.pop > 0, id);
  assert.equal(SCENARIOS[id].goals[0].met(city,sim,analyze(city,sim)), false, id);
  const stored = toStored({ city: city.serialize(), sim, savedAt: 1 });
  assert.equal(decodeSaveFile(encodeSaveFile(stored)).sim.scenario, id);
  assert.equal(decodeSaveFile(encodeSaveFile(stored)).sim.scenarioStage, 0);
 }
});

test('story starts keep their opening budgets and emit no generic goal notices in the first three days', () => {
 const budgets = { smoke:30000, islands:42000, academy:32000, spring:28000, harbor:36000 };
 const actual = scenarioIds.map(id => {
  const { city, sim } = createScenario(id);
  const goals = Array.from({ length:3 }, () => step(city,sim).goals.map(g => g.id)).flat();
  return { id, money:sim.money, goals };
 });
 assert.deepEqual(actual,scenarioIds.map(id => ({ id, money:budgets[id], goals:[] })));
});

for (const id of scenarioIds) test(`${id} can sustain its starting city for a month without player input`, () => {
 const { city, sim } = createScenario(id), startingPop = sim.pop;
 for (let day = 0; day <= 30; day++) {
  const a = day < 30 ? step(city,sim).analysis : analyze(city,sim);
  const { workers, employed } = a.traffic.employment;
  const when = `${id}, day ${day}`;
  assert.ok(a.food.stats.fed >= .9, `${when}: residents got ${a.food.stats.fed} of their food`);
  assert.ok(workers > 0 && employed >= .85*workers, `${when}: ${employed}/${workers} workers employed`);
  assert.ok(sim.happiness >= .4, `${when}: happiness fell to ${sim.happiness}`);
  assert.ok(sim.pop >= .8*startingPop, `${when}: population fell to ${sim.pop}/${startingPop}`);
 }
});

test('industry starts polluted and in deficit: clean homes first, then operating replacements and a balanced month', () => {
 const { city, sim, check } = setup('smoke'), m = city.size/2;
 assert.ok(sim.lastIncome < sim.lastUpkeep);
 assert.ok(analyze(city, sim).pollution[(m+1)*city.size+m] >= .2);
 for (const b of city.buildings.values()) if (b.kind==='factory' || b.kind==='landfill') city.remove(b.id);
 check();
 assert.equal(sim.scenarioStage, 1);
 city.place('forest',m-8,m-3); city.place('lab',m+4,m-3); city.place('citypark',m+11,m-4);
 check();
 assert.equal(sim.scenarioStage, 1);
 sim.day = 30; sim.lastIncome = sim.lastUpkeep;
 check();
 assert.equal(sim.scenarioStage, 2);
});

test('the smoke finale needs city park frontage, not a road near its northwest tile', () => {
 const { city, sim, edit, road } = setup('smoke'), m = city.size/2;
 for (const b of city.buildings.values()) if (b.kind==='factory' || b.kind==='landfill') city.remove(b.id);
 city.place('forest',m-8,m-3); city.place('lab',m+4,m-3);
 sim.day = 30; sim.lastIncome = sim.lastUpkeep;
 const x = m+20, y = m-10;
 road(x+3,y+2,x+3,y+2);
 edit({ t:'service', kind:'citypark', p:{ x,y } });
 const goal = SCENARIOS.smoke.goals[1];
 const farFrontage = goal.met(city,sim,analyze(city,sim,false));
 city.roads[(y+2)*city.size+x+3] = 0;
 road(x-2,y,x-2,y);
 const nearbyWithoutFrontage = goal.met(city,sim,analyze(city,sim,false));
 assert.deepEqual({ farFrontage, nearbyWithoutFrontage }, { farFrontage:true, nearbyWithoutFrontage:false });
});

test('the three islands need a working three-pier ferry and both bridges', () => {
 const { city, sim, check, edit, road } = setup('islands'), m = city.size/2;
 const piers = [...city.buildings.values()].filter(b => b.kind==='pier').map(b => b.id);
 edit({ t:'line', line:{ id:0, mode:'ferry', name:'', color:0, stops:piers.slice(0,2) } });
 check();
 assert.equal(sim.scenarioStage, 0);
 edit({ t:'line', line:{ ...sim.lines[0], stops:piers } });
 check();
 assert.equal(sim.scenarioStage, 1);
 road(m-10,m,m-4,m); check();
 assert.equal(sim.scenarioStage, 1);
 road(m+7,m,m+14,m); check();
 assert.equal(sim.scenarioStage, 2);
});

test('the islands finale accepts connected bridges after rerouting a starter street', () => {
 const { city, sim, edit, road } = setup('islands'), m = city.size/2;
 const piers = [...city.buildings.values()].filter(b => b.kind==='pier').map(b => b.id);
 edit({ t:'line', line:{ id:0, mode:'ferry', name:'', color:0, stops:piers } });
 road(m-10,m,m-4,m); road(m+7,m,m+14,m);
 const west = m-24, east = m-21, row = m*city.size;
 edit({ t:'clear', a:{ x:west+1,y:m }, b:{ x:east-1,y:m } });
 road(west,m,west,m-3); road(east,m,east,m-3); road(west,m-3,east,m-3);
 const comp = roadComponents(city);
 assert.ok(comp[row+west]>=0);
 assert.equal(comp[row+west],comp[row+m+14]);
 assert.equal(comp[row+west+1],-1);
 const a = analyze(city,sim,false);
 assert.ok(SCENARIOS.islands.goals[0].met(city,sim,a), 'the ferry still works');
 assert.equal(SCENARIOS.islands.goals[1].met(city,sim,a),true);
});

test('an active library serves young campus homes before a three-stop campus tram completes the story', () => {
 const { city, sim, check, edit } = setup('academy'), m = city.size/2;
 edit({ t:'service', kind:'library', p:{ x:m+1,y:m+3 } });
 for (const b of city.buildings.values()) if (b.kind==='home') delete b.age;
 check();
 assert.equal(sim.scenarioStage, 1);
 edit({ t:'track', a:{ x:m-2,y:m }, b:{ x:m+9,y:m } });
 const stops = [-2,2,9].map(x => {
  edit({ t:'stop', mode:'tram', p:{ x:m+x,y:m+1 } });
  return city.at(m+x,m+1)!.id;
 });
 edit({ t:'line', line:{ id:0, name:'', mode:'tram', color:0, stops } });
 check();
 assert.equal(sim.scenarioStage, 2);
});

test('the old street needs nursery and clinic coverage alongside subsidies, then a positive natural balance', () => {
 const { city, sim, check, edit } = setup('spring'), m = city.size/2;
 assert.ok([...city.buildings.values()].filter(b => b.kind==='home').every(b => b.age![2]>.6));
 edit({ t:'service', kind:'nursery', p:{ x:m+1,y:m+3 } });
 edit({ t:'service', kind:'clinic', p:{ x:m+4,y:m+3 } });
 check();
 assert.equal(sim.scenarioStage, 0);
 edit({ t:'funding', key:'childcare', tier:'low' });
 check();
 assert.equal(sim.scenarioStage, 1);
 sim.day = 361; sim.popYear = { day:360, births:1, grewUp:0, left:2 };
 check(); assert.equal(sim.scenarioStage, 1);
 sim.popYear = { ...sim.popYear, births:3 };
 check(); assert.equal(sim.scenarioStage, 2);
});

test('the terraced harbor advances on a real sim day when the pier is linked, then after tourists arrive', () => {
 const { city, sim, road, edit } = setup('harbor'), n = city.size, m = n/2;
 assert.equal(n,MAP_SIZE);
 assert.ok([TERRACE1,TERRACE2,WATER].every(code => city.terrain.includes(code)));
 road(n-12,m,n-12,m+3);
 step(city,sim);
 assert.equal(sim.scenarioStage, 1);
 step(city,sim);
 assert.equal(sim.scenarioStage, 1);
 edit({ t:'service', kind:'lighthouse', p:{ x:n-8,y:m+3 } });
 edit({ t:'service', kind:'citypark', p:{ x:n-16,y:m+1 } });
 step(city,sim);
 assert.ok(sim.tourists >= 250);
 assert.equal(sim.scenarioStage, 2);
});

test('v56 migration initializes ordinary cities, and current scenario saves keep only valid stage counts', () => {
 const { city, sim } = createScenario('harbor');
 sim.scenarioStage = 1;
 const stored = toStored({ city: city.serialize(), sim, savedAt: 1 });
 const { scenario: _id, scenarioStage: _stage, ...priorSim } = sim;
 const ordinary = readSave({ ...stored, version: 56, sim: priorSim });
 assert.equal(ordinary.sim.scenario, '');
 assert.equal(ordinary.sim.scenarioStage, 0);
 assert.equal(ordinary.city.land?.preset, 'terrace');
 assert.equal(readSave(stored).sim.scenarioStage, 1);
 for (const patch of [{ scenario:'unknown' }, { scenarioStage:3 }, { scenario:'' }, { challenge:'coast' }]) {
  assert.throws(() => readSave({ ...stored, sim:{ ...sim,...patch } }), /scenario/);
 }
});
