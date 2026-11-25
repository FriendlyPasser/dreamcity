import { project, viewDepth, type Camera } from './camera';
import type { Building, Point } from './core';
import { zh } from './i18n';
import { clockLabel } from './seasons';
import { hitsBus } from './vehicles';

const ZOOM = 1.35;
const DAMPING = 7;
const VEHICLE_BOX = {
 tram: [21, -23, 10], ferry: [29, -24, 15],
 truck: [18, -23, 9], garbage: [18, -23, 9],
} as const;
const WALKER_BOX = {
 child: [4, -15, 1], elder: [6, -19, 1], adult: [4, -19, 1],
 sitting: [7, -15, 2], commuter: [4, -19, 1],
} as const;
type WalkerKind = keyof typeof WALKER_BOX;
export type VehicleSubject = Point & { id: object } &
 ({ kind: 'bus' | 'tram' | 'ferry'; line: string; alongX: boolean } | { kind: 'truck' | 'garbage' });
export type WalkerSubject = Point & { id: object; kind: WalkerKind; destination?: 'highschool' };
export type FollowSubject = VehicleSubject | WalkerSubject;

export function hitFollow(screen: Point, camera: Camera, vehicles: readonly VehicleSubject[], walkers: readonly WalkerSubject[], occluder: () => Building | undefined) {
 const facing = camera.facing ?? 0, iso = project(facing);
 const x = (screen.x-camera.x)/camera.zoom, y = (screen.y-camera.y)/camera.zoom;
 const hits = (subject: FollowSubject, [half, top, bottom]: readonly [number, number, number]) => {
  const p = iso(subject.x, subject.y);
  return Math.abs(x-p.x)<=half && y>=p.y+top && y<=p.y+bottom;
 };
 // Walkers are drawn amongst buildings, then vehicles underneath them.
 let building: { hit: Building | undefined } | undefined;
 const foreground = () => (building ??= { hit: occluder() }).hit;
 for (let i = walkers.length-1; i >= 0; i--) {
  const w = walkers[i];
  if (!hits(w,WALKER_BOX[w.kind])) continue;
  const b = foreground();
  if (!b || viewDepth(w.x,w.y,facing)>=viewDepth(b.x+b.w/2,b.y+b.d/2,facing)) return w;
 }
 for (let i = vehicles.length-1; i >= 0; i--) {
  const v = vehicles[i];
  const p = iso(v.x,v.y);
  if (v.kind==='bus' ? hitsBus(x-p.x,y-p.y,v.alongX) : hits(v,VEHICLE_BOX[v.kind])) return foreground() ? undefined : v;
 }
}

export function followFrame(camera: Camera, target: Point, center: Point, dt: number, reduced: boolean): Camera {
 const p = project(camera.facing)(target.x,target.y), blend = reduced ? 1 : -Math.expm1(-DAMPING*dt);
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
  case 'truck': return zh('货车 · 运送货物');
  case 'garbage': return zh('垃圾车 · 收运垃圾');
  case 'child': return subject.destination==='highschool' ? zh('家 → 高中') : zh('家 → 小学');
  case 'elder': return zh('家 → 公园散步');
  case 'sitting': return zh('家 → 公园休息');
  case 'adult': return zh('下班 · 工作地点 → 家');
  case 'commuter': return zh('步行通勤');
 }
}

export class FollowCam {
 private id: object | null = null;
 get active() { return this.id !== null; }

 constructor(private card: HTMLElement, private hint: HTMLElement) {
  card.querySelector('button')!.onclick = () => this.stop();
 }

 start(subject: FollowSubject, time: number) {
  this.id = subject.id;
  this.card.querySelector('b')!.textContent = `${clockLabel(time)} · ${journey(subject)}`;
  this.card.hidden = false; this.hint.hidden = true;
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
  const {x0,y0,x1,y1} = bounds();
  return followFrame(camera,target,{x:(x0+x1)/2,y:(y0+y1)/2},dt,reduced);
 }
}
