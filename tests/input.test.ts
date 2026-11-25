import test from 'node:test';
import assert from 'node:assert/strict';
import { iso, type Building } from '../src/core';
import { cell, screenWorld, hitBuilding, PointerGesture } from '../src/input';

const camera={x:120,y:-40,zoom:.7};
test('screen picking reverses camera translation and zoom, floors negative cells',()=>{
 assert.deepEqual(screenWorld(camera,190,30),{x:100,y:100});
 for(const [x,y] of [[3.4,8.7],[-.2,2.1],[0,0]]){const p=iso(x,y);assert.deepEqual(cell(camera,p.x*camera.zoom+camera.x,p.y*camera.zoom+camera.y),{x:Math.floor(x),y:Math.floor(y)});}
});
const building=(kind:Building['kind'],id=1):Building=>({id,kind,x:0,y:0,w:1,d:1,floors:1,color:0,variant:0});
const origin={x:0,y:0,zoom:1};
test('building picking uses reverse draw order, camera transform and empty misses',()=>{
 const a=building('tree'),b=building('tree',2);
 assert.equal(hitBuilding(origin,[],0,0),undefined);
 assert.equal(hitBuilding(origin,[a,b],0,-20),b);
 assert.equal(hitBuilding(camera,[a],camera.x,camera.y-20*camera.zoom),a);
 assert.equal(hitBuilding(origin,[a],24,-20),undefined);
 assert.equal(hitBuilding(origin,[a],0,-55),undefined);
 const decor=building('decor');
 assert.equal(hitBuilding(origin,[decor],29,31),decor);
 assert.equal(hitBuilding(origin,[decor],30,0),undefined);
 const house=building('home');
 assert.equal(hitBuilding(origin,[house],0,8),house);
 assert.equal(hitBuilding(origin,[house],1000,1000),undefined);
});
test('gesture keeps the strict five pixel threshold and remembers movement after returning',()=>{
 const g=new PointerGesture();
 assert.equal(g.release(false),undefined);
 assert.equal(g.move({clientX:0,clientY:0}),undefined);
 assert.equal(g.start({clientX:10,clientY:20,button:0},camera,false),true);
 assert.equal(g.move({clientX:13,clientY:24}),undefined);
 assert.equal(g.moved,false);
 assert.deepEqual(g.release(false),{pan:false,button:0,moved:false,space:false});
 g.start({clientX:10,clientY:20,button:0},camera,false);
 g.move({clientX:16,clientY:20});g.move({clientX:10,clientY:20});
 assert.equal(g.release(false)?.moved,true);
});
test('pan gesture uses press camera, release modifiers and original button; rejects extra buttons',()=>{
 const g=new PointerGesture();
 assert.equal(g.start({clientX:10,clientY:20,button:3},camera,true),false);
 assert.equal(g.down,null);
 for(const button of [0,1,2]){
  g.start({clientX:10,clientY:20,button},camera,true);
  assert.deepEqual(g.move({clientX:20,clientY:40}),{x:130,y:-20});
  assert.deepEqual(g.release(true),{pan:true,button,moved:true,space:true});
  assert.equal(g.down,null);
 }
 g.start({clientX:0,clientY:0,button:0},camera,false);
 assert.equal(g.moved,false);
 g.down=null;
 assert.equal(g.release(false),undefined);
});
test('a pinch cancels the one-finger release and tracks distance and midpoint until all fingers lift',()=>{
 const g=new PointerGesture();
 assert.equal(g.touchStart(7,{x:30,y:40},1),false);
 g.start({clientX:30,clientY:40,button:0},camera,false);
 assert.equal(g.touchStart(12,{x:50,y:40},1),true);
 assert.equal(g.release(false),undefined);
 assert.deepEqual(g.touchMove(12,{x:70,y:40}),{mid:{x:50,y:40},dx:10,dy:0,zoom:2});
 g.touchEnd(12,2);
 assert.equal(g.pinching,true);
 assert.equal(g.touchMove(7,{x:80,y:90}),undefined);
 assert.equal(g.release(false),undefined);
 assert.equal(g.touchStart(25,{x:130,y:90},2),false);
 assert.deepEqual(g.touchMove(25,{x:105,y:90}),{mid:{x:92.5,y:90},dx:-12.5,dy:0,zoom:1});
 g.touchEnd(7,1);g.touchEnd(25,1);
 assert.equal(g.active,false);
});
