// Camera presentation (#277): locate flights, eased mouse-wheel zoom, turn crossfades and pan inertia.
// Simulation state is never read or written here. prefers-reduced-motion is applied by the caller, which skips starting these.
import { zoomAt, type Point } from './core';
import { smooth } from './celebrate';
import type { Camera } from './camera';

export type Cam = { x: number; y: number; zoom: number };
export type Screen = { w: number; h: number };

export const FLY_MIN_MS = 300;
export const FLY_MAX_MS = 800;
export const WHEEL_ZOOM_MS = 150;
export const TURN_MS = 400;
export const INERTIA_MS = 300;
export const INERTIA_MIN_SPEED = 700;
const ZOOM_MIN = .3, ZOOM_MAX = 2.5;

const worldCenter = (c: Cam, s: Screen) => ({ x: (s.w/2-c.x)/c.zoom, y: (s.h/2-c.y)/c.zoom });

/** Screen-pixel distance the destination world centre would jump if the camera cut there instantly. */
export function screenTravel(from: Cam, to: Cam, screen: Screen): number {
 const w = worldCenter(to, screen);
 return Math.hypot(from.x+w.x*from.zoom-screen.w/2, from.y+w.y*from.zoom-screen.h/2);
}

export function flyDuration(dist: number, diagonal: number): number {
 if(dist<=1)return FLY_MIN_MS;
 return FLY_MIN_MS+(FLY_MAX_MS-FLY_MIN_MS)*Math.min(1,dist/Math.max(1,diagonal));
}

/** Extra log-zoom pull-back at mid-flight: 0 nearby, up to ~0.22 when the target is a screen away. */
export function flyBulge(dist: number, diagonal: number): number {
 const k = Math.min(1, Math.max(0, (dist/Math.max(1,diagonal)-.45)/.55));
 return .22*k;
}

/** Ease from `from` to `to`. World centre is linear, zoom is log-interpolated; `bulge` pulls back mid-flight. */
export function flyCamera(t: number, from: Cam, to: Cam, screen: Screen, bulge=0): Cam {
 const k = smooth(t);
 if(k<=0)return {...from};
 const a = worldCenter(from, screen), b = worldCenter(to, screen);
 const zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.exp(Math.log(from.zoom)*(1-k)+Math.log(to.zoom)*k+Math.log(1-bulge)*Math.sin(Math.PI*k))));
 const x = a.x+(b.x-a.x)*k, y = a.y+(b.y-a.y)*k;
 return k>=1?{...to}:{x:screen.w/2-x*zoom,y:screen.h/2-y*zoom,zoom};
}

/** Exponential approach that is ~95% of the way to `target` after `ms`. */
export function approachZoom(current: number, target: number, dt: number, ms=WHEEL_ZOOM_MS): number {
 if(ms<=0||dt>=1)return target;
 const z = current+(target-current)*(1-Math.exp(Math.log(.05)*dt/(ms/1000)));
 return Math.abs(z-target)<1e-4?target:z;
}

export function clampZoom(z: number): number { return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z)); }

export function velocityFromSamples(samples: readonly {t:number;x:number;y:number}[], windowMs=100): {vx:number;vy:number} {
 if(samples.length<2)return {vx:0,vy:0};
 const last = samples[samples.length-1];
 let i = samples.length-2;
 while(i>0&&last.t-samples[i].t<windowMs/1000)i--;
 const a = samples[i], dt = last.t-a.t;
 if(dt<1/120)return {vx:0,vy:0};
 return {vx:(last.x-a.x)/dt,vy:(last.y-a.y)/dt};
}

export function shouldCoast(vx: number, vy: number, minSpeed=INERTIA_MIN_SPEED): boolean {
 return Math.hypot(vx,vy)>=minSpeed;
}

/** Offset from the release point after `t` seconds, with linear velocity decay over `duration`. */
export function coastOffset(vx: number, vy: number, t: number, duration=INERTIA_MS/1000): {x:number;y:number;done:boolean} {
 if(duration<=0||t>=duration)return {x:vx*duration/2,y:vy*duration/2,done:true};
 return {x:vx*(t-t*t/(2*duration)),y:vy*(t-t*t/(2*duration)),done:false};
}

export type CameraMotionState = {flying:boolean;zooming:boolean;coasting:boolean;turning:boolean};

export class TurnOverlay {
 private fade?: Animation;
 private el?: HTMLCanvasElement;
 constructor(private scene: HTMLElement){}
 get active(){return !!this.el;}
 cancel(){this.fade?.cancel();this.fade=undefined;this.el?.remove();this.el=undefined;}
 play(shot: HTMLCanvasElement|null, dir: -1|1, reduced: boolean){
  this.cancel();
  if(reduced||!shot||shot.width<2||shot.height<2)return;
  shot.className='camera-turn';
  this.scene.appendChild(shot);
  this.el=shot;
  this.fade=shot.animate(
   [{opacity:1,transform:'scale(1) translateX(0)'},{opacity:0,transform:`scale(1.03) translateX(${dir*-2}%)`}],
   {duration:TURN_MS,easing:'ease-out',fill:'forwards'}
  );
  this.fade.onfinish=()=>this.cancel();
 }
}

export class CameraMotion {
 private fly:{from:Cam;to:Cam;t:number;duration:number;bulge:number;arrive:()=>void}|null=null;
 private zoomEase:{target:number;x:number;y:number}|null=null;
 private coast:{x0:number;y0:number;vx:number;vy:number;t:number}|null=null;
 private pans:{t:number;x:number;y:number}[]=[];
 readonly turn: TurnOverlay;
 constructor(scene: HTMLElement){this.turn=new TurnOverlay(scene);}
 get flying(){return !!this.fly;}
 get zooming(){return !!this.zoomEase;}
 get coasting(){return !!this.coast;}
 get turning(){return this.turn.active;}
 snapshot(): CameraMotionState {return {flying:this.flying,zooming:this.zooming,coasting:this.coasting,turning:this.turning};}

 /** Drop running motion. `finish` snaps a flight to its destination (caller applies `arrive`); `takeover` leaves the camera where it is. */
 stop(mode: 'takeover'|'finish', camera: Camera): {camera:Camera;arrive?:()=>void} {
  this.zoomEase=null;this.coast=null;this.pans=[];this.turn.cancel();
  const fly=this.fly;this.fly=null;
  if(!fly)return {camera};
  if(mode==='finish')return {camera:{...camera,...fly.to},arrive:fly.arrive};
  return {camera};
 }

 startFly(from: Camera, to: Cam, screen: Screen, arrive: ()=>void, reduced: boolean): Camera {
  this.stop('takeover', from);
  const dist=screenTravel(from,to,screen),diagonal=Math.hypot(screen.w,screen.h);
  if(reduced||dist<=1&&Math.abs(from.zoom-to.zoom)<1e-4){arrive();return {...from,...to};}
  this.fly={from:{x:from.x,y:from.y,zoom:from.zoom},to,t:0,duration:flyDuration(dist,diagonal)/1000,bulge:flyBulge(dist,diagonal),arrive};
  return from;
 }

 /** Mouse-wheel ticks set a target; other zoom input applies immediately. `value` is computed from the live camera zoom. */
 applyZoom(camera: Camera, value: number, at: Point, smooth: boolean, reduced: boolean): Camera {
  this.coast=null;this.turn.cancel();
  if(this.fly)this.fly=null;
  const factor=value/camera.zoom,base=this.zoomEase?.target??camera.zoom,target=clampZoom(base*factor);
  if(!smooth||reduced){this.zoomEase=null;return {...camera,...zoomAt(camera,at,target)};}
  this.zoomEase={target,x:at.x,y:at.y};
  return camera;
 }

 recordPan(x: number, y: number, now: number){
  this.fly=null;this.zoomEase=null;this.coast=null;this.turn.cancel();
  this.pans.push({t:now,x,y});
  if(this.pans.length>16)this.pans.shift();
  const cut=now-.2;
  while(this.pans.length>2&&this.pans[0].t<cut)this.pans.shift();
 }

 releasePan(camera: Camera, reduced: boolean): Camera {
  const pans=this.pans;this.pans=[];
  if(reduced||!pans.length){this.coast=null;return camera;}
  const {vx,vy}=velocityFromSamples(pans);
  if(!shouldCoast(vx,vy)){this.coast=null;return camera;}
  this.coast={x0:camera.x,y0:camera.y,vx,vy,t:0};
  return camera;
 }

 frame(dt: number, camera: Camera, screen: Screen): {camera:Camera;render:boolean;arrive?:()=>void} {
  let cam=camera,render=false,arrive:(()=>void)|undefined;
  if(this.fly){
   this.fly.t+=dt;
   const k=Math.min(1,this.fly.t/this.fly.duration);
   cam={...cam,...(k>=1?this.fly.to:flyCamera(k,this.fly.from,this.fly.to,screen,this.fly.bulge))};
   render=true;
   if(k>=1){arrive=this.fly.arrive;this.fly=null;}
   return {camera:cam,render,arrive};
  }
  if(this.zoomEase){
   const z=approachZoom(cam.zoom,this.zoomEase.target,dt);
   cam={...cam,...zoomAt(cam,{x:this.zoomEase.x,y:this.zoomEase.y},z)};
   if(z===this.zoomEase.target)this.zoomEase=null;
   render=true;
  }
  if(this.coast){
   this.coast.t+=dt;
   const o=coastOffset(this.coast.vx,this.coast.vy,this.coast.t);
   cam={...cam,x:this.coast.x0+o.x,y:this.coast.y0+o.y};
   if(o.done)this.coast=null;
   render=true;
  }
  return {camera:cam,render,arrive};
 }
}
