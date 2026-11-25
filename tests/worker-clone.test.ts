import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmpty, createDemo } from '../src/core';
import { newState } from '../src/sim';
import { transitDistrict } from '../src/balance';
import { BuildingMirror, SimHost, type Snapshot, type FromHost } from '../src/simhost';
import { GOALS } from '../src/goals';
import { setWealthTier } from '../src/wealth';
import { GARBAGE } from '../src/garbage';
import { FINAL_ACT, KEEPSAKE_TITLES } from '../src/stories';
import { createScenario } from '../src/scenarios';

// The worker hands every message to postMessage, which structured-clones it: a function anywhere (e.g. GoalDef.ready) throws
// DataCloneError and the snapshot never arrives (#43 review). Clone every shape the host posts, with a goal completing.
function host() {
 const posted: FromHost[] = [];
 let t = 0;
 const h = new SimHost((s: Snapshot) => posted.push(s), () => t += 5, m => posted.push(m));
 return { h, posted };
}
const cloneAll = (posted: FromHost[]) => { for (const m of posted) assert.doesNotThrow(() => structuredClone(m), `${m.type} must be clonable`); };

test('scenario progress survives worker snapshots, dumps and loading again', () => {
 const { h, posted } = host(), { city, sim } = createScenario('harbor'), n = city.size, m = n/2;
 h.handle({ type:'speed', speed:0 });
 h.handle({ type:'load', seq:1, city:city.serialize(), sim });
 h.handle({ type:'edit', seq:2, edit:{ t:'road', a:{ x:n-12,y:m }, b:{ x:n-12,y:m+3 } } });
 h.advance();
 const snapshot = posted.filter((msg): msg is Snapshot => msg.type==='state').at(-1)!;
 assert.equal(structuredClone(snapshot).sim.scenarioStage, 1);
 h.handle({ type:'dump', id:3 });
 const dump = structuredClone(posted.at(-1)!);
 assert.ok(dump.type==='dump');
 const next = host();
 next.h.handle({ type:'load', seq:1, city:dump.city, sim:dump.sim });
 assert.equal(next.h.sim.scenario, 'harbor');
 assert.equal(next.h.sim.scenarioStage, 1);
 cloneAll(posted);
});

test('story choices and newly awarded plaques survive worker snapshots and dumps', () => {
 const { h, posted } = host(), c = createEmpty(32), s = newState();
 const shop = c.place('shop', 8, 9)!;
 s.day = 451;
 s.stories = [{ building: shop.id, started: 30, act: FINAL_ACT, days: 140, wait: 140, pending: true, choice: 0 }];
 h.handle({ type: 'speed', speed: 0 });
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s }); h.tick(0);
 const latest = () => posted.filter((m): m is Snapshot => m.type === 'state').at(-1)!;
 const mirror = new BuildingMirror();
 mirror.apply(structuredClone(latest().buildings));
 assert.equal(mirror.list(latest().buildings)[0].keepsake, undefined);
 h.handle({ type: 'edit', seq: 2, edit: { t: 'storyChoice', building: shop.id, started: 30, act: FINAL_ACT, choice: 0 } });
 const after = structuredClone(latest()); mirror.apply(after.buildings);
 assert.deepEqual(mirror.list(after.buildings)[0].keepsake, { title: KEEPSAKE_TITLES[0], year: 2 });
 assert.deepEqual(after.sim.stories, []);
 assert.equal(after.sim.storyEndings[0].outcome, 'kept');
 h.handle({ type: 'dump', id: 3 });
 const dump = posted.find((m): m is Extract<FromHost, { type: 'dump' }> => m.type === 'dump')!;
 assert.deepEqual(dump.city.buildings, mirror.list(after.buildings));
 cloneAll(posted);
});

test('district character and custom names survive worker snapshots and dumps', () => {
 const { h, posted } = host(), c = createEmpty(32), sim = newState();
 c.place('school', 4, 8); c.place('park', 8, 8);
 h.handle({ type: 'speed', speed: 0 });
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim }); h.tick(0);
 const first = posted.find((m): m is Snapshot => m.type === 'state')!;
 assert.equal(structuredClone(first).analysis?.districts[0].kind, 'academy');
 h.handle(structuredClone({ type: 'edit', seq: 2, edit: { t: 'districtName', block: 0, name: '银杏町' } } as const));
 const latest = posted.at(-1)!;
 assert.ok(latest.type === 'state');
 assert.equal(latest.analysis, null, 'renaming does not invalidate the analysis');
 const names = [{ block: 0, name: '银杏町' }];
 assert.deepEqual(structuredClone(latest).sim.districtNames, names);
 h.handle({ type: 'dump', id: 3 });
 const dump = posted.at(-1)!;
 assert.ok(dump.type === 'dump');
 const fresh = host();
 fresh.h.handle(structuredClone({ type: 'load', seq: 1, city: dump.city, sim: dump.sim })); fresh.h.tick(0);
 assert.deepEqual(fresh.h.sim.districtNames, names);
 assert.equal(fresh.h.sim.rng, sim.rng);
 cloneAll(posted); cloneAll(fresh.posted);
});

test('worker edits and dump preserve pedestrian streets through structured clone', () => {
 const { h, posted } = host(), c = createEmpty(32), s = newState();
 c.roads.fill(1, 10*32, 11*32);
 h.handle({ type: 'speed', speed: 0 });
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s }); h.tick(0);
 h.handle({ type: 'edit', seq: 2, edit: { t: 'road', a: { x: 4, y: 10 }, b: { x: 8, y: 10 }, level: 4 } }); h.tick(0);
 const ack = posted.find(m => m.type === 'ack' && m.seq === 2);
 assert.ok(ack?.type === 'ack' && ack.result.ok);
 h.handle({ type: 'dump', id: 4 });
 const dump = structuredClone(posted.find((m): m is Extract<FromHost, { type: 'dump' }> => m.type === 'dump')!);
 assert.deepEqual(Array.from(dump.city.roads.slice(10*32+3, 10*32+10)), [1, 4, 4, 4, 4, 4, 1]);
 cloneAll(posted);
});

test('installment placement acknowledgement, full/incremental snapshots and dump retain independent plans', () => {
 const { h, posted } = host(), c = createEmpty(32), s = newState(); s.milestone = 6;
 c.roads.fill(1, 10*32, 11*32);
 h.handle({ type: 'speed', speed: 0 });
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s }); h.tick(0);
 h.handle({ type: 'edit', seq: 2, edit: { t: 'service', kind: 'citypark', p: { x: 4, y: 11 }, installments: true } }); h.tick(0);
 const ack = posted.find(m => m.type === 'ack' && m.seq === 2);
 assert.ok(ack?.type === 'ack' && ack.result.ok && ack.undo?.installment);
 const states = () => posted.filter((m): m is Snapshot => m.type === 'state');
 const before = states().at(-1)!; assert.equal(before.buildings.full, false);
 assert.equal(before.sim.installments[0].remaining, 2808);
 h.sim.day = 29; h.advance();
 const after = states().at(-1)!;
 assert.equal(after.sim.installments[0].monthsLeft, 11);
 assert.equal(before.sim.installments[0].monthsLeft, 12);
 h.handle({ type: 'dump', id: 9 });
 const dump = posted.find((m): m is Extract<FromHost, { type: 'dump' }> => m.type === 'dump')!;
 const fresh = host(); fresh.h.handle({ type: 'load', seq: 3, city: dump.city, sim: dump.sim }); fresh.h.tick(0);
 assert.deepEqual(fresh.h.sim.installments, after.sim.installments);
 assert.equal(fresh.posted.find((m): m is Snapshot => m.type === 'state')!.buildings.full, true);
 cloneAll(posted); cloneAll(fresh.posted);
});

test('garbage scalars, sorting, conversion and undo survive worker full/delta snapshots and dumps', () => {
 const { h, posted } = host(), c = createEmpty(64), s = newState(); s.free = 1;
 c.roads.fill(1, 20*64, 21*64);
 const home = c.place('home', 8, 18)!, station = c.place('garbage', 12, 21)!, landfill = c.place('landfill', 16, 21)!;
 home.trash = 12; station.store = 34; station.recyclable = 8; landfill.fill = 56;
 h.handle({ type: 'speed', speed: 0 }); h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s }); h.tick(0);
 const snapshots = () => posted.filter((m): m is Snapshot => m.type === 'state'), mirror = new BuildingMirror();
 mirror.apply(structuredClone(snapshots().at(-1)!.buildings));
 const check = (trash: number, store: number, fill: number) => {
  const buildings = mirror.list(snapshots().at(-1)!.buildings);
  assert.equal(buildings.find(b => b.id === home.id)!.trash, trash);
  assert.equal(buildings.find(b => b.id === station.id)!.store, store);
  assert.equal(buildings.find(b => b.id === station.id)!.recyclable, 8);
  assert.equal(buildings.find(b => b.id === landfill.id)!.fill, fill);
 };
 check(12, 34, 56);
 h.city.buildings.get(home.id)!.trash = 13; h.city.buildings.get(station.id)!.store = 35; h.city.buildings.get(landfill.id)!.fill = GARBAGE.landfillCap;
 h.handle({ type: 'edit', seq: 2, edit: { t: 'sorting', on: true } }); h.tick(1000);
 const delta = snapshots().at(-1)!; assert.equal(delta.buildings.full, false); assert.equal(delta.buildings.set.length, 3);
 mirror.apply(structuredClone(delta.buildings)); check(13, 35, GARBAGE.landfillCap); assert.equal(delta.sim.sorting, true);
 const sortingAck = posted.find((m): m is Extract<FromHost, { type: 'ack' }> => m.type === 'ack' && m.seq === 2)!;
 assert.ok(sortingAck.undo); h.handle({ type: 'edit', seq: 3, edit: { t: 'undo', rec: structuredClone(sortingAck.undo) } }); assert.equal(h.sim.sorting, false);
 h.handle({ type: 'edit', seq: 4, edit: { t: 'landfillPark', id: landfill.id } });
 const conversion = posted.find((m): m is Extract<FromHost, { type: 'ack' }> => m.type === 'ack' && m.seq === 4)!;
 assert.ok(conversion.result.ok && conversion.undo); assert.equal(h.city.at(16, 21)!.kind, 'citypark');
 h.handle({ type: 'edit', seq: 5, edit: { t: 'undo', rec: structuredClone(conversion.undo) } }); assert.equal(h.city.at(16, 21)!.fill, GARBAGE.landfillCap);
 h.handle({ type: 'edit', seq: 6, edit: { t: 'erase', id: station.id } });
 const erase = posted.find((m): m is Extract<FromHost, { type: 'ack' }> => m.type === 'ack' && m.seq === 6)!;
 assert.ok(erase.undo); h.handle({ type: 'edit', seq: 7, edit: { t: 'undo', rec: structuredClone(erase.undo) } }); assert.equal(h.city.buildings.get(station.id)!.store, 35);
 h.tick(1500);
 h.city.buildings.get(station.id)!.recyclable = 10;
 h.handle({ type: 'edit', seq: 8, edit: { t: 'day', day: 1 } }); h.tick(2000);
 const recyclableDelta = snapshots().at(-1)!.buildings;
 assert.equal(recyclableDelta.full, false); assert.equal(recyclableDelta.set.length, 1);
 mirror.apply(structuredClone(recyclableDelta)); assert.equal(mirror.list(recyclableDelta).find(b => b.id === station.id)!.recyclable, 10);
 h.handle({ type: 'dump', id: 8 });
 const dump = posted.find((m): m is Extract<FromHost, { type: 'dump' }> => m.type === 'dump')!;
 const fresh = host(); fresh.h.handle({ type: 'load', seq: 1, city: structuredClone(dump.city), sim: structuredClone(dump.sim) }); fresh.h.tick(0);
 assert.equal(fresh.h.city.buildings.get(home.id)!.trash, 13); assert.equal(fresh.h.city.buildings.get(station.id)!.store, 35); assert.equal(fresh.h.city.buildings.get(landfill.id)!.fill, GARBAGE.landfillCap);
 assert.equal(fresh.h.city.buildings.get(station.id)!.recyclable, 10);
 cloneAll(posted); cloneAll(fresh.posted);
});

test('university kind and 4×4 footprint survive full and incremental worker snapshots and dump', () => {
 const { h, posted } = host(), c = createEmpty(32), s = newState(); s.free = 1;
 for (let x = 0; x < 32; x++) c.roads[10*32+x] = 1;
 h.handle({ type: 'speed', speed: 0 });
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s }); h.tick(0);
 const mirror = new BuildingMirror(), snaps = () => posted.filter((m): m is Snapshot => m.type === 'state');
 mirror.apply(structuredClone(snaps().at(-1)!.buildings));
 h.handle({ type: 'edit', seq: 2, edit: { t: 'service', kind: 'university', p: { x: 4, y: 11 } } }); h.tick(1000);
 const delta = snaps().at(-1)!; assert.equal(delta.buildings.full, false); mirror.apply(structuredClone(delta.buildings));
 const b = mirror.list(delta.buildings).find(b => b.kind === 'university')!;
 assert.ok(b); assert.deepEqual([b.w, b.d], [4, 4]);
 h.handle({ type: 'dump', id: 3 });
 const dump = posted.find((m): m is Extract<FromHost, { type: 'dump' }> => m.type === 'dump')!;
 assert.equal(dump.city.buildings.find(b => b.kind === 'university')!.w, 4);
 const fresh = host(); fresh.h.handle({ type: 'speed', speed: 0 }); fresh.h.handle({ type: 'load', seq: 1, city: dump.city, sim: dump.sim }); fresh.h.tick(0);
 const full = fresh.posted.find((m): m is Snapshot => m.type === 'state')!;
 assert.equal(full.buildings.full, true); assert.ok(full.buildings.set.some(b => b.kind === 'university'));
 cloneAll(posted); cloneAll(fresh.posted);
});

test('airport survives worker full and incremental snapshots, structured clone and dump', () => {
 const {h,posted}=host(),c=createEmpty(32),s=newState();c.roads.fill(1,10*32,11*32);s.free=1;
 const b=c.place('airport',4,4)!;h.handle({type:'speed',speed:0});h.handle({type:'load',seq:1,city:c.serialize(),sim:s});h.tick(0);
 const states=()=>posted.filter((m):m is Snapshot=>m.type==='state'),mirror=new BuildingMirror();
 mirror.apply(structuredClone(states().at(-1)!.buildings));assert.equal(mirror.list(states().at(-1)!.buildings).find(x=>x.id===b.id)!.w,6);
 h.handle({type:'edit',seq:2,edit:{t:'day',day:1}});h.tick(1000);mirror.apply(structuredClone(states().at(-1)!.buildings));
 assert.equal(mirror.list(states().at(-1)!.buildings).find(x=>x.id===b.id)!.kind,'airport');
 h.handle({type:'dump',id:3});cloneAll(posted);
 const dump=posted.find((m):m is Extract<FromHost,{type:'dump'}>=>m.type==='dump');assert.ok(dump);
 const fresh=host();fresh.h.handle({type:'load',seq:3,city:structuredClone(dump.city),sim:structuredClone(dump.sim)});fresh.h.tick(0);
 const loaded=fresh.posted.find((m):m is Snapshot=>m.type==='state')!;
 assert.equal(loaded.buildings.set.find(x=>x.id===b.id)!.w,6);assert.equal(loaded.buildings.set.find(x=>x.id===b.id)!.kind,'airport');cloneAll(fresh.posted);
});
test('education and health survive full and incremental worker snapshots, dump, demolition and undo', () => {
 const { h, posted } = host(), c = createEmpty(32), s = newState();
 h.handle({ type: 'speed', speed: 0 });
 const home = c.place('home', 4, 4)!; home.edu = .6; home.health = .4;
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.tick(0);
 const mirror = new BuildingMirror();
 const snapshots = () => posted.filter((m): m is Snapshot => m.type === 'state');
 for (const snap of snapshots()) mirror.apply(structuredClone(snap.buildings));
 assert.equal(mirror.list(snapshots().at(-1)!.buildings)[0].edu, .6);
 assert.equal(mirror.list(snapshots().at(-1)!.buildings)[0].health, .4);
 h.city.buildings.get(home.id)!.edu = .7;
 h.city.buildings.get(home.id)!.health = .8;
 h.handle({ type: 'edit', seq: 2, edit: { t: 'day', day: 1 } });
 h.tick(1000);
 const delta = snapshots().at(-1)!;
 assert.equal(delta.buildings.full, false);
 assert.equal(delta.buildings.set.find(b => b.id === home.id)!.edu, .7);
 assert.equal(delta.buildings.set.find(b => b.id === home.id)!.health, .8);
 mirror.apply(structuredClone(delta.buildings));
 assert.equal(mirror.list(delta.buildings)[0].edu, .7);
 assert.equal(mirror.list(delta.buildings)[0].health, .8);
 h.city.buildings.get(home.id)!.health = .9;
 h.handle({ type: 'edit', seq: 3, edit: { t: 'day', day: 2 } });
 h.tick(2000);
 const healthDelta = snapshots().at(-1)!;
 assert.equal(healthDelta.buildings.full, false);
 assert.equal(healthDelta.buildings.set.find(b => b.id === home.id)!.health, .9);
 mirror.apply(structuredClone(healthDelta.buildings));
 assert.equal(mirror.list(healthDelta.buildings)[0].health, .9);
 h.handle({ type: 'edit', seq: 4, edit: { t: 'clear', a: { x: 4, y: 4 }, b: { x: 5, y: 5 } } });
 const ack = [...posted].reverse().find((m): m is Extract<FromHost, { type: 'ack' }> => m.type === 'ack');
 assert.ok(ack?.result.ok && ack.undo);
 h.handle({ type: 'edit', seq: 5, edit: { t: 'undo', rec: structuredClone(ack.undo) } });
 assert.equal(h.city.buildings.get(home.id)!.edu, .7);
 assert.equal(h.city.buildings.get(home.id)!.health, .9);
 h.handle({ type: 'dump', id: 1 });
 const dump = posted.find(m => m.type === 'dump'); assert.ok(dump?.type === 'dump');
 assert.equal(dump.city.buildings.find(b => b.id === home.id)!.edu, .7);
 assert.equal(dump.city.buildings.find(b => b.id === home.id)!.health, .9);
 cloneAll(posted);
});

test('settlement-year reports, previous year, notice dismissal and dumps clone cleanly', () => {
 const { h, posted } = host();
 const c = createEmpty(16), s = newState(7); s.day = 180;
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.advance();
 assert.equal(h.sim.yearReport?.day, 180);
 h.handle({ type: 'edit', seq: 2, edit: { t: 'yearSeen', day: 180 } });
 assert.equal(h.sim.yearSeen, 180);
 h.handle({ type: 'edit', seq: 3, edit: { t: 'day', day: 540 } });
 h.advance();
 assert.equal(h.sim.yearPrev?.day, 180);
 assert.equal(h.sim.yearReport?.day, 540);
 h.handle({ type: 'dump', id: 17 });
 cloneAll(posted);
});

test('snapshots with a completed goal, acks and dumps all survive structuredClone', () => {
 const { h, posted } = host();
 const c = createEmpty(64);
 for (let i = 0; i < 3; i++) c.place('park', 4+i*3, 4);
 for (let i = 0; i < 40; i++) c.place('tree', 10+(i%10), 10+((i/10)|0));
 const s = newState(5); s.milestone = 3; s.pop = 0; s.pendingEvent = 'neighbor';
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.advance();
 const snap = posted.find((m): m is Snapshot => m.type==='state' && m.events.goals.length > 0);
 assert.ok(snap, 'a goal completed this day');
 const g = snap!.events.goals.find(x => x.id==='green')!;
 assert.deepEqual(g, { id: 'green', name: GOALS[2].name, line: GOALS[2].line, reward: GOALS[2].reward, facade: true });
 assert.deepEqual(structuredClone(snap!.events), snap!.events);

 h.handle({ type: 'edit', seq: 2, edit: { t: 'rename', name: '银杏' } });
 h.handle({ type: 'edit', seq: 3, edit: { t: 'road', a: { x: 1, y: 1 }, b: { x: 5, y: 1 } } });
 h.handle({ type: 'edit', seq: 4, edit: { t: 'event', choice: 'help' } });
 h.handle({ type: 'dump', id: 7 });
 h.tick(1e6);
 assert.ok(posted.filter(m => m.type==='ack').length === 3 && posted.some(m => m.type==='dump'));
 assert.equal(h.sim.pendingEvent, null);
 cloneAll(posted);
});

test('a busy demo city: a month of snapshots, analysis included, clones cleanly', () => {
 const { h, posted } = host();
 const c = createDemo(), s = newState(3);
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.tick(0);
 for (let d = 0; d < 31; d++) h.advance();
 assert.ok(posted.filter(m => m.type==='state').length >= 31);
 cloneAll(posted);
});

test('mid-month transit boardings survive worker snapshots, dumps and reloads', () => {
 const { h, posted } = host(), { city, sim } = transitDistrict(5000, 'tram');
 h.handle({ type: 'load', seq: 1, city: city.serialize(), sim });
 h.advance();
 const snap = posted.filter((m): m is Snapshot => m.type === 'state').at(-1)!;
 assert.equal(snap.sim.book.transitDays, 1);
 assert.ok(snap.sim.book.ridersSum > 0 && Object.keys(snap.sim.book.boardingsSum).length > 0);
 h.handle({ type: 'dump', id: 1 });
 const dump = posted.find((m): m is Extract<FromHost, { type: 'dump' }> => m.type === 'dump')!;
 const fresh = host();
 fresh.h.handle({ type: 'load', seq: 1, city: structuredClone(dump.city), sim: structuredClone(dump.sim) });
 assert.deepEqual(fresh.h.sim.book, snap.sim.book);
 fresh.h.advance();
 assert.equal(fresh.h.sim.book.transitDays, 2);
 assert.equal(snap.sim.book.transitDays, 1);
 cloneAll(posted); cloneAll(fresh.posted);
});

test('a festival summary in the step events, an event answer and its undo record all clone (#82)', () => {
 const { h, posted } = host();
 const c = createDemo(), s = newState(5);
 s.day = 68; // the last day of 银杏祭 in the first year
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.advance();
 const snap = posted.find((m): m is Snapshot => m.type==='state' && !!m.events.festival);
 assert.equal(snap?.events.festival?.index, 3);
 assert.ok(h.sim.festLast[3] > 0);
 h.handle({ type: 'edit', seq: 2, edit: { t: 'queueEvent', id: 'market' } });
 h.handle({ type: 'edit', seq: 3, edit: { t: 'event', choice: 'host' } });
 const ack = [...posted].reverse().find(m => m.type==='ack') as Extract<FromHost, { type: 'ack' }>;
 assert.ok(ack.result.ok && ack.undo?.event?.trace);
 assert.equal(h.sim.traces.length, 1);
 h.handle({ type: 'edit', seq: 4, edit: { t: 'undo', rec: ack.undo! } });
 assert.equal(h.sim.pendingEvent, 'market');
 assert.equal(h.sim.traces.length, 0);
 h.handle({ type: 'dump', id: 11 });
 h.tick(1e6);
 cloneAll(posted);
});

test('loan borrow, borrow undo record, repay, and snapshot with active loans all clone (#112 step 2)', () => {
 const { h, posted } = host();
 const c = createDemo(), s = newState(5);
 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.tick(0);

 // Borrow small loan
 h.handle({ type: 'edit', seq: 2, edit: { t: 'borrow', tier: 'small' } });
 const ack = [...posted].reverse().find(m => m.type==='ack') as Extract<FromHost, { type: 'ack' }>;
 assert.ok(ack.result.ok && ack.undo?.loan);
 assert.equal(ack.undo.loan.principal, 5000);
 assert.equal(h.sim.loans.length, 1);
 assert.equal(h.sim.loans[0].tier, 'small');

 // State snapshot carrying active loans and austerity
 h.advance();
 const snap = posted.find((m): m is Snapshot => m.type==='state' && m.sim.loans?.length > 0);
 assert.ok(snap, 'snapshot carries active loans');
 assert.equal(snap!.sim.loans[0].remaining, 5000);

 // Undo borrow
 h.handle({ type: 'edit', seq: 3, edit: { t: 'undo', rec: ack.undo! } });
 assert.equal(h.sim.loans.length, 0);

 // Borrow again, then repay
 h.handle({ type: 'edit', seq: 4, edit: { t: 'borrow', tier: 'small' } });
 assert.equal(h.sim.loans.length, 1);
 const loanId = h.sim.loans[0].id;
 h.handle({ type: 'edit', seq: 5, edit: { t: 'repay', id: loanId } });
 assert.equal(h.sim.loans.length, 0);

 h.handle({ type: 'dump', id: 13 });
 h.tick(1e6);
 cloneAll(posted);
});

test('wealth snapshots (Analysis.wealth, HomeBook fields, Building.wealth) and clear+undo ack with savings survive structuredClone', () => {
 const { h, posted } = host();
 const c = createDemo(), s = newState(5);
 const home = [...c.buildings.values()].find(b => b.kind === 'home')!;
 setWealthTier(home, 'rich');
 c.setSavings(home.id, 24.5);

 h.handle({ type: 'load', seq: 1, city: c.serialize(), sim: s });
 h.advance();
 const snap = posted.find((m): m is Snapshot => m.type === 'state' && !!m.analysis);
 assert.ok(snap, 'snapshot with analysis emitted');
 assert.ok(snap.analysis!.wealth instanceof Float32Array, 'Analysis.wealth is a Float32Array');
 const hb = snap.analysis!.econ.homes.get(home.id);
 assert.ok(hb, 'HomeBook exists for home');
 assert.equal(typeof hb.savings, 'number');
 assert.equal(typeof hb.draw, 'number');
 assert.equal(typeof hb.transitSpend, 'number');
 assert.equal(typeof hb.net, 'number');
 assert.equal(typeof hb.pricePremium, 'number');
 assert.equal(snap.buildings.set.find(b => b.id === home.id)?.wealth, 'rich');

 h.handle({
  type: 'edit',
  seq: 2,
  edit: { t: 'clear', a: { x: home.x, y: home.y }, b: { x: home.x + home.w - 1, y: home.y + home.d - 1 } },
 });
 const ack = [...posted].reverse().find((m): m is Extract<FromHost, { type: 'ack' }> => m.type === 'ack');
 assert.ok(ack && ack.result.ok && ack.undo?.before.savings?.length);
 h.handle({ type: 'edit', seq: 3, edit: { t: 'undo', rec: structuredClone(ack.undo) } });
 assert.equal(h.city.buildings.get(home.id)?.wealth, 'rich');
 assert.ok(h.city.savingsOf(home.id) > 0);
 h.handle({ type: 'dump', id: 15 });
 h.tick(1e6);
 cloneAll(posted);
});
