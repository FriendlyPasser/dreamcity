import test from 'node:test';
import assert from 'node:assert/strict';
import { City, ZONE_OF, type Building } from '../src/core';
import { newState } from '../src/sim';
import { arrivalSites, touristTrips, touristWant, TOURIST } from '../src/tourism';
import { buildingAccess, roadAccess, roadComponents, towardJobs, visitorPaths, type Trip } from '../src/traffic';
import { LANDMARKS } from '../src/landmarks';
import { cultureOpen } from '../src/neighborhood';

function referenceTrips(city: City, s = newState()) {
 const access = roadAccess(city, 3), comp = roadComponents(city);
 const sites = arrivalSites(city, access), cap = sites.reduce((n, s) => n+s.cap, 0);
 const tourists = cap ? Math.floor(Math.min(touristWant(city, s).want, cap)+1e-9) : 0, trips: Trip[] = [];
 if (!tourists) return { tourists, trips };
 const attraction = (b: Building) => Object.hasOwn(LANDMARKS, b.kind) || (b.kind === 'shrine' && cultureOpen(city, b));
 const targets = [...city.buildings.values()].filter(b => ZONE_OF[b.kind] === 2 || ZONE_OF[b.kind] === 6 || attraction(b)).sort((a, b) => a.id-b.id);
 const cost = new Float32Array(city.size*city.size).fill(1);
 const sampled = sites.slice().sort((a, b) => b.cap-a.cap || a.road-b.road).slice(0, TOURIST.maxTrips), sampledCap = sampled.reduce((n, s) => n+s.cap, 0);
 for (const site of sampled) {
  const dist = towardJobs(city, cost, [site.road]).dist;
  const reachable = targets.map(b => ({ id: b.id, road: buildingAccess(city, b, access), landmark: attraction(b) }))
   .filter(t => t.road >= 0 && comp[t.road] === comp[site.road])
   .sort((a, b) => Number(b.landmark)-Number(a.landmark) || dist[a.road]-dist[b.road] || a.id-b.id);
  const selected = reachable.slice(0, Math.max(1, Math.floor(TOURIST.maxTrips/Math.max(1, sampled.length)))), shop = reachable.find(t => !t.landmark);
  if (shop && !selected.some(t => !t.landmark)) selected[selected.length-1] = shop;
  const roads = selected.map(t => t.road);
  for (const to of roads) trips.push({ from: site.road, to, n: tourists*site.cap/sampledCap/roads.length*TOURIST.peak });
 }
 return { tourists, trips };
}

function actualTrips(city: City, s: ReturnType<typeof newState>) {
 const { tourists, trips } = touristTrips(city, s, roadAccess(city, 3), roadComponents(city));
 return { tourists, trips };
}

function grid() {
 const c = new City(32);
 for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (x%4 === 0 || y%4 === 0) c.roads[y*32+x] = 1+(x+y)%3;
 c.place('station', 1, 1);
 for (const [x, y] of [[25, 25], [5, 17], [17, 5], [9, 9]]) c.place('shop', x, y);
 c.place('gallery', 21, 21);
 return c;
}

test('cached unit-distance destinations match per-entrance Dijkstra after road and target edits', () => {
 const c = grid(), s = newState(7);
 const check = () => assert.deepEqual(actualTrips(c, s), referenceTrips(c, s));
 check(); check();
 for (let y = 0; y < 32; y++) c.roads[y*32+16] = 0;
 check();
 for (let y = 0; y < 32; y++) c.roads[y*32+16] = 3;
 c.remove([...c.buildings.values()].find(b => b.kind === 'gallery')!.id);
 c.place('gallery', 1, 21);
 s.day = 330; check();
 c.roads.fill(0); check();
 const other = grid();
 assert.deepEqual(actualTrips(other, s), referenceTrips(other, s));
 const empty = new City(16);
 assert.deepEqual(actualTrips(empty, s), { tourists: 0, trips: [] });
});

test('grouped visitor routes retain per-trip Dijkstra distances, tie paths, and input order', () => {
 const c = grid(), n = c.size;
 c.roads[30*n+30] = 1;
 const trips = [0, 4, 8, 12, 16, 20, 24, 28].flatMap(from => [
  { from, to: 16*n+28, n: .15 }, { from, to: 16*n, n: 2 },
 ]);
 trips.push({ from: 0, to: 30*n+30, n: 1 }, { ...trips[0] });
 const cost = new Float32Array(n*n).fill(1);
 const check = () => {
  const expected = trips.map(t => {
   const r = towardJobs(c, cost, [t.to], new Set([t.from])), tiles: number[] = [];
   if (isFinite(r.dist[t.from])) for (let i = t.from; i >= 0; i = r.next[i]) tiles.push(i);
   return { distance: r.dist[t.from], tiles };
  });
  assert.deepEqual(visitorPaths(c, cost, trips), expected);
  return expected;
 };
 const free = check();
 for (let i = 0; i < cost.length; i++) cost[i] = 1+(i%7)*.3;
 assert.notDeepEqual(check(), free);
 c.roads[4] = 0; check();
 assert.deepEqual(visitorPaths(c, cost, []), []);
});
test('a tile reached on one visitor search starts a fresh path as the next destination', () => {
 const c = new City(5), cost = new Float32Array(25).fill(1);
 for (const i of [0, 1, 2, 24]) c.roads[i] = 1;
 assert.deepEqual(visitorPaths(c, cost, [
  { from: 2, to: 0, n: 1 },
  { from: 0, to: 2, n: 1 },
  { from: 2, to: 24, n: 1 },
 ]), [
  { distance: 2, tiles: [2, 1, 0] },
  { distance: 2, tiles: [0, 1, 2] },
  { distance: Infinity, tiles: [] },
 ]);
});

test('destination choices refresh when arrival count changes and when targets lose access', () => {
 const c = new City(64), s = newState();
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 c.place('station', 0, 17);
 for (let x = 5; x < 60; x += 2) c.place('shop', x, 21, 0, 0, { w: 1, d: 1, floors: 1 });
 const check = () => assert.deepEqual(actualTrips(c, s), referenceTrips(c, s));
 check(); c.place('station', 61, 17); check();
 const b = [...c.buildings.values()].find(b => b.kind === 'shop')!;
 c.remove(b.id); c.place('shop', 8, 50); check();
});
