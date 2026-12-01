import { drawOrder, iso, uniso, type Building, type Point } from './core';

export type Facing = 0 | 1 | 2 | 3;
export type Camera = { x: number; y: number; zoom: number; facing?: Facing };
const sameCamera = (a: Camera, b: Camera) => a.x===b.x && a.y===b.y && a.zoom===b.zoom && (a.facing??0)===(b.facing??0);
export const GLANCE_MS = 5000;
export function cameraGlance<T>(camera:()=>Camera,jump:(spot:T,what:string)=>void,restore:(camera:Camera)=>void,ms=GLANCE_MS){
 let timer=0;
 const cancel=()=>{if(timer){clearTimeout(timer);timer=0;}};
 return {cancel,glance:(spot:T,what:string)=>{cancel();const back={...camera()};jump(spot,what);const there={...camera()};
  timer=window.setTimeout(()=>{timer=0;if(sameCamera(camera(),there))restore(back);},ms);}};
}
export type Project = typeof iso;
type Footprint = Pick<Building, 'x' | 'y' | 'w' | 'd'>;

const X = [1, 0, -1, 0], Y = [0, 1, 0, -1];
export const turn = (facing: Facing, delta: number) => ((facing + delta + 4) % 4) as Facing;
export const swapsAxes = (facing: Facing = 0) => (facing & 1) !== 0;
// Edits take an X-first L. On odd turns reversing the endpoints gives the same
// cells as a Y-first drag without putting camera state in the edit or simulation.
export const screenL = (a: Point, b: Point, facing: Facing = 0): [Point, Point] =>
 swapsAxes(facing) ? [b,a] : [a,b];
export const viewTile = (x: number, y: number, facing: Facing): Point =>
 ({ x: X[facing]*x-Y[facing]*y, y: Y[facing]*x+X[facing]*y });

const projections: Project[] = [iso,
 (x,y,z) => iso(-y,x,z),
 (x,y,z) => iso(-x,-y,z),
 (x,y,z) => iso(y,-x,z),
];
export const project = (facing: Facing = 0) => projections[facing];
export function unproject(x: number, y: number, facing: Facing = 0): Point {
 const p = uniso(x,y);
 return facing ? viewTile(p.x,p.y,turn(0,-facing)) : p;
}

export function rotateCamera(camera: Camera, pivot: Point, delta: -1 | 1): Camera {
 const {zoom} = camera;
 const p = unproject((pivot.x-camera.x)/zoom,(pivot.y-camera.y)/zoom,camera.facing);
 const facing = turn(camera.facing??0,delta), q = project(facing)(p.x,p.y);
 return {x:pivot.x-q.x*zoom,y:pivot.y-q.y*zoom,zoom,facing};
}

export function cameraTurnFade(canvas: HTMLCanvasElement) {
 let fade: Animation | undefined;
 return (reducedMotion: boolean) => {
  fade?.cancel();
  fade=reducedMotion?undefined:canvas.animate([{opacity:.64},{opacity:1}],{duration:180,easing:'ease-out'});
 };
}

export function viewFootprint(b: Footprint, facing: Facing): Footprint {
 const a = viewTile(b.x,b.y,facing), z = viewTile(b.x+b.w,b.y+b.d,facing);
 return {x:Math.min(a.x,z.x),y:Math.min(a.y,z.y),w:Math.abs(z.x-a.x),d:Math.abs(z.y-a.y)};
}
export function orderBuildings<T extends Footprint>(buildings: T[], facing: Facing): T[] {
 if(!facing)return buildings.sort(drawOrder);
 return buildings.map(b=>({b,view:viewFootprint(b,facing)}))
  .sort((a,b)=>drawOrder(a.view,b.view)).map(e=>e.b);
}
export const viewDepth = (x: number, y: number, facing: Facing) =>
 2*((X[facing]+Y[facing])*x+(X[facing]-Y[facing])*y);

// World sides that are visible at each angle, in screen-left / screen-right order.
export const visibleWalls = [['+y','+x'],['+x','-y'],['-y','-x'],['-x','+y']] as const;
