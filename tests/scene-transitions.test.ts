import test from 'node:test';
import assert from 'node:assert/strict';
import { Container, Graphics, Texture } from 'pixi.js';
import { City } from '../src/core';
import { Scene } from '../src/scene';
import { newState } from '../src/sim';
import type { Season } from '../src/seasons';

test('district ink stays on the ground side of traffic, street labels and building sprites',()=>{
 const world=new Container(),groundLayer=new Container(),cars=new Graphics(),streetLayer=new Container(),shoppingSigns=new Container(),objects=new Container();
 world.addChild(groundLayer,cars,streetLayer,shoppingSigns,objects);
 const view={city:new City(64),sim:newState(),camera:{zoom:.65},underground:{on:false},groundLayer,cars,streetLayer,shoppingSigns,objects} as Parameters<typeof Scene>[0];
 const scene=Scene(view,{facadeOf:()=>false,xray:()=>null,visibleBounds:()=>({x0:0,y0:0,x1:63,y1:63})});
 scene.paintStreetNames();
 const ink=world.children[1];
 assert.notEqual(ink,cars);
 assert.deepEqual(world.children,[groundLayer,ink,cars,streetLayer,shoppingSigns,objects]);
 scene.paintStreetNames();
 assert.deepEqual(world.children,[groundLayer,ink,cars,streetLayer,shoppingSigns,objects]);
});

test('season and building look changes swap instantly without baking mismatched old window textures',()=>{
 const city=new City(64),b=city.place('university',10,10)!;
 let season:Season='autumn',litCalls=0;
 const view={city,get season(){return season;},night:0,tint:0xffffff,glow:0,camera:{zoom:1},ordered:[],sprites:new Map(),born:new Map(),
  underground:{on:false},reducedMotion:{matches:false},growth:{swayCount:0},groundLayer:new Container(),cars:new Container(),trainLayer:new Container(),fx:new Container(),lampLayer:new Container(),shadowLayer:new Graphics(),time:.5,cloud:0,rain:0,objects:new Container(),
  festive:{ground:new Container(),air:new Container(),glow:new Container()},
  vehicles:{walkers:[],surfaceTransit:[]},pedestrians:{walkers:[]},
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

test('changing visible bounds keeps the current transit frame attached for a synchronous capture',()=>{
 const city=new City(64);city.place('university',40,10);
 let x1=63;
 const view={city,season:'spring',night:0,tint:0xffffff,glow:0,camera:{zoom:1},ordered:[],sprites:new Map(),born:new Map(),
  underground:{on:false},reducedMotion:{matches:false},growth:{swayCount:0},groundLayer:new Container(),cars:new Container(),trainLayer:new Container(),fx:new Container(),lampLayer:new Container(),shadowLayer:new Graphics(),time:.5,cloud:0,rain:0,objects:new Container(),
  festive:{ground:new Container(),air:new Container(),glow:new Container()},cache:{get:()=>({texture:Texture.EMPTY,x:0,y:0}),retain:()=>{}},
  vehicles:{walkers:[],surfaceTransit:[{x:10.5,y:11.5,alongX:true,forward:true,color:0xf04030,tram:false},{x:12.5,y:11.5,alongX:true,forward:true,color:0x3040f0,tram:true}]},pedestrians:{walkers:[]},
 } as unknown as Parameters<typeof Scene>[0];
 const scene=Scene(view,{facadeOf:()=>false,xray:()=>null,visibleBounds:()=>({x0:0,y0:0,x1,y1:63})});
 scene.updateObjects();scene.placeWalkers();
 const frame=view.objects.children[0];
 assert.equal(view.objects.children.length,2);
 x1=31;scene.updateObjects();
 assert.equal(view.objects.children.length,1);
 assert.ok(view.objects.children[0]===frame);
});

test('buses on opposite sides of a 2×1 shop follow the wall order even when their centres cross its sort key',()=>{
 const city=new City(64),shop=city.place('shop',10,10,0,0,{w:2,d:1,floors:2})!;
 const subject={id:{},kind:'bus' as const,line:'',x:11.9,y:9.7,alongX:true};
 const bus={x:11.9,y:9.7,alongX:true,forward:true,color:0xf04030,tram:false,subject};
 const view={city,season:'spring',night:0,tint:0xffffff,glow:0,camera:{zoom:1},ordered:[],sprites:new Map(),born:new Map(),
  underground:{on:false},reducedMotion:{matches:false},growth:{swayCount:0},groundLayer:new Container(),cars:new Container(),trainLayer:new Container(),fx:new Container(),lampLayer:new Container(),shadowLayer:new Graphics(),time:.5,cloud:0,rain:0,objects:new Container(),
  festive:{ground:new Container(),air:new Container(),glow:new Container()},cache:{get:()=>({texture:Texture.WHITE,x:0,y:0}),retain:()=>{}},
  vehicles:{walkers:[],surfaceTransit:[bus]},pedestrians:{walkers:[]},
 } as unknown as Parameters<typeof Scene>[0];
 const scene=Scene(view,{facadeOf:()=>false,xray:()=>null,visibleBounds:()=>({x0:0,y0:0,x1:63,y1:63})});
 scene.updateObjects();
 const wall=view.sprites.get(shop.id)!.sprite;
 const pixel=wall.toGlobal({x:.5,y:.5}),opaque=()=>({width:1,height:1,pixels:new Uint8Array([0,0,0,255])});
 assert.equal(view.objects.getChildIndex(wall),1,'rear road: the bus tail still overlaps the wall');
 assert.equal(scene.followOccluded(pixel,opaque,subject),true);
 bus.x=10.1;bus.y=11.3;bus.forward=false;scene.placeWalkers();
 assert.equal(view.objects.getChildIndex(wall),0,'front road: the bus body overlaps the wall');
 assert.equal(scene.followOccluded(pixel,opaque,subject),false);
 const near={...bus,x:9.75,y:11.7,forward:true,color:0x3040f0,subject:{...subject,id:{},x:9.75,y:11.7}};
 view.vehicles.surfaceTransit.push(near);scene.placeWalkers();
 const paintOrder=view.objects.children.flatMap(child=>child instanceof Graphics
  ?child.context.instructions.flatMap(instruction=>instruction.action==='fill'&&[bus.color,near.color].includes(instruction.data.style.color)?[instruction.data.style.color]:[]):[]);
 assert.deepEqual([...new Set(paintOrder)],[bus.color,near.color],'near-lane bus draws last at the shop corner');
 assert.equal(view.objects.getChildIndex(wall),0,'farther bus is still in front of the wall');
});
