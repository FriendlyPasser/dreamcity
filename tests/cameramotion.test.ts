import test from 'node:test';
import assert from 'node:assert/strict';
import { uniso } from '../src/core';
import { zoomAt } from '../src/core';
import {
 approachZoom, clampZoom, coastOffset, flyBulge, flyCamera, flyDuration, screenTravel,
 shouldCoast, velocityFromSamples, FLY_MAX_MS, FLY_MIN_MS, INERTIA_MS, WHEEL_ZOOM_MS,
} from '../src/cameramotion';
import { isMouseWheel } from '../src/input';

const screen = { w: 1440, h: 900 };
const near = (a: number, b: number, eps=1e-6) => Math.abs(a-b)<eps;

test('locate flight lasts 300–800ms by on-screen distance', () => {
 const diagonal = Math.hypot(screen.w, screen.h);
 assert.equal(flyDuration(0, diagonal), FLY_MIN_MS);
 assert.equal(flyDuration(1, diagonal), FLY_MIN_MS);
 assert.equal(flyDuration(diagonal, diagonal), FLY_MAX_MS);
 assert.equal(flyDuration(diagonal*2, diagonal), FLY_MAX_MS);
 const mid = flyDuration(diagonal/2, diagonal);
 assert.ok(mid>FLY_MIN_MS && mid<FLY_MAX_MS);
 assert.equal(mid, FLY_MIN_MS+(FLY_MAX_MS-FLY_MIN_MS)*.5);
});

test('a short flight eases the world centre and log-interpolates zoom, ending exactly on the target', () => {
 const from = { x: 200, y: -400, zoom: 1.2 }, to = { x: 280, y: -360, zoom: .9 };
 assert.deepEqual(flyCamera(0, from, to, screen), from);
 const end = flyCamera(1, from, to, screen);
 assert.ok(near(end.x,to.x)&&near(end.y,to.y)&&near(end.zoom,to.zoom));
 const mid = flyCamera(.5, from, to, screen);
 const logMid = Math.exp((Math.log(from.zoom)+Math.log(to.zoom))/2);
 assert.ok(near(mid.zoom, logMid, 1e-9), 'short hop has no pull-back');
 const wc = (c:{x:number;y:number;zoom:number}) => ({ x:(screen.w/2-c.x)/c.zoom, y:(screen.h/2-c.y)/c.zoom });
 const a = wc(from), b = wc(to), m = wc(mid);
 assert.ok(near(m.x,(a.x+b.x)/2)&&near(m.y,(a.y+b.y)/2));
});

test('a long flight pulls the zoom back mid-way, then arrives at the target zoom', () => {
 const from = { x: 100, y: 100, zoom: 1.4 };
 const farWorld = { x: 2200, y: 1600 };
 const to = { x: screen.w/2-farWorld.x*.9, y: screen.h/2-farWorld.y*.9, zoom: .9 };
 const dist = screenTravel(from, to, screen), diagonal = Math.hypot(screen.w, screen.h);
 assert.ok(dist>diagonal*.5, `travel ${dist} vs half-diagonal ${diagonal*.5}`);
 const bulge = flyBulge(dist, diagonal);
 assert.ok(bulge>0 && bulge<=.22);
 const mid = flyCamera(.5, from, to, screen, bulge);
 const logMid = Math.exp((Math.log(from.zoom)+Math.log(to.zoom))/2);
 assert.ok(mid.zoom<logMid*.95, `mid zoom ${mid.zoom} should be below log mid ${logMid}`);
 const end = flyCamera(1, from, to, screen, bulge);
 assert.ok(near(end.zoom,to.zoom)&&near(end.x,to.x)&&near(end.y,to.y));
});

test('a mouse-wheel notch is mostly there in 150ms and keeps the cursor world point fixed', () => {
 const start = { x: 120, y: -40, zoom: 1 }, cursor = { x: 400, y: 250 }, target = clampZoom(start.zoom*Math.exp(-100*.0012));
 let cam = start, z = start.zoom, t = 0;
 while(t<WHEEL_ZOOM_MS/1000){
  t+=.01;
  z=approachZoom(z,target,.01);
  cam={...cam,...zoomAt(cam,cursor,z)};
  const world=uniso((cursor.x-start.x)/start.zoom,(cursor.y-start.y)/start.zoom);
  const now=uniso((cursor.x-cam.x)/cam.zoom,(cursor.y-cam.y)/cam.zoom);
  assert.ok(near(world.x,now.x,1e-6)&&near(world.y,now.y,1e-6));
 }
 assert.ok(Math.abs(z-target)/Math.abs(target-start.zoom)<.08, `150ms leftover ${z} vs ${target}`);
 assert.equal(approachZoom(z,target,1),target);
});

test('wheel events: mouse notches ease, trackpad and pinch stay direct', () => {
 assert.equal(isMouseWheel({deltaY:100,deltaMode:0,ctrlKey:false}),true);
 assert.equal(isMouseWheel({deltaY:-120,deltaMode:0,ctrlKey:false}),true);
 assert.equal(isMouseWheel({deltaY:3,deltaMode:1,ctrlKey:false}),true);
 assert.equal(isMouseWheel({deltaY:8,deltaMode:0,ctrlKey:false}),false);
 assert.equal(isMouseWheel({deltaY:-16,deltaMode:0,ctrlKey:false}),false);
 assert.equal(isMouseWheel({deltaY:100,deltaMode:0,ctrlKey:true}),false);
});

test('pan inertia: flicks coast and stop in 300ms; clicks and slow drags do not', () => {
 assert.equal(shouldCoast(0,0),false);
 assert.equal(shouldCoast(699,0),false);
 assert.equal(shouldCoast(700,0),true);
 const v=velocityFromSamples([{t:0,x:0,y:0},{t:.05,x:50,y:0},{t:.1,x:100,y:0}]);
 assert.ok(near(v.vx,1000,1e-6)&&near(v.vy,0,1e-6));
 assert.equal(shouldCoast(v.vx,v.vy),true);
 const click=velocityFromSamples([{t:0,x:10,y:10}]);
 assert.deepEqual(click,{vx:0,vy:0});
 const slow=velocityFromSamples([{t:0,x:0,y:0},{t:1,x:200,y:50}]);
 assert.ok(Math.hypot(slow.vx,slow.vy)<300);
 assert.equal(shouldCoast(slow.vx,slow.vy),false);
 const mid=coastOffset(800,0,.15), end=coastOffset(800,0,INERTIA_MS/1000);
 assert.equal(mid.done,false);
 assert.ok(near(mid.x,800*(.15-.15*.15/(2*.3))));
 assert.equal(end.done,true);
 assert.ok(near(end.x,800*(INERTIA_MS/1000)/2)&&near(end.y,0));
 const late=coastOffset(800,0,1);
 assert.equal(late.done,true);
 assert.ok(near(late.x,end.x));
});
