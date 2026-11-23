export class Fades<T> {
 private active=new Map<T,{elapsed:number;duration:number;finish:()=>void;paint:(alpha:number)=>void}>();
 start(key:T,duration:number,paint:(alpha:number)=>void,finish:()=>void){
  this.finish(key);
  if(duration<=0){paint(1);finish();return;}
  this.active.set(key,{elapsed:0,duration,paint,finish});paint(0);
 }
 finish(key:T){const f=this.active.get(key);if(f){this.active.delete(key);f.paint(1);f.finish();}}
 finishAll(){for(const key of this.active.keys())this.finish(key);}
 update(dt:number){for(const [key,f]of this.active){f.elapsed+=Math.max(0,dt)*1000;f.paint(Math.min(1,f.elapsed/f.duration));if(f.elapsed>=f.duration)this.finish(key);}}
 get size(){return this.active.size;}
}

export class LayerFade<T extends string> {
 displayed:T;
 target:T;
 alpha=0;
 dim=1;
 scale=1;
 private dimFrom=1;
 private dimElapsed=0;
 constructor(private none:T,private dimOf:(layer:T)=>number){this.displayed=this.target=none;}
 select(layer:T){
  if(layer!==this.target){this.target=layer;this.dimFrom=this.dim;this.dimElapsed=0;}
  if(this.scale<=0)this.update(0);
 }
 update(dt:number){
  let ms=Math.max(0,dt)*1000;
  if(this.scale<=0){this.displayed=this.target;this.alpha=this.target===this.none?0:1;this.dim=this.dimOf(this.target);return;}
  this.dimElapsed+=ms;
  this.dim=this.dimFrom+(this.dimOf(this.target)-this.dimFrom)*Math.min(1,this.dimElapsed/(200*this.scale));
  if(this.displayed!==this.target){
   const used=Math.min(ms,this.alpha*150*this.scale);
   this.alpha=Math.max(0,this.alpha-used/(150*this.scale));ms-=used;
   if(this.alpha<1e-9)this.alpha=0;
   if(this.alpha===0)this.displayed=this.target;
  }
  if(this.displayed===this.target)this.alpha=this.target===this.none?0:Math.min(1,this.alpha+ms/(200*this.scale));
 }
}
