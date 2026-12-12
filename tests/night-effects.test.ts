import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Container, Graphics } from 'pixi.js';
import { shopLights, streetLamp } from '../src/night';
import { Ambience, chimneyActive, MAX_SMOKE } from '../src/ambience';
import { drawBuilding, LIGHTHOUSE_BEAM_COLOR, type Look } from '../src/art';
import { project } from '../src/camera';
import { City, WATER } from '../src/core';
import { vehicleLights } from '../src/vehicles';
import { reflectedLight, shoreTiles } from '../src/waterfx';

const fills = (g: Graphics) => g.context.instructions.flatMap(i => i.action==='fill'&&'path' in i.data?[i.data]:[]);

test('shoreline reflections use only open water within three tiles of the whole footprint', () => {
 const city = new City(16);
 for (const [x,y] of [[7,4],[8,4],[7,5],[4,7]]) city.terrain[y*city.size+x] = WATER;
 city.roads[5*city.size+7] = 1;
 for (const facing of [0,1,2,3] as const) {
  const iso = project(facing);
  assert.deepEqual(shoreTiles(city,{x:3,y:3,w:2,d:2},facing), [
   {...iso(7.5,4.5),distance:3}, {...iso(4.5,7.5),distance:3}
  ]);
 }
});

test('water ripples stay inside the tile diamond and shift horizontally over time', () => {
 const g = new Graphics(), tile = {x:0,y:30,distance:1};
 const light = {base:{x:0,y:10},light:{x:0,y:-10},width:30,color:0xffd391};
 const paths = () => fills(g).flatMap(i => i.path.instructions.filter(p=>p.action==='rect')).map(i => i.data);
 reflectedLight(g,light,[tile],0,1);
 const before = paths();
 assert.ok(before.length>0);
 for (const [x,y,w,h] of before) for (const dx of [0,w]) for (const dy of [0,h]) {
  assert.ok(Math.abs(x+dx)+2*Math.abs(y+dy-tile.y)<=32);
 }
 g.clear();
 reflectedLight(g,light,[tile],.75,1);
 assert.notDeepEqual(paths(),before);
 g.destroy();
});

test('lighthouse streaks stay in the two mirrored static fans', () => {
 const g = new Graphics();
 const light = {base:{x:0,y:0},light:{x:0,y:-107},width:24,color:0xffd391,beam:true};
 const streaks = (x:number,y:number,time:number) => {
  g.clear();
  reflectedLight(g,light,[{x,y,distance:2}],time,1);
  return fills(g).flatMap(i => typeof i.style==='object'&&i.style.color===LIGHTHOUSE_BEAM_COLOR
   ? i.path.instructions.filter(p=>p.action==='rect').map(p=>p.data) : []);
 };
 for (const [x,y] of [[-96,15],[83,-12]]) {
  const before=streaks(x,y,0);
  assert.ok(before.length>0);
  assert.deepEqual(streaks(x,y,2),before);
 }
 assert.deepEqual(streaks(-96,-25,0),[]);
 assert.deepEqual(streaks(83,28,0),[]);
 g.destroy();
});

test('chimneys follow the art variants and emit only in their time and season windows', () => {
 const look: Look = {kind:'factory',w:2,d:2,floors:1,color:2,variant:0};
 for (const [kind,variant,count] of [
  ['factory',0,1],['factory',1,0],['factory',2,1],['factory',3,0],
  ['bathhouse',0,1],['home',0,0],['home',2,1],['cottage',0,1]
 ] as const) {
  const art = drawBuilding({...look,kind,variant},'winter',false,1);
  assert.equal(art.chimneys.length,count);
  for (const g of [art.g,art.glow,...art.flags]) g.destroy();
 }
 assert.equal(chimneyActive('factory',.5,'summer'),true);
 assert.equal(chimneyActive('factory',.9,'summer'),false);
 assert.equal(chimneyActive('bathhouse',.85,'autumn'),true);
 assert.equal(chimneyActive('bathhouse',.5,'autumn'),false);
 assert.equal(chimneyActive('cottage',.25,'winter'),true);
 assert.equal(chimneyActive('home',.25,'summer'),false);
 assert.equal(chimneyActive('home',.85,'winter'),false);
});

test('smoke stays within its particle budget, freezes when paused and clears on reset', () => {
 const g = new Graphics(), sky = new Graphics(), ambience = new Ambience(g,sky);
 ambience.hold(.5,'clear');
 const v = {world:{x0:0,y0:0,x1:400,y1:400},screen:{w:400,h:400},zoom:1,season:'summer' as const,
  trees:[],smokeSources:()=>Array.from({length:80},(_,x)=>({x,y:200}))};
 let peak=0;
 const smoke = () => fills(g).filter(i=>i.style.color===0xfff7e6);
 for(let i=0;i<80;i++){ambience.update(.1,false,v);peak=Math.max(peak,smoke().length);}
 assert.equal(peak,MAX_SMOKE);
 ambience.release();
 const before = smoke().map(i=>i.path.instructions);
 ambience.update(.09,false,v);
 assert.deepEqual(smoke().map(i=>i.path.instructions),before);
 ambience.reset();
 ambience.update(.09,false,v);
 assert.equal(smoke().length,0);
 g.destroy();sky.destroy();
});

test('vehicle headlights point forward and rear lights swap sides on reversing', () => {
 const g = new Graphics();
 vehicleLights(g,0,0,true,true,.22,.25);
 assert.equal(g.context.instructions.length,0);
 for (const alongX of [true,false]) for (const forward of [true,false]) {
  g.clear();
  vehicleLights(g,0,0,alongX,forward,.22,1);
  const [cone] = fills(g);
  const points = cone.path.instructions[0].data[0];
  assert.equal(Math.sign(points[4]),alongX===forward?1:-1);
  const tail = fills(g).find(i=>i.style.color===0xff756a)!;
  const [x] = tail.path.instructions.find(i=>i.action==='circle')!.data;
  assert.equal(Math.sign(x),alongX===forward?-1:1);
 }
 g.destroy();
});

test('shop pools stay outside the two frontages through rotation, respect elevation and recycle on exit', () => {
 const layer=new Container(), spill=shopLights(layer);
 const b=new City(16).place('shop',3,4,1,2,{w:2,d:1,floors:1})!;
 for(const facing of [0,1,2,3] as const){
  spill.begin();spill.add(b,facing,12,1);spill.end();
  const iso=project(facing),expected=[iso(4,5.22,12),iso(5.22,4.5,12)];
  assert.equal(layer.children.length,2);
  for(const [i,s] of layer.children.entries()){
   assert.equal(s.visible,true);
   assert.deepEqual({x:s.x,y:s.y},expected[i]);
  }
 }
 const [front,side]=layer.children;
 spill.begin();spill.add({...b,variant:0},0,0,.5);spill.end();
 assert.ok(front.visible&&!side.visible);
 assert.ok(front.alpha>0&&front.alpha<=.5);
 spill.begin();spill.end();
 assert.ok(!front.visible&&!side.visible);
 spill.begin();spill.add(b,0,0,1);spill.end();
 assert.equal(layer.children[0],front);
 assert.equal(layer.children[1],side);
 assert.ok(front.visible&&side.visible);
 layer.destroy({children:true});
});

test('lamps share a smooth premultiplied stamp and drop the post at distant zoom', () => {
 const g=new Graphics();
 streetLamp(g,{x:12,y:16},false);
 const pool=g.context.instructions[0];
 assert.ok(pool.action==='texture');
 assert.equal(g.context.instructions.length,1);
 const {resource,width}=pool.data.image.source;
 const px=resource as Uint8Array;
 const row=Math.floor(width/2)*width;
 let last=0;
 for(let x=0;x<width/2;x++){
  const i=(row+x)*4,a=px[i+3];
  assert.ok(a>=last&&a-last<16);
  assert.ok(px[i]<=a&&px[i+1]<=a&&px[i+2]<=a);
  last=a;
 }
 assert.ok(last>250&&px[row*4+3]===0);
 g.clear();
 streetLamp(g,{x:12,y:16},true);
 const stamps=g.context.instructions.flatMap(i=>i.action==='texture'?[i.data.image]:[]);
 assert.equal(stamps.length,2);
 assert.ok(stamps.every(t=>t===pool.data.image));
 g.destroy();
});

test('occupied shop glow keeps the sign lit and a vacant shop leaves no night art', () => {
 const b:Look={kind:'shop',id:5,w:2,d:2,floors:2,color:1,variant:2};
 for(const vacant of [false,true]){
  const art=drawBuilding({...b,vacant});
  assert.equal(art.glow.context.instructions.some(i=>i.action==='texture'),!vacant);
  assert.equal(art.glow.getLocalBounds().width===0,vacant);
  for(const g of [art.g,art.glow,...art.flags])g.destroy();
 }
});
