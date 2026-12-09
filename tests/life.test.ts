import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, type AgeShare } from '../src/core';
import { analyze, newState } from '../src/sim';
import { lifeBucket, samplePedestrians, MAX_LIFE_GROUP, Pedestrians } from '../src/pedestrians';
import { voiceLine } from '../src/voice';
import { inspectBuilding } from '../src/inspect';
import { buildingAccess, roadAccess } from '../src/traffic';

function town(age: AgeShare = [.4, .4, .2]) {
 const city = createEmpty(64), s = newState(7);
 const home = city.place('tower', 10, 29, 0, 0, { w: 2, d: 2, floors: 12 })!; home.occ = 1; home.age = age;
 const school = city.place('school', 16, 29)!, park = city.place('park', 20, 29)!;
 city.place('shop', 24, 29);
 return { city, s, home, school, park };
}

test('pedestrian time buckets, age scaling, group caps and reduced motion', () => {
 const { city, home } = town([.6, .3, .1]);
 assert.equal(lifeBucket(7/24), 'child'); assert.equal(lifeBucket(9/24), 'elder');
 assert.equal(lifeBucket(17/24), 'adult'); assert.equal(lifeBucket(19/24), null);
 const before = city.serialize(), kids = samplePedestrians(city, 8/24, false);
 assert.ok(kids.length > 0); assert.ok(kids.every(w => w.kind === 'child'));
 assert.deepEqual(kids[0].path, kids[1].path, 'small groups share the route');
 const elders = samplePedestrians(city, 12/24, false).length, adults = samplePedestrians(city, 18/24, false).length;
 home.age = [.1, .3, .6]; assert.ok(samplePedestrians(city, 8/24, false).length < kids.length);
 assert.ok(samplePedestrians(city, 12/24, false).length > elders);
 assert.ok(samplePedestrians(city, 12/24, false).some(w => w.kind === 'elder' && w.sitting));
 assert.ok(samplePedestrians(city, 18/24, false).every(w => w.kind === 'adult'));
 home.age = [.1, .8, .1]; assert.equal(samplePedestrians(city, 18/24, false).length, adults, 'age alone cannot create a commute');
 for (const time of [8/24, 12/24, 18/24]) assert.equal(samplePedestrians(city, time, true).length, 0);
 assert.equal(samplePedestrians(city, 0, false).length, 0);
 home.age = [.6, .3, .1]; assert.deepEqual(city.serialize(), before);
 home.floors = 200; assert.equal(samplePedestrians(city, 8/24, false).length, MAX_LIFE_GROUP);
 for (const time of [8/24, 12/24, 18/24]) assert.ok(samplePedestrians(city, time, false).length <= MAX_LIFE_GROUP);
 assert.equal(samplePedestrians(new City(16), 8/24, false).length, 0);
 const p = new Pedestrians(); p.update(city, 1, 8/24, 1, true, false); assert.ok(p.walkers.length);
 p.update(city, 1, 8/24, 1, true, true); assert.equal(p.walkers.length, 0);
});
test('children walk to a covering school; adults need a real transit trip', () => {
 const { city, home, school } = town();
 city.place('school', 40, 29);
 const kids = samplePedestrians(city, 8/24, false);
 assert.ok(kids.every(r => r.destination === school.id && r.path.every(i => city.roads[i])));
 const access = roadAccess(city, 3), h = buildingAccess(city, home, access), schoolRoad = buildingAccess(city, school, access);
 assert.ok(kids.every(r => r.path[0] === h && r.path.at(-1) === schoolRoad));
 const analysis = { ...analyze(city), street: { visitorCars: [], homeToStop: [{ from: h, to: schoolRoad, n: 16 }] } };
 assert.equal(samplePedestrians(city, 18/24, false).length, 0);
 const adults = samplePedestrians(city, 18/24, false, 11, analysis); assert.ok(adults.length);
 assert.equal(adults.length, 8);
 assert.ok(adults.every(r => r.path[0] === schoolRoad));
 assert.ok(adults.every(r => r.path.every(i => city.roads[i]) && r.path.at(-1) === h));
 home.age = [0, 1, 0]; assert.equal(samplePedestrians(city, 8/24, false).length, 0);
 city.roads.fill(0); assert.equal(samplePedestrians(city, 18/24, false, 11, analysis).length, 0);
});
test('a road-connected home outside school coverage spawns no children', () => {
 const { city, school } = town();
 city.remove(school.id);
 city.place('school', 44, 29);
 assert.equal(samplePedestrians(city, 8/24, false).length, 0);
});
test('park strolls supplement both rush hours without creating commutes', () => {
 const { city, park } = town([0, 0, 1]), p = new Pedestrians();
 for (const hour of [8, 12, 18]) {
  p.update(city, 1, hour/24, 1, true, false);
  assert.equal(p.walkers.length, 16);
  assert.ok(p.walkers.every(w => w.kind === 'elder'));
 }
 const before = p.walkers.find(w => !w.sitting)!;
 p.update(city, 1, 18/24, 1, true, false);
 assert.notDeepEqual([p.walkers[1].x, p.walkers[1].y], [before.x, before.y]);
 p.update(city, 1, 3/24, 1, true, false);
 assert.equal(p.walkers.length, 0);
 city.remove(park.id);
 p.update(city, 2, 8/24, 1, true, false);
 assert.equal(p.walkers.length, 0);
});
test('resident follow identities persist through a redraw of unchanged routes', () => {
 const { city } = town([.6, .3, .1]), p = new Pedestrians();
 p.update(city, 1, 8/24, 1, true, false);
 const first = p.walkers[0].subject;
 p.update(city, 2, 8/24, 5, true, false);
 assert.equal(p.walkers[0].subject.id, first.id);
 assert.notEqual(p.walkers[0].subject.x, first.x);
 p.update(city, 2, 9/24, 1, true, false);
 assert.ok(!p.walkers.some(w => w.subject.id===first.id));
});
test('a completed resident journey cannot be followed back to the route start', () => {
 const { city } = town([.6, .3, .1]), p = new Pedestrians(), time = 8/24;
 const route = samplePedestrians(city,time,false)[0];
 const end = (1-route.phase)*(route.path.length-1)/.65;
 p.update(city,1,time,end-.1,true,false);
 const last = p.walkers[0].subject;
 p.update(city,2,time,.2,true,false);
 const next = p.walkers[0].subject;
 assert.ok(!p.walkers.some(w => w.subject.id===last.id));
 assert.notEqual(next.x,last.x);
 p.update(city,2,time,.1,true,false);
 assert.equal(p.walkers[0].subject.id,next.id);
});
test('age voices are stable, signed, preserve urgent reasons and require real arrivals for couples', () => {
 const base = { id: 2, zone: 1, why: [] };
 assert.match(voiceLine({ ...base, age: [.5, .4, .1] })!, /放学路上的孩子/);
 assert.match(voiceLine({ ...base, age: [.1, .3, .6] })!, /住了很多年的老人/);
 assert.match(voiceLine({ ...base, age: [.1, .8, .1], recentMoveIn: true })!, /刚搬来的年轻夫妇/);
 assert.doesNotMatch(voiceLine({ ...base, age: [.1, .8, .1] })!, /刚搬来/);
 const r = { ...base, why: ['noPower'] as ['noPower'], age: [.5, .4, .1] as AgeShare };
 assert.equal(voiceLine(r), voiceLine(r)); assert.match(voiceLine(r)!, /放学路上的孩子/);
 const { city, s, home } = town([.05, .9, .05]), a = analyze(city, s);
 assert.equal(inspectBuilding(city, s, a, home).recentMoveIn, false);
 const access = buildingAccess(city, home, roadAccess(city, 3));
 a.moves = [{ from: 0, to: access, n: 2 }];
 assert.equal(inspectBuilding(city, s, a, home).recentMoveIn, true);
 a.moves = [{ from: access, to: 0, n: 2 }];
 assert.equal(inspectBuilding(city, s, a, home).recentMoveIn, false);
});
