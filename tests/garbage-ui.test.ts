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
