import test from 'node:test';
import assert from 'node:assert/strict';
import { cell, hitBuilding } from '../src/input';
import { project, rotateCamera, screenL, unproject, viewFootprint, type Camera, type Facing } from '../src/camera';
import { lPath, type Building } from '../src/core';

const facings: Facing[]=[0,1,2,3];
const camera: Camera={x:422,y:-520,zoom:.75,facing:0};

test('four quarter turns preserve the world point under the screen center',()=>{
 const pivot={x:612,y:265},p=unproject((pivot.x-camera.x)/camera.zoom,(pivot.y-camera.y)/camera.zoom);
 let view=camera;
 for(const f of [1,2,3,0]){
  view=rotateCamera(view,pivot,1);
  assert.equal(view.facing,f);
  const at=project(view.facing)(p.x,p.y);
  assert.ok(Math.abs(view.x+at.x*view.zoom-pivot.x)<1e-9);
  assert.ok(Math.abs(view.y+at.y*view.zoom-pivot.y)<1e-9);
  assert.equal(view.zoom,camera.zoom);
 }
 assert.ok(Math.abs(view.x-camera.x)<1e-9&&Math.abs(view.y-camera.y)<1e-9);
});

test('tile and silhouette picking use the rotated non-square footprint',()=>{
 const house: Building={id:1,kind:'home',x:7,y:11,w:2,d:1,floors:2,color:0,variant:0};
 const expected=[{x:7,y:11,w:2,d:1},{x:-12,y:7,w:1,d:2},{x:-9,y:-12,w:2,d:1},{x:11,y:-9,w:1,d:2}];
 for(const facing of facings){
  const view={...camera,facing},p=project(facing)(8.25,11.5);
  const x=view.x+p.x*view.zoom,y=view.y+p.y*view.zoom;
  assert.deepEqual(cell(view,x,y),{x:8,y:11});
  assert.deepEqual(viewFootprint(house,facing),expected[facing]);
  assert.equal(hitBuilding(view,[house],x,y-20*view.zoom),house);
 }
});

test('road elbows follow view x and then view y',()=>{
 const a={x:7,y:4},b={x:9,y:6};
 for(const facing of facings){
  const path=lPath(...screenL(a,b,facing));
  assert.ok(path.some(p=>(facing%2?p.x===7&&p.y===6:p.x===9&&p.y===4)));
  assert.ok(!path.some(p=>(facing%2?p.x===9&&p.y===4:p.x===7&&p.y===6)));
 }
});
