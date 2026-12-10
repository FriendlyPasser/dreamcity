import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAINS } from '../src/chains';
import { City, uses } from '../src/core';
import { WORKSHOP_FLEET, finishFleet, finishedCapacity, fleetEndOfDay, fleetSize, noWorkshopFleet, planFleet, receiveFleet } from '../src/fleet';
import { FOOD } from '../src/food';
import { freightNetwork } from '../src/freight';
import { economy, type ExtraRaw } from '../src/goods';
import { motorRoad } from '../src/roads';
import { readSave, toStored } from '../src/savefile';
import { newState } from '../src/sim';
import { roadAccess, roadComponents } from '../src/traffic';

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
 const departing=finishFleet(first,balances), active=receiveFleet(net,departing,true);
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
   state=finishFleet(plan,balance);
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
 const state=noWorkshopFleet(), balances=settle();
 assert.equal(fleetSize(factory),2);
 assert.equal(balances[0].orders.get(factory.id),output);
 state.stock.push({factory:factory.id,goods:{food:output}});
 const plan=planFleet(net,state,receiveFleet(net,state,true),balances);
 assert.equal(plan.trips.length,fleetSize(factory));
 assert.ok(plan.trips.every(t=>t.path.length-1===24));
 const next=receiveFleet(net,finishFleet(plan,balances),true);
 assert.equal(next.raw.get(factory.id)?.food,output);
 assert.equal(next.local.get(shop.id)?.food,output);
 assert.equal(next.trips.length,0);
});

test('a shop can receive goods today and still get a shipment for tomorrow',()=>{
 const {city,factory,farm,net,settle}=corridor(6);
 city.remove(farm.id);
 assert.ok(city.place('home',3,18));
 const shop=city.place('shop',5,18)!;
 const balances=settle(), state=noWorkshopFleet();
 state.stock.push({factory:factory.id,goods:{food:WORKSHOP_FLEET.load}});
 const received=receiveFleet(net,state,true);
 const first=planFleet(net,state,received,balances);
 const delivery=first.trips.find(t=>t.cargo==='goods' && t.target===shop.id);
 assert.ok(delivery);
 const departed=finishFleet(first,balances);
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
 const balances=settle(), state=noWorkshopFleet();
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
  let dispatch!: ReturnType<typeof planFleet>;
  const balance=economy(CHAINS,net.city,net.comp,net.access,()=>false,false,undefined,net.nets,undefined,undefined,
   new Map([[factory.id,{food:capacity}]]),undefined,undefined,undefined,undefined,
   {local:received.local,shipped:received.shipped,exports:received.exports,capacity:()=>capacity,
    plan:b=>dispatch=planFleet(net,state,received,b)});
  state=finishFleet(dispatch,balance);
  const stored=state.stock[0].goods.food!;
  assert.ok(stored>=before && stored<=capacity);
  if (!day) assert.ok(stored>0 && stored<capacity);
  before=stored; made=balance[0].made.get(factory.id) ?? 0;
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
