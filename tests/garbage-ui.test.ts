import test from 'node:test';
import assert from 'node:assert/strict';
import { City, specs } from '../src/core';
import { analyze, newState, serviceCoverage } from '../src/sim';
import { GARBAGE, WASTE_KINDS, settleGarbage, trashRatio } from '../src/garbage';
import { garbageSummary, wasteRows } from '../src/garbageview';
import { artKey, drawBuilding } from '../src/art';
import { inspectBuilding, formatBuildingCard, serviceCostTag } from '../src/inspect';
import { Vehicles } from '../src/vehicles';
import { Graphics } from 'pixi.js';
import { wishCandidates, wishStatus, describeWish, stepWishes, wishKey, garbageWishProbeLots, GARBAGE_WISH_HOMES, GARBAGE_WISH_PROBES, ONBOARDING, type Wish } from '../src/wishes';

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
test('midway pickup updates the trash layer value, home card and service metrics together',()=>{
 const city=new City(64),sim=newState();sim.milestone=2;
 for(const y of [29,33])for(let x=16;x<=40;x++)city.roads[y*64+x]=1;
 const station=city.place('garbage',30,34)!,home=city.place('home',24,30)!;home.trash=40;
 const a=analyze(city,sim);assert.ok(a.coverage.garbage[30*64+24]>0);
 assert.equal(garbageSummary(city,sim,a).collected,40);
 settleGarbage(city,a,false);
 assert.equal(trashRatio(home),0);
 assert.equal(inspectBuilding(city,sim,a,home).books.find(([label])=>label==='楼前垃圾')?.[1],'0.0 / 100 · 等待沿街收运');
 assert.equal(garbageSummary(city,sim,a).stored,40);assert.equal(station.store,40);
 assert.ok(wasteRows(station,sim,a).some(([label,value])=>label==='今天收运'&&value==='40.0 / 天'));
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
 const small=run();assert.equal(small,0);
 for(let y=40;y<180;y+=2)for(let x=8;x<180;x+=2){const b=city.place('home',x,y);if(b)b.trash=100;}
 assert.ok(city.buildings.size>5000);
 assert.equal(run(),small);
});

test('bounded garbage wish skips disconnected lots without changing the neighborhood',()=>{
 const city=new City(64),sim=newState();sim.milestone=2;sim.wishOnce=[...ONBOARDING];
 for(const y of [10,32])for(let x=10;x<=50;x++)city.roads[y*64+x]=1;
 const home=city.place('home',30,30)!;home.trash=100;
 const site={x:32,y:30,w:2,d:2};assert.ok(city.canPlace(site.x,site.y,2,2));
 assert.ok(serviceCoverage(city,'garbage',GARBAGE.radius,[site],false)[home.y*64+home.x]>0);
 const a=analyze(city,sim),initial=wishCandidates(city,sim,a),before=city.serialize(),rng=sim.rng;
 assert.ok(initial.some(w=>w.kind==='garbage'));
 sim.wishDeclined=initial.filter(w=>w.kind!=='garbage').map(w=>({key:wishKey(w),day:0}));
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
 sim.day=1;
 assert.equal(wishCandidates(city,sim,a).find(w=>w.kind==='garbage')?.ref,home.id);
});

test('many dirty homes and a disconnected street cannot delay a garbage wish beyond 20 days',t=>{
 let worst=0;
 for(const count of [51,96])for(const prefix of [false,true]){
  const city=new City(256),sim=newState();sim.milestone=2;sim.wishOnce=[...ONBOARDING];
  for(const y of [100,122])for(let x=0;x<240;x++)city.roads[y*256+x]=1;
  for(let i=0;i<count;i++)city.place('home',30+i*2,prefix&&i<count-1?70:120)!.trash=100;
  const a=analyze(city,sim),rng=sim.rng,wishRng=sim.wishRng,before=city.serialize();
  for(let start=0;start<20;start++){
   let delay=0;
   for(;delay<=20;delay++){
    sim.day=start+delay;
    const drafts=wishCandidates(city,sim,a);
    assert.deepEqual(wishCandidates(city,sim,a),drafts);
    if(drafts.some(w=>w.kind==='garbage'))break;
   }
   assert.ok(delay<=20,`${count} homes, prefix=${prefix}, start=${start}: delay ${delay}`);
   worst=Math.max(worst,delay);
  }
  assert.equal(sim.rng,rng);assert.equal(sim.wishRng,wishRng);assert.deepEqual(city.serialize(),before);
 }
 t.diagnostic(`worst garbage wish delay: ${worst} days (51/96 homes, 20 start phases)`);
});

test('every home exhausts its lot set within the probe bound, regardless of shared factors',()=>{
 assert.deepEqual(garbageWishProbeLots(0,0,0,12),[]);
 assert.deepEqual(garbageWishProbeLots(0,12,0,0),[]);
 for(const lotCount of [12,16,24,30,225])for(const homeCount of [...Array.from({length:15},(_,i)=>i+2),24,32]){
  const count=Math.min(GARBAGE_WISH_HOMES,homeCount),quota=Math.floor(GARBAGE_WISH_PROBES/count);
  const bound=Math.ceil(lotCount/quota),days=Math.ceil(bound*homeCount/count);
  for(const start of [0,1,7,43]){
   const plans:number[][][]=Array.from({length:homeCount},()=>[]);
   for(let day=start;day<start+days;day++){
    let homes=0,probes=0;
    for(let home=0;home<homeCount;home++){
     const lots=garbageWishProbeLots(day,homeCount,home,lotCount);
     assert.ok(lots.length<=quota);
     assert.ok(lots.every(i=>i>=0&&i<lotCount));
     if(lots.length){homes++;probes+=lots.length;plans[home].push(lots);}
    }
    assert.ok(homes<=GARBAGE_WISH_HOMES);assert.ok(probes<=GARBAGE_WISH_PROBES);
   }
   for(let home=0;home<homeCount;home++)for(let working=0;working<lotCount;working++){
    const visit=plans[home].findIndex(lots=>lots.some(i=>i===working))+1;
    assert.ok(visit>0&&visit<=bound,`${homeCount} homes, ${lotCount} lots, home ${home}, only lot ${working} works, start ${start}: visit ${visit}/${bound}`);
   }
  }
 }
});
