import { project, type Camera } from './camera';
import type { Point } from './core';
import { zh } from './i18n';
import { clockLabel } from './seasons';
import { hitsBus, hitsTram } from './vehicles';
import type { IncidentKind } from './incidents';

const ZOOM = 1.35;
const DAMPING = 7;
const VEHICLE_BOX = {
 ferry: [29, -24, 15],
 truck: [18, -23, 9], garbage: [18, -23, 9], shoppingCar: [12, -15, 7], emergency: [18, -23, 9],
} as const;
const WALKER_BOX = {
 child: [4, -15, 1], elder: [6, -19, 1], adult: [4, -19, 1],
 sitting: [7, -15, 2], commuter: [4, -19, 1],
 outbound: [4, -19, 1], homeward: [4, -19, 1], waiting: [4, -19, 1], arrival: [4, -19, 1],
} as const;
type WalkerKind = keyof typeof WALKER_BOX;
export type VehicleSubject = Point & { id: object; z?: number } &
 ({ kind: 'bus' | 'tram' | 'ferry'; line: string; alongX: boolean } | { kind: 'truck' | 'garbage'; returning: boolean } | { kind: 'shoppingCar'; shop: string } | { kind: 'emergency'; service: IncidentKind; returning: boolean; atScene: boolean });
export type WalkerSubject = Point & { id: object; z?: number; kind: WalkerKind; destination?: 'highschool'; shop?: string };
export type FollowSubject = VehicleSubject | WalkerSubject;

export function hitFollow(screen: Point, camera: Camera, subjects: readonly FollowSubject[], occluded: (subject: FollowSubject) => boolean) {
 const facing = camera.facing ?? 0, iso = project(facing);
 const x = (screen.x-camera.x)/camera.zoom, y = (screen.y-camera.y)/camera.zoom;
 for (let i = subjects.length-1; i >= 0; i--) {
  const subject=subjects[i],p=iso(subject.x,subject.y,subject.z??0),dx=x-p.x,dy=y-p.y;
  if(subject.kind==='bus'){
   if(!hitsBus(dx,dy,subject.alongX))continue;
  }else if(subject.kind==='tram'){
   if(!hitsTram(dx,dy,subject.alongX))continue;
  }else{
   const kind=subject.kind,box=kind==='ferry'||kind==='truck'||kind==='garbage'||kind==='shoppingCar'||kind==='emergency'?VEHICLE_BOX[kind]:WALKER_BOX[kind];
   if(Math.abs(dx)>box[0]||dy<box[1]||dy>box[2])continue;
  }
  if(!occluded(subject))return subject;
 }
}

export function followFrame(camera: Camera, target: Point & { z?: number }, center: Point, dt: number, reduced: boolean): Camera {
 const p = project(camera.facing)(target.x,target.y,target.z??0), blend = reduced ? 1 : -Math.expm1(-DAMPING*dt);
 const approach = (from: number, to: number, threshold: number) =>
  Math.abs(from-to)<threshold ? to : from+(to-from)*blend;
 const x = approach(camera.x,center.x-p.x*ZOOM,.05), y = approach(camera.y,center.y-(p.y-8)*ZOOM,.05);
 const zoom = approach(camera.zoom,ZOOM,.00001);
 return x===camera.x && y===camera.y && zoom===camera.zoom ? camera : {...camera,x,y,zoom};
}

function journey(subject: FollowSubject) {
 switch (subject.kind) {
  case 'tram': return zh`电车 · ${subject.line}`;
  case 'ferry': return zh`渡轮 · ${subject.line}`;
  case 'bus': return zh`公交 · ${subject.line}`;
  case 'truck': return subject.returning ? zh('货车 · 回程') : zh('货车 · 去程 · 运送货物');
  case 'garbage': return subject.returning ? zh('垃圾车 · 回程') : zh('垃圾车 · 去程 · 收运垃圾');
  case 'emergency': {
   const name = subject.service==='fire' ? zh('消防车') : subject.service==='police' ? zh('警车') : zh('救护车');
   const status = subject.atScene ? zh('正在处理') : subject.returning ? zh('回程') : zh('赶往现场');
   return `${name} · ${status}`;
  }
  case 'child': return subject.destination==='highschool' ? zh('家 → 高中') : zh('家 → 小学');
  case 'elder': return zh('家 → 公园散步');
  case 'sitting': return zh('家 → 公园休息');
  case 'adult': return zh('下班 · 工作地点 → 家');
  case 'shoppingCar': return zh`家 → ${subject.shop}`;
  case 'commuter': return subject.shop ? zh`家 → ${subject.shop}` : zh('步行通勤');
  case 'outbound': return zh('家 → 车站');
  case 'homeward': return zh('车站 → 家');
  case 'waiting': return zh('候车');
  case 'arrival': return zh('下火车');
 }
}

export class FollowCam {
 private id: object | null = null;
 private clock = '';
 private returning?: boolean;
 private atScene?: boolean;
 get active() { return this.id !== null; }

 constructor(private card: HTMLElement, private hint: HTMLElement) {
  card.querySelector('button')!.onclick = () => this.stop();
 }

 start(subject: FollowSubject, time: number) {
  this.id = subject.id;
  this.clock = clockLabel(time);
  this.label(subject);
  this.card.hidden = false; this.hint.hidden = true;
 }

 private label(subject: FollowSubject) {
  this.returning = 'returning' in subject ? subject.returning : undefined;
  this.atScene = subject.kind === 'emergency' ? subject.atScene : undefined;
  this.card.querySelector('b')!.textContent = `${this.clock} · ${journey(subject)}`;
 }

 stop() {
  if (!this.active) return false;
  this.id = null;
  this.card.hidden = true; this.hint.hidden = false;
  return true;
 }

 target(vehicles: readonly VehicleSubject[], walkers: readonly WalkerSubject[]) {
  const target = vehicles.find(s => s.id===this.id) ?? walkers.find(s => s.id===this.id);
  if (!target) this.stop();
  return target;
 }

 update(camera: Camera, vehicles: readonly VehicleSubject[], walkers: readonly { subject: WalkerSubject }[],
  bounds: () => { x0: number; y0: number; x1: number; y1: number }, dt: number, reduced: boolean) {
  const target = this.target(vehicles,walkers.map(w => w.subject));
  if (!target) return camera;
  if ('returning' in target && target.returning !== this.returning || target.kind === 'emergency' && target.atScene !== this.atScene) this.label(target);
  const {x0,y0,x1,y1} = bounds();
  return followFrame(camera,target,{x:(x0+x1)/2,y:(y0+y1)/2},dt,reduced);
 }
}
