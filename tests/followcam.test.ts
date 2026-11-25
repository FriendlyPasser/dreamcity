import test from 'node:test';
import assert from 'node:assert/strict';
import { project, type Camera } from '../src/camera';
import type { Building } from '../src/core';
import { FollowCam, followFrame, hitFollow, type VehicleSubject, type WalkerSubject } from '../src/followcam';

const camera: Camera = { x: 30, y: -40, zoom: .8, facing: 1 };
const pos = { x: 6.25, y: 8.75 };
const screen = (c: Camera, x: number, y: number, z = 0) => {
 const p = project(c.facing)(x, y, z);
 return { x: c.x+p.x*c.zoom, y: c.y+p.y*c.zoom };
};

test('follow picking uses rotated sprite bounds and visual priority over buildings', () => {
 const point = screen(camera, pos.x, pos.y, 10);
 const clear = () => undefined;
 const vehicles: VehicleSubject[] = [
  ...(['bus', 'tram', 'ferry'] as const).map(kind => ({ ...pos, id: {}, kind, line: 'River Loop', alongX: true })),
  { ...pos, id: {}, kind: 'truck' }, { ...pos, id: {}, kind: 'garbage' },
 ];
 for (const v of vehicles) assert.equal(hitFollow(point, camera, [v], [], clear), v);
 assert.equal(hitFollow(point, camera, vehicles, [], clear), vehicles.at(-1));
 assert.equal(hitFollow(screen(camera,pos.x,pos.y,42), camera, vehicles, [], clear), undefined);
 const w: WalkerSubject = { ...pos, id: {}, kind: 'child' };
 const foreground: Building = { kind: 'home', id: 1, x: 7, y: 7, w: 1, d: 1, floors: 1, color: 0, variant: 0 };
 const background = { ...foreground, x: 5, y: 9 };
 assert.equal(hitFollow(point, camera, vehicles, [], () => background), undefined, 'vehicles remain below opaque building pixels');
 assert.equal(hitFollow(point, camera, vehicles, [w], () => foreground), undefined);
 assert.equal(hitFollow(point, camera, vehicles, [w], () => background), w);
 assert.equal(hitFollow(point, camera, vehicles, [w], clear), w);
});

test('a click below the bus body and its shadow does not start following', () => {
 const bus: VehicleSubject = { ...pos, id: {}, kind: 'bus', line: 'River Loop', alongX: true };
 const p = screen(camera,pos.x,pos.y), clear = () => undefined;
 assert.equal(hitFollow({x:p.x,y:p.y-12*camera.zoom},camera,[bus],[],clear),bus);
 assert.equal(hitFollow({x:p.x,y:p.y+8.9*camera.zoom},camera,[bus],[],clear),undefined);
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
