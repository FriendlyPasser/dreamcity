// #53 part one: city gates. Homes fill only with newcomers who arrive over a road that reaches the map edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, createEmpty, LEGACY_SIZE, MAP_SIZE, ZONE_OF, housesPeople, jobsOf, type Building, type CityData } from '../src/core';
import { analyze, lotBlock, newState, step, buildingEntry, migrantRoom, targetOcc, type SimState } from '../src/sim';
import { gateRoutes, connectToEdge } from '../src/traffic';
import { growthBlockers } from '../src/blockers';
import { clearCutsOutside, inspectBuilding, collectProblems } from '../src/inspect';
import { readSave, loadCity, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { PUBLIC_JOB } from '../src/publicwork';

const N = 64;
const road = (c: City, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.roads[y*c.size+x] = 1; };
const zone = (c: City, z: number, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.zones[y*c.size+x] = z; };
const days = (c: City, s: SimState, n: number) => { for (let i = 0; i < n; i++) step(c, s); };
const homes = (c: City) => [...c.buildings.values()].filter(b => housesPeople(ZONE_OF[b.kind]));
// A street with a plant, homes north and shops / workshops south. edge: whether the street runs on to the map edge.
function town(edge: boolean) {
 const c = new City(N); road(c, edge ? 0 : 2, 30, 60, 30); c.place('utility', 2, 31);
 zone(c, 1, 8, 27, 40, 29); zone(c, 2, 8, 31, 24, 33); zone(c, 3, 42, 31, 56, 33);
 return { c, s: newState(3) };
}

test('gates are the edge road tiles; entry measures road steps from them, -1 on a cut-off network', () => {
 const c = new City(N); road(c, 0, 10, 20, 10); road(c, 30, 40, 50, 40);
 const g = gateRoutes(c); assert.equal(g.gates, 1);
 assert.equal(g.dist[10*N], 0); assert.equal(g.dist[10*N+20], 20); assert.equal(g.dist[40*N+35], -1);
 const a = analyze(c);
 assert.equal(a.gates, 1);
 assert.equal(a.entry[11*N+5], 5, 'a lot next to the road takes its access road\'s distance');
 assert.equal(a.entry[41*N+35], -1, 'a lot on the island is cut off');
 assert.equal(a.entry[20*N+5], -1, 'out of reach of any road');
 assert.equal(buildingEntry(a.entry, N, { x: 4, y: 11, w: 2, d: 2 }), 4);
});

test('a road network without a way out: homes neither grow nor fill, and the blockers say why', () => {
 const { c, s } = town(false); days(c, s, 90);
 assert.equal(homes(c).length, 0, 'no home grows on a cut-off network');
 assert.ok([...c.buildings.values()].some(b => ZONE_OF[b.kind] === 2 || ZONE_OF[b.kind] === 3), 'shops and workshops may still grow');
 const a = analyze(c, s);
 assert.equal(lotBlock(c, a, s, 28*N+10), 'outside');
 const b = growthBlockers(c, s, a).find(x => x.key === 'outside');
 assert.ok(b && /不通城外/.test(b.title) && b.zone === 1 && b.spots.length, b?.title);
 // An existing home on an island never gains residents.
 const home = c.place('home', 10, 27)!; home.occ = .3;
 days(c, s, 30);
 assert.ok((c.buildings.get(home.id)?.occ ?? 0) <= .3+1e-9, 'occupancy does not rise');
 const card = inspectBuilding(c, s, analyze(c, s), c.buildings.get(home.id) ?? home);
 assert.ok(card.why.includes('cutoff'), card.why.join(' / '));
 assert.ok(growthBlockers(c, s, analyze(c, s)).some(x => x.key === 'cutoff'));
});

test('connecting the street to the map edge lets people move in, nearest gate first', () => {
 const { c, s } = town(false); days(c, s, 30);
 road(c, 0, 30, 1, 30);
 days(c, s, 120);
 const hs = homes(c);
 assert.ok(hs.length > 3 && s.pop > 50, `${hs.length} homes, ${s.pop} residents`);
 assert.ok(s.history.at(-1)!.pop > s.history[0].pop);
});

test('new homes start empty and fill with the day\'s migrants; the quota follows demand and the gate lanes', () => {
 const { c, s } = town(true);
 let first: Building | undefined;
 for (let d = 0; d < 60 && !first; d++) { const r = step(c, s); first = r.grown.find(b => housesPeople(ZONE_OF[b.kind])); }
 assert.ok(first, 'a home grew');
 assert.ok((first!.occ ?? 1) <= .02+1e-9, `a new home opens (nearly) empty: ${first!.occ}`);
 for (let d = 0; d < 60; d++) step(c, s);
 const filled = c.buildings.get(first!.id)?.occ ?? 0;
 assert.ok(filled > .2, `and fills from outside (final occupancy ${filled})`);
 assert.ok(s.movedIn <= s.migrants);
 const happy = { demand: { r: .5, c: 0, i: 0 }, happiness: .8 };
 assert.ok(migrantRoom(happy, 2) > migrantRoom({ ...happy, happiness: .2 }, 2), 'a happier city draws more');
 assert.equal(migrantRoom(happy, 0), 0, 'no gate, nobody');
 assert.ok(migrantRoom({ ...happy, demand: { r: 9, c: 0, i: 0 } }, 1) < migrantRoom({ ...happy, demand: { r: 9, c: 0, i: 0 } }, 2), 'more lanes, more room');
 assert.equal(migrantRoom({ ...happy, demand: { r: -.5, c: 0, i: 0 } }, 2), 0, 'no demand, nobody');
});

test('moving vans: arrivals run gate → home on the step\'s analysis; a fresh analysis has none', () => {
 const { c, s } = town(true);
 let moves: ReturnType<typeof step>['analysis']['moves'] = [];
 for (let d = 0; d < 90 && !moves.length; d++) moves = step(c, s).analysis.moves;
 assert.ok(moves.length, 'someone moved in');
 const m = moves[0], gate = m.from;
 assert.ok(c.roads[gate] && (gate%N === 0 || gate%N === N-1 || gate < N || gate >= N*(N-1)), 'from an edge road tile');
 assert.ok(c.roads[m.to] && m.n > 0);
 assert.deepEqual(analyze(c, s).moves, []);
});

test('moving vans keep the same routes with or without cached road access', () => {
 const { c, s } = town(true), fresh = City.from(c.serialize()), freshState = structuredClone(s);
 let trips = 0;
 for (let day = 0; day < 45; day++) {
  if (day === 20) { road(c, 30, 20, 30, 30); road(fresh, 30, 20, 30, 30); }
  const cached = step(c, s).analysis.moves, uncached = step(fresh, freshState, false).analysis.moves;
  assert.deepEqual(cached, uncached);
  if (day >= 20) trips += cached.length;
 }
 assert.ok(trips > 0, 'vans still ran after the road edit');
});

test('established homes with adequate satisfaction shed over-target occupancy gradually', () => {
 const run = (day: number) => {
  const c = new City(N), s = newState();
  road(c, 0, 30, 59, 30);
  c.place('utility', 2, 31);
  c.place('shop', 8, 31);
  c.place('police', 12, 31);
  assert.ok(c.place('park', 18, 31));
  const home = c.place('home', 8, 28, 0, 0, { w: 2, d: 2, floors: 2 })!;
  home.occ = .76;
  s.day = day;
  s.demand.r = 0;
  const { analysis } = step(c, s);
  assert.ok(targetOcc(home, analysis, s) < .76);
  assert.ok(analysis.happiness[28*N+8] > .25);
  return home.occ!;
 };
 const early = run(359), established = run(360);
 assert.ok(early < established && established <= .76);
});

test('established homes need adequate satisfaction, demand and reachable vacancies to fill above the legacy cap', () => {
 const initialOccupancy = .9995;
 const run = (connected: boolean, demand: number, day: number, services = true) => {
  const c = new City(N), s = newState();
  road(c, 0, 30, 59, 30);
  road(c, 0, 45, 59, 45);
  c.place('utility', 2, 31);
  c.place('shop', 8, 31);
  c.place('police', 12, 31);
  assert.ok(c.place('park', 18, 31));
  if (services) {
   c.place('fire', 4, 31);
   c.place('clinic', 17, 31);
   c.place('school', 0, 28);
  }
  for (let x = 18; x < 49; x += 3) c.place('factory', x, connected ? 27 : 46);
  const home = c.place('home', 8, 28, 0, 0, { w: 2, d: 2, floors: 2 })!;
  home.occ = initialOccupancy;
  s.day = day;
  s.demand.r = demand;
  const { analysis } = step(c, s);
  assert.ok(targetOcc(home, analysis, s) < initialOccupancy, 'starts above the legacy cap');
  const mood = analysis.happiness[28*N+8];
  assert.equal(mood >= .55, services, `satisfaction is ${mood}`);
  assert.ok(analysis.traffic.employment.jobs > analysis.traffic.employment.workers, 'citywide vacancies exist');
  return home.occ;
 };
 assert.ok(run(true, 1, 360) > initialOccupancy);
 assert.equal(run(false, 1, 360), initialOccupancy, 'vacancies on the other road network do not count');
 assert.equal(run(true, 0, 360), initialOccupancy, 'zero demand does not admit extra residents');
 assert.ok(run(true, 1, 360, false) <= initialOccupancy, 'low satisfaction does not admit extra residents');
 assert.ok(run(true, 1, 359)! < initialOccupancy, 'the first year still uses legacy departures');
});

function mixedStorefront(occupancy: number, demand: number) {
 const c = new City(N), s = newState();
 road(c, 0, 30, 59, 30);
 c.place('utility', 2, 31);
 c.place('shop', 8, 31);
 c.place('police', 37, 31);
 c.place('park', 15, 31);
 c.place('fire', 4, 31);
 for (let x = 18; x < 49; x += 3) c.place('factory', x, 27);
 const mixed = c.place('mixed', 8, 28, 0, 0, { w: 2, d: 2, floors: 2 })!;
 mixed.occ = occupancy;
 s.day = 360;
 s.demand.r = demand;
 s.taxes.r = 11;
 const { analysis: a } = step(c, s), i = 28*N+8;
 const storefront = .55 + a.landValue[i]*.6 - a.pollution[i]*.4;
 assert.ok(a.happiness[i] >= .55);
 assert.equal(a.food.share.get(mixed.id), 1);
 return { occupancy: mixed.occ!, storefront, target: targetOcc(mixed, a, s) };
}

test('mixed-use headroom stops at the storefront occupancy limit', () => {
 const { occupancy, storefront, target } = mixedStorefront(.842, 1);
 assert.ok(target < .842 && .842 < storefront);
 assert.equal(occupancy, storefront);
});

test('a lower storefront limit does not evict satisfied residents below that limit', () => {
 const { occupancy, storefront, target } = mixedStorefront(.85, 0);
 assert.ok(target < storefront && storefront < .85 && storefront > .83);
 assert.equal(occupancy, storefront);
});

test('housing headroom does not take jobs filled by riders from another network', () => {
 const run = (metro: boolean) => {
  const c = new City(N), s = newState();
  road(c, 0, 30, 24, 30);
  road(c, 30, 30, 63, 30);
  const utility = c.place('utility', 16, 31)!;
  const police = c.place('police', 11, 31)!;
  assert.ok(c.place('park', 24, 32));
  const fire = c.place('fire', 14, 31)!;
  c.place('clinic', 24, 31);
  c.place('school', 8, 28);
  const west = c.place('metrostation', 19, 28)!, east = c.place('metrostation', 32, 28)!;
  if (metro) {
   s.lines = [{ id: 1, name: '', color: 0, mode: 'metro', stops: [west.id, east.id], vehicles: 4 }];
   s.tunnels = Array.from({ length: 14 }, (_, x) => 28*N+19+x);
  }
  const home = c.place('home', 20, 31, 0, 0, { w: 2, d: 2, floors: 2 })!;
  home.occ = .99;
  c.workplaces.set(home.id, [{ id: utility.id, z: PUBLIC_JOB, n: 6, minutes: 1 }, { id: police.id, z: PUBLIC_JOB, n: 3, minutes: 1 }, { id: fire.id, z: PUBLIC_JOB, n: 3, minutes: 1 }]);
  const shop = c.place('shop', 17, 27, 0, 0, { w: 2, d: 2, floors: 2 })!;
  for (let x = 31; x < 63; x += 2) {
   const tower = c.place('highrise', x, 31, 0, 0, { w: 2, d: 2, floors: 8 })!;
   tower.occ = 1;
   tower.wealth = 'poor';
  }
  s.day = 360;
  s.demand.r = 1;
  const { analysis } = step(c, s), { filled } = analysis.traffic.employment;
  assert.ok(targetOcc(home, analysis, s) < .99 && analysis.happiness[31*N+20] >= .55);
  assert.equal(filled.get(shop.id) === jobsOf(shop), metro);
  return home.occ;
 };
 assert.ok(run(false) > .99);
 assert.equal(run(true), .99);
});

test('the new map reaches the edge and does not shrink over a year', () => {
 for (const make of [() => createDemo(), () => createDemo(true)]) assert.ok(analyze(make()).gates > 0);
 // A guided new city: plant, clinic, and homes / jobs along the avenue.
 const e = createEmpty(), n = e.size, es = newState(2), y = n/2;
 e.place('utility', n/2-30, y+1);
 e.place('clinic', n/2+22, y+1);
 for (let x = n/2-26; x < n/2+20; x++) { for (const r of [y-4, y-3, y-2]) e.zones[r*n+x] = 1; for (const r of [y+1, y+2, y+3]) e.zones[r*n+x] = x < n/2 ? 2 : 3; }
 const pops: number[] = []; for (let m = 0; m < 12; m++) { days(e, es, 30); pops.push(es.pop); }
 assert.ok(pops[11] > 100 && pops.every((p, i) => i === 0 || p >= pops[i-1]*.95), pops.join());
 // Cutting the avenue off the edge stops moving in; laying it back resumes it.
 const cut = (on: 0 | 1) => { for (let x = n-6; x < n; x++) for (const r of [y-1, y]) e.roads[r*n+x] = on; };
 cut(0); assert.equal(analyze(e, es).gates, 0);
 days(e, es, 30); assert.equal(es.movedIn, 0); assert.ok(growthBlockers(e, es, analyze(e, es)).some(b => b.key === 'cutoff'));
 cut(1); days(e, es, 30); assert.ok(es.migrants > 0);
});

test('clearing the last edge road asks first; clearing one of several does not', () => {
 const M = 128, c = createEmpty(M), y = M/2;
 assert.ok(clearCutsOutside(c, { x: M-3, y: y-1 }, { x: M-1, y }));
 assert.ok(!clearCutsOutside(c, { x: M-3, y: y-1 }, { x: M-1, y: y-1 }), 'one lane still reaches the edge');
 assert.ok(!clearCutsOutside(c, { x: 10, y: 10 }, { x: 12, y: 12 }), 'nothing on the edge in the box');
 assert.ok(!clearCutsOutside(new City(N), { x: 0, y: 0 }, { x: N-1, y: N-1 }), 'no edge roads to lose');
});

test('a nearly empty home that is still filling is not marked abandoned', () => {
 const { c, s } = town(true), fresh = c.place('home', 10, 27)!; fresh.occ = 0;
 const a = analyze(c, s);
 assert.ok(.15+a.happiness[27*N+10]*1.15 > .25, 'its mood would fill it');
 assert.ok(!collectProblems(c, a).some(p => p.id === fresh.id), 'moving in, not abandoned');
 const island = new City(N); road(island, 10, 10, 20, 10); island.place('utility', 10, 11); const h = island.place('home', 14, 8)!; h.occ = .1;
 assert.ok(collectProblems(island, analyze(island)).some(p => p.id === h.id && p.kind === 'abandoned'), 'a cut-off empty home is');
});

test('old saves: a city with no road to the edge gets one free road on load (after centring), and keeps growing', () => {
 // A version-4 save of a legacy 128 map: its roads stop short of the edge, and a house blocks the straight way west.
 const c = new City(LEGACY_SIZE);
 road(c, 40, 60, 80, 61); c.place('utility', 40, 62);
 c.place('factory', 30, 60, 0, 0, { w: 2, d: 2, floors: 1 }); c.place('tree', 20, 60);
 zone(c, 1, 42, 57, 78, 59); zone(c, 2, 42, 62, 60, 64); zone(c, 3, 62, 62, 78, 64);
 const v4 = { ...toStored({ city: c.serialize(), sim: newState(4), savedAt: 1 }), version: 4 } as Record<string, unknown>;
 delete (v4.sim as Record<string, unknown>).migrants; delete (v4.sim as Record<string, unknown>).movedIn;
 const g = readSave(v4);
 assert.equal(g.gateFix, true); assert.equal(g.sim.migrants, 0);
 const { city, linked } = loadCity(g, MAP_SIZE);
 assert.equal(city.size, MAP_SIZE);
 const a = analyze(city);
 assert.ok(linked > 64, `${linked} road tiles to the real (256) edge`); assert.equal(a.gates, 1);
 assert.ok(a.entry[(58+64)*MAP_SIZE+50+64] >= 0, 'the district now reaches a gate');
 assert.ok([...city.buildings.values()].some(b => b.kind === 'factory'), 'buildings stand; the road goes around them');
 // Deterministic: the same save loads into the same city and replays the same future.
 const again = loadCity(readSave(v4), MAP_SIZE).city, s1 = structuredClone(g.sim), s2 = structuredClone(g.sim);
 assert.deepEqual(again.roads, city.roads);
 days(city, s1, 120); days(again, s2, 120);
 assert.deepEqual(s1, s2); assert.ok(s1.pop > 0, `grows after the fix: ${s1.pop}`);
 // A current save never gets roads added, even when the player cut it off.
 const now = readSave(toStored({ city: new City(N).serialize(), sim: newState(1), savedAt: 1 }));
 assert.equal(now.gateFix, undefined); assert.ok(SAVE_VERSION >= 6);
 const back = decodeSaveFile(encodeSaveFile({ ...now, sim: { ...now.sim, migrants: 12, movedIn: 7 } }));
 assert.equal(back.sim.migrants, 12); assert.equal(back.sim.movedIn, 7);
});

test('connectToEdge: nothing to do when a road already reaches the edge or there are no roads', () => {
 assert.equal(connectToEdge(createEmpty(N)), 0);
 assert.equal(connectToEdge(new City(N)), 0);
 const c = new City(N); road(c, 20, 20, 30, 20); const before = [...c.roads].reduce((t, v) => t+v, 0);
 const k = connectToEdge(c);
 assert.equal([...c.roads].reduce((t, v) => t+v, 0), before+k); assert.equal(gateRoutes(c).gates, 1);
 assert.equal(k, 20, 'the shortest way out (west from x=20 or north from y=20)');
 const data: CityData = c.serialize(); assert.equal(data.roads.length, N*N);
});
