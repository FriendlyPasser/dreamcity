import test from 'node:test';
import assert from 'node:assert/strict';
import { Container, Texture } from 'pixi.js';
import { City } from '../src/core';
import { Scene } from '../src/scene';
import type { Season } from '../src/seasons';

test('season and building look changes swap instantly without baking mismatched old window textures',()=>{
 const city=new City(64),b=city.place('university',10,10)!;
 let season:Season='autumn',litCalls=0;
 const view={city,get season(){return season;},night:0,tint:0xffffff,glow:0,camera:{zoom:1},ordered:[],sprites:new Map(),born:new Map(),
  underground:{on:false},reducedMotion:{matches:false},growth:{swayCount:0},groundLayer:new Container(),cars:new Container(),trainLayer:new Container(),fx:new Container(),lampLayer:new Container(),objects:new Container(),
  festive:{ground:new Container(),air:new Container(),glow:new Container()},
  cache:{get:()=>({texture:Texture.EMPTY,x:0,y:0,flags:null}),retain:()=>{},lit:()=>{litCalls++;return null;}},
 } as unknown as Parameters<typeof Scene>[0];
 const scene=Scene(view,{facadeOf:()=>false,xray:()=>null,visibleBounds:()=>({x0:0,y0:0,x1:63,y1:63})});scene.transitionMs=3000;
 scene.updateObjects();const old=view.sprites.get(b.id)!.sprite;
 b.floors++;season='winter';scene.cityVersion++;scene.updateObjects();
 assert.equal(old.destroyed,true);assert.equal(scene.activeFades,0);assert.equal(litCalls,0);
 season='spring';scene.cityVersion++;scene.updateObjects();
 assert.equal(scene.activeFades,1);assert.equal(litCalls,1);
 scene.finishTransitions();assert.equal(scene.activeFades,0);assert.equal(view.objects.children.length,1);
 assert.equal(view.sprites.get(b.id)!.sprite.alpha,1);
});
