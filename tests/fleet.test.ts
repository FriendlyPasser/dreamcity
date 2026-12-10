import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAINS } from '../src/chains';
import { City, uses } from '../src/core';
import { WORKSHOP_FLEET, finishFleet, finishedCapacity, fleetEndOfDay, fleetOrders, fleetSize, noWorkshopFleet, planFleet, receiveFleet } from '../src/fleet';
import { FOOD } from '../src/food';
import { freightNetwork } from '../src/freight';
import { economy, importShare, type ExtraRaw, type FleetMarket } from '../src/goods';
import { noRawFreight, receiveRaw, sendRaw } from '../src/rawfreight';
import { motorRoad } from '../src/roads';
import { readSave, toStored } from '../src/savefile';
import { newState } from '../src/sim';
import { buildingAccess, roadAccess, roadComponents } from '../src/traffic';

function corridor(distance: number, depot = false) {
 const city = new City(64), row=20*city.size;
 for (let x=1;x<63;x++) city.roads[row+x]=depot ? 3 : 1;
 const factory=city.place('factory',2,21,0,0,{w:1,d:1,floors:1})!;
 const farm=city.place('farm',factory.x+distance,21,0,0,{w:4,d:2,floors:1})!;
 const station=depot ? city.place('depot',2,17)! : undefined;
 const access=roadAccess(city,5,motorRoad), comp=roadComponents(city,motorRoad);
 const net={city,access,comp,...freightNetwork(city,comp)};
 const settle=(stock:ExtraRaw=new Map())=>economy(CHAINS,city,comp,access,()=>false,false,undefined,net.nets,undefined,undefined,stock);
 return {city,row,factory,farm,station,net,settle};
}

test('fleet slots are shared and stay busy until the truck returns; congestion lengthens the trip',()=>{
 const {city,factory,net,settle}=corridor(31), balances=settle();
 assert.equal(fleetSize(factory,0),0);
 assert.equal(fleetSize(factory,.5),1);
 const state=noWorkshopFleet();
 const first=planFleet(net,state,receiveFleet(net,state,true),balances);
 const trips=first.trips;
 assert.ok(trips.length>0 && trips.length<=fleetSize(factory));
 assert.equal(trips[0].path[0],trips[0].path.at(-1));
 const flow=new Float32Array(city.roads.length).fill(10_000);
 assert.ok(fleetEndOfDay(city,trips[0],{flow})<fleetEndOfDay(city,trips[0]));
 const departing=finishFleet(first), active=receiveFleet(net,departing,true);
 assert.deepEqual(active.trips.map(t=>t.id),trips.map(t=>t.id));
 assert.equal(active.raw.size,0);
 const stillAway=planFleet(net,departing,active,balances);
 assert.equal(stillAway.nextId,departing.nextId);
 assert.ok(stillAway.statuses.get(factory.id)?.short);
});

test('nearby farms supply more per day, and a depot raises throughput on the same network',()=>{
 const total=(distance:number,withDepot:boolean)=>{
  const {factory,station,net,settle}=corridor(distance,withDepot);
  let state=noWorkshopFleet(), received=0, lent=false;
  for (let day=0;day<20;day++) {
   const deliveries=receiveFleet(net,state,true);
   received+=deliveries.raw.get(factory.id)?.food ?? 0;
   const balance=settle(deliveries.raw), plan=planFleet(net,state,deliveries,balance);
   lent ||= Boolean(station && plan.trips.some(t=>t.owner===station.id && t.factory===factory.id));
   assert.ok(plan.trips.filter(t=>t.owner===factory.id).length<=fleetSize(factory));
   state=finishFleet(plan);
  }
  return {received,lent,state};
 };
 const near=total(6,false), far=total(41,false), onAvenue=total(41,true);
 assert.ok(near.received>far.received);
 assert.ok(onAvenue.lent && onAvenue.received>far.received);
 assert.deepEqual(onAvenue,total(41,true));
});

test('two default workshop trucks can collect and ship a full day of production 12 tiles away',()=>{
 const {city,factory:small,farm,net,settle}=corridor(12);
 city.remove(small.id);
 city.remove(farm.id);
 const factory=city.place('factory',2,21,0,0,{w:2,d:2,floors:1})!;
 assert.ok(city.place('farm',14,21,0,0,{w:4,d:4,floors:1}));
 const shop=city.place('shop',14,17,0,0,{w:4,d:3,floors:4})!;
 assert.ok(city.place('highrise',8,16,0,0,{w:4,d:4,floors:5}));
 const output=uses(factory).i*FOOD.millPerJob;
 const state=noWorkshopFleet(), balances=settle(new Map([[factory.id,{food:output}]]));
 assert.equal(fleetSize(factory),2);
 assert.equal(balances[0].orders.get(factory.id),output);
 state.stock.push({factory:factory.id,goods:{food:output}});
 const plan=planFleet(net,state,receiveFleet(net,state,true),balances);
 assert.equal(plan.trips.length,fleetSize(factory));
 assert.ok(plan.trips.every(t=>t.path.length-1===24));
 const next=receiveFleet(net,finishFleet(plan),true);
 assert.equal(next.raw.get(factory.id)?.food,output);
 assert.equal(next.local.get(shop.id)?.food,output);
 assert.equal(next.trips.length,0);
});

test('a shop can receive goods today and still get a shipment for tomorrow',()=>{
 const {city,factory,farm,net,settle}=corridor(6);
 city.remove(farm.id);
 assert.ok(city.place('home',3,18));
 const shop=city.place('shop',5,18)!;
 const balances=settle(new Map([[factory.id,{food:WORKSHOP_FLEET.load}]])), state=noWorkshopFleet();
 state.stock.push({factory:factory.id,goods:{food:WORKSHOP_FLEET.load}});
 const received=receiveFleet(net,state,true);
 const first=planFleet(net,state,received,balances);
 const delivery=first.trips.find(t=>t.cargo==='goods' && t.target===shop.id);
 assert.ok(delivery);
 const departed=finishFleet(first);
 const arrived=receiveFleet(net,departed,true);
 assert.equal(arrived.local.get(shop.id)?.food,delivery.amount);
 const second=planFleet(net,departed,arrived,balances);
 assert.ok(second.trips.some(t=>t.cargo==='goods' && t.target===shop.id && t.id!==delivery.id));
});

test('a nearby shop can receive a full shipment without evenly dividing freight across all shops',()=>{
 const {city,factory,farm,net,settle}=corridor(6);
 city.remove(farm.id);
 assert.ok(city.place('home',4,18));
 const firstShop=city.place('shop',6,18)!;
 assert.ok(city.place('shop',12,18));
 const balances=settle(new Map([[factory.id,{food:WORKSHOP_FLEET.load}]])), state=noWorkshopFleet();
 state.stock.push({factory:factory.id,goods:{food:WORKSHOP_FLEET.load}});
 const plan=planFleet(net,state,receiveFleet(net,state,true),balances);
 const demand=balances[0].groups[balances[0].group.get(firstShop.id)!].need;
 assert.ok(demand>0);
 assert.equal(plan.trips[0].target,firstShop.id);
 assert.equal(plan.trips[0].amount,demand);
});

test('undeliverable finished goods fill factory storage and then stop production',()=>{
 const {factory,net}=corridor(6), capacity=finishedCapacity(factory);
 let state=noWorkshopFleet(), before=0, made=0;
 for (let day=0;day<WORKSHOP_FLEET.storageDays+2;day++) {
  const received=receiveFleet(net,state,true);
  const balance=economy(CHAINS,net.city,net.comp,net.access,()=>false,false,undefined,net.nets,undefined,undefined,
   new Map([[factory.id,{food:capacity}]]));
  const dispatch=planFleet(net,state,received,balance);
  state=finishFleet(dispatch);
  const stored=state.stock[0].goods.food!;
  assert.ok(stored>=before && stored<=capacity);
  if (!day) assert.ok(stored>0 && stored<capacity);
  before=stored; made=dispatch.made[0].get(factory.id) ?? 0;
 }
 assert.equal(before,capacity);
 assert.equal(made,0);
});

test('old in-transit loads unload into raw stock and leave all new vehicles at home',()=>{
 const {city,row,factory}=corridor(6), sim=newState();
 sim.rawFreight={nextId:2,trucks:[{id:1,factory:factory.id,commodity:'food',amount:31,path:[row+1,row+2],position:.4}],
  stock:[{factory:factory.id,materials:{food:7}}]};
 const old={...toStored({city:city.serialize(),sim,savedAt:0}),version:66};
 const saved=readSave(old);
 assert.deepEqual(saved.sim.workshopFleet,noWorkshopFleet());
 assert.equal(saved.sim.rawFreight.trucks.length,0);
 assert.equal(saved.sim.rawFreight.stock[0].materials.food,38);
});

test('one truck collects urgent raw and then ships finished goods after returning on the same day',()=>{
 const {city,factory,net,settle}=corridor(5);
 assert.ok(city.place('home',4,18));
 const shop=city.place('shop',6,18)!;
 const balances=settle(new Map([[factory.id,{food:10}]])), state=noWorkshopFleet();
 state.stock.push({factory:factory.id,goods:{food:WORKSHOP_FLEET.load}});
 const received=receiveFleet(net,state,true,20), plan=planFleet(net,state,received,balances,undefined,new Map([[factory.id,{food:10}]]));
 const [pickup,delivery]=received.dailyRoutes;
 assert.equal(received.dailyRoutes.length,2);
 assert.equal(fleetSize(factory),1);
 assert.equal(pickup.trip.cargo,'raw');
 assert.equal(delivery.trip.cargo,'goods');
 assert.equal(delivery.start,pickup.end);
 assert.ok(delivery.drop<delivery.end && delivery.end<1);
 assert.equal(plan.arrivingRaw.get(factory.id)?.food,pickup.trip.amount);
 assert.equal(received.local.get(shop.id)?.food,delivery.trip.amount);
 assert.equal(plan.trips.length,0);
});

test('a load due exactly at midnight survives a save and credits the next day once',()=>{
 const {city,row,factory,net}=corridor(3), sim=newState();
 const outbound=Array.from({length:26},(_,i)=>row+2+i), path=outbound.concat(outbound.slice(0,-1).reverse());
 sim.workshopFleet={nextId:2,stock:[],trips:[{id:1,owner:factory.id,factory:factory.id,target:factory.id,cargo:'raw',commodity:'food',amount:12,
  path,loads:[{at:25,amount:12}],drop:50,position:25,unloaded:false,dropAt:6,freeAt:6}]};
 sim.day=5;
 const first=receiveFleet(net,sim.workshopFleet,true,sim.day);
 assert.equal(first.raw.size,0);
 assert.equal(first.trips[0].position,50);
 sim.workshopFleet.trips=first.trips;
 sim.day++;
 const saved=readSave(toStored({city:city.serialize(),sim,savedAt:0}));
 assert.equal(saved.sim.workshopFleet.trips[0].freeAt,6);
 const second=receiveFleet(net,saved.sim.workshopFleet,true,sim.day);
 assert.equal(second.raw.get(factory.id)?.food,12);
 assert.deepEqual(second.returned.get(factory.id),[6]);
 assert.equal(second.trips.length,0);
});

test('fleet orders match unrestricted source, shop and export flows',()=>{
 const {city,row,factory,farm}=corridor(10);
 city.roads[row]=1;
 const second=city.place('farm',17,21,0,0,{w:4,d:2,floors:1})!;
 assert.ok(second);
 const shop=city.place('shop',10,18)!;
 assert.ok(city.place('home',4,18));
 const access=roadAccess(city,5,motorRoad), comp=roadComponents(city,motorRoad);
 const net={city,access,comp,...freightNetwork(city,comp)};
 const balances=economy(CHAINS,city,comp,access,r=>net.nets.has(comp[r]),true,undefined,net.nets,undefined,undefined,
  new Map([[factory.id,{food:uses(factory).i*FOOD.millPerJob}]]));
 const orders=fleetOrders(net,balances).filter(o=>o.commodity==='food');
 const state=noWorkshopFleet(), received=receiveFleet(net,state,true,0);
 economy(CHAINS,city,comp,access,r=>net.nets.has(comp[r]),true,undefined,net.nets,undefined,undefined,
  new Map([[factory.id,{food:uses(factory).i*FOOD.millPerJob}]]),undefined,undefined,undefined,undefined,{
   local:received.local,shipped:received.shipped,exports:received.exports,
   plan:forecast=>{
    assert.deepEqual(fleetOrders(net,forecast).filter(o=>o.commodity==='food'),orders);
    return planFleet(net,state,received,forecast);
   },
  });
 const empty=noRawFreight();
 const old=sendRaw(city,receiveRaw(city,empty,access,comp,false),empty.nextId,
  {food:balances[0],daily:balances[1],appl:balances[2]},access,comp,net.ports);
 const farms=new Map([farm,second].map(b=>[buildingAccess(city,b,access),b.id]));
 const raw=old.trucks.filter(t=>t.commodity==='food' && farms.has(t.path[0]));
 assert.ok(raw.length>=2);
 assert.deepEqual(orders.filter(o=>o.cargo==='raw'),raw.map(t=>({
  factory:t.factory,target:farms.get(t.path[0]),commodity:t.commodity,amount:t.amount,cargo:'raw',
 })));
 const group=balances[0].groups[balances[0].group.get(shop.id)!];
 const sold=balances[0].sales.get(shop.id)!;
 assert.ok(sold>0 && group.exported>0);
 assert.deepEqual(orders.filter(o=>o.cargo!=='raw'),[
  {factory:factory.id,target:0,commodity:'food',amount:group.exported,cargo:'export'},
  {factory:factory.id,target:shop.id,commodity:'food',amount:sold*(1-importShare(group)),cargo:'goods'},
 ]);
});

test('a large fleet reaches unrestricted throughput for 30 days after a long-route pipeline fills',()=>{
 const {city,factory,net,settle}=corridor(38);
 assert.ok(city.place('highrise',34,17,0,0,{w:4,d:3,floors:4}));
 const shop=city.place('shop',40,17,0,0,{w:3,d:3,floors:4})!;
 const inputs=new Map([[factory.id,{food:uses(factory).i*FOOD.millPerJob}]]);
 const baseline=settle(inputs), expected=baseline[0].sales.get(shop.id)!;
 const ordered=fleetOrders(net,baseline).filter(o=>o.cargo==='raw' && o.commodity==='food').reduce((sum,o)=>sum+o.amount,0);
 assert.ok(expected>0 && ordered>0);
 let state=noWorkshopFleet(), delivered=0, raw=0, firstDay=0;
 const warmup=5;
 for (let day=0;day<warmup+30;day++) {
  const received=receiveFleet(net,state,true,day);
  const plan=planFleet(net,state,received,baseline,undefined,inputs,undefined,()=>32);
  const actual=economy(CHAINS,city,net.comp,net.access,()=>false,false,undefined,net.nets,undefined,undefined,inputs,
   undefined,undefined,undefined,undefined,{local:received.local,shipped:received.shipped,exports:received.exports,plan:()=>plan});
  const sales=actual[0].sales.get(shop.id) ?? 0;
  if (day===0) firstDay=sales;
  if (day>=warmup) {
   delivered+=sales;
   raw+=received.raw.get(factory.id)?.food ?? 0;
  }
  state=finishFleet(plan);
 }
 assert.equal(firstDay,0);
 assert.ok(Math.abs(delivered-expected*30)<1e-6, `${delivered} delivered, expected ${expected*30}`);
 assert.ok(Math.abs(raw-ordered*30)<1e-6, `${raw} raw arrived, expected ${ordered*30}`);
});

test('fleet orders still account for earlier import-only purchases sharing the same cash',()=>{
 const {city,row,factory,net}=corridor(10);
 city.roads[row]=1;
 const home=city.place('highrise',4,17,0,0,{w:2,d:2,floors:3})!;
 const shop=city.place('shop',10,17,0,0,{w:2,d:2,floors:3})!;
 const chains=[CHAINS[1],CHAINS[0],CHAINS[2]];
 const stock=new Map([[factory.id,{food:400}]]);
 const market=(cash?: Map<number,number>, fleet?: FleetMarket) =>
  economy(chains,city,net.comp,net.access,()=>true,true,undefined,undefined,undefined,undefined,stock,
   undefined,undefined,undefined,cash,fleet);
 const cash=new Map([[home.id,15]]);
 const expected=market(cash);
 assert.ok(expected[0].sales.get(shop.id)!>0);
 assert.ok(expected[1].sales.get(shop.id)!<(market()[1].sales.get(shop.id) ?? 0));
 const empty=new Map();
 market(cash,{local:empty,shipped:empty,exports:empty,plan:forecast=>{
  assert.deepEqual(forecast[1].sales,expected[1].sales);
  assert.equal(forecast[1].groups[0].exported,expected[1].groups[0].exported);
  assert.equal(forecast[2].sales.size,0);
  return {made:chains.map(()=>empty),picked:chains.map(()=>empty),supplied:chains.map(()=>empty)};
 }});
});
