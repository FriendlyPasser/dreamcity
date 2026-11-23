import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoBuildUI } from '../src/autobuildui';
import { City } from '../src/core';
import { newState } from '../src/sim';

test('daily mode retries pauses, skips paused days, suppresses automatic undo and stops on load',()=>{
 const button={textContent:'',onclick:()=>{},setAttribute(_key:string,value:string){pressed=value;}},note={textContent:'',title:''};let pressed='false';
 const old=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{configurable:true,value:{querySelector:(s:string)=>s==='#auto-build'?button:note}});
 try{
  const city=new City(16),sim=newState(1);city.roads[8*16]=1;sim.demand={r:1,c:0,i:0};sim.money=0;
  const view={city,sim,speed:1,seq:0};let edits=0;
  const ui=AutoBuildUI(()=>view,()=>{edits++;view.seq++;return {ok:true};});
  button.onclick();assert.equal(pressed,'true');ui.tick();assert.equal(edits,0);
  sim.day++;ui.tick();assert.equal(note.textContent,'资金不足');assert.match(note.title,/3,200.*水电站/);
  sim.money=10000;sim.day++;view.speed=0;ui.tick();assert.equal(edits,0);
  view.speed=1;ui.tick();assert.equal(edits,1);assert.equal(note.textContent,'');assert.equal(note.title,'');ui.tick();assert.equal(edits,1);
  assert.equal(ui.ack({type:'ack',seq:1,t:'service',result:{ok:false,msg:'这块地还没开放。'}}).undo,undefined);
  assert.equal(note.textContent,'建设受阻');assert.equal(note.title,'这块地还没开放。');
  sim.day++;ui.tick();assert.equal(edits,2);assert.equal(note.title,'');
  assert.equal(ui.ack({type:'ack',seq:2,t:'zone',result:{ok:true}}).undo,undefined);assert.equal(note.textContent,'');assert.equal(note.title,'');
  button.onclick();sim.day++;ui.tick();assert.equal(edits,2);assert.equal(pressed,'false');assert.equal(note.title,'');
  button.onclick();ui.stop();sim.day++;ui.tick();assert.equal(edits,2);assert.equal(pressed,'false');assert.equal(note.title,'');
 }finally{if(old)Object.defineProperty(globalThis,'document',old);else Reflect.deleteProperty(globalThis,'document');}
});
