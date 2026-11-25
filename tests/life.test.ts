import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createEmpty, type AgeShare } from '../src/core';
import { analyze, newState } from '../src/sim';
import { AGE_EVENT, eventCandidates, forceEvent, resolveSoftEvent } from '../src/events';
import { lifeBucket, samplePedestrians, MAX_LIFE_GROUP, Pedestrians } from '../src/pedestrians';
import { voiceLine } from '../src/voice';
import { inspectBuilding } from '../src/inspect';
import { encodeSaveFile, decodeSaveFile } from '../src/savefile';
import { buildingAccess, roadAccess } from '../src/traffic';

function town(age: AgeShare = [.4, .4, .2]) {
 const city = createEmpty(64), s = newState(7);
 const home = city.place('tower', 10, 29, 0, 0, { w: 2, d: 2, floors: 12 })!; home.occ = 1; home.age = age;
 const school = city.place('school', 16, 29)!, park = city.place('park', 20, 29)!;
 city.place('shop', 24, 29);
 return { city, s, home, school, park };
}
const eligible = (city: City, s: ReturnType<typeof newState>, id: string) => eventCandidates(city, s).some(v => v.e.id === id);

test('入学式 needs April and enough children in this school catchment', () => {
 const { city, s, home, school } = town([.8, .2, 0]); s.day = 210;
 assert.ok(eligible(city, s, 'school_entry'));
 s.day = 180; assert.ok(!eligible(city, s, 'school_entry')); s.day = 210;
 home.age = [0, 1, 0]; assert.ok(!eligible(city, s, 'school_entry'));
 home.age = [.8, .2, 0]; home.occ = .01; assert.ok(!eligible(city, s, 'school_entry'));
 home.occ = 1; city.remove(school.id); city.place('school', 50, 29);
 assert.ok(!eligible(city, s, 'school_entry'), 'children elsewhere do not count');
});
test('入学式 uses the education budget to shrink each school catchment', () => {
 const { city, s, home, school } = town([.8, .2, 0]); s.day = 210;
 city.remove(school.id);
 const far = city.place('school', 26, 29)!;
 const i = home.y*city.size+home.x;
 assert.ok(analyze(city, s).coverage.school[i] > .1);
 assert.ok(eligible(city, s, 'school_entry'));
 s.budgets.school = .5;
 assert.equal(analyze(city, s).coverage.school[i], 0);
 assert.ok(!eligible(city, s, 'school_entry'), 'children outside the reduced reach do not count');
 city.place('school', 16, 29);
 const spots = eventCandidates(city, s).find(v => v.e.id === 'school_entry')!.spots;
 assert.ok(spots.length > 0);
 assert.ok(!spots.includes(far.y*city.size+far.x), 'another school cannot supply this school with children');
 s.budgets.school = 1;
 assert.ok(eventCandidates(city, s).find(v => v.e.id === 'school_entry')!.spots.includes(far.y*city.size+far.x));
});
test('成人式 needs January, adults and last settlement grown-ups', () => {
 const { city, s, home } = town([0, 1, 0]); s.day = 120; s.popYear.grewUp = AGE_EVENT.grewUp;
 assert.ok(eligible(city, s, 'coming_age'));
 s.popYear.grewUp--; assert.ok(!eligible(city, s, 'coming_age')); s.popYear.grewUp++;
 home.age = [1, 0, 0]; assert.ok(!eligible(city, s, 'coming_age')); home.age = [0, 1, 0];
 s.day = 150; assert.ok(!eligible(city, s, 'coming_age'));
});
test('weddings need large enough adults/seniors and the matching share', () => {
 const { city, s, home } = town([0, .9, .1]); s.day = 180;
 const neighbour = city.place('tower', 14, 26, 0, 0, { w: 2, d: 2, floors: 12 })!;
 neighbour.occ = 1; neighbour.age = [.8, .1, .1];
 assert.ok(!eligible(city, s, 'wedding'), 'one adult-heavy home does not make an adult-heavy district');
 city.remove(neighbour.id);
 assert.ok(eligible(city, s, 'wedding')); s.day = 270; assert.ok(!eligible(city, s, 'wedding')); s.day = 180;
 home.age = [.3, .6, .1]; assert.ok(!eligible(city, s, 'wedding'));
 home.age = [0, .9, .1]; home.occ = .01; assert.ok(!eligible(city, s, 'wedding')); home.occ = 1;
 home.age = [0, .2, .8]; assert.ok(eligible(city, s, 'golden_wedding'));
 home.age = [.3, .6, .1]; assert.ok(!eligible(city, s, 'golden_wedding'));
 home.age = [0, .2, .8]; home.occ = .01; assert.ok(!eligible(city, s, 'golden_wedding'));
});
test('new events keep choice shape, deterministic effects and save validation', () => {
 const { city, s } = town();
 for (const id of ['school_entry', 'coming_age', 'wedding', 'golden_wedding']) {
  assert.ok(forceEvent(city, s, id));
  assert.equal(decodeSaveFile(encodeSaveFile({ city: city.serialize(), sim: s, savedAt: 1 })).sim.pendingEvent, id);
  const before = s.rng; assert.ok(resolveSoftEvent(s, id === 'school_entry' ? 'photo' : id === 'coming_age' ? 'gather' : id === 'wedding' ? 'flowers' : 'tea', city).ok);
  assert.equal(s.rng, before);
 }
});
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
 home.age = [.1, .8, .1]; assert.ok(samplePedestrians(city, 18/24, false).length > adults);
 for (const time of [8/24, 12/24, 18/24]) assert.equal(samplePedestrians(city, time, true).length, 0);
 assert.equal(samplePedestrians(city, 0, false).length, 0);
 home.age = [.6, .3, .1]; assert.deepEqual(city.serialize(), before);
 home.floors = 200; assert.equal(samplePedestrians(city, 8/24, false).length, MAX_LIFE_GROUP);
 for (const time of [8/24, 12/24, 18/24]) assert.ok(samplePedestrians(city, time, false).length <= MAX_LIFE_GROUP);
 assert.equal(samplePedestrians(new City(16), 8/24, false).length, 0);
 const p = new Pedestrians(); p.update(city, 1, 8/24, 1, true, false); assert.ok(p.walkers.length);
 p.update(city, 1, 8/24, 1, true, true); assert.equal(p.walkers.length, 0);
});
test('children/adults walk roads toward nearest school/home; no connected route means none', () => {
 const { city, home, school } = town();
 city.place('school', 40, 29);
 const kids = samplePedestrians(city, 8/24, false);
 assert.ok(kids.every(r => r.destination === school.id && r.path.every(i => city.roads[i])));
 const access = roadAccess(city, 3), h = buildingAccess(city, home, access), schoolRoad = buildingAccess(city, school, access);
 assert.ok(kids.every(r => r.path[0] === h && r.path.at(-1) === schoolRoad));
 const adults = samplePedestrians(city, 18/24, false); assert.ok(adults.length);
 assert.ok(adults.every(r => r.path.every(i => city.roads[i]) && r.path.at(-1) === h));
 home.age = [0, 1, 0]; assert.equal(samplePedestrians(city, 8/24, false).length, 0);
 city.roads.fill(0); assert.equal(samplePedestrians(city, 18/24, false).length, 0);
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
