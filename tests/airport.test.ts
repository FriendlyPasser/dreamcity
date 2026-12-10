import test from 'node:test';
import assert from 'node:assert/strict';
import { City, createDemo, specs, type Building } from '../src/core';
import { analyze, census, newState, pinFree, step, type SimState } from '../src/sim';
import { applyEdit, beginUndo, finishUndo, serviceSpot } from '../src/edits';
import { AIRPORT, airportAir } from '../src/airport';
import { touristCap } from '../src/tourism';
import { MILESTONES, unlockLevel } from '../src/progress';
import { decodeSaveFile, encodeSaveFile, readSave, SAVE_VERSION, toStored } from '../src/savefile';
import { formatBuildingCard, inspectBuilding, passengerHint } from '../src/inspect';
import { artKey } from '../src/art';
import { planeVisit, Vehicles } from '../src/vehicles';
import { FESTIVAL } from '../src/festivals';
import { ledgerReport } from '../src/ledger';

function town() {
 const c = new City(64), s = newState(9); s.milestone = 8; s.money = 1e6;
 for (let x = 0; x < 64; x++) c.roads[20*64+x] = 1;
 return { c, s };
}
function atGate(city:City,sim:SimState,lab:Building,amount:number) {
 const road=(lab.y-1)*city.size+lab.x, out=Array.from({length:lab.x+1},(_,i)=>road-i);
 sim.workshopFleet.trips.push({id:sim.workshopFleet.nextId++,owner:lab.id,factory:lab.id,target:0,cargo:'export',commodity:'appl',
  amount,path:[...out,...out.slice(0,-1).reverse()],drop:out.length-1,position:out.length-1,loads:[{at:0,amount}],unloaded:false});
}
test('airport placement: 8000 unlock, street, 6×6, unique coordinates, undo refund and free build', () => {
 const { c, s } = town(), p = { x: 8, y: 21 };
 assert.equal(MILESTONES[unlockLevel('airport')].pop, 8000);
 s.milestone = 7; assert.equal(serviceSpot(c, s, 'airport', p).ok, false); s.milestone = 8;
 assert.equal(serviceSpot(c, s, 'airport', { x: 8, y: 30 }).ok, false);
 const pre = beginUndo(c, s, { t: 'service', kind: 'airport', p })!, money = s.money;
 assert.ok(applyEdit(c, s, { t: 'service', kind: 'airport', p }).ok);
 assert.equal(s.money, money-AIRPORT.cost); assert.equal(c.at(13, 26)!.kind, 'airport');
 assert.match(applyEdit(c, s, { t: 'service', kind: 'airport', p: { x: 30, y: 21 } }).msg!, /每座城市只能有一座.*\(8, 21\)/);
 assert.ok(applyEdit(c, s, { t: 'undo', rec: finishUndo(c, s, pre)! }).ok); assert.equal(s.money, money);
 s.free = 1; s.milestone = 0; pinFree(s); const freeMoney = s.money;
 assert.ok(applyEdit(c, s, { t: 'service', kind: 'airport', p }).ok); assert.equal(s.money, freeMoney);
 assert.equal(census(c).freightUpkeep, AIRPORT.upkeep);
});
test('airport noise is wider than workshops, linear, cached and absent outside twelve tiles', () => {
 const { c, s } = town(), base = analyze(c, s), b = c.place('airport', 8, 21)!;
 const a = analyze(c, s), at = (x: number) => 23*64+x;
 assert.ok(a.noise[at(14)] > a.noise[at(20)] && a.noise[at(20)] > base.noise[at(20)]);
 assert.ok(a.landValue[at(14)] < base.landValue[at(14)]);
 assert.ok(a.landValue[at(20)] < base.landValue[at(20)]);
 assert.equal(a.noise[at(26)], base.noise[at(26)]); assert.equal(a.landValue[at(26)], base.landValue[at(26)]);
 assert.deepEqual(analyze(c, s).noise, a.noise);
 c.remove(b.id); assert.deepEqual(analyze(c, s).noise, base.noise);
});
test('airport is the largest tourist arrival source, larger than station-only, no street means closed', () => {
 const { c, s } = town(); c.place('station', 0, 17);
 for(let i=0;i<10;i++) c.place('gallery', i*5, 30);
 const before = analyze(c, s).tourists, cap = touristCap(c); c.place('airport', 8, 21);
 assert.ok(Math.abs(touristCap(c)-cap-AIRPORT.cap)<1e-9); assert.ok(AIRPORT.cap > 600);
 assert.ok(analyze(c, s).tourists > before);
 for(let x=8;x<14;x++)c.roads[20*64+x]=0;
 assert.equal(touristCap(c), cap);
});
test('air export is a bounded premium on actual local exports, never duplicated or applied to other networks', () => {
 const { c, s } = town(), lab = c.place('lab', 30, 21)!;
 for (const x of [30, 32, 34]) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 atGate(c,s,lab,AIRPORT.cargo*2);
 const base = step(City.from(c.serialize(),64), structuredClone(s)).analysis; assert.ok(base.appl.stats.exported > AIRPORT.cargo);
 assert.equal(airportAir(c, base.appl).amount, 0);
 c.place('airport', 8, 21); const a = step(City.from(c.serialize(),64), structuredClone(s)).analysis, air = airportAir(c, a.appl);
 assert.equal(air.amount, AIRPORT.cargo); assert.equal(air.premium, AIRPORT.cargo*AIRPORT.premium);
 assert.equal(a.appl.stats.exported, base.appl.stats.exported);
 assert.ok(Math.abs(a.trade.exports-base.trade.exports-air.premium) < 1e-9);
 assert.ok(Math.abs(a.econ.firms.get(lab.id)!.turnover-base.econ.firms.get(lab.id)!.turnover-air.premium) < 1e-9);
 assert.ok(a.econ.stats.taxB > base.econ.stats.taxB);
 s.workshopFleet.trips=[];
 atGate(c,s,lab,AIRPORT.cargo/2);
 const small=step(City.from(c.serialize(),64),structuredClone(s)).analysis;
 assert.ok(airportAir(c,small.appl).amount>0);assert.equal(airportAir(c,small.appl).amount,small.appl.stats.exported);
 for(let x=8;x<14;x++)c.roads[20*64+x]=0;
 assert.equal(airportAir(c, analyze(c, s).appl).amount, 0);
 const empty = town(); empty.c.place('airport', 8, 21); assert.equal(airportAir(empty.c, analyze(empty.c, empty.s).appl).amount, 0);
});
test('air export uses a direct frontage, not a separate network near the back corner', () => {
 const c = new City(64), s = newState(9);
 for (let x = 0; x < 64; x++) c.roads[27*64+x] = 1;
 for (let x = 0; x < 8; x++) c.roads[20*64+x] = 1;
 const front = c.place('lab', 30, 28)!, back = c.place('lab', 1, 21)!;
 for (const x of [30, 32, 34]) c.place('home', x, 25, 0, 0, { w: 2, d: 2, floors: 2 });
 for (const x of [1, 3, 5]) c.place('home', x, 18, 0, 0, { w: 2, d: 2, floors: 2 });
 atGate(c,s,front,AIRPORT.cargo*2); atGate(c,s,back,AIRPORT.cargo*2);
 const before = step(City.from(c.serialize(),64),structuredClone(s)).analysis;
 c.place('airport', 8, 21);
 const a = step(City.from(c.serialize(),64),structuredClone(s)).analysis, air = airportAir(c, a.appl), frontGroup = a.appl.groups[a.appl.group.get(front.id)!], backGroup = a.appl.groups[a.appl.group.get(back.id)!];
 assert.notEqual(frontGroup.comp, backGroup.comp); assert.ok(frontGroup.exported > AIRPORT.cargo && backGroup.exported > AIRPORT.cargo);
 assert.equal(air.group, frontGroup); assert.equal(air.amount, AIRPORT.cargo);
 assert.ok(Math.abs(a.econ.firms.get(front.id)!.turnover-before.econ.firms.get(front.id)!.turnover-air.premium) < 1e-9);
 assert.equal(a.econ.firms.get(back.id)!.turnover, before.econ.firms.get(back.id)!.turnover);
 s.workshopFleet.trips=s.workshopFleet.trips.filter(t=>t.factory!==front.id);
 const empty = step(City.from(c.serialize(),64),structuredClone(s)).analysis;
 assert.ok(empty.appl.stats.exported > 0); assert.equal(airportAir(c, empty.appl).amount, 0);
 for (let x = 8; x < 14; x++) c.roads[27*64+x] = 0;
 assert.equal(airportAir(c, analyze(c, s).appl).amount, 0);
});
test('airport saves migrate 38 and 39 to 40, round trip, reject duplicate and rectangular lots; card and ledger show numbers', () => {
 const { c, s } = town(), b = c.place('airport', 8, 21)!;
 const game = { city: c.serialize(), sim: s, savedAt: 1 }, raw = toStored(game);
 assert.equal(SAVE_VERSION, 67); assert.equal(decodeSaveFile(encodeSaveFile(game)).city.buildings[0].kind, 'airport');
 for(const version of [38,39]){const old=structuredClone(raw);old.version=version;old.city.buildings=[];assert.equal(toStored(readSave(old)).version,SAVE_VERSION);}
 const bad=structuredClone(raw);bad.city.buildings[0].w=5;assert.throws(()=>readSave(bad),/占地无效/);
 const dup=structuredClone(raw);dup.city.buildings.push({...dup.city.buildings[0],id:500,x:30});assert.throws(()=>readSave(dup),/每座城市只能有一座/);
 const card=formatBuildingCard(inspectBuilding(c,s,analyze(c,s),b));
 for(const word of ['地方小机场','6×6','750','12 台','0.48','12 格','¥900'])assert.ok(card.includes(word),word);
 assert.match(passengerHint('airport'),/6×6.*每城一座.*1500.*12.*0.48/);
 assert.notEqual(artKey(b,'summer'),artKey(b,'winter'));assert.equal(specs.airport.w,6);
 s.day=29;step(c,s);assert.equal(s.ledger.services,AIRPORT.upkeep);
 assert.ok(JSON.stringify(ledgerReport(c,s,analyze(c,s))).includes('地方小机场'));
});
test('plane schedule is deterministic, occasional, parks, takes off and freezes at pace zero', () => {
 const {c}=town(),b=c.place('airport',8,21)!;
 const start=(48-b.id*7%48)%48;
 assert.equal(planeVisit(b,start+30),null);assert.equal(planeVisit(b,start+10)!.z,0);assert.ok(planeVisit(b,start+21)!.z>0);
 let polys:unknown[]=[];const g:any=new Proxy({}, {get:(_target,key)=>(...args:unknown[])=>{if(key==='poly')polys.push(args[0]);return g;}}),v=new Vehicles(g);
 v.update(c,null,start+10,1);assert.equal(v.planes,1);const parked=structuredClone(polys);polys=[];
 v.update(c,null,1000,0);assert.equal(v.planes,1);assert.deepEqual(polys,parked);v.clear();assert.equal(v.planes,0);
});
test('the demo without an airport has a stable 90-day fingerprint', () => {
 const fingerprint = () => {
  const c=createDemo(),s=newState(7);let hash=0;
  for(let day=0;day<90;day++){step(c,s);const value=`${s.pop}|${s.jobs}|${Math.round(s.money)}|${s.rng}|${s.commute.toFixed(6)}|${s.happiness.toFixed(6)}|${c.buildings.size}`;for(const ch of value)hash=Math.imul(hash^ch.charCodeAt(0),16777619)>>>0;}
  return {hash,pop:s.pop,money:s.money,rng:s.rng};
 };
 const previous=FESTIVAL.effects; FESTIVAL.effects=false;
 try { assert.deepEqual(fingerprint(),fingerprint()); }
 finally { FESTIVAL.effects=previous; }
});
