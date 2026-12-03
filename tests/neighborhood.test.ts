import test from 'node:test';
import assert from 'node:assert/strict';
import { City, WATER, specs } from '../src/core';
import { applyEdit } from '../src/edits';
import { liveliness, localFestivalLive } from '../src/festivals';
import { inspectBuilding, serviceCostTag } from '../src/inspect';
import { CLEAN, CLEAN_KINDS, CULTURE, CULTURE_KINDS, cleanCapacity, shrineCoverage } from '../src/neighborhood';
import { decodeSaveFile, encodeSaveFile, migrate, readSave, SAVE_VERSION, toStored } from '../src/savefile';
import { analyze, census, FREE_MONEY, newState, SERVICES, step, UTILITY_CAPACITY, utilitySupply } from '../src/sim';
import { BuildingMirror, SimHost, type FromHost } from '../src/simhost';
import { touristWant, touristTrips } from '../src/tourism';
import { roadAccess, roadComponents } from '../src/traffic';

const street = (c: City, y: number) => c.roads.fill(1, y*c.size, (y+1)*c.size);

test('wild trees clean nearby air without the planted tree land-value bonus', () => {
 const city = new City(32), sim = newState();
 assert.ok(city.place('factory', 8, 8));
 const tile = 9*city.size+10, before = analyze(city, sim);
 const tree = city.place('tree', 10, 9)!;
 tree.wild = true;
 const wild = analyze(city, sim);
 assert.ok(wild.pollution[tile] < before.pollution[tile]);
 assert.deepEqual(wild.pollution, analyze(city, sim, false).pollution);

 delete tree.wild;
 const planted = analyze(city, sim);
 assert.equal(planted.pollution[tile], wild.pollution[tile]);
 assert.ok(planted.landValue[tile] > wild.landValue[tile]);
 city.remove(tree.id);
 assert.equal(analyze(city, sim).pollution[tile], before.pollution[tile]);
});

test('clean energy tiles combine without roads; wind gets one bonus at a shore or map edge', () => {
 const c = new City(32), s = newState(); s.milestone = 3;
 c.terrain[10*32+18] = WATER;
 const plants = [
  ['solar', 8, 8, 120], ['solar', 8, 9, 120], ['solar', 9, 9, 120],
  ['windmill', 10, 10, 420], ['windmill', 16, 10, 630], ['windmill', 0, 15, 630],
 ] as const;
 const before = analyze(c, s);
 for (const [kind, x, y, output] of plants) {
  const funds = s.money;
  assert.ok(applyEdit(c, s, { t: 'service', kind, p: { x, y } }).ok);
  const b = c.at(x,y)!;
  assert.deepEqual([b.w, b.d], [specs[kind].w, specs[kind].d]);
  assert.equal(cleanCapacity(c, kind, b), output);
  assert.equal(funds-s.money, CLEAN[kind].cost);
  assert.ok(CLEAN[kind].cost/output > SERVICES.utility.cost/UTILITY_CAPACITY);
  assert.ok(CLEAN[kind].upkeep/output > SERVICES.utility.upkeep/UTILITY_CAPACITY);
 }
 assert.equal(cleanCapacity(c, 'windmill', { x: 16, y: 11 }), 420, 'corner-only water is not a shore');
 c.terrain[17*32] = WATER;
 assert.equal(cleanCapacity(c, 'windmill', { x: 0, y: 15 }), 630, 'edge and shore do not stack');
 s.budgets.utility = 1.5;
 assert.deepEqual(utilitySupply(c, s.budgets.utility), { demand: 0, capacity: 3060 });
 const a = analyze(c, s);
 assert.equal(a.utility.capacity, 3060);
 assert.deepEqual(a.pollution, before.pollution);
 assert.deepEqual(a.noise, before.noise);
 assert.equal(census(c).upkeepByService.utility, 3*(CLEAN.solar.upkeep+CLEAN.windmill.upkeep));
 assert.match(serviceCostTag(c, s, 'windmill', { x: 0, y: 20 }).text, /供给 945/);
 assert.deepEqual(inspectBuilding(c, s, a, c.at(0,15)!).facility?.at(-1), ['全城用量 / 供给', '0 / 3060']);
 s.day = 29; step(c, s);
 assert.equal(s.ledger.services, Math.round(3*(CLEAN.solar.upkeep+CLEAN.windmill.upkeep)*1.5));
});

test('bathhouse and community cheer is local, road-gated, and responds to the park budget', () => {
 for (const kind of ['bathhouse', 'community'] as const) {
  const c = new City(32), s = newState(); s.milestone = 2;
  street(c, 8);
  const near = 9*32+6, far = 9*32+23, p = { x: 4, y: 9 };
  c.place('home', 6, 9); c.place('home', 23, 9);
  c.place('utility', 14, 6); c.place('park', 6, 7);
  c.place('police', 9, 9); c.place('fire', 9, 6);
  c.place('shop', 13, 9); c.place('farm', 16, 6);
  const before = analyze(c, s);
  assert.equal(applyEdit(c, s, { t: 'service', kind, p: { x: 5, y: 13 } }).ok, false);
  assert.ok(applyEdit(c, s, { t: 'service', kind, p }).ok);
  const a = analyze(c, s);
  assert.ok(a.happiness[near] > before.happiness[near]);
  assert.equal(a.happiness[far], before.happiness[far]);
  assert.ok(a.needs.joy[near] > before.needs.joy[near]);
  assert.equal(a.needs.joy[far], before.needs.joy[far]);
  assert.equal(a.needs.joy[near], analyze(c, s, false).needs.joy[near]);
  s.budgets.park = .5; assert.ok(analyze(c, s).needs.joy[near] < a.needs.joy[near]);
  assert.equal(census(c).upkeepByService.park, CULTURE[kind].upkeep);
  c.roads[8*32+4] = c.roads[8*32+5] = 0;
  assert.deepEqual(analyze(c, s).needs.joy, analyze(c, s, false).needs.joy);
  assert.equal(analyze(c, s).needs.joy[near], before.needs.joy[near]);
  assert.equal(inspectBuilding(c, s, null, c.at(p.x,p.y)!).facility?.[0][1], '没有临街，暂未开放');
 }
});

test('a shrine lifts its district at festival time, attracts reachable visits', () => {
 const c = new City(32), s = newState(); s.milestone = 3; s.day = 205;
 street(c, 8);
 const a = c.place('home', 7, 9)!, b = c.place('home', 25, 9)!;
 const at = (x: number) => 9*32+x;
 c.place('station', 0, 9);
 const before = liveliness(c, s, 'hanami').live, tourism = touristWant(c, s).want;
 assert.ok(applyEdit(c, s, { t: 'service', kind: 'shrine', p: { x: 5, y: 9 } }).ok);
 const coverage = shrineCoverage(c)!;
 assert.ok(coverage.has(at(7))); assert.equal(coverage.has(at(25)), false);
 assert.ok(localFestivalLive(before, coverage.get(at(7))!) > localFestivalLive(before, 0));
 assert.ok(liveliness(c, s, 'hanami').live > before);
 assert.ok(touristWant(c, s).want > tourism);
 const visitors = touristTrips(c, s, roadAccess(c, 3), roadComponents(c));
 assert.ok(visitors.trips.some(t => t.to === 8*32+5 || t.to === 8*32+6));
 const ordinary = analyze(c, s);
 s.day = 210;
 const festive = analyze(c, s);
 assert.ok(festive.needs.joy[at(7)] > ordinary.needs.joy[at(7)]);
 assert.equal(festive.needs.joy[at(25)], ordinary.needs.joy[at(25)]);
 assert.ok(applyEdit(c, s, { t: 'service', kind: 'shrine', p: { x: 23, y: 9 } }).ok);
 assert.ok(shrineCoverage(c)!.has(at(b.x)));
});

test('all five kinds unlock and build free, survive worker deltas, undo and save validation', () => {
 const c = new City(32), s = newState(); street(c, 8);
 const g = { city: c.serialize(), sim: s, savedAt: 1 }, old = { ...toStored(g), version: 34 };
 assert.deepEqual(readSave(old), g);
 assert.equal(migrate(old).version, SAVE_VERSION);
 const edits = [...CULTURE_KINDS, ...CLEAN_KINDS].map((kind, i) => ({ t: 'service', kind, p: { x: 4+i*3, y: 9 } } as const));
 for (const e of edits) assert.equal(applyEdit(c, s, e).ok, false);
 assert.ok(applyEdit(c, s, { t: 'freeBuild' }).ok);
 const messages: FromHost[] = [];
 const host = new SimHost(m => messages.push(structuredClone(m)), () => 0, m => messages.push(structuredClone(m)));
 host.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s }); host.tick(0);
 for (const [i, edit] of edits.entries()) {
  host.handle({ type: 'edit', seq: 2+i, edit }); host.tick(0);
  assert.equal(host.sim.money, FREE_MONEY);
 }
 const ack = messages.slice().reverse().find(m => m.type === 'ack');
 assert.ok(ack?.result.ok && ack.undo);
 const mirror = new BuildingMirror();
 let kinds: string[] = [];
 for (const msg of messages) if (msg.type === 'state') { mirror.apply(msg.buildings); kinds = mirror.list(msg.buildings).map(b => b.kind); }
 assert.deepEqual(kinds, edits.map(e => e.kind));
 assert.ok(messages.some(m => m.type === 'state' && !m.buildings.full && m.buildings.set.some(b => b.kind === 'solar')));
 const saved = { city: host.city.serialize(), sim: host.sim, savedAt: 2 };
 const back = decodeSaveFile(encodeSaveFile(saved));
 assert.deepEqual(back.city.buildings, saved.city.buildings);
 const bad = structuredClone(back); bad.city.buildings[0].w = 1;
 assert.throws(() => readSave(toStored(bad)), /占地无效/);
 host.handle({ type: 'edit', seq: 7, edit: { t: 'undo', rec: ack.undo } });
 assert.equal(host.city.at(16,9), undefined);
 assert.equal(host.sim.money, FREE_MONEY);
});
