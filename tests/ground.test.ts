import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Container, Graphics, Sprite } from 'pixi.js';
import { City, WATER } from '../src/core';
import { newState } from '../src/sim';
import { GroundChunks, groundTileCode } from '../src/ground';
import type { Season } from '../src/seasons';

function setup(size=64){
 const state={city:new City(size),sim:newState(1),analysis:null,season:'spring' as Season,grid:false,zoning:false,layer:'none' as const,coveragePreview:null,camera:{zoom:1}};
 const layers=[new Container(),new Container(),new Container()] as const;
 const ground=GroundChunks(...layers,()=>state,()=>({x0:0,y0:0,x1:state.city.size-1,y1:state.city.size-1}),{render(){}});
 const paint=()=>{do{ground.paintGround();}while(ground.pending);};
 ground.resetChunks();return {state,layers,ground,paint};
}

test('ground tile code has no collisions across road, zone and flag bits',()=>{
 const codes=new Set<number>();
 for(let road=0;road<8;road++)for(let zone=0;zone<16;zone++)
  for(const occupied of [false,true])for(const open of [false,true])for(const airport of [false,true])
   codes.add(groundTileCode(road,zone,occupied,open,airport));
 assert.equal(codes.size,1024);
 assert.equal(groundTileCode(4,0,false,true,false),4);
 assert.equal(groundTileCode(0,1,false,true,false),8);
});

test('chunk keys use row-major order, including partial edge chunks',()=>{
 const {ground}=setup(65);
 assert.equal(ground.stats.total,9);
 assert.equal(ground.chunkKey(0),0);
 assert.equal(ground.chunkKey(32),1);
 assert.equal(ground.chunkKey(32*65),3);
 assert.equal(ground.chunkKey(64*65+64),8);
 assert.doesNotThrow(()=>ground.repaintInfoChunks(new Set([-1,9])));
});

test('season geometry fades over opaque old chunks, retargets and frees old layers',()=>{
 const {ground,state,layers,paint}=setup();paint();ground.transitionMs=3000;
 const baseline=layers.map(l=>l.children.length);
 state.season='autumn';paint();assert.ok(ground.activeFades>0);
 const current=layers[0].children.filter(g=>g.alpha===0);assert.ok(current.length>0);
 ground.transitionFrame(1.5);assert.ok(current.every(g=>g.alpha===.5));
 state.season='winter';paint();assert.ok(layers[0].children.length<=baseline[0]*2);
 ground.transitionFrame(3);assert.equal(ground.activeFades,0);
 assert.deepEqual(layers.map(l=>l.children.length),baseline);
 state.season='spring';paint();state.camera.zoom=.4;paint();assert.equal(ground.activeFades,0);
 state.season='summer';paint();ground.resetChunks();assert.equal(ground.activeFades,0);
 paint();state.camera.zoom=1;paint();state.season='winter';paint();ground.transitionFrame(3);
 state.camera.zoom=.4;paint();assert.equal(ground.activeFades,0);
});

test('empty ground retains both LODs and keys season and grid separately',()=>{
 const {ground,state,paint}=setup();paint();
 assert.equal(ground.stats.builds,4);assert.equal(ground.stats.visible,4);
 paint();assert.equal(ground.stats.builds,4);
 state.camera.zoom=.49;paint();assert.equal(ground.stats.builds,8);
 state.camera.zoom=.5;paint();assert.equal(ground.stats.builds,8);
 state.grid=true;paint();assert.equal(ground.stats.builds,12);
 state.grid=false;paint();assert.equal(ground.stats.builds,16);
 state.season='winter';paint();assert.equal(ground.stats.builds,20);
 ground.invalidateInfo();ground.repaintInfoChunks(new Set());
 assert.equal(ground.pending,false);
});

test('wild trees do not extend the developed ground around them',()=>{
 const {ground,state,layers,paint}=setup();
 state.city.land={preset:'plain',seed:1,nature:1};ground.resetChunks();paint();
 const instructions=()=>layers[0].children.reduce((sum,g)=>sum+(g instanceof Graphics?g.context.instructions.length:0),0);
 const baseline=instructions();
 const tree=state.city.place('tree',32,32)!;tree.wild=true;
 ground.markChanges();paint();
 assert.equal(instructions(),baseline);
 delete tree.wild;ground.resetChunks();paint();
 assert.ok(instructions()>baseline);
});

test('new-city ground caches dense chunks at city scale and refreshes after edits',()=>{
 const {ground,state,layers,paint}=setup();
 state.city.land={preset:'plain',seed:1,nature:1};
 for(let x=0;x<state.city.size;x++)state.city.roads[31*state.city.size+x]=1;
 ground.resetChunks();paint();
 const bake=()=>{
  ground.rasterFrame(Infinity);
  const sprite=layers[0].children.find(g=>g instanceof Sprite);
  assert.ok(sprite instanceof Sprite);
  assert.equal(ground.stats.rasterCount,1);
  assert.equal(sprite.texture.source.resolution,1);
  const texture=sprite.texture,source=texture.source;
  return ()=>{assert.ok(sprite.destroyed);assert.ok(texture.destroyed);assert.ok(source.destroyed);assert.equal(ground.stats.rasterCount,0);};
 };
 const onEdit=bake();
 state.city.roads[31*state.city.size+31]=0;
 ground.markChanges();onEdit();paint();
 ground.rasterFrame(0);assert.equal(ground.stats.rasterCount,0);
 const onZoom=bake();state.camera.zoom=1.25;paint();onZoom();
 ground.rasterFrame(Infinity);assert.equal(ground.stats.rasterCount,0);
 state.camera.zoom=.82;paint();
 const onGrid=bake();state.grid=true;paint();onGrid();
 const onSeason=bake();ground.transitionMs=3000;state.season='winter';paint();onSeason();
 ground.rasterFrame(Infinity);assert.equal(ground.stats.rasterCount,0);
 ground.transitionFrame(3);
 const onReset=bake();ground.resetChunks();onReset();
});

test('raster work is one chunk per frame, bounded by chunk count and source pixels',()=>{
 const {ground,state,paint}=setup(160);
 state.city.land={preset:'plain',seed:1,nature:1};state.grid=true;ground.resetChunks();paint();
 ground.rasterFrame(Infinity);assert.equal(ground.stats.rasterBuilds,1);
 for(let i=0;i<25;i++)ground.rasterFrame(Infinity);
 const {rasterCount,rasterPixels,rasterBuilds}=ground.stats;
 assert.ok(rasterCount>1&&rasterCount<=12);
 assert.ok(rasterPixels>0&&rasterPixels<=12_000_000);
 assert.equal(rasterBuilds,rasterCount);
 ground.markChanges();paint();ground.rasterFrame(Infinity);
 assert.equal(ground.stats.rasterBuilds,rasterBuilds);
});

test('capture finishes visible seasonal rebuilds and releases old ground synchronously',()=>{
 const {ground,state,layers,paint}=setup();paint();ground.transitionMs=3000;
 const baseline=layers.map(l=>l.children.length),builds=ground.stats.builds;
 state.season='winter';ground.finishTransitions();
 assert.equal(ground.stats.builds,builds+4);assert.equal(ground.pending,false);assert.equal(ground.activeFades,0);
 assert.deepEqual(layers.map(l=>l.children.length),baseline);
 assert.ok(layers[0].children.every(g=>g.alpha===1));
 ground.finishTransitions();assert.equal(ground.stats.builds,builds+4);
});

test('changes dirty nearby chunks in both LODs, unchanged maps do not rebuild',()=>{
 const {ground,state,paint}=setup();paint();
 state.camera.zoom=.4;paint();
 ground.markChanges();paint();assert.equal(ground.stats.builds,8);
 state.city.roads[0]=1;ground.markChanges();paint();assert.equal(ground.stats.builds,9);
 state.camera.zoom=1;paint();assert.equal(ground.stats.builds,10);
 state.city.zones[31*64+31]=1;ground.markChanges();paint();assert.equal(ground.stats.builds,14);
 state.sim.lanes=[0];ground.markChanges();paint();assert.equal(ground.stats.builds,15);
 state.sim.tracks=[0];ground.markChanges();paint();assert.equal(ground.stats.builds,16);
 state.city.cells[0]=1;ground.markChanges();paint();assert.equal(ground.stats.builds,17);
 state.city.open[0]=0;ground.markChanges();paint();assert.equal(ground.stats.builds,21);
 ground.markChanges();paint();assert.equal(ground.stats.builds,21);
});

test('reset destroys old chunk geometry and reads the replacement city',()=>{
 const {ground,state,layers,paint}=setup();paint();
 const old=layers.flatMap(l=>[...l.children]);
 state.city=new City(32);ground.resetChunks();paint();
 assert.ok(old.every(c=>c.destroyed));
 assert.equal(ground.stats.total,1);assert.equal(ground.stats.visible,1);
 assert.deepEqual(layers.map(l=>l.children.length),[2,2,1]);
});

test('far avenues stay dark through junctions and onto bridges, and developed banks get quays',()=>{
 const {ground,state,layers,paint}=setup(32),n=state.city.size;
 for(let y=3;y<13;y++)for(let x=0;x<n;x++)state.city.terrain[y*n+x]=WATER;
 for(let y=1;y<20;y++)state.city.roads[y*n+10]=3;
 for(let x=7;x<=13;x++)if(x!==10)state.city.roads[14*n+x]=1;
 state.camera.zoom=.3;ground.markChanges();paint();
 const visible=layers[0].children.find(g=>g.visible) as Graphics;
 const instructions=visible.context.instructions;
 const fills=(color:number)=>instructions.filter(i=>i.action==='fill'&&i.data.style.color===color).length;
 assert.equal(fills(0x8d8178),19,'all avenue tiles including the junction and bridge');
 assert.equal(fills(0xe0d8cb),6,'ordinary streets retain their colour');
 assert.ok(fills(0xc18d56)>0,'a quay where the bridge connects to the developed bank');
 assert.ok(fills(0xc18d56)<2*n,'an undeveloped shoreline is not paved');
 assert.ok(fills(0x568050)>0,'willow silhouettes are drawn at the minimum zoom');
 assert.ok(instructions.some(i=>i.action==='stroke'&&i.data.style.color===0xfcdfac&&i.data.style.width===6),'the far bank has a continuous high-contrast edge');
});
