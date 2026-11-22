import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmpty } from '../src/core';
import { newState } from '../src/sim';
import { TUTORIAL } from '../src/progress';
import type { Problem } from '../src/inspect';
import { HudNumbers, readSeenHints, kilo, lowFoodDays, alertMarkup, tutorialStep } from '../src/hud';

test('seen hints keep only strings and tolerate empty, malformed or inaccessible storage',()=>{
 assert.deepEqual([...readSeenHints(()=>'["outside",4,null,"food","outside"]')],['outside','food']);
 for(const raw of [null,'','{}','null','broken'])assert.equal(readSeenHints(()=>raw).size,0);
 assert.equal(readSeenHints(()=>{throw new Error('denied');}).size,0);
});

test('HUD numbers retain cubic easing, population rounding, negative money and end clamping',()=>{
 const n=new HudNumbers(),sim={pop:101,money:-100};
 assert.equal(n.population(sim,0),0);assert.equal(n.money(sim,0),0);
 assert.equal(n.population(sim,250),88);assert.equal(n.money(sim,250),-87.5);
 assert.equal(n.population(sim,500),101);assert.equal(n.money(sim,500),-100);
 assert.equal(n.population(sim,900),101);assert.equal(n.money(sim,900),-100);
 n.reset({pop:0,money:0});assert.equal(n.population({pop:0},900),0);
});

test('snapshots continue from shown values, clamp tick duration, and edits or city resets snap numbers',()=>{
 let clock=250;const n=new HudNumbers(()=>clock),old={pop:100,money:1000};
 n.snapshot(old,{sim:{pop:200,money:2000},events:{days:1},dayMs:100},200);
 assert.equal(n.fromPop,88);assert.equal(n.fromMoney,875);assert.equal(n.at,200);assert.equal(n.ms,250);
 clock=450;n.snapshot(old,{sim:old,events:{days:2},dayMs:2000},450);
 assert.equal(n.fromPop,100);assert.equal(n.fromMoney,1000);assert.equal(n.ms,1000);
 n.snapshot(old,{sim:{pop:9,money:-12},events:{days:0},dayMs:25},600);
 assert.equal(n.fromPop,9);assert.equal(n.fromMoney,-12);assert.equal(n.at,450);assert.equal(n.ms,1000);
 n.reset({pop:30,money:40});assert.equal(n.fromPop,30);assert.equal(n.fromMoney,40);
});

test('food-shortage streak advances only on days and resets at the exact ninety-percent boundary',()=>{
 const food=newState(1).food;
 assert.equal(lowFoodDays(4,2,{...food,need:100,sold:89}),6);
 assert.equal(lowFoodDays(4,2,{...food,need:100,sold:90}),0);
 assert.equal(lowFoodDays(4,2,{...food,need:0,sold:0}),0);
 assert.equal(lowFoodDays(4,0,{...food,need:0,sold:0}),4);
});

test('alerts preserve problem ordering, suppress an open event, and hide financial warnings in free build',()=>{
 const s=newState(1),problem=(kind:Problem['kind'],id:number):Problem=>({kind,id,x:1,y:2,w:1,d:1,label:'住宅'});
 assert.equal(alertMarkup(s,[],false),'');
 s.pendingEvent='test';s.austerity.active=true;
 const markup=alertMarkup(s,[problem('abandoned',1),problem('noUtility',2),problem('noUtility',3)],false);
 assert.deepEqual([...markup.matchAll(/data-alert="([^"]+)"/g)].map(m=>m[1]),['austerity','noUtility','abandoned','event']);
 assert.match(markup,/2 处无水电/);assert.match(markup,/1 栋空置/);
 assert.doesNotMatch(alertMarkup(s,[],true),/data-alert="event"/);
 s.free=1;assert.equal(alertMarkup(s,[],true),'');
});

test('tutorial skips completed steps without editing the simulation and respects inactive or finished guides',()=>{
 const c=createEmpty(64),s=newState(1);s.tutorial=0;
 assert.equal(tutorialStep(c,s),0);
 c.place('utility',10,10);assert.equal(tutorialStep(c,s),1);assert.equal(s.tutorial,0);
 s.tutorial=4;s.pop=20;assert.equal(tutorialStep(c,s),5);
 c.place('park',12,12);s.milestone=1;assert.equal(tutorialStep(c,s),TUTORIAL.length);
 s.tutorial=-1;assert.equal(tutorialStep(c,s),-1);
 s.tutorial=TUTORIAL.length;assert.equal(tutorialStep(c,s),TUTORIAL.length);
});

test('compact HUD amounts retain the existing thresholds and precision',()=>{
 assert.deepEqual([0,999,1000,9999,10000,-1000].map(kilo),['0','999','1.0k','10.0k','10k','-1000']);
});
