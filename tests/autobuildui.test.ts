import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoBuildUI } from '../src/autobuildui';
import { City } from '../src/core';
import { newState, newBudgets } from '../src/sim';

function pauseNote(){
 const attrs=new Map<string,string>();
 return {textContent:'',title:'',hidden:true,onclick:()=>{},onkeydown:(_e:KeyboardEvent)=>{},onkeyup:(_e:KeyboardEvent)=>{},
  setAttribute(key:string,value:string){attrs.set(key,value);},getAttribute(key:string){return attrs.get(key);}};
}

function mockControls(button:unknown,note:unknown){
 const old=Object.getOwnPropertyDescriptor(globalThis,'document'),oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const picker={value:'',onchange:()=>{}},values=new Map<string,string>();
 Object.defineProperty(globalThis,'document',{configurable:true,value:{querySelector:(s:string)=>s==='#auto-build'?button:s==='#auto-build-strategy'?picker:note}});
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)}});
 return ()=>{
  if(old)Object.defineProperty(globalThis,'document',old);else Reflect.deleteProperty(globalThis,'document');
  if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else Reflect.deleteProperty(globalThis,'localStorage');
 };
}

test('daily mode retries pauses, skips paused days, suppresses automatic undo and stops on load',()=>{
 const button={textContent:'',onclick:()=>{},setAttribute(_key:string,value:string){pressed=value;}},note=pauseNote();let pressed='false';
 const restore=mockControls(button,note);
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
 }finally{restore();}
});

test('pause detail toggles on activation, survives daily retries and exposes the full accessible label',()=>{
 const button={textContent:'',onclick:()=>{},setAttribute(){}},note=pauseNote();
 const restore=mockControls(button,note);
 try{
  const city=new City(16),sim=newState(1);sim.money=0;sim.demand={r:1,c:0,i:0};
  const view={city,sim,speed:1,seq:0};
  const ui=AutoBuildUI(()=>view,()=>{view.seq++;return {ok:true};});
  button.onclick();sim.day++;ui.tick();
  const detail=note.title;assert.match(detail,/需 ¥3,200/);assert.equal(note.hidden,false);
  assert.equal(note.textContent,'资金不足');assert.equal(note.getAttribute('aria-label'),`资金不足：${detail}`);assert.equal(note.getAttribute('aria-expanded'),'false');
  note.onclick();assert.equal(note.textContent,detail);assert.equal(note.title,detail);assert.equal(note.getAttribute('aria-label'),detail);assert.equal(note.getAttribute('aria-expanded'),'true');
  sim.day++;ui.tick();assert.equal(note.textContent,detail);assert.equal(note.getAttribute('aria-expanded'),'true');
  note.onclick();assert.equal(note.textContent,'资金不足');assert.equal(note.getAttribute('aria-expanded'),'false');
  let stopped=0;const space={code:'Space',stopPropagation(){stopped++;}} as KeyboardEvent;
  note.onkeydown(space);note.onkeyup(space);assert.equal(stopped,2);
  note.onclick();sim.austerity.active=true;sim.budgets=newBudgets(.8);sim.day++;ui.tick();
  assert.equal(note.textContent,'紧缩暂停建设');assert.equal(note.getAttribute('aria-expanded'),'false');assert.match(note.getAttribute('aria-label')!,/紧缩状态/);
  note.onclick();ui.stop();assert.equal(note.hidden,true);assert.equal(note.textContent,'');assert.equal(note.title,'');assert.equal(note.getAttribute('aria-label'),'');assert.equal(note.getAttribute('aria-expanded'),'false');
  button.onclick();sim.austerity.active=false;sim.money=10000;sim.demand={r:0,c:0,i:0};sim.day++;ui.tick();
  assert.equal(note.textContent,'暂时没有建设需求');assert.equal(note.getAttribute('aria-label'),`暂时没有建设需求：${note.title}`);assert.ok(!note.title.includes('暂时没有建设需求'));
  note.onclick();assert.equal(note.textContent,note.title);assert.equal(note.getAttribute('aria-label'),note.textContent);
  note.onclick();assert.ok(note.getAttribute('aria-label')!.startsWith(note.textContent));
  sim.demand={r:1,c:0,i:0};sim.day++;ui.tick();assert.equal(note.hidden,true);assert.equal(note.title,'');assert.equal(note.getAttribute('aria-label'),'');
 }finally{restore();}
});
