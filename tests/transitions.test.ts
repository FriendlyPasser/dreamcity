import test from 'node:test';
import assert from 'node:assert/strict';
import { Fades, LayerFade } from '../src/transitions';
import { Graphics } from 'pixi.js';
import { Ambience } from '../src/ambience';

test('fades advance in real seconds and release their old layer exactly once',()=>{
 const f=new Fades<string>();let alpha=0,done=0;
 f.update(1);assert.equal(f.size,0);
 f.start('tree',3000,a=>alpha=a,()=>done++);
 assert.equal(alpha,0);f.update(1.5);assert.equal(alpha,.5);assert.equal(f.size,1);
 f.update(2);assert.equal(alpha,1);assert.equal(done,1);assert.equal(f.size,0);
 f.update(2);assert.equal(done,1);
});

const layers=()=>new LayerFade<string>('none',l=>l==='none'?1:l==='traffic'?.6:.35);

test('capture completes all active fades synchronously, including an empty set',()=>{
 const f=new Fades<number>();const values=[0,0],done:number[]=[];
 f.finishAll();
 for(let i=0;i<2;i++)f.start(i,3000,a=>values[i]=a,()=>done.push(i));
 f.update(.5);f.finishAll();assert.equal(f.size,0);assert.deepEqual(values,[1,1]);assert.deepEqual(done,[0,1]);
 f.finishAll();assert.deepEqual(done,[0,1]);
});

test('layer switches use the last target, never show a skipped intermediate layer, and end at none',()=>{
 const f=layers();f.select('A');f.update(.2);assert.equal(f.alpha,1);
 f.select('B');f.update(.05);assert.equal(f.displayed,'A');
 const alpha=f.alpha;f.select('C');assert.equal(f.alpha,alpha);
 f.update(.1);assert.equal(f.displayed,'C');assert.equal(f.alpha,0);
 f.update(.1);assert.equal(f.displayed,'C');assert.equal(f.alpha,.5);
 f.update(.1);assert.equal(f.alpha,1);
 f.select('none');f.update(.35);assert.equal(f.displayed,'none');assert.equal(f.alpha,0);assert.equal(f.dim,1);
});

test('layer fade-up reverses continuously, returning to the displayed layer reverses down, dimming retargets',()=>{
 const f=layers();f.select('traffic');f.update(.1);
 assert.equal(f.alpha,.5);assert.equal(f.dim,.8);
 f.select('B');f.update(.03);assert.ok(Math.abs(f.alpha-.3)<1e-9);assert.equal(f.displayed,'traffic');
 const dim=f.dim;f.select('traffic');assert.equal(f.dim,dim);f.update(.02);
 assert.ok(Math.abs(f.alpha-.4)<1e-9);assert.equal(f.displayed,'traffic');
 f.select('C');f.update(1);assert.equal(f.displayed,'C');assert.equal(f.alpha,1);assert.equal(f.dim,.35);
 f.scale=0;f.select('none');assert.equal(f.alpha,0);assert.equal(f.dim,1);
 f.update(-1);assert.equal(f.displayed,'none');
});

test('always-day lighting eases while paused and retargets from its current light without changing the clock',()=>{
 const a=new Ambience(new Graphics(),new Graphics());a.clock=0;
 const night=a.light;a.alwaysDay=true;assert.deepEqual(a.light,night);
 a.lightFrame(.5);const mid=a.light;assert.ok(mid.night>0&&mid.night<1);assert.notEqual(mid.tint,night.tint);
 a.alwaysDay=false;assert.deepEqual(a.light,mid);a.lightFrame(1);assert.deepEqual(a.light,night);assert.equal(a.clock,0);
 a.alwaysDay=true;a.lightFrame(1);assert.equal(a.light.night,0);assert.equal(a.light.tint,0xffffff);
 a.lightTransitionMs=0;a.alwaysDay=false;assert.deepEqual(a.light,night);
});

test('retargeting finishes the oldest layer, instant durations and negative dt are safe',()=>{
 const f=new Fades<number>();const done:string[]=[];let alpha=0;
 f.start(1,3000,()=>{},()=>done.push('old'));
 f.update(1);f.start(1,3000,a=>alpha=a,()=>done.push('new'));
 assert.deepEqual(done,['old']);assert.equal(f.size,1);assert.equal(alpha,0);
 f.update(-1);assert.equal(alpha,0);
 f.finish(1);assert.deepEqual(done,['old','new']);assert.equal(alpha,1);
 f.start(2,0,a=>alpha=a,()=>done.push('instant'));
 assert.equal(alpha,1);assert.equal(f.size,0);assert.equal(done.at(-1),'instant');
});
