import { shopLights } from './night';
import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { City, uniso, surfaceElev, type Building, type Point } from './core';
import { project, orderBuildings, viewDepth, viewFootprint, type Camera } from './camera';
import { ArtCache, BuildingSprite, artKey, hasFarArt, isSeamlessPlot, plotLooks, INK, mix, LIGHTHOUSE_LANTERN, type Caster, type PlotLook } from './art';
import { paintShadows } from './shadows';
import { drawPole, polesOf } from './poles';
import { skylineFloors } from './skyline';
import { waterfrontEdges } from './waterfront';
import { depthItems, depthSlot, transitDepthBounds, type DepthItem } from './depth';
import { ROAD_REACH, type SimState, type AnalysisView } from './sim';
import { trashRatio, trashSource } from './garbage';
import { buildingAccess, roadAccess } from './traffic';
import { streetsOf, NAME_ZOOM, type Street } from './names';
import { DistrictInk } from './districtview';
import { THRIVING_DAYS, shoppingClusters, type ShoppingCluster } from './shoppingstreet';
import { pedestrianFrontage } from './roads';
import { looksAbandoned } from './inspect';
import { Growth, advanceRise, SETTLE_END } from './growth';
import { APPEAR_MS, appearanceScale } from './appearance';
import { UndergroundView } from './metroui';
import { Vehicles, drawSurfaceTransit, surfaceTransitFootprint } from './vehicles';
import { Pedestrians, drawLifeWalker } from './pedestrians';
import { sunShadow, type Season } from './seasons';
import { Festive } from './festive';
import { Fades } from './transitions';
import { demolishPose, type CityMotion } from './citymotion';
import { XRay, hidesCell } from './xray';
import type { FollowSubject } from './followcam';
import { reflectedLight, shoreTiles, type WaterLight } from './waterfx';
import { chimneyActive } from './ambience';

export type Shown={sprite:BuildingSprite;flag:BuildingSprite|null;flags:Texture[]|null;lit:BuildingSprite|null;key:string;bx:number;by:number;h:number;chimneys:Point[];cast:Caster;far:boolean};
type TexturePixels={pixels:Uint8Array | Uint8ClampedArray;width:number;height:number};
export const brighten=(c:number,k:number)=>{const m=(s:number)=>Math.round(((c>>s)&255)*(1-k)+255*k);return m(16)<<16|m(8)<<8|m(0);};
export const SCENE=[0xfdfaf3,0xf7f2e6],hexs=(n:number)=>'#'+n.toString(16).padStart(6,'0');
export const mul=(a:number,b:number)=>{const m=(s:number)=>Math.round(((a>>s)&255)*((b>>s)&255)/255);return m(16)<<16|m(8)<<8|m(0);};

type SceneView={
 readonly underground:UndergroundView;
 readonly groundLayer:Container;
 readonly waterFxLayer:Graphics;
 readonly shadowLayer:Graphics;
 readonly lampLayer:Container;
 readonly trashBags:Graphics;
 readonly cars:Graphics;
 readonly trainLayer:Graphics;
 readonly objects:Container;
 readonly streetLayer:Container;
 readonly shoppingSigns:Container;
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
 readonly analysis:AnalysisView | null;
 readonly camera:Camera;
 readonly sprites:Map<number, Shown>;
 ordered:Building[];
 readonly season:Season;
 readonly tint:number;
 readonly night:number;
 readonly time:number;
 readonly rain:number;
 readonly cloud:number;
 readonly numberDuration:number;
 readonly cityMotion?:CityMotion;
};
type SceneActions={
 facadeOf:() => boolean;
 visibleBounds:() => { x0: number; x1: number; y0: number; y1: number; };
 // The cell to see through to (#233 B.3), or null when no build tool is aiming and X is not held; `skip` is a building to keep solid.
 xray:() => { cell: { x: number; y: number }; skip?: number } | null;
};
export function Scene(view:SceneView,actions:SceneActions){
 let districts:DistrictInk|undefined;
 const iso=(x:number,y:number,z?:number)=>project(view.camera.facing)(x,y,z);
 const depth=(x:number,y:number)=>viewDepth(x,y,view.camera.facing??0);
 const artSeason=(b:Building)=>view.cityMotion?.buildingSeason(b,view.season)??view.season;
 const ghostOf=(id:number)=>view.cityMotion?.departing.get(id)?.building;
 let transitionMs=0,lastSeason=view.season,needsPrune=false;
 const fades=new Fades<number>(),old=new Map<number,Shown>(),blending=new Map<number,number>();
 const destroy=(s:Shown)=>{s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();};
 const prune=()=>{view.cache.retain(new Set([...view.sprites.values(),...old.values()].map(s=>s.key)));needsPrune=false;};
 const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
 // Visible buildings back to front; each may carry a bunting sprite and a night-window sprite drawn right above it.
 // Visible buildings back to front. The full order is sorted once per city change; panning only filters it.
 let cityVersion=0,objectsKey='',sortedKey='',sortedAll:Building[]=[];
 let items:DepthItem[]=[],anchors:Sprite[][]=[],maxItemSpan=0;
 const slicedSprites=new Set<BuildingSprite>();
 let waterKey='',waterTime=0,snowLights:Festive['snowLights']|null=null;
 let shores:{id?:number; light:WaterLight; tiles:ReturnType<typeof shoreTiles>}[]=[];
 function onScreen(p:Point,margin=0){
  const {x,y,zoom}=view.camera,sx=x+p.x*zoom,sy=y+p.y*zoom;
  return sx>=-margin&&sx<=innerWidth+margin&&sy>=-margin&&sy<=innerHeight+margin;
 }
 function smokeSources(time:number){
  const sources:Point[]=[];
  for(const b of view.ordered){
   if(view.born.has(b.id)||!chimneyActive(b.kind,time,view.season))continue;
   for(const p of view.sprites.get(b.id)?.chimneys??[])if(onScreen(p,20))sources.push(p);
  }
  return sources;
 }
 function paintWater(dt:number){
  const g=view.waterFxLayer,{camera,city,night}=view;
  if(view.reducedMotion.matches)waterTime=0;else waterTime+=dt;
  g.visible=night>.1&&!view.underground.on;
  if(!g.visible)return;
  if(waterKey!==objectsKey||snowLights!==view.festive.snowLights){
   waterKey=objectsKey;snowLights=view.festive.snowLights;shores=[];
   const facing=camera.facing??0;
   for(const b of view.ordered){
    const lit=view.sprites.get(b.id)?.lit;if(!lit)continue;
    const tiles=shoreTiles(city,b,facing);if(!tiles.length)continue;
    const beam=b.kind==='lighthouse',lantern=LIGHTHOUSE_LANTERN,base=beam?iso(b.x+lantern.x,b.y+lantern.y):iso(b.x+b.w/2,b.y+b.d/2);
    const light=beam?{x:base.x,y:base.y-lantern.z}:{x:lit.x+lit.width/2,y:lit.y+lit.height/2};
    shores.push({id:b.id,light:{base,light,width:beam?24:lit.width,color:0xffd391,beam},tiles});
   }
   for(const {x,y} of snowLights){
    const tiles=shoreTiles(city,{x:Math.floor(x),y:Math.floor(y),w:1,d:1},facing);if(!tiles.length)continue;
    const base=iso(x,y);
    shores.push({light:{base,light:{x:base.x,y:base.y-4},width:12,color:0xffe9b5},tiles});
   }
  }
  g.clear();
  for(const {id,light,tiles} of shores){
   if(!onScreen(light.light,40))continue;
   const alpha=id===undefined?night:view.sprites.get(id)?.lit?.alpha??0;
   if(alpha>0)reflectedLight(g,light,tiles,waterTime,Math.min(night,alpha)*(night-.1)/.9);
  }
 }
 // Far art from zoom .42 down, back to full detail above .48 (#274); the gap keeps a zoom near the edge from rebaking every frame.
 let farArt=false,lodPending=false;
 const LOD_BAKES=24;
 // Skyline (#271): the floors a building is shown with. Refreshed from the land value at most every few seconds; a building
 // whose shown height changes gets new art. Picking and see-through use the same shown height (depthItems, hidesCell).
 let skyline=new Map<number,number>(),skylineFrom:AnalysisView|null=null,skylineCity:City|null=null,skylineAt=-Infinity,skylineVersion=0;
 const shown=(b:Building)=>{const k=skyline.get(b.id);return k?{...b,floors:b.floors+k}:b;};
 function refreshSkyline(){
  const a=view.analysis,now=performance.now();
  if(view.city!==skylineCity){skylineCity=view.city;skyline.clear();skylineFrom=null;skylineAt=-Infinity;skylineVersion++;}
  if(!a||a===skylineFrom||now-skylineAt<4000)return;
  skylineFrom=a;skylineAt=now;
  const next=skylineFloors(view.city,a.landValue);let changed=false;
  for(const [id,s] of view.sprites)if((next.get(id)??0)!==(skyline.get(id)??0)){destroy(s);view.sprites.delete(id);changed=true;}
  skyline=next;if(changed){skylineVersion++;needsPrune=true;}
 }
 const lookOf=(b:Building)=>farArt?{...plainLook(shown(b)),far:true}:plainLook(shown(b));
 const withVacant=(look:ReturnType<typeof baseLook>,b:Building)=>looksAbandoned(b,view.analysis??null,view.city.size)?{...look,vacant:true as const}:look;
 let plots={city:null as City|null,version:-1,looks:new Map<number,PlotLook>()};
 const plotLookOf=(b:Building)=>{if(plots.city!==view.city||plots.version!==cityVersion)plots={city:view.city,version:cityVersion,looks:plotLooks(view.city)};return plots.looks.get(b.id);};
 const baseLook=(b:Building)=>b.kind==='station'?{...b,railAxis:(b.x===0||b.x+b.w===view.city.size?'x':'y') as 'x'|'y'}:isSeamlessPlot(b.kind)?{...b,...plotLookOf(b)}:
  (b.kind==='shop'||b.kind==='mixed')&&pedestrianFrontage(view.city,b)?{...b,promenade:true}:
  (b.thrivingDays??0)>=THRIVING_DAYS&&streetLayout(false).fronts.has(b.id)?{...b,shoppingFront:true}:b;
 const plainLook=(b:Building)=>{
  const look=withVacant(baseLook(b),b);
  const waterfront=b.kind==='shop'||b.kind==='mixed'?waterfrontEdges(view.city,b.x,b.y,b.w,b.d,true):0;
  return waterfront?{...look,waterfront}:look;
 };
 function updateObjects(){
  const previousSeason=lastSeason,seasonChanged=lastSeason!==view.season;lastSeason=view.season;
  for(const id of old.keys())if(!view.sprites.has(id)||view.sprites.get(id)!.sprite.destroyed)fades.finish(id);
  if(view.camera.zoom<.42)farArt=true;else if(view.camera.zoom>.48)farArt=false;
  refreshSkyline();
  const facing=view.camera.facing??0,b=actions.visibleBounds(),orderKey=`${cityVersion}|${view.season}|${facing}|${view.cityMotion?.departing.size??0}`,key=`${b.x0},${b.y0},${b.x1},${b.y1}|${orderKey}|${farArt}|${skylineVersion}|${view.night>0||view.glow>0}`;
  if(key===objectsKey){if(view.cityMotion?.mixing&&view.ordered.some(bd=>{const s=view.sprites.get(bd.id);return !s||artKey(lookOf(bd),artSeason(bd),actions.facadeOf(),view.camera.facing)!==s.key;}))objectsKey='';else{applyLight();return;}}objectsKey=key;
  if(sortedKey!==orderKey){sortedKey=orderKey;
   const living=[...view.city.buildings.values()];
   if(view.cityMotion)for(const d of view.cityMotion.departing.values())if(!view.city.buildings.has(d.building.id))living.push(d.building);
   sortedAll=orderBuildings(living,facing);
   for(const [id,s]of view.sprites){
    const bb=view.city.buildings.get(id)??ghostOf(id);
    if(bb&&artKey(lookOf(bb),artSeason(bb),actions.facadeOf(),view.camera.facing)===s.key)continue;
    fades.finish(id);
    if(bb&&seasonChanged&&transitionMs>0&&artKey(lookOf(bb),previousSeason,actions.facadeOf(),view.camera.facing)===s.key&&bb.x+bb.w>=b.x0&&bb.x<=b.x1&&bb.y+bb.d>=b.y0&&bb.y<=b.y1){
     if(!s.lit){const lit=view.cache.lit(lookOf(bb),previousSeason,actions.facadeOf(),view.camera.facing);if(lit)s.lit=new BuildingSprite(lit,iso(bb.x,bb.y));}
     old.set(id,s);
    }else destroy(s);
    view.sprites.delete(id);
   }
   // Season / city change drops old art keys; keep only textures still referenced by remaining sprites (#29).
   prune();}
  view.ordered=[];
  for(const e of sortedAll)if(e.x+e.w>=b.x0&&e.x<=b.x1&&e.y+e.d>=b.y0&&e.y<=b.y1)view.ordered.push(e);
  items=depthItems(view.ordered.map(shown),facing);
  maxItemSpan=items.reduce((max,{box})=>Math.max(max,box.w+box.d),0);
  // Crossing the far-art zoom swaps a few dozen textures a frame; the rest keep their current art until transitionFrame comes back.
  let bakes=0;lodPending=false;
  for(const bd of view.ordered){
   let s=view.sprites.get(bd.id);
   if(s&&s.far!==farArt&&hasFarArt(bd.kind)){
    if(bakes<LOD_BAKES||view.cache.has(artKey(lookOf(bd),artSeason(bd),actions.facadeOf(),view.camera.facing))){bakes++;destroy(s);view.sprites.delete(bd.id);s=undefined;needsPrune=true;}
    else lodPending=true;
   }
   if(!s||(!s.lit&&(view.night>0||view.glow>0))){
    const o=iso(bd.x,bd.y,view.city.elev(bd.x,bd.y)),look=lookOf(bd);
    if(!s){const art=view.cache.get(look,artSeason(bd),actions.facadeOf(),view.camera.facing);s={sprite:new BuildingSprite(art,o),flag:null,flags:null,lit:null,key:artKey(look,artSeason(bd),actions.facadeOf(),view.camera.facing),bx:o.x+art.x,by:o.y+art.y,h:art.texture.height,chimneys:(art.chimneys??[]).map(p=>({x:o.x+p.x,y:o.y+p.y})),cast:art.cast,far:farArt};
     if(art.flags){s.flags=[art.flags[0].texture,art.flags[1].texture];s.flag=new BuildingSprite(art.flags[0],o);}view.sprites.set(bd.id,s);}
    if(!s.lit&&(view.night>0||view.glow>0)){const lit=view.cache.lit(look,artSeason(bd),actions.facadeOf(),view.camera.facing);if(lit)s.lit=new BuildingSprite(lit,o);}
   }
   const previous=old.get(bd.id);
   if(previous){
    if(!blending.has(bd.id)){blending.set(bd.id,0);fades.start(bd.id,transitionMs,a=>blending.set(bd.id,a),()=>{destroy(previous);old.delete(bd.id);blending.delete(bd.id);needsPrune=true;});}
   }
  }
  const list:Sprite[]=[];slicedSprites.clear();
  anchors=items.map(({building:{id},left,right})=>{
   const nodes:Sprite[]=[];
   const add=(s:BuildingSprite|null)=>{if(s){const node=s.column(left,right);nodes.push(node);if(node!==s)slicedSprites.add(s);}};
   for(const s of [old.get(id),view.sprites.get(id)])if(s){add(s.sprite);add(s.flag);add(s.lit);}
   list.push(...nodes);
   return nodes;
  });
  const kids=view.objects.children;
  if(kids.length!==list.length||list.some((v,i)=>kids[i]!==v)){view.objects.removeChildren();if(list.length)view.objects.addChild(...list);}
  placePoles();
  applyLight();
  placeWalkers();
 }
 // Per-frame light: tint the daytime art, fade lit windows in by night, flutter bunting when zoomed in.
 let litShown=false;
 const xray=new XRay();
 const spill=shopLights(view.lampLayer);
 // Utility poles (#275) are tall too, so they also sit in the building order. Each pole is drawn once into its own Graphics
 // (rebuilt only when the roads or the view direction change); an update just moves the visible ones into place. Left out from
 // far away, where the wires would only be noise.
 let poles:{x:number;y:number;g:Graphics}[]=[],poleRoads=new Uint8Array(0),poleFacing=-1,polesShown:Graphics[]=[];
 function placePoles(){
  for(const g of polesShown)g.parent?.removeChild(g);polesShown=[];
  if(farArt||view.underground.on)return;
  const facing=view.camera.facing??0,roads=view.city.roads;
  if(facing!==poleFacing||roads.length!==poleRoads.length||roads.some((v,i)=>v!==poleRoads[i])){
   for(const p of poles)p.g.destroy();
   poleRoads=roads.slice();poleFacing=facing;
   const ground=(x:number,y:number)=>iso(x,y,surfaceElev(view.city,x,y));
   poles=polesOf(view.city).map(p=>{const g=new Graphics();drawPole(g,ground(p.x,p.y),p.to&&ground(p.to.x,p.to.y),p.transformer);return {x:p.x,y:p.y,g};});
  }
  const b=actions.visibleBounds();
  for(const p of poles){
   if(p.x<b.x0-1||p.x>b.x1+1||p.y<b.y0-1||p.y>b.y1+1)continue;
   const next=anchors[depthSlot(items,viewDepth(p.x,p.y,facing))]?.find(n=>n.parent===view.objects);
   if(next)view.objects.addChildAt(p.g,view.objects.getChildIndex(next));else view.objects.addChild(p.g);
   polesShown.push(p.g);
  }
 }
 // Tall street movers share the building order, batching each occupied gap.
 const moverPool:Graphics[]=[];
 let followMovers:FollowSubject[]=[];
 const followSlots=new Map<object,number>();
 const occlusionPixels=new WeakMap<Texture,TexturePixels>();
 function followOccluded(screen:Point,pixels:(texture:Texture)=>TexturePixels,subject:FollowSubject){
  const opaque=(s:Sprite)=>{
   if(s.parent!==view.objects||!s.visible||s.alpha<.5)return false;
   const p=s.toLocal(screen),t=s.texture,u=p.x/t.width,v=p.y/t.height;
   if(u<0||u>=1||v<0||v>=1)return false;
   let data=occlusionPixels.get(t);
   if(!data){data=pixels(t);occlusionPixels.set(t,data);}
   return data.pixels[(Math.floor(v*data.height)*data.width+Math.floor(u*data.width))*4+3]*s.alpha>=128;
  };
  const slot=followSlots.get(subject.id)??0;
  for(let i=anchors.length-1;i>=slot;i--)if(anchors[i].some(opaque))return true;
  return false;
 }
 function lifeWalkers(){return view.pedestrians.walkers.filter(w=>{const p=iso(w.x,w.y,surfaceElev(view.city,w.x,w.y)),x=view.camera.x+p.x*view.camera.zoom,y=view.camera.y+p.y*view.camera.zoom;return x>=0&&x<=innerWidth&&y>=20&&y<=innerHeight;});}
 function placeWalkers(){
  for(const g of moverPool){g.clear();g.parent?.removeChild(g);}
  const facing=view.camera.facing??0,baseProj=project(facing),projection=(x:number,y:number,z=0)=>baseProj(x,y,z+surfaceElev(view.city,x,y));
  const spots=[...view.vehicles.walkers,...lifeWalkers(),...view.vehicles.surfaceTransit].map(m=>{
   const key=depth(m.x,m.y),{lo,hi}='tram' in m?transitDepthBounds(items,surfaceTransitFootprint(m,facing),maxItemSpan):{lo:0,hi:items.length};
   return {m,key,lo,hi,slot:depthSlot(items,key)};
  }).sort((a,b)=>a.key-b.key);
  // Wall bounds can move a batch, but its slot must not cross a deeper mover's slot.
  for(let i=spots.length-2;i>=0;i--)spots[i].hi=Math.min(spots[i].hi,spots[i+1].hi);
  let previous=0;followMovers=[];followSlots.clear();
  for(const spot of spots){
   previous=spot.slot=Math.min(spot.hi,Math.max(spot.slot,spot.lo,previous));
   const subject=spot.m.subject;if(subject){subject.z=surfaceElev(view.city,subject.x,subject.y);followMovers.push(subject);followSlots.set(subject.id,spot.slot);}
  }
  const alpha=(i:number)=>view.underground.on&&'tram' in spots[i].m ? .15 : 1;
  for(let start=0,used=0;start<spots.length;used++){
   const i=spots[start].slot,opacity=alpha(start);
   const g=moverPool[used]??(moverPool[used]=new Graphics());g.tint=view.cars.tint;g.alpha=opacity;
   do{const {m}=spots[start++];if('tram' in m)drawSurfaceTransit(g,m,facing,view.night);else drawLifeWalker(g,m,projection,view.rain>.5);}
   while(start<spots.length&&spots[start].slot===i&&alpha(start)===opacity);
   const next=anchors[i]?.find(n=>n.parent===view.objects);
   if(next)view.objects.addChildAt(g,view.objects.getChildIndex(next));else view.objects.addChild(g);
  }
 }
 // A building touched down (growth.ts): dust along its front edges, its signs flash if it is a shop, a tree sways. Only when
 // zoomed in enough to see it; the caps in growth.ts keep a burst of growth cheap.
 function landing(bd:Building){
  if(view.camera.zoom<.45||view.reducedMotion.matches)return;
  const ez=view.city.elev(bd.x,bd.y),o=iso(bd.x,bd.y,ez),art=view.cache.get(lookOf(bd),artSeason(bd),actions.facadeOf(),view.camera.facing);
  const box=viewFootprint(bd,view.camera.facing??0),p=project();
  view.growth.land([p(box.x,box.y+box.d,ez),p(box.x+box.w,box.y+box.d,ez),p(box.x+box.w,box.y,ez)],art.signs.map(p=>({x:o.x+p.x,y:o.y+p.y})));
  if(bd.kind==='tree')view.growth.plant(bd.id,performance.now());
 }

 let shadowKey='';
 function paintShadowLayer(){
  const g=view.shadowLayer;g.visible=!view.underground.on;g.tint=view.tint;if(!g.visible)return;
  // The sun moves in steps; from far out the steps are coarser because one repaint covers the whole city.
  const sun=sunShadow(view.time,view.cloud),steps=view.camera.zoom<.5?60:120,key=`${objectsKey}|${Math.round(view.time*steps)}|${Math.round(sun.alpha*40)}`;
  if(key===shadowKey)return;shadowKey=key;
  const casters=[];for(const b of view.ordered){const s=view.sprites.get(b.id);if(s?.cast)casters.push({b,cast:s.cast});}
  paintShadows(g,casters,sun,view.camera.facing??0,view.city);
 }
 function applyLight(ms=performance.now()){
  paintShadowLayer();
  for(const g of polesShown)g.tint=view.tint;
  // Wet ground (#276): roads and pavements darken toward a cool slate in the rain, the buildings keep their colours.
  const pavement=mix(view.tint,mul(view.tint,0xbac2d1),view.night);
  view.groundLayer.tint=view.rain>0?mix(pavement,mul(pavement,0x98a0b4),view.rain*.6):pavement;
  view.cars.tint=brighten(view.tint,.22*view.night);
  view.trainLayer.tint=view.cars.tint;
  view.fx.tint=view.tint;
  view.lampLayer.alpha=view.underground.on?0:view.night;
  view.festive.ground.tint=view.tint;view.festive.air.tint=view.tint;view.festive.glow.alpha=view.night;view.festive.glow.visible=view.night>0;
  // A celebration's flash (#83) also brightens the bunting toward its daytime colour and sets it waving at every zoom.
  const flutter=view.camera.zoom>=.45||view.glow>0,rate=view.glow>0?7:2.2,now=ms/1000,flagTint=view.glow>0?brighten(view.tint,Math.min(1,view.glow)):view.tint;
  const swaying=view.growth.swayCount>0;
  const aim=view.underground.on?null:actions.xray(),k=xray.step(ms,view.reducedMotion.matches),facing=view.camera.facing??0;
  if(aim||xray.size){const seen=new Set<number>();for(const bd of view.ordered)seen.add(bd.id);xray.keep(seen);}
  spill.begin();
  for(const bd of view.ordered){const s=view.sprites.get(bd.id);if(!s)continue;s.sprite.tint=view.tint;s.sprite.alpha=view.underground.on&&bd.kind!=='metrostation'?.12:1;
   const see=aim||xray.size?xray.of(bd.id,!!aim&&bd.id!==aim.skip&&hidesCell(shown(bd),aim.cell,facing,view.city.elev(bd.x,bd.y),view.city.elev(aim.cell.x,aim.cell.y)),k):1;s.sprite.alpha*=see;
   let grow=1,up=true;const t0=view.born.get(bd.id);
   if(t0!==undefined&&bd.kind==='home'){
    grow=appearanceScale(ms-t0);up=ms-t0>=APPEAR_MS;
    if(up){view.born.delete(bd.id);view.landed.delete(bd.id);landing(bd);}
   }else if(t0!==undefined){const u=(ms-t0)/view.numberDuration;
    grow=advanceRise(bd.id,u,view.born,view.landed,()=>landing(bd));up=u>=SETTLE_END;
   }
   if(t0!==undefined||s.sprite.scale.x!==1||s.sprite.scale.y!==1){
    s.sprite.scale.set(bd.kind==='home'?grow:1,Math.max(.05,grow));
    const base=bd.kind==='home'?iso(bd.x+bd.w/2,bd.y+bd.d/2,view.city.elev(bd.x,bd.y)):{x:s.bx,y:s.by+s.h};
    s.sprite.x=s.bx+(base.x-s.bx)*(1-s.sprite.scale.x);
    s.sprite.y=s.by+(base.y-s.by)*(1-s.sprite.scale.y);
   }
   if(swaying&&bd.kind==='tree'){const a=view.growth.lean(bd.id,ms);if(a||s.sprite.skew.x){s.sprite.skew.x=a;s.sprite.x=s.bx-Math.sin(a)*s.h;}}
   const departing=view.cityMotion?.departing.get(bd.id);if(departing){const pose=demolishPose(ms-departing.t0,bd.kind,view.reducedMotion.matches);s.sprite.alpha*=pose.alpha;s.sprite.y=s.by+pose.sink*22;if(pose.fall){s.sprite.skew.x=pose.fall;s.sprite.x=s.bx-Math.sin(pose.fall)*s.h;}if(s.flag)s.flag.alpha*=pose.alpha;}
   if(s.flag){s.flag.alpha=(view.underground.on&&bd.kind!=='metrostation'?.12:1)*see;s.flag.visible=up;s.flag.tint=flagTint;const f=flutter?((now*rate+bd.id*.37)|0)%2:0;if(s.flag.texture!==s.flags![f])s.flag.texture=s.flags![f];}
   if(s.lit){
    s.lit.alpha=up?Math.max(view.night,view.glow)*s.sprite.alpha:0;
    if(view.night>0&&up&&!view.underground.on&&(bd.kind==='shop'||bd.kind==='mixed'))
     spill.add(bd,facing,view.city.elev(bd.x,bd.y),s.sprite.alpha);
   }
  }
  spill.end();
  for(const [id,previous]of old){const s=view.sprites.get(id);if(!s)continue;
   previous.sprite.tint=view.tint;previous.sprite.alpha=s.sprite.alpha;
   previous.sprite.position.set(previous.bx+s.sprite.x-s.bx,previous.by+s.sprite.y-s.by);previous.sprite.scale.copyFrom(s.sprite.scale);previous.sprite.skew.copyFrom(s.sprite.skew);
   if(previous.flag){previous.flag.tint=flagTint;previous.flag.alpha=s.flag?.alpha??1;previous.flag.visible=s.flag?.visible??true;if(previous.flags)previous.flag.texture=previous.flags[flutter?((now*rate+id*.37)|0)%2:0];}
   if(previous.lit)previous.lit.alpha=s.lit?.alpha??view.night;
   const a=blending.get(id)??0;s.sprite.alpha*=a;if(s.flag)s.flag.alpha*=a;if(s.lit)s.lit.alpha*=a;
  }
  for(const s of slicedSprites)if(!s.destroyed)s.syncColumns();
  if(view.born.size){const visible=new Set(view.ordered.map(b=>b.id));
   for(const [id,t0] of view.born)if(!visible.has(id)&&ms-t0>=Math.max(APPEAR_MS,view.numberDuration*SETTLE_END)){view.born.delete(id);view.landed.delete(id);}}
 }


 let sceneTint=-1;
 function paintSky(){if(sceneTint===view.tint)return;sceneTint=view.tint;$('#scene').style.background=`radial-gradient(ellipse at 52% 53%,${hexs(mul(SCENE[0],view.tint))} 0,${hexs(mul(SCENE[1],mix(view.tint,0xffffff,.1)))} 75%)`;}

 // Street names (#81) sit on the road surface and only appear when zoomed in close. Rebuilt when the roads or a rename change.
 let streetPaint={key:'',texts:[] as Container[]};
 let streetLayoutVersion=-1,streetLayoutStamps:SimState['streets']|null=null;
 let layout={streets:[] as Street[],clusters:[] as ShoppingCluster[],fronts:new Set<number>(),mapped:false};
 function streetLayout(showNames:boolean){
  if(streetLayoutVersion!==cityVersion||streetLayoutStamps!==view.sim.streets||(showNames&&!layout.mapped)){
   streetLayoutVersion=cityVersion;streetLayoutStamps=view.sim.streets;
   let ready=0;
   for(const b of view.city.buildings.values())if((b.thrivingDays??0)>=THRIVING_DAYS&&++ready===3)break;
   const mapped=showNames||ready>=3;
   const streets=mapped?streetsOf(view.city,view.sim.streets).list:[],clusters=ready>=3?shoppingClusters(view.city,streets):[];
   layout={streets,clusters,fronts:new Set(clusters.flatMap(c=>c.shops)),mapped};
  }
  return layout;
 }
 const STREET_FONT=['Source Han Serif SC','Noto Serif SC','Songti SC','Hiragino Mincho ProN','serif'];
 const streetAngle=(axis:Street['axis'])=>{
  const v=iso(axis==='x'?1:0,axis==='y'?1:0);
  return Math.atan2(v.y*Math.sign(v.x),Math.abs(v.x));
 };
 type Obstacle={footprint:ReturnType<typeof viewFootprint>;top:number;height:number};
 function signPosition(c:ShoppingCluster,angle:number,width:number,obstacles:Obstacle[]){
  const n=view.city.size,axis=c.street.axis,along=(t:number)=>axis==='x'?t%n:Math.floor(t/n),mid=along(c.tile);
  const tiles=c.street.tiles.filter(t=>along(t)>=c.first-3&&along(t)<=c.last+3)
   .sort((a,b)=>Math.abs(along(a)-mid)-Math.abs(along(b)-mid)||Number(b===c.tile)-Number(a===c.tile));
  const cos=Math.cos(angle),sin=Math.sin(angle),halfHeight=width*Math.abs(sin)+11*cos;
  const samples=[-width,-width/2,0,width/2,width].flatMap(u=>[-9,0,9].map(v=>uniso(u*cos-v*sin,u*sin+v*cos)));
  let fallback=iso(c.tile%n+.5,Math.floor(c.tile/n)+.5,surfaceElev(view.city,c.tile%n+.5,Math.floor(c.tile/n)+.5)),rise=Infinity;
  for(const tile of tiles){
   const tx=tile%n+.5,ty=Math.floor(tile/n)+.5,p=iso(tx,ty,surfaceElev(view.city,tx,ty));
   const hits=(y:number)=>{
    const at=uniso(p.x,y);
    // In screen projection a vertical ray moves equally along both ground axes.
    return obstacles.filter(({footprint:b,top,height})=>top<=y+halfHeight&&samples.some(d=>{
     const x=at.x+d.x,y=at.y+d.y;
     return Math.max(0,b.x-x,b.y-y)<Math.min(height/32,b.x+b.w-x,b.y+b.d-y);
    }));
   };
   let y=p.y,blocked=hits(y);
   if(!blocked.length)return p;
   while(blocked.length){
    y=Math.min(...blocked.map(b=>b.top))-halfHeight-1;
    blocked=hits(y);
   }
   if(p.y-y<rise){rise=p.y-y;fallback={x:p.x,y};}
  }
  return fallback;
 }
 function paintShoppingSign(c:ShoppingCluster,obstacles:Obstacle[]){
  const angle=streetAngle(c.street.axis);
  const t=new Text({text:c.street.name,style:{fontFamily:STREET_FONT,fontSize:16,fontWeight:'bold',fill:0xfff4d1}});
  t.scale.x=Math.min(1,106/t.width);
  const w=t.width/2+12,p=signPosition(c,angle,w+1,obstacles),g=new Graphics();
  t.anchor.set(.5);t.position.set(p.x,p.y);t.rotation=angle;
  g.position.set(p.x,p.y);g.rotation=angle;
  g.roundRect(-w,-10,w*2,20,5).fill(0x315d50).stroke({color:0xdcae69,width:1.5});
  for(const x of [-w+5,w-5])g.poly([x-2,0,x,-3,x+2,0,x,3]).fill(0xffc65c);
  view.shoppingSigns.addChild(g,t);streetPaint.texts.push(g,t);
 }
 function paintStreetNames(force=false){
  const parent=view.cars.parent;
  if(parent&&!districts){
   districts=new DistrictInk();parent.addChildAt(districts.root,parent.getChildIndex(view.cars));
  }
  districts?.paint(view.city,cityVersion,view.camera,view.analysis?.districts??[],view.sim.districtNames,view.underground.on);
  const showNames=view.camera.zoom>=NAME_ZOOM,show=view.camera.zoom>=.8;
  view.streetLayer.visible=showNames;view.shoppingSigns.visible=show&&!view.underground.on;if(!show)return;
  const {streets,clusters}=streetLayout(showNames);
  const facing=view.camera.facing??0,key=`${cityVersion}|${facing}|${showNames}|${JSON.stringify(view.sim.streets)}|${clusters.length?objectsKey:''}`;
  if(!force&&key===streetPaint.key)return;
  for(const t of streetPaint.texts)t.destroy();view.streetLayer.removeChildren();streetPaint={key,texts:[]};
  const style={fontFamily:STREET_FONT,fontSize:13,fill:INK,align:'center' as const,fontWeight:'500' as const};
  const byStreet=new Map<Street,ShoppingCluster[]>();
  for(const c of clusters){const row=byStreet.get(c.street);if(row)row.push(c);else byStreet.set(c.street,[c]);}
  if(showNames)for(const s of streets){
   const mid=s.axis==='x'?(s.y0+s.y1+1)/2:(s.x0+s.x1+1)/2, len=(s.axis==='x'?s.x1-s.x0:s.y1-s.y0)+1;
   const angle=streetAngle(s.axis);
   const spots:number[]=[];
   if(len<8)spots.push((s.axis==='x'?s.x0+s.x1:s.y0+s.y1)/2);
   else for(let t=4;t<len-1;t+=12)spots.push((s.axis==='x'?s.x0:s.y0)+t);
   for(const a of spots){
    if(byStreet.get(s)?.some(c=>a>=c.first-1&&a<=c.last+1))continue;
    const sx=s.axis==='x'?a+.5:mid,sy=s.axis==='x'?mid:a+.5,p=iso(sx,sy,surfaceElev(view.city,sx,sy));
    const t=new Text({text:s.name,style});t.anchor.set(.5,.5);t.position.set(p.x,p.y);t.rotation=angle;t.alpha=.55;
    view.streetLayer.addChild(t);streetPaint.texts.push(t);
   }
  }
  if(clusters.length){
   const obstacles:Obstacle[]=[];
   for(const b of view.ordered)for(const s of [view.sprites.get(b.id),old.get(b.id)]){
    if(s)obstacles.push({footprint:viewFootprint(b,facing),top:s.by,height:iso(b.x,b.y).y-s.by+5});
   }
   for(const c of clusters)paintShoppingSign(c,obstacles);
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
   for(let k=0;k<Math.ceil(trashRatio(b)*3);k++){const tx=x+dx/len*.35+k*.13,ty=y+dy/len*.35-k*.13,p=iso(tx,ty,surfaceElev(view.city,tx,ty));view.trashBags.ellipse(p.x,p.y-3,4,4).fill(0x536d67).stroke({color:INK,width:.7});view.trashBags.circle(p.x,p.y-7,1.4).fill(0xd1d9bc);}
  }
 }
 return {
  set transitionMs(ms:number){transitionMs=ms;},
  get activeFades(){return fades.size;},
  transitionFrame(dt:number){fades.update(dt);if(lodPending){objectsKey='';updateObjects();}else if(needsPrune)prune();},
  finishTransitions(){fades.finishAll();if(needsPrune)prune();xray.settle();applyLight();},
  settleXray(){xray.settle();},
  updateObjects,
  landBuilding:landing,
  get cityVersion(){return cityVersion;},set cityVersion(value){cityVersion=value;},
  applyLight,
  get xrayFaded(){return xray.faded();},
  get litShown(){return litShown;},set litShown(value){litShown=value;},
  lifeWalkers,
  get followMovers(){return followMovers;},
  followOccluded,
  placeWalkers,
  get depthItems(){return items;},
  paintSky,
  paintWater,
  smokeSources,
  get streetPaint(){return streetPaint;},set streetPaint(value){streetPaint=value;},
  paintStreetNames,
  paintTrashBags
 };
}
