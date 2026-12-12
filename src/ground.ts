import { streetLamp } from './night';
import { Container, Graphics, Matrix, RenderTexture, Sprite, type Renderer } from 'pixi.js';
import { CHUNK, SERVICE_KINDS, WATER, TERRACE_PX, iso as defaultIso, seeded, roadShape, rampSlope, surfaceElev, type City, type Point, type ServiceKind } from './core';
import { project, viewDepth, visibleWalls, type Facing, type Project } from './camera';
import { INK, mix } from './art';
import { isOnDemandLayer, ROAD_REACH, type AnalysisView as Analysis, type SimState } from './sim';
import type { LayerData } from './simhost';
import type { Season } from './seasons';
import { ZONE_COLOR, BAD_HIGH, type Layer } from './tools';
import { transitLayerData } from './transitui';
import { loadOf } from './traffic';
import { trashRatio, trashSource } from './garbage';
import { airportIn } from './airport';
import { Fades } from './transitions';
import { wildGround } from './terrain';
import { approachesRoadCrossing, AVENUE_TRACK_HALF_WIDTH, BUS_LANE_INNER_EDGES } from './roadmarkings';
import { SHORE_EDGES, waterfrontEdges } from './waterfront';

export type CoveragePreview={kind:ServiceKind|'highschool'|'library';cov:Float32Array;gain:Float32Array}|null;
type GroundState={city:City;sim:SimState;analysis:Analysis|null;season:Season;grid:boolean;zoning:boolean;layer:Layer;layerData?:LayerData;coveragePreview:CoveragePreview;camera:{zoom:number;facing?:Facing};roadAt?:(i:number)=>number;zoneAt?:(i:number)=>number;tileSeason?:(x:number,y:number)=>Season};
type Bounds={x0:number;x1:number;y0:number;y1:number};

export function paintUnderground(g:Graphics,city:City,sim:SimState,analysis:Analysis|null,bounds:Bounds,on:boolean,iso:Project=defaultIso){
 g.clear();g.visible=on;if(!on)return;
 const n=city.size,have=new Set(sim.tunnels),point=(i:number)=>iso(i%n+.5,Math.floor(i/n)+.5);
 const stroke=(a:Point,b:Point,color:number,width:number,alpha=1)=>g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color,width,alpha,cap:'round'});
 const quad=(x:number,y:number,w:number,d:number,color:number,alpha:number)=>g.poly([iso(x,y),iso(x+w,y),iso(x+w,y+d),iso(x,y+d)].flatMap(p=>[p.x,p.y])).fill({color,alpha});
 const x0=Math.max(0,bounds.x0),y0=Math.max(0,bounds.y0),x1=Math.min(n,bounds.x1+1),y1=Math.min(n,bounds.y1+1);
 quad(x0,y0,x1-x0,y1-y0,0x273549,.78);
 for(let y=y0;y<=y1;y++)stroke(iso(x0,y),iso(x1,y),0xb9c9df,.7,.09);
 for(let x=x0;x<=x1;x++)stroke(iso(x,y0),iso(x,y1),0xb9c9df,.7,.09);
 const visible=(i:number)=>i%n>=x0-1&&i%n<=x1&&Math.floor(i/n)>=y0-1&&Math.floor(i/n)<=y1;
 for(const i of sim.tunnels){if(!visible(i))continue;const p=point(i),x=i%n,y=Math.floor(i/n);
  const dirs=([[1,0],[-1,0],[0,1],[0,-1]] as const).filter(([dx,dy])=>city.inside(x+dx,y+dy)&&have.has(i+dy*n+dx));
  g.circle(p.x,p.y,8).fill(0x101d30).stroke({color:0x8b9bb6,width:1});
  for(const [dx,dy]of dirs){const end=iso(x+.5+dx*.5,y+.5+dy*.5);stroke(p,end,0xa2b1cb,18);stroke(p,end,0x17253a,14);stroke(p,end,0x62728d,1);}
 }
 for(const l of analysis?.transit.plan.lines??[])if(l.kind==='metro'&&l.ok){
  for(let k=1;k<l.path.length;k++)if(visible(l.path[k])||visible(l.path[k-1]))stroke(point(l.path[k-1]),point(l.path[k]),l.color,5,.95);
 }
 for(const b of city.buildings.values())if(b.kind==='metrostation'){
  const color=analysis?.transit.plan.lines.find(l=>l.kind==='metro'&&l.stops.includes(b.id))?.color??0x9c88d6;
  quad(b.x,b.y,b.w,b.d,color,.4);
  g.poly([iso(b.x,b.y),iso(b.x+b.w,b.y),iso(b.x+b.w,b.y+b.d),iso(b.x,b.y+b.d)].flatMap(p=>[p.x,p.y])).stroke({color:0xe1d5ff,width:2});
 }
}

export const groundTileCode=(road:number,zone:number,occupied:boolean,open:boolean,airport:boolean,terrain=0)=>
 road|zone<<3|(occupied?1<<7:0)|(open?0:1<<8)|(airport?1<<9:0)|(terrain<<10);

export function GroundChunks(groundLayer:Container,lampLayer:Container,infoLayer:Container,read:()=>GroundState,visibleBounds:()=>Bounds,renderer?:Pick<Renderer,'render'>){
let transitionMs=0,lastDetail=-1;
const fades=new Fades<Lod>(),old=new Map<Lod,{g:Graphics;l:Graphics}>();
let city:City,sim:SimState,analysis:Analysis|null,season:Season,grid:boolean,zoning:boolean,layer:Layer,coveragePreview:CoveragePreview,camera:{zoom:number;facing?:Facing};
let layerData:LayerData|undefined;
let roadOf=(i:number)=>0,zoneOf=(i:number)=>0,seasonAt=(x:number,y:number)=>season,tileS:Season='autumn';
let baseIso=defaultIso,tileZ=0;
const iso:Project=(x:number,y:number,z=0)=>baseIso(x,y,z+tileZ);
function sync(){const s=read();({city,sim,analysis,season,grid,zoning,layer,layerData,coveragePreview,camera}=s);roadOf=s.roadAt??(i=>city.roads[i]);zoneOf=s.zoneAt??(i=>city.zones[i]);seasonAt=s.tileSeason??((_x,_y)=>season);tileS=season;baseIso=project(camera.facing);tileZ=0;}
let ground=new Graphics(),lamps=new Graphics();
let routeOf:{a:Analysis;data:ReturnType<typeof transitLayerData>}|null=null;
// Distance (in tiles, capped) from roads, zones or buildings; drives sidewalks and the noise dissolve around the district.
let dev=new Uint8Array(0);
let cover:Uint8Array|undefined;
function computeDev(){
 const S=city.size,N=S*S;if(dev.length!==N)dev=new Uint8Array(N);
 dev.fill(255);const q:number[]=[];
 for(let i=0;i<N;i++)if(roadOf(i)||zoneOf(i)||(city.cells[i]&&(!cover||!city.buildings.get(city.cells[i])?.wild))){dev[i]=0;q.push(i);}
 for(let h=0;h<q.length;h++){const i=q[h],x=i%S,y=(i/S)|0,n=dev[i]+1;if(n>6)continue;
  for(const [dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=S||Y>=S)continue;const j=Y*S+X;if(dev[j]>n){dev[j]=n;q.push(j);}}}
}
const isRoad=(x:number,y:number)=>city.inside(x,y)&&roadOf(y*city.size+x)!==0;
// Asphalt by road level (#57): 街道, a paler 小路, a darker 大道.
const ROAD_FILL:Record<number,number>={1:0xe0d8cb,2:0xebe3d3,3:0xd3cabc,4:0xe0bd94};
const FAR_AVENUE=0x8d8178;
const roadFill=(road:number,detail:boolean)=>!detail&&road===3?FAR_AVENUE:ROAD_FILL[road]??0xe0d8cb;
// Ground litter and tones by season: petals, a few green leaves, ginkgo gold, snow.
const LITTER:Record<Season,{color:number;n:number;ground:number;walk:number}>={
 spring:{color:0xf6b9cb,n:3,ground:0xf6ead0,walk:0xf1dfba},summer:{color:0x9ad47f,n:1,ground:0xf4ead0,walk:0xf1dfba},
 autumn:{color:0xf2bb3e,n:4,ground:0xf6ead0,walk:0xf1dfba},winter:{color:0xfdfcf8,n:4,ground:0xf3efe6,walk:0xeee7d8},
};
const CONFETTI=[0xf6c343,0xf08aa0,0x86a5e8,0x6cc497];
function quad(g:Graphics,x0:number,y0:number,x1:number,y1:number,color:number,alpha=1){const a=iso(x0,y0),b=iso(x1,y0),c=iso(x1,y1),d=iso(x0,y1);g.poly([a.x,a.y,b.x,b.y,c.x,c.y,d.x,d.y]).fill({color,alpha});}
function line(g:Graphics,a:Point,e:Point,color:number,width:number){g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color,width});}
function paintPromenade(x:number,y:number,detail:boolean){
 const colors=[0xf0d6ad,0xe9c99f,0xe5ba92,0xf4dfbb],step=detail?.25:.5,count=1/step;
 for(let j=0;j<count;j++)for(let k=0;k<count;k++){
  const a=x+k*step,b=y+j*step;
  quad(ground,a+.012,b+.012,a+step-.012,b+step-.012,colors[(x+y+j*3+k+(j%2)*k)%4]);
 }
 if(!detail||(x+y)%3!==0)return;
 const side=([[0,-1],[-1,0],[0,1],[1,0]] as const).find(([dx,dy])=>!isRoad(x+dx,y+dy));
 if(!side)return;
 const [dx,dy]=side,a=x+.5+dx*.36,b=y+.5+dy*.36;
 if((x+y)%2){
  const q=iso(a,b);ground.ellipse(q.x,q.y,5,3).fill(0xa9664f);
  ground.ellipse(q.x,q.y-2,4.3,2.8).fill(0x6f9371);
  for(const t of [-2,0,2])ground.circle(q.x+t,q.y-3+(t===0?-1:0),1.25).fill(0xfbe1a3);
 }else{
  const p=iso(a-dy*.18,b-dx*.18),q=iso(a+dy*.18,b+dx*.18);
  for(const t of [p,q])line(ground,t,{x:t.x,y:t.y-3},0x765849,1.5);
  line(ground,{x:p.x,y:p.y-3},{x:q.x,y:q.y-3},0xa2684a,3);
 }
}
// Worn asphalt (#275): a patched square now and then, a hairline crack, a manhole on the lane. Kept within a few shades of the
// road so street names stay easy to read.
function asphalt(x:number,y:number,fill:number,alongX:boolean,r:()=>number){
 const roll=r();
 if(roll<.14){const u=.15+r()*.4,v=.2+r()*.4,w=.18+r()*.2,d=.14+r()*.16;quad(ground,x+u,y+v,x+u+w,y+v+d,mix(fill,0x8a8070,.12));}
 else if(roll<.22){const a=iso(x+.2+r()*.5,y+.2+r()*.5),k=r()<.5?1:-1;ground.moveTo(a.x,a.y).lineTo(a.x+4*k,a.y+1.5).lineTo(a.x+6*k,a.y-.5).lineTo(a.x+10*k,a.y+1).stroke({color:mix(fill,0x6e6458,.3),width:.7});}
 else if(roll<.27){const q=alongX?iso(x+.5,y+.3):iso(x+.3,y+.5);ground.ellipse(q.x,q.y,5,2.5).fill(mix(fill,0x7d7468,.32)).stroke({color:mix(fill,0x5e564c,.4),width:.7});
  ground.moveTo(q.x-3,q.y).lineTo(q.x+3,q.y).stroke({color:mix(fill,0x5e564c,.3),width:.5});}
}
function paintRoad(x:number,y:number,level:number,r:()=>number,detail:boolean){
 if(level===4){paintPromenade(x,y,detail);return;}
 if(!detail&&level===3){
  const band=tileS==='winter'?0xd7e2d8:tileS==='autumn'?0xe3a84e:0x8ab787;
  for(const {dx,dy,ax,ay,bx,by} of SHORE_EDGES)if(!isRoad(x+dx,y+dy))
   line(ground,iso(x+ax-dx*.12,y+ay-dy*.12),iso(x+bx-dx*.12,y+by-dy*.12),band,7);
  return;
 }
 // Curb lines where road meets pavement.
 if(!isRoad(x,y-1))line(ground,iso(x,y),iso(x+1,y),0xcbbfae,1.4);
 if(!isRoad(x-1,y))line(ground,iso(x,y),iso(x,y+1),0xcbbfae,1.4);
 if(!isRoad(x,y+1))line(ground,iso(x,y+1),iso(x+1,y+1),0xcbbfae,1.4);
 if(!isRoad(x+1,y))line(ground,iso(x+1,y),iso(x+1,y+1),0xcbbfae,1.4);
 const sh=roadShape(city,x,y);if(sh.cross||(!sh.alongX&&!sh.alongY))return;
 if(detail&&level!==3)asphalt(x,y,ROAD_FILL[level]??0xe0d8cb,sh.alongX,r);
 // Road levels (#57): a 小路 is a narrow lane between paved verges with no centre line; a 大道 has two lanes each way and
 // street trees along its curbs. Both read at a glance next to an ordinary 街道.
 const L=LITTER[tileS],tree=(px:number,py:number)=>{const q=iso(px,py);ground.ellipse(q.x,q.y+1.5,5.5,2.6).fill({color:0x000000,alpha:.08});line(ground,q,{x:q.x,y:q.y-5},0x8a6a4f,1.6);ground.circle(q.x,q.y-8,6).fill(tileS==='winter'?0xe9efe8:tileS==='autumn'?0xe9b84a:0x8cc79a).stroke({color:0x5b4a3c,width:.8,alpha:.5});ground.circle(q.x-1.8,q.y-9.8,2.2).fill({color:0xffffff,alpha:.35});};
 if(level===2){
  if(sh.alongX){if(!isRoad(x,y-1))quad(ground,x,y,x+1,y+.2,L.walk);if(!isRoad(x,y+1))quad(ground,x,y+.8,x+1,y+1,L.walk);}
  else{if(!isRoad(x-1,y))quad(ground,x,y,x+.2,y+1,L.walk);if(!isRoad(x+1,y))quad(ground,x+.8,y,x+1,y+1,L.walk);}
  if(detail&&(x+y)%3===0){if(sh.alongX){if(!isRoad(x,y-1))tree(x+.5,y+.08);}else if(!isRoad(x-1,y))tree(x+.08,y+.5);}
  return;
 }
 // Stagger the two curbs, avoiding utility poles (every third tile).
 // Let the X street light the crossing instead of doubling up at a corner.
 const crossing=approachesRoadCrossing(city,x,y,sh.alongX);
 const lamp=(px:number,py:number)=>streetLamp(lamps,iso(px,py),detail);
 if(sh.alongX){if(!isRoad(x,y-1)&&x%6===1)lamp(x+.5,y+.07);if(!isRoad(x,y+1)&&x%6===4)lamp(x+.5,y+.93);}
 else if(!crossing){if(!isRoad(x-1,y)&&y%6===1)lamp(x+.07,y+.5);if(!isRoad(x+1,y)&&y%6===4)lamp(x+.93,y+.5);}
 const alongX=sh.alongX;
 if(crossing){for(let k=0;k<4;k++){const t=.08+k*.24;alongX?quad(ground,x+.2,y+t,x+.8,y+t+.13,0xfdfbf5):quad(ground,x+t,y+.2,x+t+.13,y+.8,0xfdfbf5);}return;}
 // Centre dashes: mid-tile on a single lane, on the seam between lanes on a wide road.
 const lane=(dx:number,dy:number)=>{if(!isRoad(x+dx,y+dy))return false;const s=roadShape(city,x+dx,y+dy);return !s.cross&&(alongX?s.alongX:s.alongY);};
 const before=alongX?lane(0,-1):lane(-1,0),after=alongX?lane(0,1):lane(1,0);
 if(level===3){
  // Bus lane (#108): the curb-side lane painted a soft brick red, with a white edge line and a 「BUS」-like dash every other tile.
  if(laneTiles[y*city.size+x]&1){const red=0xd9876a,[near,far]=BUS_LANE_INNER_EDGES;
   if(alongX){if(!isRoad(x,y-1)){quad(ground,x,y,x+1,y+near,red,.55);if(x%2===0)quad(ground,x+.3,y+.12,x+.7,y+.21,0xfdfbf5,.9);}if(!isRoad(x,y+1)){quad(ground,x,y+far,x+1,y+1,red,.55);if(x%2===0)quad(ground,x+.3,y+.79,x+.7,y+.88,0xfdfbf5,.9);}}
   else{if(!isRoad(x-1,y)){quad(ground,x,y,x+near,y+1,red,.55);if(y%2===0)quad(ground,x+.12,y+.3,x+.21,y+.7,0xfdfbf5,.9);}if(!isRoad(x+1,y)){quad(ground,x+far,y,x+1,y+1,red,.55);if(y%2===0)quad(ground,x+.79,y+.3,x+.88,y+.7,0xfdfbf5,.9);}}
  }
  // Lane lines a third of the way in from each side, a double centre line on the seam of a two-tile avenue, trees on the verge.
  for(const t of BUS_LANE_INNER_EDGES)line(ground,alongX?iso(x+.15,y+t):iso(x+t,y+.15),alongX?iso(x+.55,y+t):iso(x+t,y+.55),0xfdfbf5,1.6);
  if(before)for(const d of [-.025,.025])line(ground,alongX?iso(x,y+d):iso(x+d,y),alongX?iso(x+1,y+d):iso(x+d,y+1),0xf2cf72,1.3);
  if(detail&&(alongX?x:y)%3===1){if(alongX){if(!isRoad(x,y-1))tree(x+.5,y-.12);if(!isRoad(x,y+1))tree(x+.5,y+1.12);}else{if(!isRoad(x-1,y))tree(x-.12,y+.5);if(!isRoad(x+1,y))tree(x+1.12,y+.5);}}
  return;
 }
 if(!before&&!after)line(ground,alongX?iso(x+.2,y+.5):iso(x+.5,y+.2),alongX?iso(x+.7,y+.5):iso(x+.5,y+.7),0xfdfbf5,2.2);
 else if(before)line(ground,alongX?iso(x+.2,y):iso(x,y+.2),alongX?iso(x+.7,y):iso(x,y+.7),0xfdfbf5,2.2);
 if(detail&&r()<.03*LITTER[tileS].n){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,2,1.1).fill(LITTER[tileS].color);}
}
// Tram track (#108 step 2): a bed and two rails from the tile's centre towards each neighbour with track (along the road on a
// straight, every way at a crossing or a bend). On a 街道 the rails sit in a band of grey setts; on a 大道 on a green median
// with sleepers. Where the track crosses another road, a yellow box and white stripes mark the level crossing.
function paintTrack(x:number,y:number,detail:boolean){
 const S=city.size;if(!(laneTiles[y*S+x]&2))return;
 const has=(dx:number,dy:number)=>city.inside(x+dx,y+dy)&&(laneTiles[(y+dy)*S+x+dx]&2)!==0;
 const sh=roadShape(city,x,y),avenue=city.level(x,y)===3,open=sh.cross||(!sh.alongX&&!sh.alongY);
 let dirs=([[1,0],[-1,0],[0,1],[0,-1]] as const).filter(([dx,dy])=>has(dx,dy)&&(open||(sh.alongX?dy===0:dx===0))).map(d=>[d[0],d[1]] as [number,number]);
 if(!dirs.length)dirs=sh.alongY&&!sh.alongX?[[0,1],[0,-1]]:[[1,0],[-1,0]];
 const w=avenue?AVENUE_TRACK_HALF_WIDTH:.15,bed=avenue?(tileS==='winter'?0xe3ebe2:tileS==='autumn'?0xc9cf8a:0x9fcf94):0xc2b9ad,cx=x+.5,cy=y+.5;
 quad(ground,cx-w,cy-w,cx+w,cy+w,bed,.95);
 for(const [dx,dy] of dirs)quad(ground,dx<0?x:dx>0?cx:cx-w,dy<0?y:dy>0?cy:cy-w,dx<0?cx:dx>0?x+1:cx+w,dy<0?cy:dy>0?y+1:cy+w,bed,.95);
 for(const [dx,dy] of dirs){const px=-dy,py=dx;
  if(detail)for(const t of avenue?[.12,.26,.4]:[.2,.4]){const sx=cx+dx*t,sy=cy+dy*t;line(ground,iso(sx+px*.13,sy+py*.13),iso(sx-px*.13,sy-py*.13),avenue?0x9b8068:0xa99f93,avenue?1.6:1);}
  for(const o of [-.065,.065])line(ground,iso(cx+px*o,cy+py*o),iso(cx+dx*.5+px*o,cy+dy*.5+py*o),0x6f6560,1.3);}
 if(sh.cross){const q=[iso(x+.1,y+.1),iso(x+.9,y+.1),iso(x+.9,y+.9),iso(x+.1,y+.9)];ground.poly(q.flatMap(t=>[t.x,t.y])).stroke({color:0xf2cf72,width:1.6,alpha:.95});
  if(detail){const along=dirs.some(([dx])=>dx!==0);for(const k of [.2,.8])for(let j=0;j<3;j++){const t=.32+j*.14;along?quad(ground,x+k-.04,y+t,x+k+.04,y+t+.07,0xfdfbf5,.9):quad(ground,x+t,y+k-.04,x+t+.07,y+k+.04,0xfdfbf5,.9);}}}
}
// --- Ground chunks ----------------------------------------------------------------
// The static ground (tiles, roads, lamp pools, sidewalk details) is painted once per 32×32 chunk and kept as retained geometry,
// so panning only flips visibility. A chunk is repainted when a tile within 7 of it changes (the dissolve and road markings
// look that far), or when the season, grid or detail level changes. Info layers are a separate chunked overlay.
// Each chunk keeps a detailed and a far-zoom version, so zooming across the 50% threshold does not throw the cache away.
type Lod={g:Graphics;l:Graphics;key:string;dirty:boolean;rasterAfter:number;raster?:{sprite:Sprite;pixels:number}};
type Chunk={cx:number;cy:number;lod:[Lod,Lod];info:Graphics;infoOf:Analysis|null;infoLayer:Layer};
let chunks:Chunk[]=[],chunkN=0,shadow=new Uint16Array(0),chunkBuilds=0,chunkMs=0,groundPending=false;
// Separate per-tile mask for bus lanes (bit 1) and tram track (bit 2, #108 step 2).
let laneTiles=new Uint8Array(0),laneShadow=new Uint8Array(0);
const MARGIN=7,CHUNK_BUDGET_MS=8;
const RASTER_MIN_SHAPES=128,RASTER_RESOLUTION=1,RASTER_MAX_CHUNKS=12,RASTER_MAX_PIXELS=12_000_000,RASTER_SETTLE_MS=350;
let rasterCount=0,rasterPixels=0,rasterBuilds=0,rasterX=0,rasterY=0;
function releaseRaster(v:Lod){
 const r=v.raster;if(!r)return;
 const texture=r.sprite.texture;
 r.sprite.destroy();texture.destroy(true);
 v.raster=undefined;rasterCount--;rasterPixels-=r.pixels;
 v.g.visible=v.l.visible;v.rasterAfter=performance.now()+RASTER_SETTLE_MS;
}
function showGround(v:Lod,show:boolean,valid:boolean){
 if(!show||!valid||camera.zoom>1)releaseRaster(v);
 v.l.visible=show;v.g.visible=show&&!v.raster;
}
function rasterFrame(now:number){
 if(!renderer||!cover||camera.zoom>1||rasterCount>=RASTER_MAX_CHUNKS)return;
 let pick:{v:Lod;x:number;y:number;w:number;h:number;pixels:number;distance:number}|undefined;
 for(const c of chunks)for(const v of c.lod){
  if(!v.g.visible||v.dirty||!v.key||now<v.rasterAfter||old.has(v)||v.g.context.instructions.length<RASTER_MIN_SHAPES)continue;
  const distance=(c.cx-rasterX)**2+(c.cy-rasterY)**2;
  if(pick&&distance>=pick.distance)continue;
  const b=v.g.getLocalBounds(),x=Math.floor(b.x),y=Math.floor(b.y);
  const w=Math.ceil((Math.ceil(b.x+b.width)-x)*RASTER_RESOLUTION),h=Math.ceil((Math.ceil(b.y+b.height)-y)*RASTER_RESOLUTION),pixels=w*h;
  if(w<=0||h<=0||pixels+rasterPixels>RASTER_MAX_PIXELS)continue;
  pick={v,x,y,w,h,pixels,distance};
 }
 if(!pick)return;
 const {v,x,y,w,h,pixels}=pick,g=v.g;
 const texture=RenderTexture.create({width:w/RASTER_RESOLUTION,height:h/RASTER_RESOLUTION,resolution:RASTER_RESOLUTION,antialias:false});
 const index=groundLayer.getChildIndex(g);
 groundLayer.removeChild(g);
 try{renderer.render({container:g,target:texture,transform:new Matrix().translate(-x,-y),clearColor:[0,0,0,0]});}
 catch(error){texture.destroy(true);throw error;}
 finally{g.disableRenderGroup();groundLayer.addChildAt(g,index);}
 const sprite=new Sprite(texture);sprite.position.set(x,y);
 groundLayer.addChildAt(sprite,index+1);g.visible=false;
 v.raster={sprite,pixels};rasterCount++;rasterPixels+=pixels;rasterBuilds++;
}
function resetChunks(){
 cover=wildGround(city.size,city.land);
 for(const v of old.keys())fades.finish(v);
 for(const c of chunks){for(const v of c.lod){releaseRaster(v);v.g.destroy();v.l.destroy();}c.info.destroy();}
 chunkN=Math.ceil(city.size/CHUNK);chunks=[];shadow=new Uint16Array(city.size*city.size).fill(65535);laneShadow=new Uint8Array(city.size*city.size).fill(255);
 const lod=():Lod=>{const v={g:new Graphics(),l:new Graphics(),key:'',dirty:true,rasterAfter:0};v.g.visible=v.l.visible=false;return v;};
 for(let cy=0;cy<chunkN;cy++)for(let cx=0;cx<chunkN;cx++){const c:Chunk={cx,cy,lod:[lod(),lod()],info:new Graphics(),infoOf:null,infoLayer:'none'};c.info.visible=false;chunks.push(c);}
 orderChunks();
 markChanges();
}
function orderChunks(){
 const f=camera.facing??0;
 // Put details overhanging a chunk edge behind the next chunk in view space.
 for(const c of [...chunks].sort((a,b)=>viewDepth(a.cx,a.cy,f)-viewDepth(b.cx,b.cy,f))){
  for(const v of c.lod){groundLayer.addChild(v.g);lampLayer.addChild(v.l);}infoLayer.addChild(c.info);
 }
}
function reorient(){
 fades.finishAll();routeOf=null;
 for(const c of chunks){
  c.infoLayer='none';
  for(const v of c.lod){releaseRaster(v);v.g.clear();v.l.clear();v.key='';v.dirty=true;}
 }
 orderChunks();
}
// Diff a per-tile code (road, zone, occupied) against the last painted state; dirty every chunk within MARGIN of a change.
function markChanges(){
 const S=city.size,airport=airportIn(city);let any=false;
 laneTiles=new Uint8Array(S*S);for(const i of sim.lanes)if(i<S*S)laneTiles[i]=1;for(const i of sim.tracks)if(i<S*S)laneTiles[i]|=2;
 for(let i=0;i<S*S;i++){const code=groundTileCode(roadOf(i),zoneOf(i),!!city.cells[i],!!city.open[city.blockOf(i%S,(i/S)|0)],!!airport&&city.cells[i]===airport.id,city.terrain[i]);if(code===shadow[i]&&laneTiles[i]===laneShadow[i])continue;shadow[i]=code;laneShadow[i]=laneTiles[i];any=true;
  const x=i%S,y=(i/S)|0;
  for(let cy=Math.max(0,((y-MARGIN)/CHUNK)|0);cy<=Math.min(chunkN-1,((y+MARGIN)/CHUNK)|0);cy++)for(let cx=Math.max(0,((x-MARGIN)/CHUNK)|0);cx<=Math.min(chunkN-1,((x+MARGIN)/CHUNK)|0);cx++)for(const v of chunks[cy*chunkN+cx].lod){if(!v.dirty){releaseRaster(v);v.dirty=true;}}}
 if(any)computeDev();
}
// Repaints at most CHUNK_BUDGET_MS per call, nearest the view centre first; the ticker finishes the rest on later frames.
// Until then a chunk shows whatever it last painted (or its other detail level), never a hole.
function paintGround(eager=false){
 const b=visibleBounds(),detail=camera.zoom>=.5?1:0,t0=performance.now();
 if(detail!==lastDetail){
  for(const c of chunks){const v=c.lod[detail];if(v.key.split('|')[0]!==season)v.key='';}
  lastDetail=detail;
 }
 const keyOf=(d:number)=>`${season}|${grid}|${zoning}|${d}`,key=keyOf(detail),other=keyOf(1-detail);
 const c0x=(b.x0/CHUNK)|0,c1x=(b.x1/CHUNK)|0,c0y=(b.y0/CHUNK)|0,c1y=(b.y1/CHUNK)|0,mx=(c0x+c1x)/2,my=(c0y+c1y)/2;
 rasterX=mx;rasterY=my;
 const todo:Chunk[]=[];
 for(const c of chunks){
  const on=c.cx>=c0x&&c.cx<=c1x&&c.cy>=c0y&&c.cy<=c1y,want=c.lod[detail],alt=c.lod[1-detail];
  if(on&&(want.dirty||want.key!==key))todo.push(c);
  const show=!on?null:want.key===key||!(alt.key===other&&!alt.dirty)?want:alt;
  for(const v of c.lod){showGround(v,v===show,!v.dirty&&v.key===(v===want?key:other));const previous=old.get(v);if(previous){if(v!==show)fades.finish(v);else previous.g.visible=previous.l.visible=true;}}
  c.info.visible=on&&layer!=='none'&&(!!analysis||!!coveragePreview);
  if(c.info.visible&&(c.infoOf!==analysis||c.infoLayer!==layer)){paintInfo(c);c.infoOf=analysis;c.infoLayer=layer;}
 }
 todo.sort((p,q)=>Math.hypot(p.cx-mx,p.cy-my)-Math.hypot(q.cx-mx,q.cy-my));
 let k=0;
 for(;k<todo.length&&(eager||k===0||performance.now()-t0<CHUNK_BUDGET_MS);k++){
  const c=todo[k],v=c.lod[detail];
  const seasonal=!!v.key&&v.key.split('|')[0]!==season&&v.g.visible&&transitionMs>0;
  fades.finish(v);
  if(seasonal){
   const previous={g:v.g,l:v.l};old.set(v,previous);
   v.g=new Graphics();v.l=new Graphics();
   groundLayer.addChildAt(v.g,groundLayer.getChildIndex(previous.g)+1);lampLayer.addChildAt(v.l,lampLayer.getChildIndex(previous.l)+1);
   fades.start(v,transitionMs,a=>{v.g.alpha=v.l.alpha=a;},()=>{previous.g.destroy();previous.l.destroy();old.delete(v);});
  }
  paintChunk(c,v,detail===1);v.key=key;v.dirty=false;v.rasterAfter=performance.now()+RASTER_SETTLE_MS;chunkBuilds++;
  for(const u of c.lod){showGround(u,u===v,u===v);if(u!==v)fades.finish(u);}
 }
 groundPending=k<todo.length;chunkMs=performance.now()-t0;
}
const TERRACE_TOP:Record<Season,[number,number]>={spring:[0xf5ebd3,0xf8f0dc],summer:[0xf3ead0,0xf7efda],autumn:[0xf5e9cd,0xf8efd9],winter:[0xf4f0e8,0xf8f6f0]};
const TERRACE_WALL:Record<Season,[number,number]>={spring:[0xd6c4a5,0xc0ae90],summer:[0xd4c2a2,0xbeac8d],autumn:[0xd2bd9b,0xbba685],winter:[0xdcd8ce,0xc7c3b9]};
const WALL_DEF={
 '+y':{ax:0,ay:1,bx:1,by:1,dx:0,dy:1},
 '+x':{ax:1,ay:0,bx:1,by:1,dx:1,dy:0},
 '-y':{ax:0,ay:0,bx:1,by:0,dx:0,dy:-1},
 '-x':{ax:0,ay:0,bx:0,by:1,dx:-1,dy:0},
} as const;
function paintTerraceWalls(x:number,y:number,step:number,detail:boolean){
 const facing=camera.facing??0,walls=visibleWalls[facing],topZ=step*TERRACE_PX,palette=TERRACE_WALL[tileS];
 walls.forEach((side,wIdx)=>{
  const d=WALL_DEF[side],nx=x+d.dx,ny=y+d.dy,ns=city.inside(nx,ny)?city.step(nx,ny):0;
  if(step<=ns)return;
  const botZ=ns*TERRACE_PX;
  const aTop=baseIso(x+d.ax,y+d.ay,topZ),bTop=baseIso(x+d.bx,y+d.by,topZ);
  const bBot=baseIso(x+d.bx,y+d.by,botZ),aBot=baseIso(x+d.ax,y+d.ay,botZ);
  ground.poly([aTop.x,aTop.y,bTop.x,bTop.y,bBot.x,bBot.y,aBot.x,aBot.y]).fill(palette[wIdx]);
  if(detail){
   // Subtle masonry courses and a soft ground shadow at the base of the retaining wall.
   const courses=(step-ns)*2;
   for(let k=1;k<courses;k++){
    const z=botZ+(topZ-botZ)*k/courses;
    line(ground,baseIso(x+d.ax,y+d.ay,z),baseIso(x+d.bx,y+d.by,z),0x8f7c64,.65);
   }
  }
  line(ground,aTop,bTop,0xfbf5e6,1.1);
  line(ground,aBot,bBot,INK,.75);
 });
}
function paintRamp(x:number,y:number,road:number,slope:{dx:number;dy:number},detail:boolean){
 const s=city.step(x,y),z0=s*TERRACE_PX,facing=camera.facing??0,walls=visibleWalls[facing],palette=TERRACE_WALL[tileS];
 const zAt=(fx:number,fy:number)=>{const u=slope.dx>0?fx:slope.dx<0?1-fx:slope.dy>0?fy:1-fy;return z0+u*TERRACE_PX;};
 const pt=(fx:number,fy:number)=>baseIso(x+fx,y+fy,zAt(fx,fy));
 walls.forEach((side,wIdx)=>{
  const d=WALL_DEF[side],nx=x+d.dx,ny=y+d.dy,zn=city.inside(nx,ny)?city.elev(nx,ny):0;
  const za=zAt(d.ax,d.ay),zb=zAt(d.bx,d.by);
  if(Math.max(za,zb)<=zn)return;
  const aTop=baseIso(x+d.ax,y+d.ay,za),bTop=baseIso(x+d.bx,y+d.by,zb);
  const bBot=baseIso(x+d.bx,y+d.by,Math.min(zb,zn)),aBot=baseIso(x+d.ax,y+d.ay,Math.min(za,zn));
  ground.poly([aTop.x,aTop.y,bTop.x,bTop.y,bBot.x,bBot.y,aBot.x,aBot.y]).fill(palette[wIdx]);
  line(ground,aBot,bBot,INK,.75);
 });
 const deck=[pt(0,0),pt(1,0),pt(1,1),pt(0,1)];
 ground.poly(deck.flatMap(t=>[t.x,t.y])).fill(roadFill(road,detail));
 // Stone stair treads / ribbed ramp surface across the climb.
 const steps=detail?5:3,alongX=slope.dx!==0;
 for(let k=1;k<=steps;k++){
  const t=k/(steps+1);
  const a=alongX?pt(t,.08):pt(.08,t),b=alongX?pt(t,.92):pt(.92,t);
  line(ground,a,b,0x99866e,road===4||road===2?1.5:1.1);
  if(detail)line(ground,{x:a.x,y:a.y-1},{x:b.x,y:b.y-1},0xfaf4e4,.75);
 }
 // Low stone curbs / retaining parapets along both sides of the ramp.
 for(const edge of [.04,.96]){
  const a=alongX?pt(0,edge):pt(edge,0),b=alongX?pt(1,edge):pt(edge,1);
  line(ground,a,b,0xb59e80,2.1);
  line(ground,{x:a.x,y:a.y-1},{x:b.x,y:b.y-1},INK,.65);
 }
 if(laneTiles[y*city.size+x]&2){
  for(const o of [-.065,.065]){
   const a=alongX?pt(0,.5+o):pt(.5+o,0),b=alongX?pt(1,.5+o):pt(.5+o,1);
   line(ground,a,b,0x6f6560,1.3);
  }
 }
}
function paintChunk(c:Chunk,v:Lod,detail:boolean){
 ground=v.g;lamps=v.l;ground.clear();lamps.clear();const S=city.size,f=camera.facing??0;
 const xStart=c.cx*CHUNK,xEnd=Math.min(S,xStart+CHUNK),yStart=c.cy*CHUNK,yEnd=Math.min(S,yStart+CHUNK);
 const xs=f===2||f===3?-1:1,ys=f===1||f===2?-1:1;
 const y0=ys>0?yStart:yEnd-1,yLim=ys>0?yEnd:yStart-1;
 const x0=xs>0?xStart:xEnd-1,xLim=xs>0?xEnd:xStart-1;
 for(let y=y0;y!==yLim;y+=ys)for(let x=x0;x!==xLim;x+=xs){
  const i=y*S+x,road=roadOf(i),zone=zoneOf(i),step=city.step(x,y);tileS=seasonAt(x,y);const L=LITTER[tileS];
  tileZ=step*TERRACE_PX;
  const p=iso(x,y),pts=[p,iso(x+1,y),iso(x+1,y+1),iso(x,y+1)];
  const r=seeded(x*971+y*673+8),dist=Math.min(dev[i],Math.min(x,y,S-1-x,S-1-y));
  // Water (#58) is painted everywhere, developed or not; a bridge is a road on top of it.
  if(city.terrain[i]===WATER){
   paintWater(x,y,r,detail);
   if(road){const slope=rampSlope(city,x,y);if(slope)paintRamp(x,y,road,slope,detail);else paintBridge(x,y,road,r,detail);}
   continue;
  }
  const slope=road?rampSlope(city,x,y):null;
  if(slope){paintRamp(x,y,road,slope,detail);continue;}
  if(step>0)paintTerraceWalls(x,y,step,detail);
  const patch=!road&&!zone&&!city.cells[i]?cover?.[i]:0;
  if(dist>=3){
   if(step>0)ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(TERRACE_TOP[tileS][step-1]);
   countryside(x,y,dist,r,detail);
   // Speckled dissolve: fewer, fainter grains further out.
   if(dist<7){const n=(7-dist)*(detail?9:4);for(let k=0;k<n;k++){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,.8+r()*1.2).fill({color:r()<.15?CONFETTI[(r()*4)|0]:0xe9d9b4,alpha:.5-dist*.05});}}
   if(patch)paintWildGround(x,y,patch,r,detail);
   if(grid)ground.poly(pts.flatMap(t=>[t.x,t.y])).stroke({color:0xd9ccb0,width:.6,alpha:.5});
   continue;
  }
  const sidewalk=!road&&!zone&&(isRoad(x+1,y)||isRoad(x-1,y)||isRoad(x,y+1)||isRoad(x,y-1));
  ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(road?roadFill(road,detail):sidewalk?L.walk:step>0?TERRACE_TOP[tileS][step-1]:L.ground);
  if(patch)paintWildGround(x,y,patch,r,detail);
  const lot=city.buildings.get(city.cells[i]);
  if(lot?.kind==='airport'){
   quad(ground,x,y,x+1,y+1,tileS==='winter'?0xf1f2e9:0xa6bc96);
   const dx=x-lot.x,dy=y-lot.y;
   if(dy<3)quad(ground,x,y,x+1,y+1,tileS==='winter'?0xe2e0d9:0xd4cdbb);
   if(dy===3||dy===4){
    quad(ground,Math.max(x,lot.x+.35),Math.max(y,lot.y+3.25),Math.min(x+1,lot.x+5.65),Math.min(y+1,lot.y+4.75),0x8f9697);
    if(dy===4){
     quad(ground,x+.23,y+.02,x+.68,y+.08,0xfaf5df);
     for(const off of[-.78,.78]){const q=iso(x+.5,lot.y+4+off);ground.circle(q.x,q.y,1.7).fill(0xffe9ad);lamps.circle(q.x,q.y,3.5).fill({color:0xfff0b7,alpha:.85});}
    }
    if((dx===0||dx===5)&&dy===3)for(let k=0;k<3;k++)quad(ground,x+.4+k*.08,y+.4,x+.45+k*.08,y+.9,0xf6f0df);
   }
   continue;
  }
  if(zone&&!road&&!city.cells[i]){
   // Empty zoned lot (#275): a weedy plot behind a low fence, faintly tinted by its zone; the outline only while zoning.
   quad(ground,x,y,x+1,y+1,ZONE_COLOR[zone],.1);
   if(detail)emptyLot(x,y,zone,r);
   if(zoning){const q=[iso(x+.12,y+.12),iso(x+.88,y+.12),iso(x+.88,y+.88),iso(x+.12,y+.88)];ground.poly(q.flatMap(t=>[t.x,t.y])).stroke({color:ZONE_COLOR[zone],width:1.2,alpha:.7});}
  }else if(dist===2&&!sidewalk&&!road){for(let k=0;k<10;k++){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,1.4).fill({color:0xfbf7ee,alpha:.9});}}
  if(grid)ground.poly(pts.flatMap(t=>[t.x,t.y])).stroke({color:0xc9bfa5,width:.6,alpha:.6});
  if(road){paintRoad(x,y,road,r,detail);paintTrack(x,y,detail);}
  if(city.isOpen(x,y)&&dev[i]<3)paintQuay(x,y,road,!!lot&&!lot.wild,detail);
  if(road)continue;
  if(sidewalk&&detail){
   // Paving seams and fallen ginkgo leaves.
   line(ground,iso(x+.5,y),iso(x+.5,y+1),0xe2cc9f,.8);line(ground,iso(x,y+.5),iso(x+1,y+.5),0xe2cc9f,.8);
   for(const t of [.25,.75])ground.moveTo(iso(x+t,y).x,iso(x+t,y).y).lineTo(iso(x+t,y+.5).x,iso(x+t,y+.5).y).moveTo(iso(x+t-.25,y+.5).x,iso(x+t-.25,y+.5).y).lineTo(iso(x+t-.25,y+1).x,iso(x+t-.25,y+1).y).stroke({color:0xe2cc9f,width:.6,alpha:.6});
   for(let k=0,n=(r()*L.n)|0;k<n;k++){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,2.2,1.3).fill(L.color);}
   if(r()<.07&&!city.cells[i]&&!city.at(x-1,y)&&!city.at(x,y-1)&&!city.at(x-1,y-1))person(x+.5,y+.5,r);
  }else if(detail&&!zone){
   for(let k=0;k<3;k++)if(r()<.5){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,1.1).fill({color:CONFETTI[(r()*4)|0],alpha:.75});}
   if(!city.cells[i])for(let k=0;k<6;k++){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,1.1+r()*.6,.7).fill({color:GRAVEL[k%3],alpha:.55});}
  }
 }
 tileZ=0;
// Closed blocks (#58) sit under a pale paper fog with soft hatching; the expansion view outlines the ones for sale.
 if(!city.open[city.blockOf(c.cx*CHUNK,c.cy*CHUNK)]){const cx0=c.cx*CHUNK,cy0=c.cy*CHUNK,cx1=Math.min(S,cx0+CHUNK),cy1=Math.min(S,cy0+CHUNK);
  quad(ground,cx0,cy0,cx1,cy1,0xe4ddcf,.25);
  if(detail)for(let k=2;k<CHUNK*2;k+=4){const a=Math.min(k,CHUNK),b=Math.max(0,k-CHUNK);line(ground,iso(cx0+a,cy0+b),iso(cx0+b,cy0+a),0xd9ccb0,.7);}}
}
const WILD_GRASS:Record<Season,number>={spring:0xb5c797,summer:0xa7bd8e,autumn:0xb8bd88,winter:0xdce2d4};
const GRAVEL=[0xcfc3ae,0xbfb3a0,0xe2d8c6];
// Countryside (#271): beyond the town the land turns into a patchwork of fields and copses instead of bare ground, fading in
// over a few tiles from the edge of development so the town does not stop on a hard line.
const FIELDS:Record<Season,number[]>={spring:[0xd6e4b4,0xe6e8bf,0xdcd6ae,0xcbe0b0],summer:[0xc4dba8,0xd3dea8,0xe2dab0,0xb8d3a0],autumn:[0xe8d9a4,0xdcc89a,0xcfcfa2,0xe9dfb6],winter:[0xebe8df,0xe0d9cb,0xefebe3,0xdcd4c6]};
const WOODS:Record<Season,[number,number]>={spring:[0xb3cf9e,0x8db97c],summer:[0xa2c592,0x7aa96c],autumn:[0xc2c08e,0xc98f52],winter:[0xd9ded5,0xb9c2b5]};
// Smooth noise on a coarse grid: which stretches are fields, which woods.
function landNoise(x:number,y:number){
 const C=6,gx=x/C,gy=y/C,ix=Math.floor(gx),iy=Math.floor(gy),fx=gx-ix,fy=gy-iy,e=(t:number)=>t*t*(3-2*t);
 const h=(a:number,b:number)=>{let v=Math.imul(a*73856093^b*19349663,0x27d4eb2d);v^=v>>>15;return (v>>>0)/4294967296;};
 const top=h(ix,iy)*(1-e(fx))+h(ix+1,iy)*e(fx),bot=h(ix,iy+1)*(1-e(fx))+h(ix+1,iy+1)*e(fx);
 return top*(1-e(fy))+bot*e(fy);
}
function countryside(x:number,y:number,dist:number,r:()=>number,detail:boolean){
 const t=Math.max(0,Math.min(1,(dist-3)/5));if(t<=0)return;
 const v=landNoise(x,y);
 if(v<.42){
  const px=Math.floor(x/3),py=Math.floor(y/2),f=FIELDS[tileS],c=f[Math.abs(Math.imul(px*31+py*17,0x45d9f3b)>>>3)%f.length];
  quad(ground,x,y,x+1,y+1,c,.75*t);
  if(detail&&x%3===0)line(ground,iso(x,y),iso(x,y+1),mix(c,0x8a7a5c,.25),.8);
  if(detail&&y%2===0)line(ground,iso(x,y),iso(x+1,y),mix(c,0x8a7a5c,.25),.8);
 }else if(v>.6){
  const [base,dark]=WOODS[tileS];quad(ground,x,y,x+1,y+1,base,.7*t);
  if(detail)for(let k=0;k<2;k++)if(r()<.75*t){const q=iso(x+.2+r()*.6,y+.2+r()*.6);ground.circle(q.x,q.y-4,4+r()*2).fill(dark).stroke({color:INK,width:.6,alpha:.4});}
 }
}
// A tuft of three blades, a few pixels tall.
function tuft(px:number,py:number,color:number){const q=iso(px,py);ground.moveTo(q.x-2,q.y).lineTo(q.x-3,q.y-3.5).moveTo(q.x,q.y).lineTo(q.x,q.y-4.5).moveTo(q.x+2,q.y).lineTo(q.x+3.2,q.y-3.2).stroke({color,width:.9});}
// Fence posts and a rail along each edge of an empty lot that does not continue into the next empty lot of the same zone.
function emptyLot(x:number,y:number,zone:number,r:()=>number){
 const same=(dx:number,dy:number)=>city.inside(x+dx,y+dy)&&zoneOf((y+dy)*city.size+x+dx)===zone&&!isRoad(x+dx,y+dy)&&!city.cells[(y+dy)*city.size+x+dx];
 const grass=mix(WILD_GRASS[tileS],0xffffff,.15);
 ground.ellipse(iso(x+.5,y+.5).x,iso(x+.5,y+.5).y,18+r()*6,8+r()*3).fill({color:grass,alpha:.45});
 if(tileS!=='winter')for(let k=0;k<5;k++)tuft(x+.15+r()*.7,y+.15+r()*.7,mix(WILD_GRASS[tileS],0x5e7a4a,.4));
 const fence=0xb89a7c,edges:[number,number,number,number,number,number][]=[[0,-1,0,.04,1,.04],[0,1,0,.96,1,.96],[-1,0,.04,0,.04,1],[1,0,.96,0,.96,1]];
 for(const [dx,dy,ax,ay,bx,by] of edges){
  if(same(dx,dy))continue;
  const a=iso(x+ax,y+ay),e=iso(x+bx,y+by);
  for(let k=0;k<=4;k++){const t=k/4,px=a.x+(e.x-a.x)*t,py=a.y+(e.y-a.y)*t;ground.moveTo(px,py).lineTo(px,py-5).stroke({color:fence,width:1});}
  ground.moveTo(a.x,a.y-4).lineTo(e.x,e.y-4).stroke({color:fence,width:.9});
 }
}
const WILD_FLOWERS:Record<Season,number[]>={spring:[0xeea7c1,0xfff5dc],summer:[0xa797d1,0xffed9d],autumn:[0xa887b9,0xffd57e],winter:[]};
function paintWildGround(x:number,y:number,patch:number,r:()=>number,detail:boolean){
 const q=iso(x+.55,y+.48);
 ground.ellipse(q.x,q.y,25+r()*9,11+r()*4).fill({color:WILD_GRASS[tileS],alpha:.4+r()*.22});
 if(patch===2&&detail){
  const flowers=WILD_FLOWERS[tileS];
  if(tileS!=='winter')for(let k=0;k<4;k++)tuft(x+.15+r()*.7,y+.15+r()*.7,mix(WILD_GRASS[tileS],0x5e7a4a,.35));
  for(let k=0;k<5&&flowers.length;k++){
   const p=iso(x+.2+r()*.7,y+.2+r()*.7);
   ground.ellipse(p.x,p.y,2.8,1.9).fill(flowers[k%flowers.length]);
  }
 }
}
// Water (#58): macaron blue with polka dots and a darker shoreline; ice with hairline cracks in winter.
const WATER_FILL:Record<Season,number>={spring:0xa9dcee,summer:0x9fd6ee,autumn:0xa6d4e6,winter:0xe2eff4};
function paintWater(x:number,y:number,r:()=>number,detail:boolean){
 const pts=[iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)],ice=tileS==='winter';
 ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(WATER_FILL[tileS]);
 if(detail){if(ice){if(r()<.25)line(ground,iso(x+r(),y+r()),iso(x+r(),y+r()),0xffffff,.8);}
  else{for(let k=0;k<2;k++){const q=iso(x+.2+r()*.6,y+.2+r()*.6);ground.circle(q.x,q.y,1.3+r()).fill({color:0xffffff,alpha:.45});}
   if(r()<.06){const q=iso(x+.5,y+.5);ground.ellipse(q.x,q.y,7,1.6).fill({color:0xffffff,alpha:.55});}}}
 const land=(dx:number,dy:number)=>city.inside(x+dx,y+dy)&&!city.water(x+dx,y+dy),shore=ice?0xb5cfda:0x6fb3cf;
 if(land(0,-1))line(ground,iso(x,y),iso(x+1,y),shore,1.6);
 if(land(-1,0))line(ground,iso(x,y),iso(x,y+1),shore,1.6);
 if(land(0,1))line(ground,iso(x,y+1),iso(x+1,y+1),shore,1.6);
 if(land(1,0))line(ground,iso(x+1,y),iso(x+1,y+1),shore,1.6);
}
// A bridge: the road deck of its level over the water, with wooden railings where the deck has no road beside it.
function paintQuay(x:number,y:number,road:number,occupied:boolean,detail:boolean){
 const mask=waterfrontEdges(city,x,y);if(!mask)return;
 for(const {bit,dx,dy,ax,ay,bx,by} of SHORE_EDGES){
  if(!(mask&bit)||isRoad(x+dx,y+dy))continue;
  const width=occupied?.15:road?.23:.82,a=x+ax,b=y+ay,c=x+bx,d=y+by;
  const u=a-dx*width,v=b-dy*width,s=c-dx*width,t=d-dy*width;
  quad(ground,Math.min(a,u),Math.min(b,v),Math.max(c,s),Math.max(d,t),0xc18d56);
  line(ground,iso(u,v),iso(s,t),0x966d4e,detail?2:3.5);
  line(ground,iso(a,b),iso(c,d),0xfcdfac,detail?3:6);
  if(detail&&!road&&!occupied)for(const f of [.25,.5,.75]){
   const px=a+(c-a)*f,py=b+(d-b)*f;
   line(ground,iso(px,py),iso(px-dx*width,py-dy*width),0xa47650,1.1);
  }
  if(occupied||road||(dx?y:x)%3!==1)continue;
  const q=iso((u+s)/2,(v+t)/2),winter=tileS==='winter';
  line(ground,q,{x:q.x-2,y:q.y-25},0x775c41,3.5);
  ground.ellipse(q.x-2,q.y-22,14,10).fill(winter?0x9aad9e:0x568050);
  ground.ellipse(q.x+6,q.y-15,6,12).fill(winter?0xc1cfbe:0x6e9852);
  ground.ellipse(q.x-7,q.y-19,6,11).fill(winter?0xe3e9dc:0xa0ba67);
 }
}
function paintBridge(x:number,y:number,level:number,r:()=>number,detail:boolean){
 quad(ground,x,y+.05,x+1,y+.95,0x000000,.06);
 ground.poly([iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)].flatMap(t=>[t.x,t.y])).fill(roadFill(level,detail));
 paintRoad(x,y,level,r,detail);paintTrack(x,y,detail);
 const rail=(a:Point,b:Point)=>{line(ground,a,b,0xa47e60,2);if(detail)for(const t of [.15,.5,.85]){const q={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};line(ground,q,{x:q.x,y:q.y-4},0x8a6a4f,1.4);}};
 if(!isRoad(x,y-1))rail(iso(x,y+.06),iso(x+1,y+.06));
 if(!isRoad(x,y+1))rail(iso(x,y+.94),iso(x+1,y+.94));
 if(!isRoad(x-1,y))rail(iso(x+.06,y),iso(x+.06,y+1));
 if(!isRoad(x+1,y))rail(iso(x+.94,y),iso(x+.94,y+1));
}
const isServiceLayer=(l:Layer):l is Exclude<ServiceKind,'utility'>|'highschool'=>l==='highschool'||SERVICE_KINDS.some(k=>k!=='utility'&&k===l);
// Info layer tint for one chunk, from the latest analysis the worker sent.
function paintInfo(c:Chunk){
 const g=c.info,S=city.size;g.clear();
 if(layer==='none'||layer==='workAccess')return;
 const a=analysis;
 const prev=(layer==='library'||isServiceLayer(layer))&&coveragePreview&&coveragePreview.kind===layer?coveragePreview:null;
 const library=layer==='library'?a?.library:null;
 // 公共交通 (#57, #108): stops' walking catchment, with each running line's route in its own colour on top.
 const m=layer==='library'?(prev?.cov??null):layer==='traffic'?null:isOnDemandLayer(layer)?(layerData?.layer===layer?layerData.map:null):isServiceLayer(layer)?(prev?.cov??a?.coverage[layer]??null):a?a[layer]:null;
 if(!m&&!library&&(layer!=='traffic'||!a))return;
 if(layer==='transit'&&a&&routeOf?.a!==a)routeOf={a,data:transitLayerData(city,a.transit.plan,a.traffic.transit.segments,ROAD_REACH,(x,y,z=0)=>baseIso(x,y,z+surfaceElev(city,x,y)))};
 for(let y=c.cy*CHUNK;y<Math.min(S,(c.cy+1)*CHUNK);y++)for(let x=c.cx*CHUNK;x<Math.min(S,(c.cx+1)*CHUNK);x++){
  const i=y*S+x;if(Math.min(dev[i],x,y,S-1-x,S-1-y)>=3&&!(layer==='transit'&&routeOf?.data.edges.has(i)))continue;
  tileZ=city.elev(x,y);
  if(layer==='transit'){const d=routeOf?.data;if(d&&d.colors[i]>=0)quad(g,x,y,x+1,y+1,d.colors[i],.18+.3*d.strength[i]);continue;}
  if(layer==='garbage'){const b=city.at(x,y);if(b&&trashSource(b))quad(g,x,y,x+1,y+1,ramp(trashRatio(b),true),.62);}
  else if(library&&!prev)quad(g,x,y,x+1,y+1,ramp(library.get(i)??0,false),.62);
  else if(!m){if(city.roads[i]&&city.roads[i]!==4)quad(g,x,y,x+1,y+1,ramp(loadOf(city.roads,a!.traffic.flow,i,(laneTiles[i]&1)===1)/1.2,true),.8);} // full = this level's own capacity (#57)
  // Low values keep the rose end of the ramp (an uncovered block reads as red); cells the planned facility adds turn mint.
  else if(prev&&prev.gain[i])quad(g,x,y,x+1,y+1,0x6ec4a0,.75);
  else if(m[i]>=0)wash(g,x,y,m,BAD_HIGH.has(layer)); // supply layers are -1 off their chain's buildings
 }
 tileZ=0;
 if(layer==='transit'&&routeOf)for(let y=c.cy*CHUNK;y<Math.min(S,(c.cy+1)*CHUNK);y++)for(let x=c.cx*CHUNK;x<Math.min(S,(c.cx+1)*CHUNK);x++){
  const i=y*S+x,d=routeOf.data;
  for(const e of d.edges.get(i)??[]){g.moveTo(e.x0,e.y0).lineTo(e.x1,e.y1).stroke({color:0xfff9ec,width:e.width+2,alpha:.9,cap:'round'});g.moveTo(e.x0,e.y0).lineTo(e.x1,e.y1).stroke({color:e.color,width:e.width,cap:'round'});}
  for(const s of d.stops.get(i)??[]){const p=baseIso(x+.5,y+.5,surfaceElev(city,x+.5,y+.5));g.circle(p.x+s.offset,p.y,3.5).fill(s.color).stroke({color:0xfff9ec,width:1.5});}
 }
}
// A data layer as a watercolour wash (#276): a light fill crossed by a faint hatch, and where the value steps to another band (or the wash ends) a
// darker line just inside the edge, like pigment pooling at the rim. The bands follow the legend's ramp.
const WASH_BANDS=4;
function wash(g:Graphics,x:number,y:number,m:Float32Array|number[],badHigh:boolean){
 const S=city.size,i=y*S+x,band=(j:number)=>m[j]>=0?Math.round(m[j]*WASH_BANDS):-1,own=band(i),color=ramp(m[i],badHigh),rim=mix(color,INK,.3);
 quad(g,x,y,x+1,y+1,color,.45);
 if(y%2===0){const h0=iso(x,y+.5),h1=iso(x+1,y+.5);g.moveTo(h0.x,h0.y).lineTo(h1.x,h1.y).stroke({color:rim,width:1,alpha:.35});}
 const k=.07;
 for(const [dx,dy,ax,ay,bx,by] of [[0,-1,0,k,1,k],[0,1,0,1-k,1,1-k],[-1,0,k,0,k,1],[1,0,1-k,0,1-k,1]] as const){
  const nx=x+dx,ny=y+dy;
  if(nx>=0&&ny>=0&&nx<S&&ny<S&&band(ny*S+nx)===own)continue;
  const a=iso(x+ax,y+ay),e=iso(x+bx,y+by);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:rim,width:1.8,alpha:.7,cap:'round'});
 }
}
// Bad → middling → good: rose, butter, mint.
function ramp(v:number,badHigh:boolean){const t=Math.max(0,Math.min(1,badHigh?1-v:v)),A=[0xe58a8a,0xf5d88a,0x6cc497],k=t<.5?0:1,u=t<.5?t*2:(t-.5)*2;const a=A[k],b=A[k+1],m=(s:number)=>Math.round(((a>>s)&255)*(1-u)+((b>>s)&255)*u);return m(16)<<16|m(8)<<8|m(0);}
const SHIRTS=[0xdf8a86,0x8496c4,0x76b094,0xeabf6c,0xa894cc];
function person(px:number,py:number,r:()=>number){
 const p=iso(px,py);ground.ellipse(p.x+2,p.y,4,1.6).fill({color:0x7a6258,alpha:.18});
 ground.roundRect(p.x-2.4,p.y-9,4.8,9,1.5).fill(0x6e5e66);
 ground.roundRect(p.x-3,p.y-16,6,8,2).fill(SHIRTS[(r()*5)|0]).stroke({color:INK,width:1});
 ground.circle(p.x,p.y-19,3).fill(0xf6d2b8).stroke({color:INK,width:1});
}

function invalidateInfo(){for(const c of chunks)c.infoOf=null;}
function repaintInfoChunks(ids:Set<number>){sync();for(const k of ids){const c=chunks[k];if(!c)continue;if(c.info.visible)paintInfo(c);else c.infoOf=null;}}
return {
 set transitionMs(ms:number){transitionMs=ms;},
 get activeFades(){return fades.size;},
 transitionFrame(dt:number){fades.update(dt);},
 finishTransitions(){sync();do{paintGround();}while(groundPending);fades.finishAll();},
 resetChunks(){sync();resetChunks();},
 markChanges(){sync();markChanges();},
 reorient(){sync();reorient();},
 paintGround(eager=false){sync();paintGround(eager);},
 rasterFrame(now=performance.now()){rasterFrame(now);},
 invalidateInfo,repaintInfoChunks,
 chunkKey(i:number){const S=read().city.size;return ((((i/S)|0)/CHUNK)|0)*chunkN+(((i%S)/CHUNK)|0);},
 get pending(){return groundPending;},
 get stats(){return {total:chunks.length,visible:chunks.filter(c=>c.lod.some(v=>v.l.visible)).length,pending:groundPending,builds:chunkBuilds,lastMs:chunkMs,rasterCount,rasterPixels,rasterBuilds};},
};
}
