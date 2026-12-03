import test from 'node:test';
import assert from 'node:assert/strict';
import { garbageScenario, type GarbageStrategy } from '../src/balance';

test('garbage strategies retain residents and a monthly surplus with distinct costs and outputs', () => {
 const landfill=garbageScenario('landfill',1), burn=garbageScenario('incinerator',1), recycling=garbageScenario('sorting',1);
 for(const r of [landfill,burn,recycling]) {
  assert.ok(r.rows[0].pop>1800);
  assert.ok(r.rows[0].income-r.rows[0].upkeep>0);
  assert.ok(r.generated>0 && r.collected>0 && r.processed>0);
 }
 assert.ok(landfill.cost<burn.cost && burn.cost<recycling.cost);
 assert.ok(burn.pollution<landfill.pollution);
 assert.equal(burn.fill,0);assert.ok(burn.power>0);
 assert.ok(recycling.wood>0 && recycling.parts>0);
 assert.ok(recycling.fill<landfill.fill);
 assert.equal(recycling.sim.sorting,true);
});

test('an unstepped garbage comparison has no processed waste or invented outputs', () => {
 const r=garbageScenario('sorting',0);
 assert.deepEqual(r.rows,[]);assert.equal(r.processed,0);assert.equal(r.wood,0);assert.equal(r.parts,0);assert.equal(r.fill,0);
});

test('every garbage strategy stays profitable for all 12 months at normal taxes and budgets', () => {
 for (const strategy of ['landfill', 'incinerator', 'sorting'] satisfies GarbageStrategy[]) {
  const { rows } = garbageScenario(strategy);
  for (const { month, income, upkeep } of rows) {
   assert.ok(income > upkeep, `${strategy} month ${month}: income ${income} must exceed upkeep ${upkeep}`);
  }
  assert.ok(rows.at(-1)!.pop >= 1800, `${strategy}: must retain a populated district`);
 }
});
