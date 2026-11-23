import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { newState } from '../src/sim';
import { BuildingMirror, SimHost, type Snapshot } from '../src/simhost';

test('large numeric deltas transfer exactly, preserve property presence and isolate older snapshots', () => {
 const c = new City(64), states: Snapshot[] = [];
 for (let i = 0; i < 40; i++) {
  const b = c.place(i%2 ? 'mixed' : 'home', 2+(i%8)*4, 2+Math.floor(i/8)*4)!;
  if (b.kind === 'mixed' && i%3 === 1) b.thrivingDays = 23;
  if (i%3 === 0) { b.occ = undefined; b.edu = undefined; b.health = undefined; b.age = undefined; }
  else if (i%3 === 1) { b.occ = .7; b.age = [.2, .6, .2]; b.edu = .3; b.health = .4; }
 }
 const h = new SimHost((s, transfer) => states.push(structuredClone(s, { transfer })), () => 0);
 h.handle({ type: 'speed', speed: 0 });
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: newState(7) }); h.tick(0);
 const mirror = new BuildingMirror(), first = states.at(-1)!;
 mirror.apply(first.buildings);
 const original = mirror.list(first.buildings), saved = structuredClone(original);
 let i = 0;
 for (const b of h.city.buildings.values()) {
  b.health = .8;
  if (b.kind === 'mixed') b.thrivingDays = 24;
  if (i%3 === 0) { b.occ = .5; b.edu = .6; b.age = [.1, .7, .2]; }
  else if (i%3 === 1) { delete b.occ; delete b.edu; delete b.age; }
  else { b.occ = undefined; b.edu = undefined; b.age = undefined; }
  i++;
 }
 const publish = (day: number) => {
  h.handle({ type: 'edit', seq: day+1, edit: { t: 'day', day } }); h.tick(0);
  return states.at(-1)!;
 };
 const changed = publish(1);
 assert.equal(changed.buildings.set.length, 0);
 assert.equal(changed.buildings.numeric!.length, 40*9);
 mirror.apply(changed.buildings);
 const previous = mirror.list(changed.buildings), savedPrevious = structuredClone(previous);
 assert.deepEqual(previous, [...h.city.buildings.values()]);
 assert.deepEqual(original, saved);
 for (const b of h.city.buildings.values()) { delete b.health; delete b.thrivingDays; b.edu = .9; if (b.age) b.age[0] = .15; }
 const later = publish(2);
 mirror.apply(later.buildings);
 assert.deepEqual(mirror.list(later.buildings), [...h.city.buildings.values()]);
 assert.deepEqual(previous, savedPrevious);
 h.handle({ type: 'edit', seq: 4, edit: { t: 'rename', name: 'unchanged' } });
 const unchanged = states.at(-1)!;
 assert.equal(unchanged.buildings.numeric, undefined);
 assert.equal(unchanged.buildings.set.length, 0);
 for (const b of h.city.buildings.values()) b.health = .5;
 const rich = h.city.buildings.values().next().value!; rich.wealth = 'rich';
 const mixed = publish(4);
 assert.ok(mixed.buildings.set.some(b => b.id === rich.id));
 assert.ok(mixed.buildings.numeric!.length > 0);
 mirror.apply(mixed.buildings);
 assert.deepEqual(mirror.list(mixed.buildings), [...h.city.buildings.values()]);
 const empty = new City(16);
 h.handle({ type: 'load', seq: 6, city: empty.serialize(), sim: newState() }); h.tick(0);
 const reload = states.at(-1)!;
 assert.ok(reload.buildings.full);
 assert.equal(reload.buildings.numeric, undefined);
 mirror.apply(reload.buildings);
 assert.deepEqual(mirror.list(reload.buildings), []);
});

test('numeric deltas reject truncated rows and missing base buildings', () => {
 const mirror = new BuildingMirror();
 assert.throws(() => mirror.apply({ full: true, set: [], ids: new Int32Array(), numeric: new Float64Array(7) }), /invalid numeric/);
 assert.throws(() => mirror.apply({ full: false, set: [], ids: new Int32Array([9]), numeric: new Float64Array([9, 0, 0, 0, 0, 0, 0, 0, 0]) }), /without base/);
});

test('mixed numeric batches retain garbage scalars outside the numeric row format', () => {
 const c = new City(64), states: Snapshot[] = [];
 for (let i = 0; i < 40; i++) c.place('home', 2+(i%8)*4, 2+Math.floor(i/8)*4)!.trash = 0;
 const station = c.place('garbage', 40, 40)!, recycling = c.place('garbage', 44, 40)!, landfill = c.place('landfill', 48, 40)!;
 station.store = 50; recycling.store = 100; recycling.recyclable = 25; landfill.fill = 100;
 const h = new SimHost((s, transfer) => states.push(structuredClone(s, { transfer })), () => 0);
 h.handle({ type: 'speed', speed: 0 });
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: newState(7) }); h.tick(0);
 const mirror = new BuildingMirror(); mirror.apply(states.at(-1)!.buildings);
 let i = 0;
 for (const b of h.city.buildings.values()) if (b.kind === 'home') { b.occ = .75; if (i++ < 8) b.trash = 20; }
 h.city.buildings.get(station.id)!.store = 60;
 h.city.buildings.get(recycling.id)!.recyclable = 10;
 h.city.buildings.get(landfill.id)!.fill = 120;
 h.handle({ type: 'edit', seq: 2, edit: { t: 'day', day: 1 } }); h.tick(0);
 const mixed = states.at(-1)!.buildings;
 assert.equal(mixed.set.length, 11); assert.equal(mixed.numeric!.length, 32*9);
 mirror.apply(mixed); assert.deepEqual(mirror.list(mixed), [...h.city.buildings.values()]);
 for (const b of h.city.buildings.values()) if (b.kind === 'home') b.occ = .7;
 h.handle({ type: 'edit', seq: 3, edit: { t: 'day', day: 2 } }); h.tick(0);
 const numeric = states.at(-1)!.buildings;
 assert.equal(numeric.set.length, 0); assert.equal(numeric.numeric!.length, 40*9);
 mirror.apply(numeric); assert.deepEqual(mirror.list(numeric), [...h.city.buildings.values()]);
});
