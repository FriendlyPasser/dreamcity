import { iso, type Building, type Point } from './core';
import { project, unproject, viewFootprint, type Camera } from './camera';
import { heightOf } from './art';
import { PanKeys, isModifier, isTypingTarget } from './keys';

export function screenWorld(camera:Camera,x:number,y:number){return {x:(x-camera.x)/camera.zoom,y:(y-camera.y)/camera.zoom};}
export function mapPoint(camera:Camera,x:number,y:number){const p=screenWorld(camera,x,y);return unproject(p.x,p.y,camera.facing);}
export function cell(camera:Camera,x:number,y:number){const p=mapPoint(camera,x,y);return {x:Math.floor(p.x),y:Math.floor(p.y)};}
export function hitBuilding(camera:Camera,ordered:readonly Building[],x:number,y:number,kind?:Building['kind']){const p=screenWorld(camera,x,y),f=camera.facing??0;for(let i=ordered.length-1;i>=0;i--){const b=ordered[i];
 if(kind&&b.kind!==kind)continue;
 if(b.kind==='tree'||b.kind==='decor'){
  const o=project(f)(b.x+.5,b.y+.5),dx=p.x-o.x,dy=p.y-o.y;
  if(b.kind==='tree'?Math.abs(dx)<24&&dy>-71&&dy<4:Math.abs(dx)<30&&dy>-46&&dy<16)return b;
  continue;
 }
 const box=f?viewFootprint(b,f):b,o=iso(box.x,box.y),lx=p.x-o.x,ly=p.y-o.y;
 const h=heightOf(b),{w,d}=box;
 const poly=[iso(0,0,h),iso(w,0,h),iso(w,0),iso(w,d),iso(0,d),iso(0,d,h)];let inside=false;
 for(let j=0,k=poly.length-1;j<poly.length;k=j++){const a=poly[j],v=poly[k];if((a.y>ly)!==(v.y>ly)&&lx<(v.x-a.x)*(ly-a.y)/(v.y-a.y)+a.x)inside=!inside;}
 if(inside)return b;
 }return undefined;}

type Pointer={clientX:number;clientY:number;button:number};
export type Release={pan:boolean;button:number;moved:boolean;space:boolean};
export class PointerGesture {
 down:{x:number;y:number;cx:number;cy:number;pan:boolean;button:number}|null=null;
 moved=false;
 start(e:Pointer,camera:Camera,pan:boolean){if(e.button>2)return false;this.down={x:e.clientX,y:e.clientY,cx:camera.x,cy:camera.y,pan,button:e.button};this.moved=false;return true;}
 move(e:Pick<Pointer,'clientX'|'clientY'>){if(!this.down)return;const dx=e.clientX-this.down.x,dy=e.clientY-this.down.y;if(Math.hypot(dx,dy)>5)this.moved=true;if(this.down.pan)return {x:this.down.cx+dx,y:this.down.cy+dy};}
 release(space:boolean):Release|undefined {if(!this.down)return;const {pan,button}=this.down;this.down=null;return {pan,button,moved:this.moved,space};}
}
export type KeyCommand='undo'|'debug'|'escape'|'sound'|'ui'|'underground'|'grid'|'pause'|'rotate-left'|'rotate-right'|'eyedropper';
type InputCallbacks={
 camera:()=>Camera; panMode:()=>boolean; dragMode:()=>boolean; dialogOpen:()=>boolean; toolCount:number;
 pointer:(p:Point)=>void; pan:(p:Point)=>void; hover:(p:Point,screen:Point)=>void;
 dragStart:(p:Point)=>void; release:(p:Point,screen:Point,gesture:Release,alt:boolean)=>void;
 cancel:()=>void; leave:()=>void; blur:()=>void; hidden:()=>void;
 zoom:(value:number,x:number,y:number)=>void; command:(command:KeyCommand)=>void; tool:(index:number)=>void;
};
export class Input {
 readonly gesture=new PointerGesture();
 readonly panKeys=new PanKeys();
 space=false;
 private spaceDragged=false;
 private nativeSpace=false;
 constructor(private callbacks:InputCallbacks){}
 bindPointer(canvas:HTMLCanvasElement){const c=this.callbacks;
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('pointerdown',e=>{if(e.button>2)return;if(this.space)this.spaceDragged=true;const pan=this.space||e.button!==0||c.panMode();this.gesture.start(e,c.camera(),pan);canvas.setPointerCapture(e.pointerId);if(!pan&&c.dragMode())c.dragStart(cell(c.camera(),e.clientX,e.clientY));});
  canvas.addEventListener('pointermove',e=>{const screen={x:e.clientX,y:e.clientY};c.pointer(screen);const pan=this.gesture.move(e);if(pan)c.pan(pan);c.hover(cell(c.camera(),e.clientX,e.clientY),screen);});
  canvas.addEventListener('pointerup',e=>{const release=this.gesture.release(this.space);if(release)c.release(cell(c.camera(),e.clientX,e.clientY),{x:e.clientX,y:e.clientY},release,e.altKey);});
  canvas.addEventListener('pointercancel',()=>{this.gesture.down=null;c.cancel();});
  canvas.addEventListener('pointerleave',()=>{if(!this.gesture.down)c.leave();});
  canvas.addEventListener('wheel',e=>{e.preventDefault();c.zoom(c.camera().zoom*Math.exp(-e.deltaY*.0012),e.clientX,e.clientY);},{passive:false});
 }
 bindKeyboard(){const c=this.callbacks;
  window.addEventListener('keydown',e=>{if(isModifier(e)){this.panKeys.clear();this.space=false;}if(c.dialogOpen())return;
   if(isTypingTarget(e.target as HTMLElement|null)){if(e.key==='Escape')(e.target as HTMLElement).blur();return;}
   const diagnosisScroll=e.target instanceof Element&&!!e.target.closest('#line-diagnosis-details');
   if(diagnosisScroll&&e.code.startsWith('Arrow'))return;
   if(e.code==='Space'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    if(!e.repeat){this.space=true;this.spaceDragged=false;this.nativeSpace=diagnosisScroll||e.target instanceof HTMLButtonElement||e.target instanceof HTMLElement&&e.target.tagName==='SUMMARY';}
    if(!this.nativeSpace)e.preventDefault();
    return;
   }
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();c.command('undo');return;}if(e.key==='F3'){e.preventDefault();c.command('debug');return;}if(e.key==='Escape'){c.command('escape');return;}if(e.ctrlKey||e.metaKey||e.altKey)return;if(!(e.target instanceof HTMLInputElement)&&this.panKeys.down(e))e.preventDefault();if(e.key.toLowerCase()==='m')c.command('sound');if(e.key.toLowerCase()==='h'&&!e.repeat)c.command('ui');const k=e.key.toLowerCase();if(k==='u'&&!e.repeat)c.command('underground');if(k==='g')c.command('grid');if(k==='p')c.command('pause');
   if(k==='i'&&!e.repeat){e.preventDefault();c.command('eyedropper');}
   if((k==='q'||k==='e')&&!e.repeat){e.preventDefault();c.command(k==='q'?'rotate-left':'rotate-right');}const n=Number(e.key);if(n>=1&&n<=c.toolCount)c.tool(n-1);});
 }
 bindKeyRelease(){const c=this.callbacks;
  window.addEventListener('keyup',e=>{if(isTypingTarget(e.target as HTMLElement|null)){this.space=false;this.panKeys.up(e);return;}if(isModifier(e))this.space=false;
   if(e.code==='Space'){
    if(this.space&&this.spaceDragged)e.preventDefault();
    else if(this.space&&!this.nativeSpace&&!c.dialogOpen()){e.preventDefault();c.command('pause');}
    this.space=false;
   }
   this.panKeys.up(e);
  });
  window.addEventListener('blur',()=>{this.space=false;this.panKeys.clear();this.gesture.down=null;c.blur();});
 }
 bindVisibility(){document.addEventListener('visibilitychange',()=>{if(document.hidden){this.space=false;this.panKeys.clear();this.callbacks.hidden();}});}
 panFrame(dt:number){if(!this.panKeys.size)return;if(this.callbacks.dialogOpen()){this.panKeys.clear();this.space=false;return;}const {dx,dy}=this.panKeys.direction();if(!dx&&!dy)return;const camera=this.callbacks.camera(),sp=420*dt;this.callbacks.pan({x:camera.x+dx*sp,y:camera.y+dy*sp});}
}

export function bindCelebrationInput(canvas:HTMLCanvasElement,state:()=>{active:boolean;moving:boolean},skip:()=>void){
 window.addEventListener('pointerdown',e=>{if(!state().active)return;const moving=state().moving;skip();if(moving&&e.target===canvas){e.stopPropagation();e.preventDefault();}},{capture:true});
 window.addEventListener('wheel',()=>{if(state().active)skip();},{capture:true,passive:true});
 window.addEventListener('keydown',e=>{if(!state().active||isModifier(e))return;skip();if(e.key==='Escape'){e.stopPropagation();e.preventDefault();}},{capture:true});
}
