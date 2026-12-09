import test from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { formatBuildingCard, inspectBuilding } from '../src/inspect';
import { ROAD_EXHAUST, ROAD_TRAFFIC_NOISE, stampRoadTraffic } from '../src/roadenvironment';
import { analyze, newState, step } from '../src/sim';
import { busFlow, planTransit } from '../src/transit';

function corridor() {
 const city = new City(128), sim = newState(7), n = city.size, y = 40;
 city.roads.fill(1, y*n, y*n+72);
 for (let x = 20; x < 30; x += 2) city.place('home', x, y-2, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let x = 60; x < 70; x += 2) city.place('factory', x, y+1);
 city.place('utility', 31, y-2);
 const a = city.place('stop', 21, y+1, 2)!, b = city.place('stop', 65, y-1, 2)!;
 return { city, sim, y, tile: y*n+42, stops: [a.id, b.id] };
}

test('noise and exhaust follow the previous settled day: a bus line lowers exhaust a day later', () => {
 const { city, sim, tile, stops } = corridor(), side = tile-city.size;
 const first = step(city, sim).analysis;
 assert.ok(first.traffic.flow[tile] > 0);
 assert.equal(first.pollution[side], 0);
 assert.equal(first.trafficEnvironment[side], 0);
 assert.ok(first.noise[side] > 0, 'empty street still has base noise');
 sim.lines = [{ id: 1, name: '', color: 0, stops }];
 const busy = step(city, sim).analysis;
 assert.ok(busy.traffic.transit.busRiders > 0);
 assert.ok(busy.traffic.flow[tile] < first.traffic.flow[tile]);
 assert.ok(busy.pollution[side] > first.pollution[side]);
 assert.ok(busy.noise[side] > first.noise[side]);
 const next = step(city, sim).analysis;
 assert.ok(next.pollution[side] < busy.pollution[side]);
 const h = [...city.buildings.values()].find(b => b.kind === 'home' && b.x === 26)!;
 assert.match(formatBuildingCard(inspectBuilding(city, sim, busy, h)), /data-traffic-source/);
 assert.doesNotMatch(formatBuildingCard(inspectBuilding(city, sim, first, h)), /data-traffic-source/);
});

test('exhaust fades over two tiles, worsens faster in congestion and is higher at equal flow with trucks', () => {
 const city = new City(128), n = city.size, i = 15*n+15, plan = planTransit(city, []);
 city.roads[i] = 1;
 function stamp(volume: number, truck = 0) {
  const flow = new Float32Array(n*n), trucks = flow.slice(), pollution = flow.slice(), noise = flow.slice(), sources = new Uint8Array(n*n);
  flow[i] = volume; trucks[i] = truck;
  stampRoadTraffic(city, flow, trucks, plan, pollution, noise, sources);
  return { pollution, noise, sources };
 }
 const low = stamp(40), jam = stamp(120);
 assert.ok(jam.pollution[i] > 3*low.pollution[i]);
 assert.ok(jam.noise[i+1] > low.noise[i+1]);
 assert.ok(stamp(40, 20).pollution[i] > low.pollution[i]);
 assert.ok(low.pollution[i+1] > low.pollution[i+2] && low.pollution[i+2] > low.pollution[i+3]);
 assert.equal(low.sources[i+1], ROAD_EXHAUST | ROAD_TRAFFIC_NOISE);
 assert.equal(low.sources[i+2], ROAD_EXHAUST);
 city.roads[i] = 4;
 assert.equal(stamp(120).pollution[i+1], 0);
 assert.deepEqual(analyze(city).noise, analyze(city, newState(), false).noise);
});

test('tram road space has no exhaust and buses in dedicated lanes still emit', () => {
 const { city, y, tile, stops } = corridor(), n = city.size;
 city.roads.fill(3, y*n, y*n+72);
 const tracks = Array.from({ length: 72 }, (_, x) => y*n+x);
 const start = city.place('tramstop', 22, y+1, 2)!, end = city.place('tramstop', 66, y-1, 2)!;
 for (const mode of ['tram', 'bus'] as const) {
  const plan = planTransit(city, [{ id: 1, name: '', color: 0, mode: mode === 'tram' ? 'tram' : undefined, stops: mode === 'tram' ? [start.id, end.id] : stops }], 1, [tile], tracks);
  assert.ok(plan.lines[0].ok && plan.lines[0].path.includes(tile));
  const flow = new Float32Array(n*n), pollution = flow.slice();
  busFlow(plan, flow);
  stampRoadTraffic(city, flow, new Float32Array(n*n), plan, pollution, new Float32Array(n*n), new Uint8Array(n*n));
  assert.equal(pollution[tile] > 0, mode === 'bus');
  if (mode === 'tram') assert.ok(flow[tile] > 0);
  else assert.equal(flow[tile], 0);
 }
});

test('overlapping exhaust stamps stay within the map and keep roadside noise off roads', () => {
 const n = 6, city = new City(n), roadTiles = [0, 1, n-1, n+1, 3*n+3, n*n-1];
 const flow = new Float32Array(n*n), pollution = new Float32Array(n*n), noise = new Float32Array(n*n), sources = new Uint8Array(n*n);
 const expectedPollution = pollution.slice(), expectedNoise = noise.slice(), expectedSources = sources.slice();
 for (const i of roadTiles) { city.roads[i] = 1; flow[i] = 40; }
 const exhaust = .00065*40*(1+.15*(40/80)**4), share = (1-.4)*(40/80);
 for (const i of roadTiles) for (let j = 0; j < flow.length; j++) {
  const distance = Math.abs(i%n-j%n)+Math.abs((i/n|0)-(j/n|0));
  if (distance <= 2) {
   expectedPollution[j] += exhaust*[1, .55, .18][distance];
   expectedSources[j] |= ROAD_EXHAUST;
  }
  if (distance === 0 || (distance === 1 && !city.roads[j])) {
   expectedNoise[j] += (distance === 0 ? .25 : .08)*share;
   expectedSources[j] |= ROAD_TRAFFIC_NOISE;
  }
 }
 stampRoadTraffic(city, flow, new Float32Array(n*n), planTransit(city, []), pollution, noise, sources);
 assert.deepEqual(pollution, expectedPollution);
 assert.deepEqual(noise, expectedNoise);
 assert.deepEqual(sources, expectedSources);
});

test('buses in dedicated lanes emit at free flow even beside congested cars', () => {
 const { city, y, tile, stops } = corridor(), n = city.size;
 city.roads.fill(3, y*n, y*n+72);
 const plan = planTransit(city, [{ id: 1, name: '', color: 0, stops }], 1, [tile]);
 const empty = planTransit(city, [], 1, [tile]);
 assert.ok(plan.lines[0].ok && plan.lines[0].path.includes(tile) && plan.lanes.includes(tile));
 const flow = new Float32Array(n*n), trucks = flow.slice(), noise = flow.slice(), sources = new Uint8Array(n*n);
 const excess = (cars: number) => {
  flow[tile] = cars;
  const withBus = trucks.slice(), withoutBus = trucks.slice();
  stampRoadTraffic(city, flow, trucks, plan, withBus, noise, sources);
  stampRoadTraffic(city, flow, trucks, empty, withoutBus, noise, sources);
  return withBus[tile]-withoutBus[tile];
 };
 const freeFlow = excess(0), congested = excess(160);
 assert.ok(freeFlow > 0);
 assert.ok(Math.abs(freeFlow-congested) < 1e-7, `${freeFlow} vs ${congested}`);
});

test('daily traffic environment is deterministic on a seeded replay', () => {
 const run = () => {
  const { city, sim } = corridor();
  return Array.from({ length: 4 }, () => {
   const { pollution, noise, trafficEnvironment } = step(city, sim).analysis;
   return { pollution, noise, trafficEnvironment };
  });
 };
 assert.deepEqual(run(), run());
});
