import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { analyze, newState, step } from '../src/sim';
import { growthBlockers } from '../src/blockers';
import { dueHints } from '../src/hints';

test('blockers and hints skip commodity-chain buildings removed since analysis', () => {
 for (const kind of ['home', 'shop', 'factory'] as const) {
  const city = new City(64), sim = newState(7); sim.money = 0;
  for (let x = 0; x < city.size; x++) city.roads[20*city.size+x] = 1;
  const home = city.place('home', 10, 18)!, shop = city.place('shop', 14, 18)!, factory = city.place('factory', 18, 18)!;
  city.place('utility', 22, 18);
  const analysis = analyze(city, sim), removed = { home, shop, factory }[kind];
  assert.ok(analysis.food.share.has(removed.id), `${kind} participates in the food chain`);
  assert.ok(growthBlockers(city, sim, analysis).some(b => b.spots.some(s => s.id === removed.id)), `live ${kind} has a spot`);
  city.remove(removed.id);
  const blockers = growthBlockers(city, sim, analysis);
  assert.ok(blockers.every(b => b.spots.every(s => s.id !== removed.id)), `no spots for removed ${kind}`);
  const hints = dueHints({ city, sim, analysis });
  assert.ok(hints.every(h => h.target.spot?.id !== removed.id), `no hints for removed ${kind}`);
  for (const b of [...city.buildings.values()]) city.remove(b.id);
  const empty = growthBlockers(city, sim, analysis);
  assert.ok(empty.every(b => b.spots.length === 0), 'no spots after every building is removed');
  assert.doesNotThrow(() => dueHints({ city, sim, analysis }));
 }
});

test('natural abandonment can publish analysis safely to hints on the same day', () => {
 const city = new City(64), sim = newState(47);
 for (let x = 2; x < 22; x++) city.roads[20*city.size+x] = 1;
 const home = city.place('home', 10, 18)!;
 home.occ = .1;
 let removed = 0;
 for (let day = 0; day < 90; day++) {
  const result = step(city, sim);
  removed += result.removed.length;
  if (result.removed.some(b => b.id === home.id)) assert.ok(result.analysis.food.share.has(home.id));
  assert.doesNotThrow(() => dueHints({ city, sim, analysis: result.analysis }));
  const blockers = growthBlockers(city, sim, result.analysis);
  assert.ok(blockers.every(b => b.spots.every(s => s.id === undefined || city.buildings.has(s.id))));
 }
 assert.ok(removed > 0, 'the natural run must exercise abandonment');
});
