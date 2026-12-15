import assert from 'node:assert/strict';
import test from 'node:test';
import { City, occOf, reservedOccupancy, roadConnected, uses } from '../src/core';
import { analyze, newState, ROAD_REACH, step } from '../src/sim';
import { INCIDENT, incidentOutcome, responseScore, responseTimes, sampleIncidents, settleIncident, type IncidentKind } from '../src/incidents';
import { emergencyFleet, emergencyPosition, emergencyVehicles, replayEmergencyTrips } from '../src/emergency';
import { motorRoad } from '../src/roads';
import { buildingAccess, MINUTES_PER_TILE, neighbours, roadAccess, roadComponents } from '../src/traffic';
import { decodeSaveFile, encodeSaveFile, loadCity, readSave, toStored } from '../src/savefile';
import { incidentRows, servicePreview } from '../src/inspect';

function street(station: boolean) {
 const c = new City(32);
 c.roads.fill(1, 15*c.size, 16*c.size);
 if (station) c.place('fire', 8, 13);
 const b = c.place('home', 11, 13)!;
 c.zones[b.y*c.size+b.x] = 1;
 return { c, b, i: b.y*c.size+b.x };
}

function seedForFire(c: City, id: number, day = 0) {
 const a = analyze(c);
 for (let seed = 1; seed < 100_000; seed++) {
  if (sampleIncidents(c, day, seed, a.landValue, a.response).some(e => e.kind === 'fire' && e.id === id)) return seed;
 }
 assert.fail('no seed generated a fire on the fixture');
}

test('a nearby fire station handles a fire promptly, without damage or a notice', () => {
 const { c, b, i } = street(true), s = newState(seedForFire(c, b.id));
 const r = step(c, s);
 const fire = s.recentIncidents.find(e => e.kind === 'fire' && e.id === b.id)!;
 assert.ok(Math.abs(fire.minutes!-r.analysis.response.fire[i]) < .001);
 assert.equal(r.analysis.emergencyTrips[0]?.kind, 'fire');
 assert.equal(incidentOutcome(fire), 'resolved');
 assert.equal(c.buildings.get(b.id), b);
 assert.equal(b.damagedDays, undefined);
 assert.deepEqual(r.burned, []);
 assert.equal(s.monthIncidents.fire.count, 1);
 assert.match(incidentRows(b, s.recentIncidents), /最近事件.*火情.*分钟/);
});

test('a fire no station can reach leaves zoned land and attributes the move-out to safety', () => {
 const { c, b, i } = street(false), s = newState(seedForFire(c, b.id));
 const r = step(c, s);
 assert.equal(r.burned[0]?.id, b.id);
 assert.equal(r.burned[0]?.minutes, null);
 assert.equal(s.totalIncidents.burned, 1);
 assert.equal(s.monthIncidents.fire.answered, 0);
 assert.equal(c.cells[i], 0);
 assert.equal(c.zones[i], 1);
 assert.ok(s.popFlow.reasons.safety > 0);
 assert.equal(s.popFlow.reasons.safety, s.popFlow.movedOut);
});

test('fire survivors fill local vacancies beyond the daily admission limit before leaving the city', () => {
 const { c, b } = street(false);
 const vacancy = c.place('home', 18, 13)!;
 b.occ = 1;
 vacancy.occ = .2;
 const capacity = uses(b).r, beds = uses(vacancy).r*.8;
 const s = newState(seedForFire(c, b.id));
 assert.equal(step(c, s).burned[0]?.id, b.id);
 assert.equal(occOf(vacancy), 1);
 assert.equal(s.popFlow.movedWithin, beds);
 assert.equal(s.popFlow.reasons.safety, capacity-beds);
});

test('traffic lengthens estimates; a station on a disconnected road cannot respond', () => {
 const { c, i } = street(true);
 const minutes = (cost: number) => responseTimes(c, roadAccess(c, ROAD_REACH, motorRoad), new Float32Array(c.cells.length).fill(cost)).fire[i];
 assert.ok(minutes(4) > minutes(1));
 c.roads[15*c.size+10] = 0;
 assert.equal(minutes(1), Infinity);
});

test('the response map and engine both use the station frontage over a disconnected street behind it', () => {
 const { c } = street(true), n = c.size;
 const b = c.place('home', 11, 16)!, i = b.y*n+b.x;
 c.roads.fill(1, 11*n, 12*n);
 const station = [...c.buildings.values()].find(b => b.kind === 'fire')!;
 const access = roadAccess(c, ROAD_REACH, motorRoad), comp = roadComponents(c, motorRoad);
 const cost = new Float32Array(n*n).fill(1);
 assert.equal(buildingAccess(c, station, access), 11*n+station.x);
 const response = responseTimes(c, access, cost);
 assert.equal(response.fire[11*n+station.x], Infinity);
 assert.ok(Number.isFinite(response.fire[i]));
 const fleet = emergencyFleet(c, access, comp, cost, () => 1, () => 1);
 assert.equal(fleet.dispatch('fire', b, response.fire[i]), response.fire[i]);
 assert.equal(fleet.trips[0]?.path[0], 15*n+station.x);
});

test('response routing preserves exact weighted times across routing queues', () => {
 const c = new City(64), n = c.size;
 for (const y of [12, 15]) c.roads.fill(1, y*n, (y+1)*n);
 for (const x of [4, 20, 30, 60]) for (let y = 12; y <= 15; y++) c.roads[y*n+x] = 1;
 c.roads[15*n+17] = 4;
 const stations = [c.place('fire', 3, 10)!, c.place('fire', 7, 16)!];
 const home = c.place('home', 57, 16)!;
 const access = roadAccess(c, ROAD_REACH, motorRoad);
 const roots = stations.map(b => buildingAccess(c, b, access));
 assert.ok(roots.every(root => root >= 0));
 for (const highCost of [16, 17]) {
  const cost = Float32Array.from(c.roads, (_, i) => .5+(i%61)*.08);
  cost[12*n+14] = highCost;
  // Independent per-station Dijkstra with a linear minimum scan.
  const routes = roots.map(root => {
   const dist = new Float32Array(c.roads.length).fill(Infinity);
   dist[root] = INCIDENT.dispatchMinutes;
   const remaining = new Set([...c.roads.keys()].filter(i => motorRoad(c.roads[i])));
   while (remaining.size) {
    let from = -1, best = Infinity;
    for (const i of remaining) if (dist[i] < best) { from = i; best = dist[i]; }
    if (from < 0) break;
    remaining.delete(from);
    for (const to of neighbours(from, n)) if (remaining.has(to) && roadConnected(c, from, to)) {
     dist[to] = Math.min(dist[to], best+cost[to]*MINUTES_PER_TILE);
    }
   }
   return dist;
  });
  const frontage = access.slice();
  for (const b of [...stations, home]) for (let y = b.y; y < b.y+b.d; y++) {
   frontage.fill(buildingAccess(c, b, access), y*n+b.x, y*n+b.x+b.w);
  }
  const expected = Float32Array.from(frontage, road => road < 0 ? Infinity : Math.min(...routes.map(dist => dist[road])));
  assert.ok(expected[home.y*n+home.x] > 16 && Number.isFinite(expected[home.y*n+home.x]));
  assert.deepEqual(responseTimes(c, access, cost).fire, expected);
 }
});

test('response estimates and station preview have no budget radius', () => {
 const { c, i } = street(true), s = newState();
 const before = analyze(c, s);
 s.budgets.fire = 1.5;
 const after = analyze(c, s);
 assert.ok(Math.abs(after.response.fire[i]-before.response.fire[i]) < .001);
 assert.equal(after.coverage.fire[i], before.coverage.fire[i]);
 assert.deepEqual(after.coverage.fire, after.response.fire.map(m => responseScore('fire', m)));
 assert.ok(emergencyVehicles('fire', 1.5, 1) > emergencyVehicles('fire', 1, 1));
 assert.ok(emergencyVehicles('firehq', 1.5, .5) < emergencyVehicles('firehq', 1.5, 1));
 const { c: without } = street(false);
 const base = analyze(without, s);
 const preview = servicePreview(without, 'fire', 1.5, base.dist, { x: 8, y: 13 }, base.coverage.fire);
 assert.ok(preview.gain.includes(i));
 assert.equal(preview.cov[i], before.coverage.fire[i]);
});

test('cached response estimates account for station and road edits', () => {
 const { c, i } = street(true), s = newState();
 const from = analyze(c, s).response.fire[i];
 assert.equal(analyze(c, s).response.fire[i], from);
 c.remove([...c.buildings.values()].find(b => b.kind === 'fire')!.id);
 c.place('fire', 22, 13);
 assert.ok(analyze(c, s).response.fire[i] > from);
 c.roads[15*c.size+18] = 0;
 assert.equal(analyze(c, s).response.fire[i], Infinity);
});

test('daily response maps rotate their congestion update and rebuild on network or station edits', () => {
 const { c, i } = street(true);
 c.place('police', 18, 13);
 c.place('clinic', 23, 13);
 const cache = {};
 const at = (day: number, cost: number) => responseTimes(c, roadAccess(c, ROAD_REACH, motorRoad), new Float32Array(c.cells.length).fill(cost), [], undefined, cache, day);
 const initial = at(0, 1), police = at(1, 2), clinic = at(2, 3), fire = at(3, 4);
 assert.deepEqual(police.fire, initial.fire);
 assert.ok(police.police[i] > initial.police[i]);
 assert.deepEqual(police.clinic, initial.clinic);
 assert.deepEqual(clinic.police, police.police);
 assert.ok(clinic.clinic[i] > initial.clinic[i]);
 assert.ok(fire.fire[i] > initial.fire[i]);
 assert.deepEqual(fire.clinic, clinic.clinic);
 c.place('fire', 10, 16);
 assert.ok(at(3, 4).fire[i] < fire.fire[i]);
 c.roads[15*c.size+15] = 0;
 const edited = at(3, 4);
 assert.equal(edited.police[i], Infinity);
 assert.equal(edited.clinic[i], Infinity);
});

test('the shared fleet sends a farther available engine, then waits for a return when neither is free', () => {
 const { c, b } = street(true), near = [...c.buildings.values()].find(b => b.kind === 'fire')!, far = c.place('fire', 22, 13)!;
 const access = roadAccess(c, ROAD_REACH, motorRoad), comp = roadComponents(c, motorRoad);
 const fleet = emergencyFleet(c, access, comp, new Float32Array(c.cells.length).fill(1), () => .5, () => 1);
 const first = fleet.dispatch('fire', b, 2)!, second = fleet.dispatch('fire', b, 2)!;
 const third = fleet.dispatch('fire', b, 2)!;
 assert.deepEqual(fleet.trips.map(t => t.station), [near.id, far.id, near.id]);
 assert.ok(first < second && first < third);
 assert.ok(fleet.trips[2].depart >= fleet.trips[0].home);
 assert.equal(fleet.trips[0].back.at(-1), fleet.trips[0].path[0]);
 const [replay, waiting] = replayEmergencyTrips(fleet.trips, 12);
 assert.ok(replay.depart > 0 && waiting.depart >= replay.home && waiting.home < 1);
 assert.equal(waiting.period, replay.period);
 assert.ok(!emergencyPosition(replay, 0));
 assert.equal(emergencyPosition(replay, replay.depart)?.pos, 0);
 assert.ok(emergencyPosition(replay, replay.arrive)?.scene);
 assert.ok(emergencyPosition(replay, replay.home)?.returning);
});

test('dispatch searches beyond the closest station when congestion makes another route faster', () => {
 const { c, b } = street(true), farther = c.place('fire', 16, 13)!;
 const access = roadAccess(c, ROAD_REACH, motorRoad), comp = roadComponents(c, motorRoad);
 const cost = new Float32Array(c.cells.length).fill(1);
 cost.fill(5, 15*c.size+9, 15*c.size+12);
 const fleet = emergencyFleet(c, access, comp, cost, () => 1, () => 1);
 fleet.dispatch('fire', b, 5);
 assert.equal(fleet.trips[0]?.station, farther.id);
});

test('late police response temporarily lowers safety in neighboring homes; prompt response does not', () => {
 const { c, b } = street(true), s = newState();
 const neighbor = c.place('home', 13, 13)!, i = neighbor.y*c.size+neighbor.x;
 c.place('police', 15, 16);
 s.day = 2;
 const baseline = analyze(c, s).needs.safety[i];
 s.recentIncidents = [{ kind: 'police', day: 1, id: b.id, x: b.x, y: b.y, minutes: INCIDENT.prompt.police }];
 assert.equal(analyze(c, s).needs.safety[i], baseline);
 s.recentIncidents[0].minutes = INCIDENT.prompt.police+1;
 const low = analyze(c, s).needs.safety[i];
 assert.ok(low < baseline);
 s.day = 1+Math.floor(INCIDENT.historyDays/2);
 assert.ok(analyze(c, s).needs.safety[i] > low);
 s.day = 1+INCIDENT.historyDays;
 assert.equal(analyze(c, s).needs.safety[i], baseline);
});

test('delayed medical care reduces the affected home’s health', () => {
 const { b } = street(false);
 b.health = .6;
 const event = { kind: 'clinic' as IncidentKind, day: 0, id: b.id, x: b.x, y: b.y, minutes: INCIDENT.prompt.clinic };
 settleIncident(b, event);
 assert.equal(b.health, .6);
 settleIncident(b, { ...event, minutes: event.minutes+1 });
 assert.ok(b.health < .6);
});

test('a damaged home is inactive pending repair; its residents and incident history survive an exported save', () => {
 const { c, b } = street(true), s = newState(seedForFire(c, b.id, 29));
 s.day = 29;
 const occupancy = reservedOccupancy(b);
 step(c, s, true, undefined, (kind, _b, estimate) => kind === 'fire' ? INCIDENT.prompt.fire+1 : estimate);
 assert.equal(b.damagedDays, INCIDENT.repairDays);
 assert.equal(occOf(b), 0);
 assert.equal(reservedOccupancy(b), occupancy);
 assert.equal(s.popFlow.movedOut, 0);
 assert.equal(s.monthStats?.incidents?.fire.count, 1);
 assert.equal(s.monthStats?.incidents?.fire.answered, 1);
 assert.equal(s.monthIncidents.fire.count, 0);
 const game = { city: c.serialize(), sim: s, savedAt: 1 };
 const loaded = decodeSaveFile(encodeSaveFile(game));
 assert.deepEqual(loaded.city.buildings.find(x => x.id === b.id), b);
 assert.deepEqual(loaded.sim.recentIncidents, s.recentIncidents);
 assert.deepEqual(loaded.sim.totalIncidents, s.totalIncidents);
 const centered = loadCity(loaded, 64);
 assert.equal(centered.recentIncidents[0]?.x, centered.city.buildings.get(b.id)?.x);
 assert.equal(centered.recentIncidents[0]?.y, centered.city.buildings.get(b.id)?.y);
 for (let d = 1; d < INCIDENT.repairDays; d++) { step(c, s); assert.equal(occOf(b), 0); assert.equal(reservedOccupancy(b), occupancy); assert.equal(b.damagedDays, INCIDENT.repairDays-d); }
 step(c, s);
 assert.equal(b.damagedDays, undefined);
 assert.ok(occOf(b) > 0);
 const older = readSave({ ...toStored(game), version: 69 });
 assert.deepEqual(older.sim.recentIncidents, []);
 assert.equal(older.sim.totalIncidents.fire.count, 0);
});

test('a temporarily closed home and shop keep their commute assignments but pause wages and turnover', () => {
 const { c, b } = street(false), s = newState();
 const shop = c.place('shop', 11, 16)!;
 const second = c.place('home', 14, 13)!;
 const otherShop = c.place('shop', 14, 16)!;
 for (let i = 0; i < 200; i++) c.place('cottage', i%c.size, Math.floor(i/c.size), 0, 0, { w: 1, d: 1, floors: 1 });
 const day = () => step(c, s, true, 'dense', () => 0).analysis;
 const active = day();
 assert.ok(active.econ.homes.get(b.id)!.wages > 0);
 assert.ok(active.econ.firms.get(shop.id)!.turnover > 0);
 assert.ok(active.econ.firms.get(otherShop.id)!.wages > 0);
 const assignments = c.workplaces.get(b.id);
 assert.ok(assignments && assignments.some(p => p.id === shop.id));
 const secondAssignments = c.workplaces.get(second.id);
 assert.ok(secondAssignments?.length);
 shop.damagedDays = second.damagedDays = 2;
 const closed = day();
 assert.equal(closed.traffic.employment.filled, active.traffic.employment.filled);
 assert.deepEqual(c.workplaces.get(b.id), assignments);
 assert.deepEqual(c.workplaces.get(second.id), secondAssignments);
 assert.equal(closed.econ.homes.get(b.id)!.wages, 0);
 assert.equal(closed.econ.homes.has(second.id), false);
 assert.equal(closed.econ.firms.get(shop.id)!.wages, 0);
 assert.equal(closed.econ.firms.get(shop.id)!.turnover, 0);
 assert.equal(closed.econ.firms.get(otherShop.id)!.wages, 0);
 const repaired = day();
 assert.equal(repaired.traffic.employment.filled, closed.traffic.employment.filled);
 assert.deepEqual(c.workplaces.get(b.id)?.map(p => [p.id, p.n]), assignments.map(p => [p.id, p.n]));
 assert.ok(repaired.econ.homes.get(b.id)!.wages > 0);
 assert.ok(repaired.econ.homes.has(second.id));
 assert.ok(repaired.econ.firms.get(shop.id)!.turnover > 0);
 assert.ok(repaired.econ.firms.get(otherShop.id)!.wages > 0);
});

test('same seed produces the same incident history and consequences in independent runs', () => {
 const fixture = street(false), seed = seedForFire(fixture.c, fixture.b.id);
 const run = () => {
  const { c } = street(false), s = newState(seed);
  for (let d = 0; d < 4; d++) step(c, s);
  assert.ok(s.totalIncidents.fire.count > 0);
  return { s, city: c.serialize() };
 };
 assert.deepEqual(run(), run());
});

test('sampling stops at the daily cap before dispatching any more calls', () => {
 const city = new City(32);
 for (let x = 0; x < 32; x++) {
  const b = city.place('home', x, 0, 0, 0, { w: 1, d: 1, floors: 100_000 })!;
  b.age = [0, 0, 1];
 }
 const a = analyze(new City(32));
 let calls = 0;
 const events = sampleIncidents(city, 0, 7, a.landValue, a.response, () => { calls++; return null; });
 assert.equal(events.length, INCIDENT.dailyCap);
 assert.equal(calls, INCIDENT.dailyCap);
});
