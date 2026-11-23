import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { City, type Building } from './core';
import { project, orderBuildings, viewDepth, viewFootprint, type Camera } from './camera';
import { ArtCache, artKey, isSeamlessPlot, plotMaskOf, INK, mix } from './art';
import { ROAD_REACH, type SimState, type Analysis } from './sim';
import { trashRatio, trashSource } from './garbage';
import { buildingAccess, roadAccess } from './traffic';
import { streetsOf, NAME_ZOOM } from './names';
import { Growth, advanceRise, SETTLE_END } from './growth';
import { APPEAR_MS, appearanceScale } from './appearance';
import { UndergroundView } from './metroui';
import { Vehicles } from './vehicles';
import { Pedestrians, drawLifeWalker, type LifeWalker } from './pedestrians';
import { type Season } from './seasons';
import { Festive } from './festive';
import { Fades } from './transitions';

export type Shown={sprite:Sprite;flag:Sprite|null;flags:Texture[]|null;lit:Sprite|null;key:string;bx:number;by:number;h:number};
export const brighten=(c:number,k:number)=>{const m=(s:number)=>Math.round(((c>>s)&255)*(1-k)+255*k);return m(16)<<16|m(8)<<8|m(0);};
export const SCENE=[0xfdfaf3,0xf7f2e6],hexs=(n:number)=>'#'+n.toString(16).padStart(6,'0');
export const mul=(a:number,b:number)=>{const m=(s:number)=>Math.round(((a>>s)&255)*((b>>s)&255)/255);return m(16)<<16|m(8)<<8|m(0);};

type SceneView={
 readonly underground:UndergroundView;
 readonly groundLayer:Container;
 readonly lampLayer:Container;
 readonly trashBags:Graphics;
 readonly cars:Graphics;
 readonly trainLayer:Graphics;
 readonly objects:Container;
 readonly streetLayer:Container;
 readonly fx:Graphics;
 readonly vehicles:Vehicles;
 readonly pedestrians:Pedestrians;
 readonly festive:Festive;
 readonly reducedMotion:MediaQueryList;
 readonly glow:number;
 readonly growth:Growth;
 readonly landed:Set<number>;
 readonly born:Map<number, number>;
 readonly cache:ArtCache;
 readonly sim:SimState;
 readonly city:City;
 readonly analysis:Analysis | null;
 readonly camera:Camera;
 readonly sprites:Map<number, Shown>;
 ordered:Building[];
 readonly season:Season;
 readonly tint:number;
 readonly night:number;
 readonly numberDuration:number;
};
type SceneActions={
 facadeOf:() => boolean;
 visibleBounds:() => { x0: number; x1: number; y0: number; y1: number; };
};
export function Scene(view:SceneView,actions:SceneActions){
 const iso=(x:number,y:number,z?:number)=>project(view.camera.facing)(x,y,z);
 const depth=(x:number,y:number)=>viewDepth(x,y,view.camera.facing??0);
 let transitionMs=0,lastSeason=view.season,needsPrune=false;
 const fades=new Fades<number>(),old=new Map<number,Shown>(),blending=new Map<number,number>();
 const destroy=(s:Shown)=>{s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();};
 const prune=()=>{view.cache.retain(new Set([...view.sprites.values(),...old.values()].map(s=>s.key)));needsPrune=false;};
 const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
 // Visible buildings back to front; each may carry a bunting sprite and a night-window sprite drawn right above it.
 // Visible buildings back to front. The full order is sorted once per city change; panning only filters it.
 let cityVersion=0,objectsKey='',sortedKey='',sortedAll:Building[]=[];
 const lookOf=(b:Building)=>b.kind==='station'?{...b,railAxis:(b.x===0||b.x+b.w===view.city.size?'x':'y') as 'x'|'y'}:isSeamlessPlot(b.kind)?{...b,plotMask:plotMaskOf(view.city,b)}:b;
 function updateObjects(){
  const previousSeason=lastSeason,seasonChanged=lastSeason!==view.season;lastSeason=view.season;
  for(const [id,s]of old)if(!view.sprites.has(id)||view.sprites.get(id)!.sprite.destroyed)fades.finish(id);
  const facing=view.camera.facing??0,b=actions.visibleBounds(),key=`${b.x0},${b.y0},${b.x1},${b.y1}|${cityVersion}|${view.season}|${facing}|${view.night>0||view.glow>0}`;
  if(key===objectsKey){applyLight();return;}objectsKey=key;
  if(sortedKey!==`${cityVersion}|${view.season}|${facing}`){sortedKey=`${cityVersion}|${view.season}|${facing}`;
   // Footprint-centre order (core.ts drawOrder), checked for squares through 8×8 in tests/occlusion.test.ts; other large rectangles unsupported.
   sortedAll=orderBuildings([...view.city.buildings.values()],facing);
   for(const [id,s]of view.sprites){
    const bb=view.city.buildings.get(id);
    if(bb&&artKey(lookOf(bb),view.season,actions.facadeOf(),view.camera.facing)===s.key)continue;
    fades.finish(id);
    if(bb&&seasonChanged&&transitionMs>0&&artKey(lookOf(bb),previousSeason,actions.facadeOf(),view.camera.facing)===s.key&&bb.x+bb.w>=b.x0&&bb.x<=b.x1&&bb.y+bb.d>=b.y0&&bb.y<=b.y1){
     if(!s.lit){const lit=view.cache.lit(lookOf(bb),previousSeason,actions.facadeOf(),view.camera.facing);if(lit){const p=iso(bb.x,bb.y);s.lit=new Sprite(lit.texture);s.lit.position.set(p.x+lit.x,p.y+lit.y);}}
     old.set(id,s);
    }else destroy(s);
    view.sprites.delete(id);
   }
   // Season / city change drops old art keys; keep only textures still referenced by remaining sprites (#29).
   prune();}
  view.ordered=[];
  for(const e of sortedAll)if(e.x+e.w>=b.x0&&e.x<=b.x1&&e.y+e.d>=b.y0&&e.y<=b.y1)view.ordered.push(e);
  const list:Sprite[]=[];
  for(const bd of view.ordered){
   let s=view.sprites.get(bd.id);
   if(!s||(!s.lit&&(view.night>0||view.glow>0))){
    const o=iso(bd.x,bd.y),look=lookOf(bd);
    if(!s){const art=view.cache.get(look,view.season,actions.facadeOf(),view.camera.facing);s={sprite:new Sprite(art.texture),flag:null,flags:null,lit:null,key:artKey(look,view.season,actions.facadeOf(),view.camera.facing),bx:o.x+art.x,by:o.y+art.y,h:art.texture.height};s.sprite.position.set(o.x+art.x,o.y+art.y);
     if(art.flags){s.flags=[art.flags[0].texture,art.flags[1].texture];s.flag=new Sprite(s.flags[0]);s.flag.position.set(o.x+art.flags[0].x,o.y+art.flags[0].y);}view.sprites.set(bd.id,s);}
    if(!s.lit&&(view.night>0||view.glow>0)){const lit=view.cache.lit(look,view.season,actions.facadeOf(),view.camera.facing);if(lit){s.lit=new Sprite(lit.texture);s.lit.position.set(o.x+lit.x,o.y+lit.y);}}
   }
   const previous=old.get(bd.id);
   if(previous){
    list.push(previous.sprite);if(previous.flag)list.push(previous.flag);if(previous.lit)list.push(previous.lit);
    if(!blending.has(bd.id)){blending.set(bd.id,0);fades.start(bd.id,transitionMs,a=>blending.set(bd.id,a),()=>{destroy(previous);old.delete(bd.id);blending.delete(bd.id);needsPrune=true;});}
   }
   list.push(s.sprite);if(s.flag)list.push(s.flag);if(s.lit)list.push(s.lit);
  }
  const kids=view.objects.children;
  if(kids.length!==list.length||list.some((v,i)=>kids[i]!==v)){view.objects.removeChildren();if(list.length)view.objects.addChild(...list);}
  applyLight();
 }
 // Per-frame light: tint the daytime art, fade lit windows in by night, flutter bunting when zoomed in.
 let litShown=false;
 // Buildings that appeared in the last simulation tick rise from the ground over about one tick.
 // Walkers stand up to ~15px tall, so drawn flat under the buildings (like cars) a lawn or wall behind them hides their bodies.
 // Each frame they are slotted into the building order by the same depth key as the building sort, one Graphics per gap.
 const walkerPool:Graphics[]=[];
 function lifeWalkers(){return view.pedestrians.walkers.filter(w=>{const p=iso(w.x,w.y),x=view.camera.x+p.x*view.camera.zoom,y=view.camera.y+p.y*view.camera.zoom;return x>=0&&x<=innerWidth&&y>=20&&y<=innerHeight;});}
 function placeWalkers(){
  for(const g of walkerPool){g.clear();g.parent?.removeChild(g);}
  const spots:LifeWalker[]=[...view.vehicles.walkers,...lifeWalkers()].sort((a,b)=>depth(a.x,a.y)-depth(b.x,b.y));if(!spots.length)return;
  const keys=view.ordered.map(b=>depth(b.x+b.w/2,b.y+b.d/2));
  for(let start=0,used=0;start<spots.length;used++){
   const walkerDepth=depth(spots[start].x,spots[start].y);let lo=0,hi=keys.length;
   while(lo<hi){const m=(lo+hi)>>1;if(keys[m]<=walkerDepth)lo=m+1;else hi=m;}
   const limit=lo<keys.length?keys[lo]:Infinity;let end=start+1;while(end<spots.length&&depth(spots[end].x,spots[end].y)<limit)end++;
   const g=walkerPool[used]??(walkerPool[used]=new Graphics());g.tint=view.tint;
   for(let k=start;k<end;k++)drawLifeWalker(g,spots[k],project(view.camera.facing));
   const id=lo<view.ordered.length?view.ordered[lo].id:undefined;
   const next=id===undefined?undefined:(old.get(id)??view.sprites.get(id))?.sprite;
   if(next?.parent===view.objects)view.objects.addChildAt(g,view.objects.getChildIndex(next));else view.objects.addChild(g);
   start=end;
  }
 }
 // A building touched down (growth.ts): dust along its front edges, its signs flash if it is a shop, a tree sways. Only when
 // zoomed in enough to see it; the caps in growth.ts keep a burst of growth cheap.
 function landing(bd:Building){
  if(view.camera.zoom<.45||view.reducedMotion.matches)return;
  const o=iso(bd.x,bd.y),art=view.cache.get(lookOf(bd),view.season,actions.facadeOf(),view.camera.facing);
  const box=viewFootprint(bd,view.camera.facing??0),p=project();
  view.growth.land([p(box.x,box.y+box.d),p(box.x+box.w,box.y+box.d),p(box.x+box.w,box.y)],art.signs.map(p=>({x:o.x+p.x,y:o.y+p.y})));
  if(bd.kind==='tree')view.growth.plant(bd.id,performance.now());
 }

 function applyLight(ms=performance.now()){
  view.groundLayer.tint=view.tint;view.cars.tint=view.tint;view.trainLayer.tint=view.tint;view.fx.tint=view.tint;view.lampLayer.alpha=view.night;view.festive.ground.tint=view.tint;view.festive.air.tint=view.tint;view.festive.glow.alpha=view.night;view.festive.glow.visible=view.night>0;
  // A celebration's flash (#83) also brightens the bunting toward its daytime colour and sets it waving at every zoom.
  const flutter=view.camera.zoom>=.45||view.glow>0,rate=view.glow>0?7:2.2,now=ms/1000,flagTint=view.glow>0?brighten(view.tint,Math.min(1,view.glow)):view.tint;
  const swaying=view.growth.swayCount>0;
  for(const bd of view.ordered){const s=view.sprites.get(bd.id);if(!s)continue;s.sprite.tint=view.tint;s.sprite.alpha=view.underground.on&&bd.kind!=='metrostation'?.12:1;
   let grow=1,up=true;const t0=view.born.get(bd.id);
   if(t0!==undefined&&bd.kind==='home'){
    grow=appearanceScale(ms-t0);up=ms-t0>=APPEAR_MS;
    if(up){view.born.delete(bd.id);view.landed.delete(bd.id);landing(bd);}
   }else if(t0!==undefined){const u=(ms-t0)/view.numberDuration;
    grow=advanceRise(bd.id,u,view.born,view.landed,()=>landing(bd));up=u>=SETTLE_END;
   }
   if(t0!==undefined||s.sprite.scale.x!==1||s.sprite.scale.y!==1){
    s.sprite.scale.set(bd.kind==='home'?grow:1,Math.max(.05,grow));
    const base=bd.kind==='home'?iso(bd.x+bd.w/2,bd.y+bd.d/2):{x:s.bx,y:s.by+s.h};
    s.sprite.x=s.bx+(base.x-s.bx)*(1-s.sprite.scale.x);
    s.sprite.y=s.by+(base.y-s.by)*(1-s.sprite.scale.y);
   }
   if(swaying&&bd.kind==='tree'){const a=view.growth.lean(bd.id,ms);if(a||s.sprite.skew.x){s.sprite.skew.x=a;s.sprite.x=s.bx-Math.sin(a)*s.h;}}
   if(s.flag){s.flag.alpha=view.underground.on&&bd.kind!=='metrostation'?.12:1;s.flag.visible=up;s.flag.tint=flagTint;const f=flutter?((now*rate+bd.id*.37)|0)%2:0;if(s.flag.texture!==s.flags![f])s.flag.texture=s.flags![f];}
   if(s.lit)s.lit.alpha=up?Math.max(view.night,view.glow)*(view.underground.on&&bd.kind!=='metrostation'?.12:1):0;}
  for(const [id,previous]of old){const s=view.sprites.get(id);if(!s)continue;
   previous.sprite.tint=view.tint;previous.sprite.alpha=s.sprite.alpha;
   previous.sprite.position.set(previous.bx+s.sprite.x-s.bx,previous.by+s.sprite.y-s.by);previous.sprite.scale.copyFrom(s.sprite.scale);previous.sprite.skew.copyFrom(s.sprite.skew);
   if(previous.flag){previous.flag.tint=flagTint;previous.flag.alpha=s.flag?.alpha??1;previous.flag.visible=s.flag?.visible??true;if(previous.flags)previous.flag.texture=previous.flags[flutter?((now*rate+id*.37)|0)%2:0];}
   if(previous.lit)previous.lit.alpha=s.lit?.alpha??view.night;
   const a=blending.get(id)??0;s.sprite.alpha*=a;if(s.flag)s.flag.alpha*=a;if(s.lit)s.lit.alpha*=a;
  }
  if(view.born.size){const visible=new Set(view.ordered.map(b=>b.id));
   for(const [id,t0] of view.born)if(!visible.has(id)&&ms-t0>=Math.max(APPEAR_MS,view.numberDuration*SETTLE_END)){view.born.delete(id);view.landed.delete(id);}}
 }


 let sceneTint=-1;
 function paintSky(){if(sceneTint===view.tint)return;sceneTint=view.tint;$('#scene').style.background=`radial-gradient(ellipse at 52% 53%,${hexs(mul(SCENE[0],view.tint))} 0,${hexs(mul(SCENE[1],mix(view.tint,0xffffff,.1)))} 75%)`;}

 // Street names (#81) sit on the road surface and only appear when zoomed in close. Rebuilt when the roads or a rename change.
 let streetPaint={key:'',texts:[] as Text[]};
 const STREET_FONT=['Source Han Serif SC','Noto Serif SC','Songti SC','Hiragino Mincho ProN','serif'];
 function paintStreetNames(force=false){
  const show=view.camera.zoom>=NAME_ZOOM;view.streetLayer.visible=show;if(!show)return;
  const key=`${cityVersion}|${view.camera.facing??0}|${view.sim.streets.map(p=>p.at+p.axis+p.name).join(',')}`;
  if(!force&&key===streetPaint.key)return;
  for(const t of streetPaint.texts)t.destroy();view.streetLayer.removeChildren();streetPaint={key,texts:[]};
  const map=streetsOf(view.city,view.sim.streets),style={fontFamily:STREET_FONT,fontSize:13,fill:INK,align:'center' as const,fontWeight:'500' as const};
  for(const s of map.list){
   const mid=s.axis==='x'?(s.y0+s.y1+1)/2:(s.x0+s.x1+1)/2, len=(s.axis==='x'?s.x1-s.x0:s.y1-s.y0)+1;
   const vector=iso(s.axis==='x'?1:0,s.axis==='y'?1:0);
   const angle=Math.atan2(vector.y*Math.sign(vector.x),Math.abs(vector.x));
   const spots:number[]=[];
   if(len<8)spots.push((s.axis==='x'?s.x0+s.x1:s.y0+s.y1)/2);
   else for(let t=4;t<len-1;t+=12)spots.push((s.axis==='x'?s.x0:s.y0)+t);
   for(const a of spots){
    const p=s.axis==='x'?iso(a+.5,mid):iso(mid,a+.5);
    const t=new Text({text:s.name,style});t.anchor.set(.5,.5);t.position.set(p.x,p.y);t.rotation=angle;t.alpha=.55;
    view.streetLayer.addChild(t);streetPaint.texts.push(t);
   }
  }
 }
 let trashRoads:{version:number;access:Int32Array}|null=null;
 function paintTrashBags(){
  view.trashBags.clear();view.trashBags.visible=!view.underground.on;if(!view.analysis||view.camera.zoom<.4)return;
  if(trashRoads?.version!==cityVersion)trashRoads={version:cityVersion,access:roadAccess(view.city,ROAD_REACH)};
  for(const b of view.ordered){
   if(!trashSource(b)||trashRatio(b)<.08)continue;
   const road=buildingAccess(view.city,b,trashRoads.access);if(road<0)continue;
   const x=road%view.city.size+.5,y=Math.floor(road/view.city.size)+.5,dx=b.x+b.w/2-x,dy=b.y+b.d/2-y,len=Math.hypot(dx,dy)||1;
   for(let k=0;k<Math.ceil(trashRatio(b)*3);k++){const p=iso(x+dx/len*.35+k*.13,y+dy/len*.35-k*.13);view.trashBags.ellipse(p.x,p.y-3,4,4).fill(0x536d67).stroke({color:INK,width:.7});view.trashBags.circle(p.x,p.y-7,1.4).fill(0xd1d9bc);}
  }
 }
 return {
  set transitionMs(ms:number){transitionMs=ms;},
  get activeFades(){return fades.size;},
  transitionFrame(dt:number){fades.update(dt);if(needsPrune)prune();},
  finishTransitions(){fades.finishAll();if(needsPrune)prune();applyLight();},
  updateObjects,
  get cityVersion(){return cityVersion;},set cityVersion(value){cityVersion=value;},
  applyLight,
  get litShown(){return litShown;},set litShown(value){litShown=value;},
  lifeWalkers,
  placeWalkers,
  paintSky,
  get streetPaint(){return streetPaint;},set streetPaint(value){streetPaint=value;},
  paintStreetNames,
  paintTrashBags
 };
}
