import { iso, TERRACE_PX, rampSlope, type Building, type City, type Point } from './core';
import { project, unproject, viewFootprint, type Camera } from './camera';
import { heightOf } from './art';
import type { DepthItem } from './depth';
import { PanKeys, isModifier, isTypingTarget } from './keys';
import { GamepadInput, PAD, gamepadOverlay, tileCenter } from './gamepad';

/** A discrete mouse-wheel notch (or a line/page delta). Trackpad pixel streams and ctrl-pinch stay direct. */
export function isMouseWheel(e:{deltaY:number;deltaMode:number;ctrlKey:boolean}){
 if(e.ctrlKey)return false;
 if(e.deltaMode!==0)return true;
 return Math.abs(e.deltaY)>=40;
}
export function screenWorld(camera:Camera,x:number,y:number){return {x:(x-camera.x)/camera.zoom,y:(y-camera.y)/camera.zoom};}
export function mapPoint(camera:Camera,x:number,y:number,city?:City){
 const w=screenWorld(camera,x,y);
 if(city){
  for(let s=2;s>=0;s--){
   const p=unproject(w.x,w.y+s*TERRACE_PX,camera.facing),tx=Math.floor(p.x),ty=Math.floor(p.y);
   if(city.inside(tx,ty)&&city.step(tx,ty)===s&&!rampSlope(city,tx,ty))return p;
   if(s>0){
    const q0=unproject(w.x,w.y+(s-1)*TERRACE_PX,camera.facing),q1=p;
    for(const u of [.85,.5,.15]){
     const rx=Math.floor(q0.x+(q1.x-q0.x)*u),ry=Math.floor(q0.y+(q1.y-q0.y)*u);
     if(!city.inside(rx,ry)||city.step(rx,ry)!==s-1)continue;
     const sl=rampSlope(city,rx,ry);if(!sl)continue;
     const rampU=(q:Point)=>sl.dx>0?q.x-rx:sl.dx<0?rx+1-q.x:sl.dy>0?q.y-ry:ry+1-q.y;
     const u0=rampU(q0),u1=rampU(q1),den=1-u1+u0;
     if(Math.abs(den)<1e-6)continue;
     const t=u0/den;if(t<-1e-4||t>1+1e-4)continue;
     const tc=Math.max(0,Math.min(1,t)),q={x:q0.x+(q1.x-q0.x)*tc,y:q0.y+(q1.y-q0.y)*tc};
     if(Math.floor(q.x)===rx&&Math.floor(q.y)===ry)return q;
    }
   }
  }
 }
 return unproject(w.x,w.y,camera.facing);
}
export function cell(camera:Camera,x:number,y:number,city?:City){const p=mapPoint(camera,x,y,city);return {x:Math.floor(p.x),y:Math.floor(p.y)};}
export function hitBuilding(camera:Camera,ordered:readonly (Building|DepthItem)[],x:number,y:number,city?:City){const p=screenWorld(camera,x,y),f=camera.facing??0;for(let i=ordered.length-1;i>=0;i--){const item=ordered[i];
 if('building' in item&&(p.x<item.left||p.x>=item.right))continue;
 const b='building' in item?item.building:item,ez=city?city.elev(b.x,b.y):0;
 if(b.kind==='tree'||b.kind==='decor'){
  const o=project(f)(b.x+.5,b.y+.5,ez),dx=p.x-o.x,dy=p.y-o.y;
  if(b.kind==='tree'?Math.abs(dx)<24&&dy>-71&&dy<4:Math.abs(dx)<30&&dy>-46&&dy<16)return b;
  continue;
 }
 const box=f?viewFootprint(b,f):b,o=iso(box.x,box.y,ez),lx=p.x-o.x,ly=p.y-o.y;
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
 private pointers=new Map<number,Point>();
 private multiTouch=false;
 private pinch:{mid:Point;distance:number;zoom:number}|null=null;
 get pinching(){return this.multiTouch;}
 get active(){return this.down!==null||this.multiTouch;}
 start(e:Pointer,camera:Camera,pan:boolean){if(e.button>2)return false;this.down={x:e.clientX,y:e.clientY,cx:camera.x,cy:camera.y,pan,button:e.button};this.moved=false;return true;}
 move(e:Pick<Pointer,'clientX'|'clientY'>){if(!this.down)return;const dx=e.clientX-this.down.x,dy=e.clientY-this.down.y;if(Math.hypot(dx,dy)>5)this.moved=true;if(this.down.pan)return {x:this.down.cx+dx,y:this.down.cy+dy};}
 release(space:boolean):Release|undefined {if(!this.down)return;const {pan,button}=this.down;this.down=null;return {pan,button,moved:this.moved,space};}
 private touchPair(){const [a,b]=this.pointers.values();return {mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.hypot(b.x-a.x,b.y-a.y)};}
 touchStart(id:number,p:Point,zoom:number){
  this.pointers.set(id,p);
  if(this.pointers.size!==2)return false;
  const starting=!this.multiTouch;
  this.down=null;this.multiTouch=true;this.pinch={...this.touchPair(),zoom};
  return starting;
 }
 touchMove(id:number,p:Point){
  if(!this.pointers.has(id))return;
  this.pointers.set(id,p);
  if(!this.pinch)return;
  const {mid,distance}=this.touchPair(), prev=this.pinch.mid;
  this.pinch.mid=mid;
  if(!this.pinch.distance&&distance)this.pinch.distance=distance;
  return {mid,dx:mid.x-prev.x,dy:mid.y-prev.y,zoom:this.pinch.distance?this.pinch.zoom*distance/this.pinch.distance:this.pinch.zoom};
 }
 touchEnd(id:number,zoom:number){
  if(!this.pointers.delete(id))return;
  this.pinch=this.pointers.size>=2?{...this.touchPair(),zoom}:null;
  if(!this.pointers.size)this.multiTouch=false;
 }
 reset(){this.down=null;this.pointers.clear();this.multiTouch=false;this.pinch=null;}
}
export type KeyCommand='undo'|'redo'|'debug'|'escape'|'sound'|'ui'|'underground'|'grid'|'pause'|'rotate-left'|'rotate-right'|'eyedropper';
type InputCallbacks={
 camera:()=>Camera; city?:()=>City|undefined; panMode:()=>boolean; dragMode:()=>boolean; dialogOpen:()=>boolean; toolCount:number;
 pointer:(p:Point)=>void; pan:(p:Point,moved:boolean,timeStamp?:number)=>void; hover:(p:Point,screen:Point)=>void;
 dragStart:(p:Point)=>void; release:(p:Point,screen:Point,gesture:Release,alt:boolean)=>void;
 cancel:()=>void; leave:()=>void; blur:()=>void; hidden:()=>void;
 zoom:(value:number,x:number,y:number,dx?:number,dy?:number,smooth?:boolean)=>void; command:(command:KeyCommand)=>void; tool:(index:number)=>void;
 interrupt?:()=>void;
};
export class Input {
 readonly gesture=new PointerGesture();
 readonly panKeys=new PanKeys();
 space=false;
 // Held X shows through tall buildings in front of the cursor (scene.ts).
 xray=false;
 private spaceDragged=false;
 private nativeSpace=false;
 private primary:number|null=null;
 private primaryType='';
 private gamepad=new GamepadInput();
 constructor(private callbacks:InputCallbacks){}
 private resetPointer(){this.primary=null;this.gesture.reset();}
 bindGamepad(canvas:HTMLCanvasElement,currentTool:()=>number,blocked:()=>boolean){
  const c=this.callbacks, overlay=()=>gamepadOverlay(canvas.closest<HTMLElement>('#app')!);
  let ui:ReturnType<typeof overlay>|undefined, raw:Point|null=null, shown:Point|null=null, tile:Point|null=null;
  let press:{start:Point;pan:boolean;drag:boolean;moved:boolean}|null=null;
  const cancel=()=>{if(press?.drag)c.cancel();press=null;};
  const clear=()=>{if(!raw)return;cancel();raw=shown=tile=null;ui?.hide();c.leave();};
  for(const event of ['pointermove','pointerdown','keydown','wheel','blur'])window.addEventListener(event,clear,{capture:true,passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
  return (dt:number)=>{
   const pad=this.gamepad.poll();
   if(!pad){clear();return;}
   if(!raw&&!pad.active)return;
   if(document.hidden||!document.hasFocus()||this.gesture.active){clear();return;}
   const confirmation=document.querySelector('#confirm-dialog[open]');
   if(confirmation){
    clear();
    if(pad.pressed(PAD.cancel)){
     confirmation.querySelector<HTMLButtonElement>('[data-choice="cancel"]')?.click();
     return;
    }
    const activate=pad.pressed(PAD.confirm);
    const next=pad.pressed(PAD.right)||pad.pressed(PAD.down), previous=pad.pressed(PAD.left)||pad.pressed(PAD.up);
    if(activate||next!==previous){
     const buttons=Array.from(confirmation.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
     const focused=buttons.findIndex(button=>button===document.activeElement);
     if(activate)buttons[Math.max(0,focused)]?.click();
     else if(buttons.length){
      const index=focused<0?(next?0:buttons.length-1):(focused+(next?1:-1)+buttons.length)%buttons.length;
      const button=buttons[index];
      button.focus({focusVisible:true} as FocusOptions);
      if(document.activeElement===button&&!button.classList.contains('gamepad-focus')){
       button.classList.add('gamepad-focus');
       button.addEventListener('blur',()=>button.classList.remove('gamepad-focus'),{once:true});
      }
     }
    }
    return;
   }
   if(blocked()||document.querySelector('dialog[open]')){clear();return;}
   const {left,right}=pad;
   raw??={x:innerWidth/2,y:innerHeight/2};
   if(right.x||right.y){
    const camera=c.camera();
    if(pad.zoom){if(right.y)c.zoom(camera.zoom*Math.exp(-right.y*1.8*dt),raw.x,raw.y);}
    else c.pan({x:camera.x-right.x*420*dt,y:camera.y-right.y*420*dt},true);
   }
   raw={x:Math.max(0,Math.min(innerWidth-1,raw.x+left.x*360*dt)),y:Math.max(0,Math.min(innerHeight-1,raw.y+left.y*360*dt))};
   const cxl=pad.pressed(PAD.cancel), step=Number(pad.pressed(PAD.next))-Number(pad.pressed(PAD.previous));
   if(cxl){if(press?.drag)cancel();else{cancel();c.command('escape');}}
   else if(step){cancel();c.tool((currentTool()+step+c.toolCount)%c.toolCount);}
   const camera=c.camera(),city=c.city?.(),picked=cell(camera,raw.x,raw.y,city),screen=tileCenter(camera,picked,city);
   const changed=!tile||picked.x!==tile.x||picked.y!==tile.y;
   if(press&&(press.start.x!==picked.x||press.start.y!==picked.y))press.moved=true;
   if(cxl||step||changed||!shown||shown.x!==screen.x||shown.y!==screen.y){
    tile=picked;shown=screen;
    (ui??=overlay()).show(screen);c.pointer(screen);c.hover(picked,screen);
   }
   if(cxl||step)return;
   if(pad.pressed(PAD.confirm)&&document.elementFromPoint(screen.x,screen.y)===canvas){
    const pan=c.panMode(),drag=!pan&&c.dragMode();
    press={start:picked,pan,drag,moved:false};
    if(drag)c.dragStart(picked);
   }
   if(press&&pad.released(PAD.confirm)){
    const {pan,moved}=press;
    if(document.elementFromPoint(screen.x,screen.y)===canvas){press=null;c.release(picked,screen,{pan,button:0,moved,space:false},false);}
    else {cancel();c.hover(picked,screen);}
   }
  };
 }
 bindPointer(canvas:HTMLCanvasElement){const c=this.callbacks;
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('pointerdown',e=>{
   if(e.button>2)return;
   c.interrupt?.();
   if(e.pointerType==='touch'){
    if(this.primary!==null&&this.primaryType!=='touch')return;
    canvas.setPointerCapture(e.pointerId);
    if(this.gesture.touchStart(e.pointerId,{x:e.clientX,y:e.clientY},c.camera().zoom)){this.primary=null;c.cancel();c.leave();}
    if(this.gesture.pinching)return;
   }else if(this.primary!==null||this.gesture.pinching)return;
   else canvas.setPointerCapture(e.pointerId);
   this.primary=e.pointerId;this.primaryType=e.pointerType;
   if(this.space)this.spaceDragged=true;
   const pan=this.space||e.button!==0||c.panMode();
   this.gesture.start(e,c.camera(),pan);
   if(!pan&&c.dragMode())c.dragStart(cell(c.camera(),e.clientX,e.clientY,c.city?.()));
  });
  canvas.addEventListener('pointermove',e=>{
   const screen={x:e.clientX,y:e.clientY};
   if(e.pointerType==='touch'){
    const pinch=this.gesture.touchMove(e.pointerId,screen);
    if(pinch)c.zoom(pinch.zoom,pinch.mid.x,pinch.mid.y,pinch.dx,pinch.dy);
    if(e.pointerId!==this.primary)return;
   }
   if(this.gesture.pinching||this.primary!==null&&e.pointerId!==this.primary)return;
   c.pointer(screen);const pan=this.gesture.move(e);if(pan)c.pan(pan,this.gesture.moved,e.timeStamp);c.hover(cell(c.camera(),e.clientX,e.clientY,c.city?.()),screen);
  });
  const finish=(e:PointerEvent,commit:boolean)=>{
   if(e.pointerType==='touch')this.gesture.touchEnd(e.pointerId,c.camera().zoom);
   if(e.pointerId!==this.primary)return;
   this.primary=null;
   const release=this.gesture.release(this.space);
   if(!commit)c.cancel();
   else if(release)c.release(cell(c.camera(),e.clientX,e.clientY,c.city?.()),{x:e.clientX,y:e.clientY},release,e.altKey);
  };
  canvas.addEventListener('pointerup',e=>finish(e,true));
  canvas.addEventListener('pointercancel',e=>finish(e,false));
  canvas.addEventListener('lostpointercapture',e=>finish(e,true));
  canvas.addEventListener('pointerleave',()=>{if(!this.gesture.active)c.leave();});
  canvas.addEventListener('wheel',e=>{e.preventDefault();c.zoom(c.camera().zoom*Math.exp(-e.deltaY*.0012),e.clientX,e.clientY,0,0,isMouseWheel(e));},{passive:false});
 }
 bindKeyboard(){const c=this.callbacks;
  window.addEventListener('keydown',e=>{if(isModifier(e)){this.panKeys.clear();this.space=false;this.xray=false;}if(c.dialogOpen())return;
   if(isTypingTarget(e.target as HTMLElement|null)){if(e.key==='Escape')(e.target as HTMLElement).blur();return;}
   const scroller=e.target instanceof Element?e.target.closest('#line-diagnosis-details,#guide-body'):null,diagnosisScroll=!!scroller&&scroller.scrollHeight>scroller.clientHeight;
   if(diagnosisScroll&&e.code.startsWith('Arrow'))return;
   if(e.code==='Space'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    if(!e.repeat){this.space=true;this.spaceDragged=false;this.nativeSpace=diagnosisScroll||e.target instanceof HTMLButtonElement||e.target instanceof HTMLElement&&e.target.tagName==='SUMMARY';}
    if(!this.nativeSpace)e.preventDefault();
    return;
   }
   const k=e.key.toLowerCase();
   if(!e.altKey&&(e.ctrlKey||e.metaKey)&&k==='z'){e.preventDefault();c.command(e.shiftKey?'redo':'undo');return;}
   if(e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&k==='y'){e.preventDefault();c.command('redo');return;}
   if(e.key==='F3'){e.preventDefault();c.command('debug');return;}if(e.key==='Escape'){c.command('escape');return;}if(e.ctrlKey||e.metaKey||e.altKey)return;if(!(e.target instanceof HTMLInputElement)&&this.panKeys.down(e))e.preventDefault();if(k==='m')c.command('sound');if(k==='h'&&!e.repeat)c.command('ui');if(k==='u'&&!e.repeat)c.command('underground');if(k==='g')c.command('grid');if(k==='x')this.xray=true;if(k==='p')c.command('pause');
   if(k==='i'&&!e.repeat){e.preventDefault();c.command('eyedropper');}
   if((k==='q'||k==='e')&&!e.repeat){e.preventDefault();c.command(k==='q'?'rotate-left':'rotate-right');}const n=Number(e.key);if(n>=1&&n<=c.toolCount)c.tool(n-1);});
 }
 bindKeyRelease(){const c=this.callbacks;
  window.addEventListener('keyup',e=>{if(isTypingTarget(e.target as HTMLElement|null)){this.space=false;this.panKeys.up(e);return;}if(isModifier(e))this.space=false;
   if(isModifier(e)||e.code==='KeyX'||e.key.toLowerCase()==='x')this.xray=false;
   if(e.code==='Space'){
    if(this.space&&this.spaceDragged)e.preventDefault();
    else if(this.space&&!this.nativeSpace&&!c.dialogOpen()){e.preventDefault();c.command('pause');}
    this.space=false;
   }
   this.panKeys.up(e);
  });
  window.addEventListener('blur',()=>{this.space=false;this.xray=false;this.panKeys.clear();this.resetPointer();c.blur();});
 }
 bindVisibility(){document.addEventListener('visibilitychange',()=>{if(document.hidden){this.space=false;this.xray=false;this.panKeys.clear();if(this.gesture.active){this.resetPointer();this.callbacks.cancel();}this.callbacks.hidden();}});}
 panFrame(dt:number){if(!this.panKeys.size)return;if(this.callbacks.dialogOpen()){this.panKeys.clear();this.space=false;return;}const {dx,dy}=this.panKeys.direction();if(!dx&&!dy)return;const camera=this.callbacks.camera(),sp=420*dt;this.callbacks.pan({x:camera.x+dx*sp,y:camera.y+dy*sp},true);}
}

export function bindCelebrationInput(canvas:HTMLCanvasElement,state:()=>{active:boolean;moving:boolean},skip:()=>void){
 window.addEventListener('pointerdown',e=>{if(!state().active)return;const moving=state().moving;skip();if(moving&&e.target===canvas){e.stopPropagation();e.preventDefault();}},{capture:true});
 window.addEventListener('wheel',()=>{if(state().active)skip();},{capture:true,passive:true});
 window.addEventListener('keydown',e=>{if(!state().active||isModifier(e))return;skip();if(e.key==='Escape'){e.stopPropagation();e.preventDefault();}},{capture:true});
}
