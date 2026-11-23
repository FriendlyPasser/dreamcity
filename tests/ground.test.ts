import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Container, Graphics } from 'pixi.js';
import { City } from '../src/core';
import { newState } from '../src/sim';
import { GroundChunks } from '../src/ground';
import type { Season } from '../src/seasons';

function setup(size=64){
 const state={city:new City(size),sim:newState(1),analysis:null,season:'spring' as Season,grid:false,layer:'none' as const,coveragePreview:null,camera:{zoom:1}};
 const layers=[new Container(),new Container(),new Container()] as const;
 const ground=GroundChunks(...layers,()=>state,()=>({x0:0,y0:0,x1:state.city.size-1,y1:state.city.size-1}));
 const paint=()=>{do{ground.paintGround();}while(ground.pending);};
 ground.resetChunks();return {state,layers,ground,paint};
}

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
 const cached=layers[0].children.filter(g=>g.isCachedAsTexture);
 assert.ok(cached.length>0);
 for(const g of cached)g.renderGroup!.textureNeedsUpdate=false;
 state.city.roads[31*state.city.size+31]=0;
 ground.markChanges();paint();
 assert.ok(cached.some(g=>g.renderGroup?.textureNeedsUpdate));
 state.camera.zoom=1.25;paint();
 assert.ok(layers[0].children.every(g=>!g.isCachedAsTexture));
 state.camera.zoom=.82;paint();
 assert.ok(layers[0].children.some(g=>g.isCachedAsTexture));
 ground.resetChunks();
 assert.ok(cached.every(g=>g.destroyed));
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
