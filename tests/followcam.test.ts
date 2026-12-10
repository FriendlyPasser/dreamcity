import test from 'node:test';
import assert from 'node:assert/strict';
import { project, type Camera } from '../src/camera';
import type { Building } from '../src/core';
import { FollowCam, followFrame, hitFollow, type VehicleSubject, type WalkerSubject } from '../src/followcam';
import { hitBuilding } from '../src/input';

const camera: Camera = { x: 30, y: -40, zoom: .8, facing: 1 };
const pos = { x: 6.25, y: 8.75 };
const screen = (c: Camera, x: number, y: number, z = 0) => {
 const p = project(c.facing)(x, y, z);
 return { x: c.x+p.x*c.zoom, y: c.y+p.y*c.zoom };
};

test('follow picking uses rotated sprite bounds and visual priority over buildings', () => {
 const point = screen(camera, pos.x, pos.y, 10);
 const clear = () => false;
 const vehicles: VehicleSubject[] = [
  ...(['bus', 'tram', 'ferry'] as const).map(kind => ({ ...pos, id: {}, kind, line: 'River Loop', alongX: true })),
  { ...pos, id: {}, kind: 'truck', returning: false }, { ...pos, id: {}, kind: 'garbage', returning: false },
 ];
 for (const v of vehicles) assert.equal(hitFollow(point, camera, [v], clear), v);
 assert.equal(hitFollow(point, camera, vehicles, clear), vehicles.at(-1));
 assert.equal(hitFollow(screen(camera,pos.x,pos.y,42), camera, vehicles, clear), undefined);
 const w: WalkerSubject = { ...pos, id: {}, kind: 'child' };
 const foreground = () => true, background = (s:VehicleSubject|WalkerSubject) => s!==w;
 assert.equal(hitFollow(point, camera, vehicles, background), undefined, 'occluded vehicles cannot be picked');
 assert.equal(hitFollow(point, camera, [...vehicles,w], foreground), undefined);
 assert.equal(hitFollow(point, camera, [...vehicles,w], background), w);
 assert.equal(hitFollow(point, camera, [...vehicles,w], clear), w);
 assert.equal(hitFollow(point, camera, [w,vehicles[0]], clear), vehicles[0], 'the painter order can put a bus above a walker');
});

test('a click below the bus body and its shadow does not start following', () => {
 const bus: VehicleSubject = { ...pos, id: {}, kind: 'bus', line: 'River Loop', alongX: true };
 const p = screen(camera,pos.x,pos.y), clear = () => false;
 assert.equal(hitFollow({x:p.x,y:p.y-12*camera.zoom},camera,[bus],clear),bus);
 assert.equal(hitFollow({x:p.x,y:p.y+8.9*camera.zoom},camera,[bus],clear),undefined);
});

test('a visible shop wall in the empty corner of a nearer tram does not start following', () => {
 const view={x:0,y:0,zoom:1},tram:VehicleSubject={id:{},kind:'tram',x:10.5,y:11.53,alongX:true,line:'River Loop'};
 const shop:Building={id:1,kind:'shop',x:10,y:10,w:2,d:1,floors:2,color:0,variant:0};
 const p=screen(view,tram.x,tram.y),facade={x:p.x+20,y:p.y-22},unoccluded=()=>false;
 assert.equal(hitBuilding(view,[shop],facade.x,facade.y),shop);
 assert.equal(hitFollow(facade,view,[tram],unoccluded),undefined);
 for(const alongX of [true,false])for(const off of [-.26,.26]){
  const car=screen(view,tram.x+(alongX?off:0),tram.y+(alongX?0:off),10);
  const subject:VehicleSubject={...tram,alongX};
  assert.equal(hitFollow(car,view,[subject],unoccluded),subject);
 }
});

test('damping is time-based, preserves facing and converges to 1.35 at the subject', () => {
 const center = { x: 500, y: 300 };
 const first = followFrame(camera,pos,center,.2,false);
 const split = followFrame(followFrame(camera,pos,center,.1,false),pos,center,.1,false);
 assert.ok(first.zoom>camera.zoom && first.zoom<1.35);
 for (const k of ['x','y','zoom'] as const) assert.ok(Math.abs(first[k]-split[k])<1e-10);
 const snapped = followFrame(camera,pos,center,0,true);
 assert.equal(snapped.facing,camera.facing);
 assert.equal(snapped.zoom,1.35);
 const anchor = screen(snapped,pos.x,pos.y,8);
 assert.ok(Math.hypot(anchor.x-center.x,anchor.y-center.y)<1e-10);
 assert.equal(followFrame(snapped,pos,center,.1,false),snapped);
});

test('following keeps the same identity across frame samples and clears when it disappears', () => {
 const button = { onclick: () => {} }, label = { textContent: '' }, hint = { hidden: false };
 const card = { hidden: true, querySelector: (sel: string) => sel==='button' ? button : label };
 const follow = new FollowCam(card as unknown as HTMLElement, hint as HTMLElement);
 const walker: WalkerSubject = { ...pos, id: {}, kind: 'child' };
 follow.start(walker,.5);
 assert.match(label.textContent,/12:00.*家 → 小学/);
 assert.equal(hint.hidden,true);
 assert.equal(card.hidden,false);
 const moved = { ...walker, x: walker.x+1 };
 assert.equal(follow.target([], [moved]),moved);
 assert.equal(follow.target([], [{ ...moved, id: {} }]),undefined);
 assert.equal(follow.active,false);
 assert.equal(hint.hidden,false);
 follow.start(walker,.5);
 button.onclick();
 assert.equal(card.hidden,true);
});

test('a followed truck keeps the camera on its return leg without showing freight', () => {
 const button = { onclick: () => {} }, label = { textContent: '' }, hint = { hidden: false };
 const card = { hidden: true, querySelector: (sel: string) => sel==='button' ? button : label };
 const follow = new FollowCam(card as unknown as HTMLElement, hint as HTMLElement);
 const subject: VehicleSubject = { ...pos, id: {}, kind: 'truck', returning: false };
 follow.start(subject,.5);
 assert.match(label.textContent,/12:00.*货车 · 去程 · 运送货物/);
 follow.update(camera,[{...subject,returning:true}],[],()=>({x0:0,y0:0,x1:1000,y1:600}),.1,false);
 assert.equal(follow.active,true);
 assert.match(label.textContent,/12:00.*货车 · 回程$/);
});
