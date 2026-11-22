import test from 'node:test';
import assert from 'node:assert/strict';
import { City, specs } from '../src/core';
import { analyze, newState, serviceCoverage } from '../src/sim';
import { GARBAGE, WASTE_KINDS } from '../src/garbage';
import { garbageSummary, wasteRows } from '../src/garbageview';
import { artKey, drawBuilding } from '../src/art';
import { inspectBuilding, formatBuildingCard, serviceCostTag } from '../src/inspect';
import { Vehicles } from '../src/vehicles';
import { Graphics } from 'pixi.js';
import { wishCandidates, wishStatus, describeWish, stepWishes, wishKey, GARBAGE_WISH_HOMES, ONBOARDING, type Wish } from '../src/wishes';

function town() {
 const city=new City(64),sim=newState();sim.milestone=4;sim.money=1e5;
 city.roads.fill(1,20*64,21*64);
 const home=city.place('home',8,18)!;home.trash=80;
 city.place('shop',16,18);city.place('utility',4,18);
 const station=city.place('garbage',12,21)!;station.store=600;
 city.place('recycler',16,21);city.place('incinerator',20,21);city.place('landfill',24,21);
 return {city,sim,home,station};
}
test('waste art is season-aware, fill is quantized, and daily trash does not enter the texture key',()=>{
 for(const kind of WASTE_KINDS){
  const b={...specs[kind],kind,color:1,variant:0,trash:10};
  assert.notEqual(artKey(b,'winter'),artKey(b,'summer'));
  assert.equal(artKey(b,'summer'),artKey({...b,trash:99} as typeof b,'summer'));
  for(const season of ['summer','winter'] as const){const art=drawBuilding(b,season);assert.ok(art.g.getLocalBounds().width>0);art.g.destroy();art.glow.destroy();for(const f of art.flags)f.destroy();}
 }
 const b={...specs.landfill,kind:'landfill' as const,color:1,variant:0};
 assert.equal(artKey({...b,fill:1},'summer'),artKey({...b,fill:2},'summer'));
 assert.notEqual(artKey({...b,fill:0},'summer'),artKey({...b,fill:GARBAGE.landfillCap},'summer'));
});
test('summary and cards report actual outputs, storage, empty analysis and free building',()=>{
 const {city,sim,home}=town(),a=analyze(city,sim),s=garbageSummary(city,sim,a);
 assert.equal(s.facilities.length,4);assert.equal(s.stored,600);assert.equal(s.collected,80);assert.ok(s.processed>0&&s.generated>0);
 assert.equal(s.remaining,GARBAGE.landfillCap);
 assert.equal(garbageSummary(new City(16),newState(),null).processed,0);
 for(const b of s.facilities){assert.ok(wasteRows(b,sim,a).length>=3);assert.match(formatBuildingCard(inspectBuilding(city,sim,a,b)),/今天/);}
 assert.match(formatBuildingCard(inspectBuilding(city,sim,a,home)),/楼前垃圾/);
 sim.free=1;assert.match(serviceCostTag(city,sim,'recycler',{x:30,y:21}).text,/免费/);
 assert.ok(wasteRows(s.facilities[0],sim,null).every(([,v])=>!v.includes('NaN')));
 const landfill=s.facilities.find(b=>b.kind==='landfill')!;landfill.fill=GARBAGE.landfillCap;
 assert.match(wasteRows(landfill,sim,a).map(r=>r.join(' ')).join(' '),/已满/);
});
test('collection trips animate distinct trucks without changing the city or simulation RNG',()=>{
 const {city,sim}=town(),a=analyze(city,sim),before=city.serialize(),rng=sim.rng;
 assert.ok(a.garbage.trips.length>0);const g=new Graphics(),v=new Vehicles(g);
 for(let i=0;i<40;i++)v.update(city,a.traffic,1/60,1,[],undefined,undefined,a.garbage.trips);
 assert.ok(v.garbageTrucks>0);assert.deepEqual(city.serialize(),before);assert.equal(sim.rng,rng);
 v.clear();v.update(city,a.traffic,1/60,1);assert.equal(v.garbageTrucks,0);g.destroy();
});
test('first garbage station wish is deterministic, buildable, unlocked, fulfilled and withdrawn',()=>{
 const {city,sim,home,station}=town();city.remove(station.id);
 const candidates=()=>wishCandidates(city,sim,analyze(city,sim));
 const draft=candidates().find(w=>w.kind==='garbage');assert.ok(draft);assert.deepEqual(candidates(),candidates());
 const w:Wish={...draft,id:1,day:0,accepted:true};assert.equal(wishStatus(city,sim,analyze(city,sim),w),'open');
 assert.match(describeWish(city,sim,w).hint,/垃圾站/);
 city.place('garbage',12,21);assert.equal(wishStatus(city,sim,analyze(city,sim),w),'done');
 assert.equal(candidates().some(w=>w.kind==='garbage'),false);
 city.remove(home.id);assert.equal(wishStatus(city,sim,analyze(city,sim),w),'gone');
 const empty=new City(16);assert.equal(wishCandidates(empty,newState(),analyze(empty,newState())).some(w=>w.kind==='garbage'),false);
});

test('garbage wish site search is bounded even when thousands of unserved homes cannot reach a street',()=>{
 const city=new City(256),sim=newState();sim.milestone=2;sim.wishOnce=[...ONBOARDING];
 city.roads.fill(1,30*256,31*256);
 for(let i=0;i<GARBAGE_WISH_HOMES;i++){const b=city.place('home',8+i*2,10)!;b.trash=100;}
 const a=analyze(city,sim),canPlace=city.canPlace.bind(city);let checks=0;
 city.canPlace=(...args)=>{checks++;return canPlace(...args);};
 const run=()=>{checks=0;const drafts=wishCandidates(city,sim,a);assert.equal(drafts.some(w=>w.kind==='garbage'),false);return checks;};
 const small=run();assert.ok(small>0);
 for(let y=40;y<180;y+=2)for(let x=8;x<180;x+=2){const b=city.place('home',x,y);if(b)b.trash=100;}
 assert.ok(city.buildings.size>5000);
 assert.equal(run(),small);
});

test('bounded garbage wish retries advance past disconnected lots without changing the neighborhood',()=>{
 const city=new City(64),sim=newState();sim.milestone=2;sim.wishOnce=[...ONBOARDING];
 for(const y of [10,32])for(let x=10;x<=50;x++)city.roads[y*64+x]=1;
 const home=city.place('home',30,30)!;home.trash=100;
 const site={x:32,y:30,w:2,d:2};assert.ok(city.canPlace(site.x,site.y,2,2));
 assert.ok(serviceCoverage(city,'garbage',GARBAGE.radius,[site],false)[home.y*64+home.x]>0);
 const a=analyze(city,sim),initial=wishCandidates(city,sim,a),before=city.serialize(),rng=sim.rng;
 assert.equal(initial.some(w=>w.kind==='garbage'),false);
 sim.wishDeclined=initial.map(w=>({key:wishKey(w),day:0}));
 for(let day=0;day<10&&!sim.wishes.some(w=>w.kind==='garbage');day++){
  sim.day=day;
  const wishRng=sim.wishRng,drafts=wishCandidates(city,sim,a);
  assert.deepEqual(wishCandidates(city,sim,a),drafts);assert.equal(sim.wishRng,wishRng);
  stepWishes(city,sim,a);
 }
 assert.equal(sim.wishes.find(w=>w.kind==='garbage')?.ref,home.id);
 assert.deepEqual(city.serialize(),before);assert.equal(sim.rng,rng);
});

test('bounded garbage wish retries rotate homes as well as lots',()=>{
 const city=new City(64),sim=newState();sim.milestone=2;sim.wishOnce=[...ONBOARDING];
 city.roads.fill(1,30*64,31*64);
 for(let i=0;i<GARBAGE_WISH_HOMES;i++)city.place('home',8+i*2,10)!.trash=100;
 const home=city.place('home',28,28)!;home.trash=100;
 const a=analyze(city,sim);
 assert.equal(wishCandidates(city,sim,a).some(w=>w.kind==='garbage'),false);
 sim.day=GARBAGE_WISH_HOMES;
 assert.equal(wishCandidates(city,sim,a).find(w=>w.kind==='garbage')?.ref,home.id);
});
