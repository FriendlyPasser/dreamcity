import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, type Building } from '../src/core';
import { analyze, census, newState, ROAD_REACH, seedRawSupplies, serviceBudget, step } from '../src/sim';
import { GARBAGE, WASTE, WASTE_KINDS, garbageGeneration, garbagePower, isWaste, settleGarbage, trashSource } from '../src/garbage';
import { applyEdit, beginUndo, finishUndo, type Edit } from '../src/edits';
import { levelFor } from '../src/progress';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, SAVE_VERSION } from '../src/savefile';
import { TRUCK } from '../src/freight';
import { buildingAccess, neighbours, roadAccess, roadComponents } from '../src/traffic';
import { motorRoad } from '../src/roads';
import { garbageScenario } from '../src/balance';

function fixture() {
 const city = new City(64), sim = newState(7);
 city.roads.fill(1, 20*64, 21*64); sim.milestone = levelFor(150); sim.money = 100000;
 const home = city.place('home', 12, 18)!, shop = city.place('shop', 16, 18)!, factory = city.place('factory', 20, 18)!, lab = city.place('lab', 24, 18)!;
 city.place('utility', 8, 18); home.health = 1;
 for (const x of [28, 32, 36]) city.place('home', x, 18);
 return { city, sim, home, shop, factory, lab };
}
const sum = (m: ReadonlyMap<number, number>) => [...m.values()].reduce((s, n) => s+n, 0);
function waste() {
 const f = fixture(), station = f.city.place('garbage', 12, 21)!, recycler = f.city.place('recycler', 16, 21)!, incinerator = f.city.place('incinerator', 20, 21)!, landfill = f.city.place('landfill', 24, 21)!;
 return { ...f, station, recycler, incinerator, landfill };
}
test('power-only garbage planning matches full analysis without collection work',()=>{
 for(const budget of [0,.5,1])for(const sorting of [false,true])for(const stored of [0,10,1000]){
  const {city,sim,station}=waste();station.store=stored;sim.sorting=sorting;sim.budgets.garbage=budget;
  const before=city.serialize(),analysis=analyze(city,sim);
  const actual=garbagePower(city,serviceBudget(sim,'garbage'),sorting,roadAccess(city,ROAD_REACH),roadComponents(city),id=>analysis.publicStaff.get(id)?.factor??1);
  assert.equal(actual,analysis.garbage.power);assert.deepEqual(city.serialize(),before);
 }
 const city=new City(16);assert.equal(garbagePower(city,1,false,roadAccess(city,ROAD_REACH),roadComponents(city)),0);
});
function undoable(city: City, sim: ReturnType<typeof newState>, e: Edit) {
 const before = beginUndo(city, sim, e)!; assert.ok(before); assert.ok(applyEdit(city, sim, e).ok);
 return finishUndo(city, sim, before);
}

test('a promenade blocks station-to-processor transfers and the incinerator power forecast', () => {
 const { city, sim } = fixture();
 const station = city.place('garbage', 12, 21)!, incinerator = city.place('incinerator', 24, 21)!;
 station.store = 100;
 const before = analyze(city, sim).garbage;
 assert.ok((before.processed.get(incinerator.id) ?? 0) > 0);
 assert.ok(before.power > 0);
 city.roads[20*64+20] = 4;
 const after = analyze(city, sim).garbage;
 assert.equal(after.processed.get(incinerator.id), undefined);
 assert.equal(after.consumed.get(station.id), 0);
 assert.equal(after.power, 0);
 assert.equal(garbagePower(city, 1, false, roadAccess(city, ROAD_REACH, motorRoad), roadComponents(city, motorRoad)), 0);
});

test('generation follows final bought/sold/produced units, not demand or capacity; analyze is pure', () => {
 const { city, sim, home, shop, factory, lab } = fixture();
 seedRawSupplies(city, sim);
 const a = analyze(city, sim), gen = garbageGeneration(city, a), h = a.econ.homes.get(home.id)!;
 assert.ok(h.bought.reduce((s, n) => s+n, 0) > 0);
 assert.equal(gen.get(home.id), h.bought.reduce((s, n) => s+n, 0)*GARBAGE.home);
 for (const b of [shop, factory, lab]) {
  let units = 0;
  for (const bal of [a.food, a.daily, a.appl]) {
   const r = bal.role.get(b.id); if (!r) continue;
   const g = bal.groups[bal.group.get(b.id)!];
   units += b === shop ? g.sold*r.retail/g.retail*GARBAGE.shop : (bal.made.get(b.id) ?? 0)*GARBAGE.industry;
  }
  assert.equal(gen.get(b.id), units); assert.ok(units > 0);
 }
 const before = city.serialize(); analyze(city, sim); assert.deepEqual(city.serialize(), before);
 const scaled = structuredClone(a); for (const b of scaled.econ.homes.values()) b.bought = b.bought.map(v => v/2);
 assert.equal(garbageGeneration(city, scaled).get(home.id), gen.get(home.id)!/2);
 settleGarbage(city, a, true); assert.equal(home.trash, gen.get(home.id));
 for (const h of a.econ.homes.values()) h.bought.fill(0);
 assert.equal(garbageGeneration(city, a).get(home.id), 0);
 assert.equal(garbageGeneration(new City(16), analyze(new City(16), newState())).size, 0);
});

test('attained town milestone gates generation; trash accumulates without collection and is bounded', () => {
 const { city, sim, home } = fixture(); sim.milestone = levelFor(50);
 for (let d = 0; d < 4; d++) step(city, sim);
 assert.equal(home.trash ?? 0, 0); assert.ok(sim.milestone < levelFor(150));
 sim.milestone = levelFor(150); step(city, sim); assert.ok(home.trash! > 0);
 const a = analyze(city, sim); home.trash = GARBAGE.trashCap;
 settleGarbage(city, a, true); assert.equal(home.trash, GARBAGE.trashCap);
});

test('total isolated satisfaction loss including land value is at most .08; sorting costs .01', () => {
 const { city, sim, home } = fixture();
 city.place('police', 2, 18); city.place('fire', 4, 18); city.place('clinic', 6, 21); city.place('school', 8, 21); city.place('park', 10, 21);
 for (const ratio of [0, .1, .5, 1]) {
  home.trash = 0; const clean = analyze(city, sim), i = home.y*64+home.x;
  home.trash = GARBAGE.trashCap*ratio; const dirty = analyze(city, sim);
  const loss = clean.happiness[i]-dirty.happiness[i]; assert.ok(loss >= -1e-7 && loss <= .08*ratio+1e-7, `${ratio}: ${loss}`);
  assert.ok(clean.landValue[i]-dirty.landValue[i] <= GARBAGE.landPenalty*ratio+1e-7);
  assert.ok(dirty.landValue[i] <= clean.landValue[i]);
  sim.sorting = true; const sorted = analyze(city, sim); sim.sorting = false;
  assert.ok(dirty.happiness[i]-sorted.happiness[i] <= .0100001);
 }
});

test('station collects along its road catchment, stops at storage cap, and adds exact truck PCE', () => {
 const { city, sim, home, station } = waste(); home.trash = 80;
 city.place('home', 52, 18, 0, 0, { w: 2, d: 2, floors: 15 });
 const a = analyze(city, sim); assert.equal(a.garbage.collected.get(station.id), 80);
 const road = 20*64+12; assert.ok(a.traffic.flow[road] >= a.garbage.flow[road]);
 assert.ok(Math.abs(a.garbage.flow[road]-80/TRUCK.load*TRUCK.pce*TRUCK.peak) < 1e-6);
 settleGarbage(city, a, false); assert.equal(home.trash, 0); assert.equal(station.store, 80);
 city.remove([...city.buildings.values()].find(b => b.kind === 'recycler')!.id);
 city.remove([...city.buildings.values()].find(b => b.kind === 'incinerator')!.id);
 city.remove([...city.buildings.values()].find(b => b.kind === 'landfill')!.id);
 station.store = GARBAGE.storeCap; home.trash = 80;
 assert.equal(sum(analyze(city, sim).garbage.collected), 0);
 station.store = GARBAGE.storeCap-10; const partial = analyze(city, sim); assert.equal(sum(partial.garbage.collected), 10);
 settleGarbage(city, partial, false); assert.equal(station.store, GARBAGE.storeCap); assert.equal(home.trash, 70);
 const far = city.place('home', 55, 18)!; far.trash = 50; station.store = 0; home.trash = 0;
 assert.equal(sum(analyze(city, sim).garbage.collected), 0);
 city.roads[20*64+14] = 0; home.trash = 30;
 assert.equal(analyze(city, sim).garbage.removed.get(home.id), 30, 'station and home remain on the same side of the break');
});

test('each processor has bounded throughput; landfill is dirty and finite, recycler clean, incinerator powers actual processing', () => {
 for (const kind of ['landfill', 'incinerator', 'recycler'] as const) {
  const { city, sim } = fixture(), station = city.place('garbage', 12, 21)!, p = city.place(kind, 20, 21)!;
  city.place('home', 52, 18, 0, 0, { w: 2, d: 2, floors: 15 });
  const empty = analyze(city, sim); assert.equal(empty.garbage.processed.size, 0); assert.equal(empty.garbage.power, 0);
  station.store = 600; const a = analyze(city, sim), i = p.y*64+p.x;
  const expected = kind === 'recycler' ? 100 : WASTE[kind].throughput;
  assert.equal(a.garbage.processed.get(p.id), expected);
  if (kind === 'landfill') { assert.ok(a.pollution[i] >= .65); assert.equal(a.garbage.power, 0); assert.equal(a.garbage.raw.size, 0); }
  if (kind === 'incinerator') {
   assert.ok(a.pollution[i] >= .3 && a.noise[i] >= .35); assert.equal(a.garbage.power, expected*GARBAGE.power);
   assert.equal(a.utility.capacity-empty.utility.capacity, expected*GARBAGE.power);
   sim.budgets.utility = 1.5; const boosted = analyze(city, sim); assert.equal(boosted.utility.capacity-a.utility.capacity, 1000);
  }
  if (kind === 'recycler') { assert.equal(a.pollution[i], empty.pollution[i]); assert.equal(a.garbage.raw.get(p.id)!.daily, expected*GARBAGE.wood); }
  settleGarbage(city, a, false); assert.equal(station.store, 600-expected);
  if (kind === 'landfill') {
   assert.equal(p.fill, expected); p.fill = GARBAGE.landfillCap-3; station.store = 100;
   const last = analyze(city, sim); assert.equal(last.garbage.processed.get(p.id), 3); settleGarbage(city, last, false);
   assert.equal(p.fill, GARBAGE.landfillCap); assert.equal(sum(analyze(city, sim).garbage.processed), 0); assert.equal(station.store, 97);
  }
 }
});

test('a station collects and sends waste through both disconnected street frontages, matching coverage', () => {
 const city = new City(64), sim = newState(); sim.milestone = levelFor(150);
 for (const y of [29, 32]) for (let x = 16; x <= 40; x++) city.roads[y*64+x] = 1;
 const station = city.place('garbage', 30, 30)!, landfill = city.place('landfill', 34, 33)!;
 const homes = [city.place('home', 24, 27)!, city.place('home', 24, 33)!];
 for (const b of homes) b.trash = 40;
 station.store = 100;
 const a = analyze(city, sim);
 for (const b of homes) { assert.ok(a.coverage.garbage[b.y*64+b.x] > 0); assert.equal(a.garbage.removed.get(b.id), 40); }
 assert.equal(a.garbage.collected.get(station.id), 80);
 assert.equal(a.garbage.processed.get(landfill.id), 100);
 assert.deepEqual(new Set(a.garbage.trips.map(t => Math.floor(t.from/64))), new Set([29, 32]));
 for (const t of a.garbage.trips) {
  assert.equal(t.path[0], t.from); assert.equal(t.path.at(-1), t.to);
  assert.ok(t.path.every(i => city.roads[i] && Math.floor(i/64) === Math.floor(t.from/64)));
 }
 settleGarbage(city, a, false); assert.equal(station.store, 80); assert.equal(landfill.fill, 100);
});

test('collection can use a covered frontage even when a home prefers another disconnected street', () => {
 const city = new City(64), sim = newState(); sim.milestone = levelFor(150);
 for (const y of [29, 32]) for (let x = 16; x <= 40; x++) city.roads[y*64+x] = 1;
 city.place('garbage', 30, 33);
 const home = city.place('home', 24, 30)!; home.trash = 40;
 const a = analyze(city, sim);
 assert.ok(a.coverage.garbage[home.y*64+home.x] > 0);
 assert.equal(a.garbage.removed.get(home.id), 40);
 assert.ok(a.garbage.trips[0].path.every(i => Math.floor(i/64) === 32));
});

test('pickup uses station coverage when every home access tile prefers an uncovered street', () => {
 for (const kind of ['home', 'shop', 'factory', 'lab'] as const) {
  const city = new City(64), sim = newState(); sim.milestone = levelFor(150);
  for (const y of [29, 33]) for (let x = 16; x <= 40; x++) city.roads[y*64+x] = 1;
  const station = city.place('garbage', 30, 34)!, b = city.place(kind, 24, 30)!;
  const connected = city.place('landfill', 34, 34)!, disconnected = city.place('landfill', 34, 26)!;
  city.place('home', 37, 34, 0, 0, { w: 2, d: 2, floors: 4 });
  b.trash = 40; station.store = 100;
  const access = roadAccess(city, ROAD_REACH), before = access.slice(), road = buildingAccess(city, b, access);
  assert.equal(Math.floor(road/64), 29);
  if (kind === 'home') for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) assert.equal(Math.floor(access[y*64+x]/64), 29);
  const a = analyze(city, sim);
  assert.ok(a.coverage.garbage[b.y*64+b.x] > 0); assert.equal(a.garbage.removed.get(b.id), 40);
  assert.equal(a.garbage.collected.get(station.id), 40);
  assert.equal(a.garbage.processed.get(connected.id), 100); assert.equal(a.garbage.processed.get(disconnected.id) ?? 0, 0);
  assert.ok(a.garbage.trips.every(t => t.path.every(i => city.roads[i] && Math.floor(i/64) === 33)));
  assert.deepEqual(roadAccess(city, ROAD_REACH), before);
  settleGarbage(city, a, false); assert.equal(b.trash, 0); assert.equal(station.store, 40);
 }
});

test('every covered trash source in demo and maintained cities gets pickup when capacity is spare', t => {
 let checked = 0;
 for (const make of [() => ({ city: createDemo(false), sim: newState(7) }), () => ({ city: createDemo(false, 128), sim: newState(7) }), () => garbageScenario('landfill', 1)]) {
  const { city, sim } = make(), sources = [...city.buildings.values()].filter(trashSource);
  const trash = GARBAGE.collect*.25/(sources.length+1);
  for (const budget of [.5, 1, 1.5]) {
   sim.budgets.garbage = budget;
   for (const b of city.buildings.values()) {
    if (trashSource(b)) b.trash = trash;
    if (b.kind === 'garbage') { b.store = 0; b.recyclable = 0; }
    if (b.kind === 'landfill') b.fill = 0;
   }
   const a = analyze(city, sim); let covered = 0;
   for (const b of sources) {
    const served = a.coverage.garbage[b.y*city.size+b.x] > 0;
    const removed = a.garbage.removed.get(b.id) ?? 0;
    assert.ok(removed >= 0 && removed <= trash);
    if (served) assert.equal(removed, trash, `${city.size}, budget ${budget}, ${b.kind} #${b.id} (${b.x},${b.y})`);
    if (served) covered++;
   }
   assert.ok(covered > 0); checked += covered;
   const stations = [...city.buildings.values()].filter(b => b.kind === 'garbage');
   const frontages = new Set<number>();
   for (const b of stations) {
    assert.ok((a.garbage.collected.get(b.id) ?? 0) < GARBAGE.collect*budget);
    for (let y = b.y; y < b.y+b.d; y++) for (let x = b.x; x < b.x+b.w; x++) for (const j of neighbours(y*city.size+x, city.size)) if (j >= 0 && city.roads[j]) frontages.add(j);
   }
   for (const trip of a.garbage.trips) {
    assert.ok(frontages.has(trip.from)); assert.equal(trip.path[0], trip.from); assert.equal(trip.path.at(-1), trip.to);
    for (let i = 0; i < trip.path.length; i++) {
     assert.ok(city.roads[trip.path[i]]);
     if (i) assert.ok(neighbours(trip.path[i-1], city.size).includes(trip.path[i]));
    }
   }
   assert.ok(Math.abs(sum(a.garbage.collected)-sum(a.garbage.removed)) < 1e-8);
   settleGarbage(city, a, false);
   for (const b of sources) assert.equal(b.trash, trash-(a.garbage.removed.get(b.id) ?? 0));
   assert.ok([...city.buildings.values()].filter(b => isWaste(b.kind)).every(b => (b.store ?? 0) <= GARBAGE.storeCap));
  }
 }
 t.diagnostic(`covered building/budget checks: ${checked}`);
});

test('recycling never reclassifies stored residue, including after sorting changes and a save reload', () => {
 for (const sorting of [false, true]) {
  const { city, sim, station, recycler, incinerator, landfill, home } = waste();
  city.remove(incinerator.id); city.remove(landfill.id); station.store = 400; sim.sorting = sorting;
  let processed = 0;
  for (let day = 0; day < 8; day++) {
   const a = analyze(city, sim); processed += a.garbage.processed.get(recycler.id) ?? 0;
   settleGarbage(city, a, false);
  }
  assert.equal(processed, 400*(sorting ? .6 : .25));
  assert.equal(station.store, 400-processed); assert.equal(station.recyclable, 0);
  sim.sorting = !sorting;
  const loaded = readSave(toStored({ city: city.serialize(), sim, savedAt: 1 }));
  assert.equal(loaded.city.buildings.find(b => b.id === station.id)!.recyclable, 0);
  assert.equal(sum(analyze(City.from(loaded.city), loaded.sim).garbage.processed), 0);
  assert.equal(sum(analyze(city, sim).garbage.processed), 0);
  home.trash = 100;
  settleGarbage(city, analyze(city, sim), false);
  const fresh = 100*(sim.sorting ? .6 : .25);
  assert.equal(station.recyclable, fresh);
  const next = analyze(city, sim); assert.equal(next.garbage.processed.get(recycler.id), fresh);
  settleGarbage(city, next, false); assert.equal(station.store, 500-processed-fresh);
 }
 const { city, sim, station, recycler } = waste(); station.store = 100; sim.budgets.garbage = 0;
 const stopped = analyze(city, sim); assert.equal(sum(stopped.garbage.processed), 0);
 settleGarbage(city, stopped, false); assert.equal(station.store, 100); assert.equal(station.recyclable, 25);
 city.remove(recycler.id); settleGarbage(city, analyze(city, sim), false);
 assert.equal(station.recyclable, 25);
});

test('recycled wood and parts enter balances on their own component, including a network without a gate', () => {
 const { city, sim, station, recycler } = waste(); station.store = 400;
 assert.ok(city.place('fire', 27, 21));
 city.roads[20*64] = 0; city.roads[20*64+63] = 0;
 const a = step(city, sim).analysis, amount = a.garbage.processed.get(recycler.id)!;
 assert.equal(a.daily.role.get(recycler.id)!.raw, amount*GARBAGE.wood);
 assert.equal(a.appl.role.get(recycler.id)!.raw, amount*GARBAGE.parts);
 assert.equal(a.daily.stats.raw, amount*GARBAGE.wood); assert.equal(a.appl.stats.raw, amount*GARBAGE.parts);
 const made = (m: Map<number, number>) => [...m.values()].reduce((sum, v) => sum+v, 0);
 assert.equal(made(a.daily.made)+made(a.appl.made), 0); assert.equal(a.appl.stats.rawIn, 0);
 let wood = 0, parts = 0;
 for (let day = 0; day < 6; day++) { const s = step(city, sim).analysis; wood += made(s.daily.made); parts += made(s.appl.made); }
 assert.ok(wood > 0 && parts > 0, 'the fleets bring recycled wood and parts home');
 const detached = city.place('recycler', 40, 40)!; assert.ok(!a.appl.role.has(detached.id));
 const data = city.serialize(), replay = City.from(data), control = City.from(data), state = structuredClone(sim);
 step(control, sim); step(replay, state); assert.deepEqual(control.serialize(), replay.serialize()); assert.deepEqual(sim, state);
});

test('sorting increases recycling and reduces incineration then landfill; all accepted quantities conserve storage', () => {
 const { city, sim, station, recycler, incinerator, landfill } = waste(); station.store = 600; sim.budgets.garbage = .5;
 city.place('home', 52, 18, 0, 0, { w: 2, d: 2, floors: 15 });
 const off = analyze(city, sim).garbage;
 // More recycler capacity exposes the composition split rather than its throughput cap.
 city.place('recycler', 28, 21); city.place('recycler', 32, 21); city.place('recycler', 36, 21);
 city.place('recycler', 40, 21); city.place('recycler', 44, 21); city.place('recycler', 48, 21);
 const before = analyze(city, sim).garbage; sim.sorting = true; const after = analyze(city, sim).garbage;
 const recycling = (p: typeof after) => [...p.processed].filter(([id]) => city.buildings.get(id)!.kind === 'recycler').reduce((s, [, n]) => s+n, 0);
 assert.ok(recycling(after) > recycling(before)); assert.ok((after.processed.get(landfill.id) ?? 0) < (before.processed.get(landfill.id) ?? 0));
 assert.equal(after.processed.get(incinerator.id), before.processed.get(incinerator.id));
 station.store = 100; sim.sorting = false; const lowOff = analyze(city, sim).garbage; sim.sorting = true; const lowOn = analyze(city, sim).garbage;
 assert.ok((lowOn.processed.get(incinerator.id) ?? 0) < (lowOff.processed.get(incinerator.id) ?? 0));
 assert.equal(sum(lowOn.processed), sum(lowOn.consumed)); assert.equal(sum(lowOn.processed), 100);
 assert.ok(off.processed.has(recycler.id));
});

test('recycled wood supplements workshops without replacing all food production from imported crops', () => {
 const { city, sim, station, factory } = waste();
 assert.ok(city.place('fire', 27, 21));
 const before = analyze(city, sim); assert.ok(before.food.stats.rawIn > 0);
 station.store = 400;
 const after = analyze(city, sim);
 assert.ok(after.garbage.raw.size > 0);
 assert.ok(after.food.role.get(factory.id)!.proc > 0);
 assert.ok(after.food.stats.rawIn > 0);
 assert.ok(after.daily.role.get(factory.id)!.proc > before.daily.role.get(factory.id)!.proc);
 assert.ok(Math.abs(after.food.stats.proc+after.daily.stats.proc-before.food.stats.proc-before.daily.stats.proc) < 1e-9);
 city.roads[20*64] = 0; city.roads[20*64+63] = 0;
 const closed = analyze(city, sim);
 assert.equal(closed.food.stats.rawIn, 0); assert.equal(closed.food.stats.local, 0);
 assert.equal(closed.daily.stats.proc, after.food.stats.proc+after.daily.stats.proc);
 assert.equal(closed.daily.stats.local, 0);
 let wood = 0;
 for (let day = 0; day < 4; day++) for (const v of step(city, sim).analysis.daily.made.values()) wood += v;
 assert.ok(wood > 0);
});

test('garbage budget scales only waste collection/processing/upkeep, not other service coverage', () => {
 const { city, sim, home, station, landfill, recycler, incinerator } = waste(); station.store = 600; home.trash = 100;
 city.remove(recycler.id); city.remove(incinerator.id);
 const other = city.place('home', 14, 18)!; other.trash = 100;
 sim.budgets.garbage = .5; const low = analyze(city, sim); sim.budgets.garbage = 1.5; const high = analyze(city, sim);
 assert.equal(high.garbage.processed.get(landfill.id)!/low.garbage.processed.get(landfill.id)!, 3);
 assert.ok(sum(high.garbage.collected) > sum(low.garbage.collected));
 for (const k of ['utility', 'police', 'fire', 'school', 'clinic', 'park'] as const) assert.deepEqual(high.coverage[k], low.coverage[k]);
 assert.equal(census(city).upkeepByService.garbage, WASTE.garbage.upkeep+WASTE.landfill.upkeep);
});

test('facility placement enforces unlock/frontage, freebuild bypasses price; sorting and park conversion undo safely', () => {
 const city = new City(64), sim = newState(); city.roads.fill(1, 20*64, 21*64); sim.money = 100000;
 for (const [kind, population] of [['garbage', 150], ['landfill', 150], ['recycler', 400], ['incinerator', 1000]] as const) {
  sim.milestone = levelFor(population)-1; assert.equal(applyEdit(city, sim, { t: 'service', kind, p: { x: 4, y: 21 } }).ok, false);
  sim.milestone++; assert.equal(applyEdit(city, sim, { t: 'service', kind, p: { x: 4, y: 30 } }).ok, false);
  const undo = undoable(city, sim, { t: 'service', kind, p: { x: 4, y: 21 } }); assert.ok(applyEdit(city, sim, { t: 'undo', rec: undo }).ok);
 }
 const policy = undoable(city, sim, { t: 'sorting', on: true }); assert.equal(sim.sorting, true); assert.ok(applyEdit(city, sim, { t: 'undo', rec: policy }).ok); assert.equal(sim.sorting, false);
 const landfill = city.place('landfill', 8, 21)!; assert.equal(applyEdit(city, sim, { t: 'landfillPark', id: landfill.id }).ok, false);
 landfill.fill = GARBAGE.landfillCap; const money = sim.money, rec = undoable(city, sim, { t: 'landfillPark', id: landfill.id });
 const park = city.at(8, 21)!; assert.equal(park.kind, 'citypark'); assert.deepEqual([park.w, park.d], [3, 3]); assert.equal(sim.money, money-GARBAGE.conversion);
 assert.ok(applyEdit(city, sim, { t: 'undo', rec }).ok); assert.equal(city.at(8, 21)!.fill, GARBAGE.landfillCap); assert.equal(sim.money, money);
 sim.free = 1; sim.milestone = 0; sim.money = 0; assert.ok(applyEdit(city, sim, { t: 'service', kind: 'incinerator', p: { x: 4, y: 21 } }).ok);
});

test('v41–43 migration fills garbage defaults and historical budgets; v44 validates state and steps after roundtrip', () => {
 const { city, sim, home, station, landfill } = waste(); home.trash = 12; station.store = 30; landfill.fill = 55; sim.sorting = true;
 sim.day = 29; step(city, sim);
 const game = () => ({ city: city.serialize(), sim, savedAt: 1 });
 assert.equal(SAVE_VERSION, 70); const back = decodeSaveFile(encodeSaveFile(game())); assert.deepEqual(back.city, game().city); assert.equal(back.sim.sorting, true);
 const old = structuredClone(toStored(game())); old.version = 41; delete (old.sim as Partial<typeof sim>).sorting; delete (old.sim.budgets as Partial<typeof sim.budgets>).garbage;
 for (const b of old.city.buildings) { delete b.trash; delete b.store; delete b.recyclable; delete b.fill; }
 for (const p of old.sim.history) if (p.detail) delete (p.detail.svc as Partial<typeof p.detail.svc>).garbage;
 for (const version of [41,42,43]) {
  const migrated=readSave({...structuredClone(old),version});
  assert.equal(toStored(migrated).version,SAVE_VERSION);assert.equal(migrated.sim.sorting,false);assert.equal(migrated.sim.budgets.garbage,1);
  assert.deepEqual(migrated.sim.installments,[]);assert.equal(migrated.sim.nextInstallmentId,1);
  assert.equal(migrated.sim.history[0].detail!.svc.garbage,0);
  assert.doesNotThrow(()=>step(City.from(migrated.city),migrated.sim));
 }
 const loaded = readSave(old); assert.equal(loaded.sim.sorting, false); assert.equal(loaded.sim.budgets.garbage, 1); assert.equal(loaded.city.buildings.find(b => b.id === home.id)!.trash, 0);
 const current=structuredClone(old);current.version=43;
 current.sim.taxes.ind={works:3,tech:4,farm:5,forest:6};current.sim.taxes.res={poor:4,mid:5,rich:6};
 current.sim.installments=[{id:1,label:'城市公园',total:2808,remaining:2574,monthsLeft:11}];current.sim.nextInstallmentId=2;
 const upgraded=readSave(current);
 assert.deepEqual(upgraded.sim.taxes,current.sim.taxes);assert.deepEqual(upgraded.sim.installments,current.sim.installments);assert.equal(upgraded.sim.nextInstallmentId,2);
 assert.ok(loaded.sim.history.length > 0); assert.equal(loaded.sim.history[0].detail!.svc.garbage, 0);
 assert.doesNotThrow(() => step(City.from(loaded.city), loaded.sim));
 for (const [id, field, bad] of [[home.id, 'trash', -1], [home.id, 'trash', Infinity], [home.id, 'store', 1], [station.id, 'store', 601], [station.id, 'recyclable', 601], [station.id, 'recyclable', -1], [station.id, 'recyclable', Infinity], [home.id, 'recyclable', 1], [landfill.id, 'fill', GARBAGE.landfillCap+1]] as const) {
  const broken = toStored(game()); (broken.city.buildings.find(b => b.id === id)! as Building)[field] = bad; assert.throws(() => readSave(broken));
 }
 const badSorting = toStored(game()); (badSorting.sim as unknown as { sorting: unknown }).sorting = 1; assert.throws(() => readSave(badSorting));
 assert.equal(serviceBudget(loaded.sim, 'garbage'), 1);
});
