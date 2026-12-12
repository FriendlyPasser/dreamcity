import { halo } from './night';
import { isLandmark } from './landmarks';
import { isLarge, type LargeKind } from './large';
import { Graphics, Rectangle, Sprite, Texture, type Application } from 'pixi.js';
import { project, viewTile, visibleWalls, type Facing } from './camera';
import { palette, seeded, isService, ZONE_OF, housesPeople, type Building, type City, type CleanKind, type CultureKind, type Kind, type Point, type ServiceKind, type WealthTier } from './core';
import type { Season } from './seasons';
import { SHOPS, shopIndex, type Shop } from './shops';
import { isClean, isCulture } from './neighborhood';
import { GARBAGE, isWaste, type WasteKind } from './garbage';
import { SHORE_EDGES } from './waterfront';
// Style tokens: soft warm-brown ink (not black) and three-tone faces (top lightest, left base, right darkest),
// shaded toward warm brown rather than purple so the city reads gentle and warm.
export const INK=0x76625f, LINE=1.6;
export const SHADE=0x8a6a5c, SHADOW=0x7a6258, DARK=0x6e5e66;
export const FLOOR=20, BASE=6;
export const STATION_RAIL=2.55;
export const heightOf=(b:Pick<Building,'floors'>)=>b.floors*FLOOR+BASE;
const hex=(s:string)=>parseInt(s.slice(1),16);
export function mix(a:number,b:number,t:number){const m=(s:number)=>Math.round(((a>>s)&255)*(1-t)+((b>>s)&255)*t);return m(16)<<16|m(8)<<8|m(0);}
export const faces=(c:number)=>({top:mix(c,0xfff8ec,.36),left:c,right:mix(c,SHADE,.34)});
// Flat roofs sit one step below the sunlit wall so blocks still read apart from far away (#273).
const ROOF_TONE=0x9a7462;
const roofOf=(c:number)=>mix(c,ROOF_TONE,.3);
// Toward the colour's own grey: everyday homes step back so landmarks, shrines, awnings and lanterns carry the colour.
const muted=(c:number,k:number)=>{const l=Math.round(((c>>16)&255)*.3+((c>>8)&255)*.59+(c&255)*.11);return mix(c,l<<16|l<<8|l,k);};
// Building colours are pulled a little toward cream so the pastels stay soft.
const soften=(c:number)=>mix(c,0xf3e6d3,.14);
export function polygon(g:Graphics,pts:Point[],color:number,stroke:number|false=LINE,alpha=1){if(!pts.length)return;g.poly(pts.flatMap(p=>[p.x,p.y])).fill({color,alpha});if(stroke)g.stroke({color:INK,width:stroke,join:'round'});}
type Wall = typeof visibleWalls[number][number];
type Axis = 'L'|'R';
let facing:Facing=0,iso=project();
const wallOf=(axis:Axis,normal=1):Wall=>axis==='L'?(normal>0?'+y':'-y'):(normal>0?'+x':'-x');
const wallVisible=(axis:Axis,normal=1)=>visibleWalls[facing].some(side=>side===wallOf(axis,normal));
const wallOnLeft=(axis:Axis,normal=1)=>visibleWalls[facing][0]===wallOf(axis,normal);
const normalX=()=>wallVisible('R')?1:-1;
const normalY=()=>wallVisible('L')?1:-1;
function block(g:Graphics,x:number,y:number,w:number,d:number,z:number,h:number,c:number,lw=LINE,top?:number){
 const f=faces(c),a=iso(x,y,z+h),b=iso(x+w,y,z+h),c1=iso(x+w,y+d,z+h),e=iso(x,y+d,z+h);
 const nx=normalX(),ny=normalY(),xr=nx>0?x+w:x,yl=ny>0?y+d:y;
 const drawX=()=>polygon(g,wallQuad('R',xr,y,0,d,z,z+h,nx),wallOnLeft('R',nx)?f.left:f.right,lw);
 const drawY=()=>polygon(g,wallQuad('L',x,yl,0,w,z,z+h,ny),wallOnLeft('L',ny)?f.left:f.right,lw);
 if(wallOnLeft('L',ny)){drawY();drawX();}else{drawX();drawY();}
 polygon(g,[a,b,c1,e],top??f.top,lw);
}
// u runs along the world wall; its normal determines whether it is visible.
const wallQuad=(side:Axis,x:number,y:number,u0:number,u1:number,z0:number,z1:number,normal=1):Point[]=>!wallVisible(side,normal)?[]:side==='L'
 ?[iso(x+u0,y,z1),iso(x+u1,y,z1),iso(x+u1,y,z0),iso(x+u0,y,z0)]
 :[iso(x,y+u0,z1),iso(x,y+u1,z1),iso(x,y+u1,z0),iso(x,y+u0,z0)];
// Side layers filled while drawing one building: lit windows for night, and two bunting frames that flutter.
let glow:Graphics|null=null,flags:Graphics[]|null=null,signs:Point[]|null=null;
let chimneys:Point[]|null=null,cast:Caster=null;
// Far art (#274): from far out a building keeps its outline, wall and roof colours, awnings and night windows; windows,
// balconies, laundry and roof props are left out because their lines turn into grey noise at that size.
let far=false,vacantArt=false;
const mark=(p:Point)=>{signs?.push({x:p.x,y:p.y});};
const LIT=0xffd98a;
// Warm light fades out across the wall. These shapes are baked once into the
// existing night texture, never re-drawn as the sun moves.
function light(pts:Point[],color=LIT,alpha=1){
 if(vacantArt||!glow||!pts.length)return;
 const c=pts.reduce((a,p)=>({x:a.x+p.x/pts.length,y:a.y+p.y/pts.length}),{x:0,y:0});
 halo(glow,c.x,c.y,15,alpha*.52);
 polygon(glow,pts,color,false,alpha);
}
const STRIPES:[number,number][]=[[0xdf8a86,0xfdf6ec],[0x8496c4,0xfdf6ec],[0x76b094,0xfdf6ec],[0xeabf6c,0xfdf6ec]];
const FLAGS=[0xdf8a86,0x8496c4,0xeabf6c,0x76b094,0xfdf6ec];
// Awning styles: 0 striped with scallops, 1 solid with polka dots, 2 striped with a flat valance.
function awning(g:Graphics,side:'L'|'R',x:number,y:number,u0:number,u1:number,z:number,pair:[number,number],style=0){
 if(!wallVisible(side))return;
 const n=Math.max(4,Math.round((u1-u0)*5)),out=.32,step=(u1-u0)/n;
 for(let i=0;i<n;i++){const a=u0+i*step,e=a+step,col=style===1?pair[0]:pair[i%2];
  const pts=side==='L'?[iso(x+a,y,z+9),iso(x+e,y,z+9),iso(x+e,y+out,z),iso(x+a,y+out,z)]:[iso(x,y+a,z+9),iso(x,y+e,z+9),iso(x+out,y+e,z),iso(x+out,y+a,z)];
  polygon(g,pts,col,false);
  if(glow&&!vacantArt)polygon(glow,pts,col===0xfdf6ec?0xffe4a4:mix(col,0xff9134,.45),false,.6);
 }
 const o=side==='L'?[iso(x+u0,y,z+9),iso(x+u1,y,z+9),iso(x+u1,y+out,z),iso(x+u0,y+out,z)]:[iso(x,y+u0,z+9),iso(x,y+u1,z+9),iso(x+out,y+u1,z),iso(x+out,y+u0,z)];
 g.poly(o.flatMap(p=>[p.x,p.y])).stroke({color:INK,width:1.6,join:'round'});
 if(style===1){for(let i=0;i<n;i++)for(const [t,k] of [[.3,.35],[.75,.7]]){const p=side==='L'?iso(x+u0+(i+t)*step,y+out*k,z+9*(1-k)):iso(x+out*k,y+u0+(i+t)*step,z+9*(1-k));g.circle(p.x,p.y,1.3).fill(0xfdf6ec);}return;}
 if(style===2){polygon(g,side==='L'?[iso(x+u0,y+out,z),iso(x+u1,y+out,z),iso(x+u1,y+out,z-4),iso(x+u0,y+out,z-4)]:[iso(x+out,y+u0,z),iso(x+out,y+u1,z),iso(x+out,y+u1,z-4),iso(x+out,y+u0,z-4)],pair[0],1.2);return;}
 // Scalloped valance.
 for(let i=0;i<n;i++){const p=side==='L'?iso(x+u0+(i+.5)*step,y+out,z):iso(x+out,y+u0+(i+.5)*step,z);g.circle(p.x,p.y,2.2).fill(pair[i%2]).stroke({color:INK,width:1});}
}
const BOX_BLOOMS = [0xf08aa0, 0xfdfaf2, 0xf6c343] as const;
const wallPt = (side: 'L' | 'R', x: number, y: number, u: number, out: number, z: number, normal=1): Point =>
 side === 'L' ? iso(x + u, y + out*normal, z) : iso(x + out*normal, y + u, z);
function waterfrontShop(g:Graphics,mask:number,x0:number,y0:number,x1:number,y1:number,h:number,far:boolean){
 for(const {bit,dx,dy} of SHORE_EDGES){
  if(!(mask&bit))continue;
  const side=dx?'R':'L',normal=dx||dy;
  const x=dx>0?x1:x0,y=dy>0?y1:y0,len=dx?y1-y0:x1-x0;
  const p=(u:number,out:number,z:number)=>wallPt(side,x,y,u,out,z,normal);
  if(far){
   polygon(g,[p(.08,-.06,h+1),p(len-.08,-.06,h+1),p(len-.08,-.32,h+1),p(.08,-.32,h+1)],0x26736f,1.5);
   polygon(g,[p(len*.4,-.06,h+1),p(len*.6,-.06,h+1),p(len*.6,-.32,h+1),p(len*.4,-.32,h+1)],0xffe7ad,false);
  }
  if(!wallVisible(side,normal))continue;
  polygon(g,[p(.06,0,3),p(len-.06,0,3),p(len-.06,0,18),p(.06,0,18)],0x356a68,1.2);
  const m=len/2;
  for(const [a,b,color] of [[.02,m,0x438981],[m,len-.02,0xf6dfb2]])polygon(g,[p(a,0,22),p(b,0,22),p(b,.38,15),p(a,.38,15)],color,1.1);
 }
}
function flowerBox(g: Graphics, side: 'L' | 'R', x: number, y: number, u0: number, u1: number, z: number, rich: boolean, normal=1) {
 polygon(
  g,
  [wallPt(side, x, y, u0, 0, z, normal), wallPt(side, x, y, u1, 0, z, normal), wallPt(side, x, y, u1, 0.08, z - 4, normal), wallPt(side, x, y, u0, 0.08, z - 4, normal)],
  0xc58a5c,
  1,
 );
 if (rich) {
  polygon(
   g,
   [wallPt(side, x, y, u0, 0.04, z + 2.2, normal), wallPt(side, x, y, u1, 0.04, z + 2.2, normal), wallPt(side, x, y, u1, 0.04, z - 0.4, normal), wallPt(side, x, y, u0, 0.04, z - 0.4, normal)],
   0x4e9f6d,
   false,
  );
 }
 const r = rich ? 1.9 : 1.6, zBloom = rich ? z + 1.4 : z + 1;
 for (let k = 0; k < 3; k++) {
  const t = rich ? 0.18 + k * 0.32 : 0.2 + k * 0.3;
  const p = wallPt(side, x, y, u0 + (u1 - u0) * t, 0.04, zBloom, normal);
  g.circle(p.x, p.y, r).fill(BOX_BLOOMS[k]);
 }
}
function vacantWeeds(g:Graphics,x0:number,y0:number,w:number,d:number,rand:()=>number){
 const n=Math.max(3,Math.round((w+d)*2));
 for(let i=0;i<n;i++){
  const along=rand()*(w+d);
  const x=along<w?x0+along:x0+w+rand()*.12,y=along<w?y0+d+rand()*.12:y0+(along-w);
  const p=iso(x,y,0),h=2+rand()*5,lean=(rand()-.5)*2.2;
  g.moveTo(p.x,p.y).lineTo(p.x+lean,p.y-h).stroke({color:rand()>.45?0x6a8a4e:0x7b9a58,width:1,cap:'round'});
 }
}
// Reuse the day roll for stable night occupancy and different room temperatures. Mid-rise fronts get balconies, low ones flower boxes.
function windows(g:Graphics,side:'L'|'R',x:number,y:number,len:number,floors:number,from:number,rand:()=>number,extras=0,wealth:WealthTier='mid',normal=1){
 const visible=wallVisible(side,normal),left=wallOnLeft(side,normal);
 const cols=Math.max(1,Math.round(len*1.5)),ww=.26,gap=len/cols;
 for(let f=from;f<floors;f++)for(let i=0;i<cols;i++){
  const z=BASE+f*FLOOR+5,u=(i+.5)*gap-ww/2,r=rand();
  if(!visible)continue;
  if(vacantArt){
   polygon(g,wallQuad(side,x,y,u,u+ww,z,z+11,normal),0x4a4a52,1.4);
   if(!far){
    const cloth=r<.5?0xcbb89a:0xb39a86;
    polygon(g,wallQuad(side,x,y,u+.02,u+ww-.02,z+1,z+10.5,normal),cloth,1);
    const a=wallPt(side,x,y,u+ww*.45,.02,z+2,normal),e=wallPt(side,x,y,u+ww*.45,.02,z+10,normal);
    g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:.8,alpha:.55});
   }
   continue;
  }
  if(far&&r>=.36)continue;
  const pane=wallQuad(side,x,y,u,u+ww,z,z+11,normal);
  if(r<.36)light(pane,r<.12?0xffe2a1:r<.24?0xffb779:0xffce90,r<.24?.96:.68);
  if(far)continue;
  const glass=r<.16?0xffe7a3:left?0xe2e7ea:0xc9d2dc;
  polygon(g,pane,glass,1.4);
  if(r>=.16&&r<.5){const a=wallQuad(side,x,y,u+.05,u+.11,z+3,z+9,normal);polygon(g,a,0xffffff,false,.75);} // glint
  if(r>.82&&wealth!=='poor'){const p=wallPt(side,x,y,u+ww/2,.05,z+2,normal);g.ellipse(p.x,p.y,4.5,2.6).fill(0x6dbf8b).stroke({color:INK,width:1});}
  const s=wallQuad(side,x,y,u-.03,u+ww+.03,z-1.5,z, normal);polygon(g,s,0xfdfaf2,1);
  if(normal>0&&side==='L'&&extras===1&&f>0&&(i+f)%2===0){
   balcony(g,x+u-.05,y,ww+.1,z-2);
   if(wealth==='rich')flowerBox(g,'L',x,y+.16,u-.02,u+ww+.02,z+5,true);
  }else if(wealth==='rich'){
   flowerBox(g,side,x,y,u-.02,u+ww+.02,z,true,normal);
  }else if(normal>0&&side==='L'&&extras===2&&r>.55&&r<.82&&wealth!=='poor'){
   flowerBox(g,'L',x,y,u-.02,u+ww+.02,z,false);
  }
 }
}
// A slab with a railing, sticking out of the +y wall.
function balcony(g:Graphics,x:number,y:number,len:number,z:number){
 polygon(g,[iso(x,y,z),iso(x+len,y,z),iso(x+len,y+.16,z),iso(x,y+.16,z)],0xf3f1ee,1.2);
 polygon(g,[iso(x,y+.16,z),iso(x+len,y+.16,z),iso(x+len,y+.16,z-2.5),iso(x,y+.16,z-2.5)],0xd9d6e6,1);
 const a=iso(x,y+.16,z+7),e=iso(x+len,y+.16,z+7);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1.1});
 for(let k=0;k<=4;k++){const p=iso(x+len*k/4,y+.16,z),q=iso(x+len*k/4,y+.16,z+7);g.moveTo(p.x,p.y).lineTo(q.x,q.y).stroke({color:INK,width:.8});}
}
// signs: centres of a shop's signs in the art's local space (the opening flash, #83 part 5).
// cast: pixel height of the box that throws a ground shadow (shadows.ts), 'tree' for a tree, null for flat or irregular art.
export type Caster=number|'tree'|null;
export type BuildingArt={g:Graphics;glow:Graphics;flags:Graphics[];signs:Point[];chimneys:Point[];cast:Caster};
// id picks the shop kind of shops and mixed-use buildings (#81); without it they get the plain storefront.
export type PlotKind = 'farm' | 'forest';
export const isSeamlessPlot = (k: Kind): k is PlotKind => k === 'farm' || k === 'forest';
export type PlotMask = number;
/**
 * Perimeter same-kind neighbour bitmask for a w×d farm or forest plot:
 * - bits [0 .. w-1]:           N edge (-y), tiles (x + i, y - 1)
 * - bits [w .. 2w-1]:          S edge (+y), tiles (x + i, y + d)
 * - bits [2w .. 2w+d-1]:       W edge (-x), tiles (x - 1, y + j)
 * - bits [2w+d .. 2w+2d-1]:    E edge (+x), tiles (x + w, y + j)
 * - bits [2w+2d .. 2w+2d+3]:   NW, NE, SW, SE outer corners (each set only when both incident edge tiles match)
 */
export function plotMaskOf(city: Pick<City, 'at'>, b: Pick<Building, 'x' | 'y' | 'w' | 'd' | 'kind'>): PlotMask {
 if (!isSeamlessPlot(b.kind)) return 0;
 const { x, y, w, d, kind } = b;
 if (2 * w + 2 * d + 4 > 30) return 0;
 const same = (gx: number, gy: number) => city.at(gx, gy)?.kind === kind;
 let mask = 0;
 for (let i = 0; i < w; i++) {
  if (same(x + i, y - 1)) mask |= 1 << i;
  if (same(x + i, y + d)) mask |= 1 << (w + i);
 }
 for (let j = 0; j < d; j++) {
  if (same(x - 1, y + j)) mask |= 1 << (2 * w + j);
  if (same(x + w, y + j)) mask |= 1 << (2 * w + d + j);
 }
 const c = 2 * w + 2 * d;
 if ((mask & 1) && (mask & (1 << (2 * w))) && same(x - 1, y - 1)) mask |= 1 << c;
 if ((mask & (1 << (w - 1))) && (mask & (1 << (2 * w + d))) && same(x + w, y - 1)) mask |= 1 << (c + 1);
 if ((mask & (1 << w)) && (mask & (1 << (2 * w + d - 1))) && same(x - 1, y + d)) mask |= 1 << (c + 2);
 if ((mask & (1 << (2 * w - 1))) && (mask & (1 << (2 * w + 2 * d - 1))) && same(x + w, y + d)) mask |= 1 << (c + 3);
 return mask;
}
// A field (#370): same-kind plots joined edge to edge, drawn as one crop or one stand of trees. color and variant come from
// the field's oldest plot, so a plot joining a field takes its crop and the older plots keep theirs. mark: this plot carries one
// of the field's scarecrows, sheds or greenhouses, one per MARK_TILES tiles, the first at the back of the field.
export type PlotField = { color: number; variant: number; mark: boolean };
export type PlotLook = { plotMask: PlotMask; field: PlotField };
const MARK_TILES = 16;
export function plotLooks(city: Pick<City, 'at' | 'buildings'>): Map<number, PlotLook> {
 const out = new Map<number, PlotLook>(), seen = new Set<number>();
 for (const start of city.buildings.values()) {
  if (!isSeamlessPlot(start.kind) || seen.has(start.id)) continue;
  const plots: Building[] = [start];
  seen.add(start.id);
  const visit = (gx: number, gy: number) => {
   const q = city.at(gx, gy);
   if (q && q.kind === start.kind && !seen.has(q.id)) { seen.add(q.id); plots.push(q); }
  };
  for (let i = 0; i < plots.length; i++) {
   const { x, y, w, d } = plots[i];
   for (let k = 0; k < w; k++) { visit(x + k, y - 1); visit(x + k, y + d); }
   for (let k = 0; k < d; k++) { visit(x - 1, y + k); visit(x + w, y + k); }
  }
  const anchor = plots.reduce((a, b) => b.id < a.id ? b : a);
  const tiles = plots.reduce((n, b) => n + b.w * b.d, 0);
  const back = plots.reduce((a, b) => b.x + b.y < a.x + a.y || (b.x + b.y === a.x + a.y && b.x < a.x) ? b : a);
  const marked = new Set<Building>([back]);
  const gap = (a: Building, b: Building) => (a.x + a.w / 2 - b.x - b.w / 2) ** 2 + (a.y + a.d / 2 - b.y - b.d / 2) ** 2;
  for (let want = Math.min(plots.length, Math.ceil(tiles / MARK_TILES)); marked.size < want;) {
   let best = back, far = -1;
   for (const p of plots) {
    if (marked.has(p)) continue;
    let near = Infinity;
    for (const m of marked) near = Math.min(near, gap(p, m));
    if (near > far) { far = near; best = p; }
   }
   marked.add(best);
  }
  for (const p of plots) out.set(p.id, { plotMask: plotMaskOf(city, p), field: { color: anchor.color, variant: anchor.variant, mark: marked.has(p) } });
 }
 return out;
}
export type Look=Pick<Building,'w'|'d'|'floors'|'color'|'kind'|'variant'>&{far?:boolean;id?:number;wealth?:WealthTier;plotMask?:PlotMask;field?:PlotField;railAxis?:'x'|'y';fill?:number;shoppingFront?:boolean;promenade?:boolean;vacant?:boolean;waterfront?:number};
export const factoryStyle=(b:Pick<Look,'id'|'variant'>)=>(Math.abs(b.id??0)+b.variant)%4;
export function drawBuilding(b:Look,season:Season='autumn',facade=false,angle:Facing=0):BuildingArt{
 const out:BuildingArt={g:new Graphics(),glow:new Graphics(),flags:[new Graphics(),new Graphics()],signs:[],chimneys:[],cast:null};
 glow=out.glow;flags=out.flags;signs=out.signs;chimneys=out.chimneys;cast=null;far=!!b.far&&hasFarArt(b.kind);vacantArt=!!b.vacant;facing=angle;iso=project(angle);
 try{drawInto(out.g,b,season,facade);if(vacantArt)out.glow.clear();out.cast=cast;inkWeights(out.g,b);}finally{glow=null;flags=null;signs=null;chimneys=null;cast=null;far=false;vacantArt=false;facing=0;iso=project();}
 return out;
}
const ROOFS=[0xd9806f,0x7f8fc9,0x6fae9c];
// Homes, shops and mixed-use: the art that has a far version (windows and roof props left out). Everything else draws the same at every zoom.
export const hasFarArt=(k:Kind)=>!isService(k)&&!isLandmark(k)&&!isLarge(k)&&!isWaste(k)&&!isCulture(k)&&!isClean(k)&&
 !['tree','decor','university','depot','dock','station','pier','airport','library','nursery','park','farm','forest','stop','tramstop','metrostation','factory','lab'].includes(k);
// Ink weights (#274): silhouettes get a heavier line, inner details a finer one, and each stroke wavers a little as if hand drawn.
// Seeded by the look so a texture comes out the same every time it is baked.
function inkWeights(g:Graphics,b:Look){
 const q=seeded(b.color*7+b.variant*13+b.floors*31+b.w*3+b.d*5+1);
 for(const ins of g.context.instructions){
  if(ins.action!=='stroke')continue;
  const st=ins.data.style,w=st.width;
  st.width=(w>=1.5?w*1.3:w*.7)*(.92+q()*.16);
 }
}
function drawInto(g:Graphics,b:Look,season:Season,facade=false){
 // A shop kind brings its own wall colour, so the colour drops out of the texture key (artKey).
 const shop=SHOPS[shopIndex(b)];if(shop)b={...b,color:shop.wall};
 const c=soften(hex(palette[b.color])),rand=seeded(b.color*131+b.variant*17+b.floors*7+b.w*3+b.d+(b.kind==='shop'?999:0));
 if(b.kind==='tree'){cast='tree';return drawTree(g,b.color,b.variant,season);}
 if(b.kind==='decor')return drawDecor(g,b.variant,season);
 if(isLandmark(b.kind))return drawLandmark(g,b.kind,season);
 if(isWaste(b.kind))return drawWaste(g,b.kind,season,b.fill??0);
 if(b.kind==='university')return drawUniversity(g,season,rand);
 if(isLarge(b.kind))return drawLarge(g,b.kind,season,c,rand);
 if(b.kind==='depot'||b.kind==='dock')return drawFreight(g,b.kind,season,rand);
 if(b.kind==='station'||b.kind==='pier')return drawPassenger(g,b,season);
 if(b.kind==='airport')return drawAirport(g,season);
 if(b.kind==='library'||b.kind==='nursery'||isCulture(b.kind)||isClean(b.kind))return drawNeighborhood(g,b.kind,season,rand);
 if(b.kind==='park')return drawPark(g,b.w,b.d,season);
 if(b.kind==='farm')return drawFarm(g,b.w,b.d,b.field?.color??b.color,b.variant,season,rand,b.plotMask??0,b.field?.mark??true);
 if(b.kind==='forest')return drawForest(g,b.w,b.d,b.field?.color??b.color,b.field?.variant??b.variant,season,rand,b.plotMask??0);
 if(b.kind==='stop')return drawStop(g,season);
 if(b.kind==='tramstop')return drawTramStop(g,season);
 if(b.kind==='metrostation')return drawMetroStation(g,season);
 const x0=.08,y0=.08,w=b.w-.16,d=b.d-.16,h=heightOf(b),xr=x0+w,yl=y0+d;
 cast=h;
 // Contact darkening hugging the foot of the two front walls (view space); the cast shadow is its own layer.
 const a=viewTile(x0,y0,facing),b0=viewTile(xr,yl,facing),p=project(),u0=Math.min(a.x,b0.x),u1=Math.max(a.x,b0.x),v0=Math.min(a.y,b0.y),v1=Math.max(a.y,b0.y);
 polygon(g,[p(u0-.04,v1),p(u1,v1),p(u1+.08,v1+.08),p(u0,v1+.08)],SHADOW,false,.3);
 polygon(g,[p(u1,v0),p(u1,v1),p(u1+.08,v1+.08),p(u1+.08,v0)],SHADOW,false,.3);
 const isRes=housesPeople(ZONE_OF[b.kind]);
 const wealth:WealthTier=isRes?(b.wealth??'mid'):'mid';
 const tone=isRes&&!shop?muted(c,.16):c,wallCol=wealth==='rich'?mix(tone,0xfffaf0,.22):wealth==='poor'?mix(tone,0x9b8e84,.28):tone;
 block(g,x0,y0,w,d,0,h,wallCol,LINE,roofOf(wallCol));
 if(b.kind==='factory')return drawFactory(g,x0,y0,w,d,h,c,rand,factoryStyle(b));
 if(b.kind==='lab')return drawLab(g,x0,y0,w,d,h,b.floors,rand);
 if(isService(b.kind))return drawService(g,b.kind,b.floors,x0,y0,w,d,h,c,rand);
 // Looks by height: cottages (1–2 floors) get flower boxes and sometimes a pitched roof, mid-rise (3) balconies, towers (4–5) rooftop machinery.
 // Mixed-use always has shops on the ground floor; cottages never do.
 const shopFront=b.kind==='shop'||b.kind==='mixed'||(b.variant===1&&b.kind!=='cottage'),corner=(b.kind==='shop'||b.kind==='mixed')&&b.variant===2&&d>.7;
 const gable=(b.kind==='home'&&b.floors<=2&&b.variant===2)||b.kind==='cottage',extras=b.floors>=3?1:2;
 if(wealth==='poor'&&!far)drawPatches(g,x0,y0,w,d,h,wallCol,shopFront,corner,gable,b.color*31+b.variant*7+b.floors);
 windows(g,'L',x0,yl,w,b.floors,shopFront?1:0,rand,extras,wealth);
 windows(g,'R',xr,y0,d,b.floors,corner?1:0,rand,0,wealth);
 if(!wallVisible('L'))windows(g,'L',x0,y0,w,b.floors,0,seeded(b.color*31+b.variant*7),0,wealth,-1);
 if(!wallVisible('R'))windows(g,'R',x0,y0,d,b.floors,0,seeded(b.color*17+b.variant*11),0,wealth,-1);
 if(vacantArt&&!far)vacantWeeds(g,x0,y0,w,d,rand);
 const awn=(b.color+b.variant+b.w)%3,stripes=STRIPES[(b.color+b.variant)%STRIPES.length];
 // Ground floor: storefront band + awning, or a simple door.
 if(shop){
  const top=b.kind==='shop'?FLOOR+BASE-2:FLOOR+2;
  const warm=b.promenade||b.shoppingFront;
  storefront(g,'L',x0,yl,w,top,warm);
  awning(g,'L',x0,yl,.08,w-.08,top-6,shop.awning,shop.style);
  if(corner){storefront(g,'R',xr,y0,d,top,warm);awning(g,'R',xr,y0,.08,d-.08,top-6,shop.awning,shop.style);}
  if(wallVisible('L')){shopSign(g,shop,x0,yl,w,top);if(!far)shopProps(g,shop,x0,yl,w,top);}
  if(warm){shopLanterns(g,'L',x0,yl,w,top,b.promenade);if(corner)shopLanterns(g,'R',xr,y0,d,top,b.promenade);}
  // Taller shops and mixed-use towers also hang a tall sign off the front corner.
  if(wallVisible('L')&&b.floors>=(b.kind==='shop'?2:3))tallSign(g,shop,xr,yl,top+8,Math.min(h-3,top+8+FLOOR*1.6));
 }else if(shopFront){
  const top=b.kind==='shop'?FLOOR+BASE-2:FLOOR+2;
  storefront(g,'L',x0,yl,w,top);
  awning(g,'L',x0,yl,.08,w-.08,top-6,stripes,awn);
  const sign=mix(c,0xdf8a86,.55);polygon(g,wallQuad('L',x0,yl,w*.25,w*.75,top-2,top+5),sign,1.4);
  if(wallVisible('L'))for(let i=0;i<3;i++){const a=iso(x0+w*(.32+i*.13),yl,top+1.5),e=iso(x0+w*(.32+i*.13)+w*.08,yl,top+1.5);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0xfdfaf2,width:1.4});}
  if(corner){storefront(g,'R',xr,y0,d,top);awning(g,'R',xr,y0,.08,d-.08,top-6,stripes,(awn+1)%3);}
  light(wallQuad('L',x0,yl,w*.25,w*.75,top-2,top+5));
 }else if(wallVisible('L')){
  const u=w*.62;polygon(g,wallQuad('L',x0,yl,u,u+.28,0,15),0x4a4f7a,1.6);
  polygon(g,wallQuad('L',x0,yl,u-.06,u+.34,15,17),0xfdfaf2,1.2);
  const p=iso(x0+u+.36,yl+.02,13);g.circle(p.x,p.y,1.8).fill(0xfdfaf2).stroke({color:INK,width:.8});
  if(glow){halo(glow,p.x,p.y,8,.48);glow.circle(p.x,p.y,1.6).fill(0xffe6ac);}
 }
 if(shop&&b.waterfront&&!b.vacant)waterfrontShop(g,b.waterfront,x0,y0,xr,yl,h,far);
 if(!far&&!shop&&wallVisible('L')){const prop=doorstepProp(b);if(prop)DOORSTEP_ART[prop](g,x0+(shopFront?w-.34:w*.16),yl);}
 if(wealth==='poor'&&!far)drawLaundry(g,x0,y0,w,d,b.floors,shopFront,corner,extras,b.color*17+b.variant*13);
 if(gable)return pitchedRoof(g,x0,y0,w,d,h,wallCol,b.color,rand,true,season==='winter');
 if(wealth==='rich'){
  polygon(g,wallQuad('L',x0,yl,0,w,h-2.5,h),0xfdfaf2,.8);
  polygon(g,wallQuad('R',xr,y0,0,d,h-2.5,h),0xfdfaf2,.8);
 }
 // Roof: inner parapet line, then props.
 const ins=.1,R=(px:number,py:number)=>iso(px,py,h),tower=b.floors>=4;
 // Moonlight catches the far edges of flat roofs.
 if(glow&&!vacantArt){
  const back=p(u0,v0,h),left=p(u0,v1,h),right=p(u1,v0,h);
  glow.moveTo(left.x,left.y).lineTo(back.x,back.y).lineTo(right.x,right.y)
   .stroke({color:0x94d5ff,width:1.1,alpha:.5});
 }
 if(season==='winter')snowTop(g,x0,y0,w,d,h);
 if(far){if(tower)beacon(g,x0,yl,h);return;}
 g.poly([R(x0+ins,y0+ins),R(xr-ins,y0+ins),R(xr-ins,yl-ins),R(x0+ins,yl-ins)].flatMap(p=>[p.x,p.y])).stroke({color:INK,width:1,alpha:.35});
 for(const prop of roofProps(b))ROOF_ART[prop](g,x0,y0,w,d,h,rand);
 if(tower){
  beacon(g,x0,yl,h);
  if(b.variant===0){const q=iso(xr-.3,yl-.3,h+6);g.moveTo(q.x,q.y+6).lineTo(q.x,q.y).stroke({color:INK,width:1.2});g.ellipse(q.x,q.y-2,5,3.5).fill(0xf3f1ee).stroke({color:INK,width:1});}
 }
 // Mid-game「绿意满城」: a continuous planter along the front parapet (#31).
 if(facade && b.floors>=3){
  const bed=iso(x0+w*.5,yl-.18,h+2);g.ellipse(bed.x,bed.y,Math.min(18,w*10),5).fill(0x6b4a32).stroke({color:INK,width:1});
  for(let i=0;i<6;i++){const p=iso(x0+.2+i*(w-.3)/5,yl-.2,h+4);g.ellipse(p.x,p.y,3.2,2).fill(i%2?0x58b88a:0xf08aa0).stroke({color:INK,width:.9});}
 }
 // Bunting strung along the front roof edge, in two frames so it can flutter.
 if(b.variant!==1||tower)bunting(x0,xr,yl,h,w,b.color);
}
type PatchRect=readonly[number,number,number,number];
const rectsOverlap=(a:PatchRect,b:PatchRect)=>a[0]<b[1]&&b[0]<a[1]&&a[2]<b[3]&&b[2]<a[3];
function pickPatchRects(len:number,zMin:number,zMax:number,hasDoor:boolean,seed:number):PatchRect[]{
 const cols=Math.max(1,Math.round(len*1.5)),gap=len/cols;
 const uBays:[number,number][]=[[0.03,Math.min(0.29,len-0.03)]];
 for(let k=1;k<cols;k++){const c=k*gap;uBays.push([Math.max(0.03,c-0.15),Math.min(len-0.03,c+0.15)]);}
 uBays.push([Math.max(0.03,len-0.29),len-0.03]);
 const zBands:[number,number][]=[];
 if(zMin<=4.5&&zMax>=10)zBands.push([4.3,9.7]);
 const maxFloor=Math.ceil((zMax-BASE)/FLOOR);
 for(let f=0;f<maxFloor;f++){
  const z0=Math.max(zMin,22.8+f*FLOOR),z1=Math.min(zMax,29.0+f*FLOOR);
  if(z1-z0>=5)zBands.push([z0,z1]);
 }
 for(let f=0;f<maxFloor;f++){
  const z0=Math.max(zMin,13.0+f*FLOOR),z1=Math.min(zMax,19.2+f*FLOOR);
  if(z1-z0>=5)zBands.push([z0,z1]);
 }
 if(hasDoor&&zMin<=17&&zMax>=22)zBands.push([17.0,22.0]);
 if(!zBands.length)return[];
 const door:PatchRect=[len*0.62-0.06,len*0.62+0.34,0,17];
 const target=zMax-zMin>=20||len>=1.2?4:3;
 const picked:PatchRect[]=[];
 const total=zBands.length*uBays.length,shift=Math.abs(seed);
 for(let k=0;k<total&&picked.length<target;k++){
  const idx=(k+shift)%total,zi=idx%zBands.length,ui=(Math.floor(idx/zBands.length)+zi+(shift&1))%uBays.length;
  const [u0,u1]=uBays[ui],[z0,z1]=zBands[zi];
  if(u1-u0<0.24||z1-z0<5)continue;
  const rect:PatchRect=[u0,u1,z0,z1];
  if(hasDoor&&rectsOverlap(rect,door))continue;
  if(picked.every(p=>!rectsOverlap(p,rect)))picked.push(rect);
 }
 return picked;
}
function drawPatches(g:Graphics,x0:number,y0:number,w:number,d:number,h:number,wallCol:number,shopFront:boolean,corner:boolean,gable:boolean,seed:number){
 const xr=x0+w,yl=y0+d;
 if(!shopFront&&!gable){
  const plinth=mix(wallCol,SHADE,.22);
  polygon(g,wallQuad('L',x0,yl,.01,w-.01,0,3.5),plinth,false);
  polygon(g,wallQuad('R',xr,y0,.01,d-.01,0,3.5),plinth,false);
  for(const [side,a,e]of[['L',iso(x0,yl,3.5),iso(xr,yl,3.5)],['R',iso(xr,y0,3.5),iso(xr,yl,3.5)]]as const){
   if(wallVisible(side))g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:.8,alpha:.45});
  }
 }
 const tones=[mix(wallCol,0xcac2b8,.55),mix(wallCol,0x7c6f68,.35)]as const;
 const zMax=h-4;
 const drawSide=(side:'L'|'R',x:number,y:number,len:number,hasFront:boolean,hasDoor:boolean,s:number)=>{
  const zMin=hasFront?FLOOR+4:4;
  if(!wallVisible(side)||len<0.35||zMax-zMin<5)return;
  const patches=pickPatchRects(len,zMin,zMax,hasDoor,s);
  for(let i=0;i<patches.length;i++){
   const [u0,u1,z0,z1]=patches[i];
   const pts=wallQuad(side,x,y,u0,u1,z0,z1);
   g.poly(pts.flatMap(p=>[p.x,p.y])).fill({color:tones[(i+s)&1]}).stroke({color:INK,width:.9,alpha:.65,join:'round'});
  }
 };
 drawSide('L',x0,yl,w,shopFront,!shopFront,seed);
 drawSide('R',xr,y0,d,corner,false,seed+5);
}
const GARMENTS=[0xfdfaf2,0x8fb3d9,0xe39b8d,0xe8cf82,0x9bc4a8]as const;
const GARMENT_SHAPES:readonly[number,number,number][]=[[1.6,1.6,4.6],[1.3,1.8,5.2],[1.5,1.4,5.0],[1.6,1.6,4.2]];
function hangLine(g:Graphics,side:'L'|'R',x:number,yWall:number,yOut:number,u0:number,u1:number,zLine:number,seed:number){
 if(!wallVisible(side))return;
 const p0=wallPt(side,x,yWall,u0,0,zLine),p1=wallPt(side,x,yWall,u1,0,zLine);
 const a=wallPt(side,x,yWall,u0,yOut,zLine),e=wallPt(side,x,yWall,u1,yOut,zLine);
 g.moveTo(p0.x,p0.y).lineTo(a.x,a.y).moveTo(p1.x,p1.y).lineTo(e.x,e.y).stroke({color:INK,width:1});
 const span=u1-u0,sag=Math.min(7,Math.max(4,span*4));
 g.moveTo(a.x,a.y).quadraticCurveTo((a.x+e.x)/2,(a.y+e.y)/2+sag,e.x,e.y).stroke({color:INK,width:1.1});
 const count=span>=1.2?5:span>=0.75?4:3;
 for(let k=0;k<count;k++){
  const t=0.14+(0.72*k)/Math.max(1,count-1);
  const px=a.x+(e.x-a.x)*t,py=a.y+(e.y-a.y)*t+sag*2*t*(1-t);
  const [hw,bw,gh]=GARMENT_SHAPES[(k+seed)%GARMENT_SHAPES.length];
  const col=GARMENTS[(k*2+seed)%GARMENTS.length];
  g.poly([px-hw,py,px+hw,py,px+bw,py+gh,px-bw,py+gh]).fill(col).stroke({color:INK,width:.9,join:'round'});
 }
}
// Antenna with a beacon; the beacon glows at night.
function beacon(g:Graphics,x0:number,yl:number,h:number){
 const a=iso(x0+.2,yl-.25,h),e=iso(x0+.2,yl-.25,h+26);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1.4});
 g.moveTo(e.x-4,e.y+6).lineTo(e.x+4,e.y+6).stroke({color:INK,width:1});g.circle(e.x,e.y,1.8).fill(RED);glow?.circle(e.x,e.y,4).fill({color:RED,alpha:.7});
}
function drawLaundry(g:Graphics,x0:number,y0:number,w:number,d:number,floors:number,shopFront:boolean,corner:boolean,extras:number,seed:number){
 const xr=x0+w,yl=y0+d,from=shopFront?1:0,to=Math.min(floors,shopFront?3:2);
 for(let f=from;f<to;f++){
  const hasDoorBand=!shopFront&&f===0,u0=hasDoorBand?0.08:0.14,u1=hasDoorBand?w*0.60:w-0.14;
  if(u1-u0<0.3)continue;
  const yOut=extras===1&&f>0?0.19:0.10;
  hangLine(g,'L',x0,yl,yOut,u0,u1,BASE+f*FLOOR+14,seed+f*3);
 }
 if(d>=1){
  const rFrom=corner?1:0;
  if(rFrom<floors&&d-0.32>=0.3)hangLine(g,'R',xr,y0,0.10,0.16,d-0.16,BASE+rFrom*FLOOR+14,seed+7);
 }
}
// —— Shop kinds (#81): sign, doorstep props and a tall sign, all on the front (+y) wall. Signs and lanterns light up at night.
function shopSign(g:Graphics,s:Shop,x0:number,yl:number,w:number,top:number){
 const zc=top+1.5,mid=iso(x0+w*.5,yl,zc);
 if(s.sign!=='blade')mark(s.sign==='round'?iso(x0+w*.5,yl,zc+2):mid);
 if(s.sign==='board'||s.sign==='wide'){const k=s.sign==='wide'?.38:.25,q=wallQuad('L',x0,yl,w*k,w*(1-k),top-2,top+5);polygon(g,q,s.ink,1.4);light(q,mix(s.ink,0xff993c,.46));icon(g,s.icon,mid.x,mid.y);
  if(s.sign==='wide')for(const t of [.2,.8]){const p=iso(x0+w*t,yl,zc);icon(g,s.icon,p.x,p.y);}}
 else if(s.sign==='round'){const p=iso(x0+w*.5,yl,zc+2);g.circle(p.x,p.y,7).fill(s.ink).stroke({color:INK,width:1.4});if(glow)halo(glow,p.x,p.y,14,.6);icon(g,s.icon,p.x,p.y);}
 else if(s.sign==='arch'){const q:Point[]=[];for(let i=0;i<=8;i++){const t=i/8;q.push(iso(x0+w*(.28+.44*t),yl,top+3+5*Math.sin(Math.PI*t)));}
  q.push(iso(x0+w*.72,yl,top-2),iso(x0+w*.28,yl,top-2));polygon(g,q,s.ink,1.4);light(q,mix(s.ink,0xff993c,.46));icon(g,s.icon,mid.x,mid.y+1);}
 else{// blade: a small board on a bracket, standing out from the wall near the door
  const x=x0+.2,a=iso(x,yl,top+6),e=iso(x,yl+.42,top+6);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1.3});
  const q=[iso(x,yl+.1,top+5),iso(x,yl+.38,top+5),iso(x,yl+.38,top-7),iso(x,yl+.1,top-7)];polygon(g,q,s.ink,1.3);light(q,mix(s.ink,0xff993c,.46));
  const p=iso(x,yl+.24,top-1);mark(p);icon(g,s.icon,p.x,p.y);}
}
function tallSign(g:Graphics,s:Shop,xr:number,yl:number,z0:number,z1:number){
 if(z1-z0<14)return;
 const x=xr-.16,q=[iso(x,yl+.04,z1),iso(x,yl+.3,z1),iso(x,yl+.3,z0),iso(x,yl+.04,z0)];polygon(g,q,s.ink,1.4);light(q,mix(s.ink,0xff993c,.46));
 const top=iso(x,yl+.17,z1-6);mark(iso(x,yl+.17,(z0+z1)/2));icon(g,s.icon,top.x,top.y);
 for(let z=z1-15;z>z0+3;z-=7){const p=iso(x,yl+.17,z);g.roundRect(p.x-2.4,p.y-2,4.8,4,1).fill(0xfdfaf2);}
}
// A picture on the sign instead of lettering, about 10 px across, centred on (x, y).
function icon(g:Graphics,k:Shop['icon'],x:number,y:number){
 if(far)return;
 drawIcon(g,k,x,y);
 if(glow&&!vacantArt)drawIcon(glow,k,x,y);
}
function drawIcon(g:Graphics,k:Shop['icon'],x:number,y:number){
 const S={color:INK,width:.8},C=0xfdfaf2;
 switch(k){
  case 'bread':g.ellipse(x,y,4.6,2.8).fill(0xe8b56e).stroke(S);for(const d of [-2,0,2])g.moveTo(x+d-.8,y-1.6).lineTo(x+d+.8,y+1.2).stroke({color:C,width:.9});break;
  case 'onigiri':g.poly([x,y-4,x+4.2,y+3,x-4.2,y+3]).fill(C).stroke(S);g.rect(x-1.6,y+.6,3.2,2.4).fill(0x3f4a5a);break;
  case 'ramen':g.poly([x-5,y-.5,x+5,y-.5,x+3,y+3.5,x-3,y+3.5]).fill(C).stroke(S);for(const d of [-2,1.5])g.moveTo(x+d,y-1.5).quadraticCurveTo(x+d+1.5,y-3.5,x+d,y-5.5).stroke({color:C,width:1});break;
  case 'book':g.rect(x-4.5,y-3,4.3,6).fill(C).stroke(S);g.rect(x+.2,y-3,4.3,6).fill(C).stroke(S);break;
  case 'flower':for(let i=0;i<5;i++){const a=i*Math.PI*2/5;g.circle(x+Math.cos(a)*2.6,y+Math.sin(a)*2.6,1.8).fill(0xf6b9cb);}g.circle(x,y,1.5).fill(0xf6c343);break;
  case 'cup':g.roundRect(x-3.5,y-2,6,5,1.2).fill(C).stroke(S);g.circle(x+3.4,y,1.6).stroke({color:C,width:1});g.moveTo(x-1,y-3).quadraticCurveTo(x,y-5,x-1,y-6.5).stroke({color:C,width:.9});break;
  case 'bell':g.poly([x-3.5,y+2.5,x-2.5,y-1.5,x,y-3.5,x+2.5,y-1.5,x+3.5,y+2.5]).fill(0xf6c343).stroke(S);g.circle(x,y+3.4,1).fill(C);break;
  case 'fruit':g.circle(x-2,y+.8,2.6).fill(0xf0a040).stroke(S);g.circle(x+2.4,y+.8,2.6).fill(0xe0525a).stroke(S);g.ellipse(x+.3,y-2.6,1.8,1).fill(0x9bd37a);break;
  case 'barber':g.roundRect(x-2,y-4.5,4,9,1.5).fill(C).stroke(S);for(const d of [-3,0,3])g.moveTo(x-2,y+d+1).lineTo(x+2,y+d-1).stroke({color:d?0xdf6a66:0x5f79c4,width:1.1});break;
  case 'steam':g.ellipse(x,y+2.6,4.2,1.5).stroke({color:C,width:1});for(const d of [-2.2,0,2.2])g.moveTo(x+d,y+1.5).quadraticCurveTo(x+d+1.4,y-.8,x+d,y-2.4).quadraticCurveTo(x+d-1.4,y-3.6,x+d,y-5).stroke({color:C,width:.9});break;
 }
}
// Doorstep props, standing just in front of the shop window (under the awning's edge).
function shopProps(g:Graphics,s:Shop,x0:number,yl:number,w:number,top:number){
 for(const p of s.props)switch(p){
  case 'noren':{const u0=w*.14,u1=Math.min(w*.46,u0+.7),n=3;for(let i=0;i<n;i++){const a=u0+(u1-u0)*i/n+.015,e=u0+(u1-u0)*(i+1)/n-.015;polygon(g,wallQuad('L',x0,yl+.04,a,e,top-15,top-6),s.awning[0]===CREAM?s.ink:s.awning[0],1);}
   const m=iso(x0+(u0+u1)/2,yl+.04,top-10);g.circle(m.x,m.y,1.6).fill(0xfdfaf2);break;}
  case 'lantern':for(const u of [.1,w-.1]){const p=iso(x0+u,yl+.3,top-9);g.moveTo(p.x,p.y-5).lineTo(p.x,p.y-3.5).stroke({color:INK,width:.9});
   g.ellipse(p.x,p.y,3,4).fill(0xe0525a).stroke({color:INK,width:1});g.moveTo(p.x-2.6,p.y).lineTo(p.x+2.6,p.y).stroke({color:0x8c3b3b,width:.6});glow?.circle(p.x,p.y,7).fill({color:0xffb27a,alpha:.6});}break;
  case 'rack':{const x=x0+w*.68;block(g,x,yl+.06,.34,.14,0,10,0xc58a5c,1.1);for(let i=0;i<3;i++){const p=iso(x+.07+i*.1,yl+.13,10);g.ellipse(p.x,p.y-1,2.4,1.5).fill(0xe8b56e).stroke({color:INK,width:.7});}
   for(let i=0;i<3;i++){const p=iso(x+.36,yl+.2,3+i*2.5);g.ellipse(p.x,p.y,2.2,1.3).fill(0xd9a066);}break;}
  case 'books':for(const [k,c] of [[0,0xc58a5c],[1,0xb07a50]] as const){const x=x0+w*.62+k*.3;block(g,x,yl+.08,.26,.18,0,6,c,1.1);
   for(let i=0;i<4;i++){const a=iso(x+.04+i*.055,yl+.13,6),e=iso(x+.04+i*.055,yl+.13,10);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:[0xdf8a86,0x8496c4,0xf6c343,0x76b094][(i+k)%4],width:1.6});}}break;
  case 'buckets':for(let i=0;i<3;i++){const p=iso(x0+w*.6+i*.16,yl+.14,0);g.rect(p.x-2.4,p.y-5,4.8,5).fill(0x9fb6c9).stroke({color:INK,width:.8});
   for(let k=0;k<3;k++)g.circle(p.x-2+k*2,p.y-6.5-(k%2)*1.6,1.6).fill([0xf08aa0,0xf6c343,0xfdfaf2,0xc3a5ec][(i+k)%4]);g.ellipse(p.x,p.y-5,2.6,1).fill(0x6dbf8b);}break;
  case 'table':{const p=iso(x0+w*.74,yl+.24,0);g.moveTo(p.x,p.y).lineTo(p.x,p.y-7).stroke({color:INK,width:1.2});g.ellipse(p.x,p.y-7,5,2.2).fill(0xfdfaf2).stroke({color:INK,width:1});
   for(const d of [-7,7]){g.ellipse(p.x+d,p.y-3,2.4,1.1).fill(0xa8714f).stroke({color:INK,width:.7});g.moveTo(p.x+d,p.y-3).lineTo(p.x+d,p.y+1).stroke({color:INK,width:.8});}
   g.circle(p.x+1,p.y-8.4,1).fill(0xffe7a3);glow?.circle(p.x+1,p.y-8.4,3).fill({color:LIT,alpha:.8});break;}
  case 'baskets':for(let i=0;i<2;i++){const p=iso(x0+w*.64+i*.24,yl+.14,0);g.poly([p.x-4,p.y-5,p.x+4,p.y-5,p.x+3,p.y,p.x-3,p.y]).fill(0xd9b77a).stroke({color:INK,width:.8});g.ellipse(p.x,p.y-5,4,1.3).fill([0x9bd37a,0xf6c343][i]);}
   {const b=iso(x0+w*.9,yl+.3,top-8);g.moveTo(b.x,b.y-4).lineTo(b.x,b.y-1).stroke({color:INK,width:.7});g.ellipse(b.x,b.y,2,1.6).fill(0xbfe3ec).stroke({color:INK,width:.7});g.moveTo(b.x,b.y+1).lineTo(b.x,b.y+5).stroke({color:0xdf8a86,width:1});}break;
  case 'crates':{const x=x0+w*.56;polygon(g,[iso(x,yl+.06,9),iso(x+w*.36,yl+.06,9),iso(x+w*.36,yl+.3,3),iso(x,yl+.3,3)],0xc58a5c,1.1);
   for(let i=0;i<6;i++){const p=iso(x+.06+i*w*.36/6,yl+.12+(i%2)*.1,8-(i%2)*2.6);g.circle(p.x,p.y-1,1.7).fill([0xf0a040,0xe0525a,0x9bd37a][i%3]);}break;}
  case 'pole':{const p=iso(x0+.14,yl+.08,0);g.roundRect(p.x-2,p.y-16,4,13,2).fill(0xfdfaf2).stroke({color:INK,width:1});
   for(let k=0;k<4;k++)g.moveTo(p.x-2,p.y-5-k*3).lineTo(p.x+2,p.y-7-k*3).stroke({color:k%2?0x5f79c4:0xdf6a66,width:1.1});
   g.circle(p.x,p.y-17,1.8).fill(0xfdfaf2).stroke({color:INK,width:.8});glow?.roundRect(p.x-4,p.y-18,8,16,3).fill({color:LIT,alpha:.35});break;}
 }
}
function storefront(g:Graphics,side:'L'|'R',x:number,y:number,len:number,top:number,warm=false){
 if(!wallVisible(side))return;
 polygon(g,wallQuad(side,x,y,.12,len-.12,0,top-6),DARK,1.6);
 for(let i=0,n=Math.round(len*2);i<n;i++){
  const u=.2+i*(len-.4)/n,end=u+(len-.4)/n-.08,q=wallQuad(side,x,y,u,end,2,top-9);
  polygon(g,q,warm?0xffd48a:i%3===1?0xfbe3a6:wallOnLeft(side)?0xa9c4ef:0x93afe0,1);
  light(q,i%3===1?0xffedac:0xffc373);
  if(glow)polygon(glow,wallQuad(side,x,y,u,end,2,5),0xf68b40,false,.55);
 }
}
function shopLanterns(g:Graphics,side:'L'|'R',x:number,y:number,len:number,top:number,red=false){
 if(!wallVisible(side))return;
 for(const u of [.19,len-.19]){
  const p=wallPt(side,x,y,u,.34,top-9);
  g.moveTo(p.x,p.y-5).lineTo(p.x,p.y-2).stroke({color:INK,width:1.3});
  g.ellipse(p.x,p.y+1,3.6,4.2).fill(red?0xe36a55:0xffc65c).stroke({color:0x8b4947,width:1.1});
  g.circle(p.x-.8,p.y,1.5).fill(0xffefb4);
  glow?.circle(p.x,p.y,6).fill({color:LIT,alpha:.5});
 }
}
function bunting(x0:number,xr:number,yl:number,h:number,w:number,color:number){
 if(!flags)return;
 flags.forEach((g,k)=>{
  const a=iso(x0+.05,yl,h+7),e=iso(xr-.05,yl,h+7),n=Math.round(w*4),sag=6+k*1.5;
  g.moveTo(a.x,a.y).quadraticCurveTo((a.x+e.x)/2,(a.y+e.y)/2+sag,e.x,e.y).stroke({color:INK,width:1});
  for(let i=1;i<n;i++){const t=i/n,px=a.x+(e.x-a.x)*t,py=a.y+(e.y-a.y)*t+sag*2*t*(1-t),sw=((i+k)%2?1.6:-1.6)*(k?1:.4);
   g.poly([px-2.5,py-1,px+2.5,py+1.5,px+sw,py+7]).fill(FLAGS[(i+color)%FLAGS.length]).stroke({color:INK,width:.8});}
  g.moveTo(a.x,a.y).lineTo(a.x,a.y+7).moveTo(e.x,e.y).lineTo(e.x,e.y+7).stroke({color:INK,width:1.2});
 });
}
// Street things by the front door (#275): what a Japanese side street has outside its houses and corner shops.
export type DoorstepProp='vending'|'bike'|'pots'|'board';
const DOORSTEP:readonly(DoorstepProp|null)[]=['vending','bike','pots','board','pots','bike',null,null,null];
export function doorstepProp(b:Look):DoorstepProp|null{
 if(b.kind==='cottage')return null;
 let h=Math.imul(b.color+3,0x2c1b3c6d)^Math.imul(b.variant+11,0x9e3779b1)^Math.imul(b.floors*7+b.w*3+b.d+5,0x85ebca6b);h^=h>>>13;h=Math.imul(h,0x165667b1);h^=h>>>16;
 return DOORSTEP[(h>>>0)%DOORSTEP.length];
}
type DoorstepArt=(g:Graphics,x:number,yl:number)=>void;
const DOORSTEP_ART:Record<DoorstepProp,DoorstepArt>={
 vending:(g,x,yl)=>{block(g,x,yl+.04,.2,.14,0,18,0xe06a66,1.2);const q=wallQuad('L',x,yl+.18,.03,.17,7,16);polygon(g,q,0xfdf6ec,.8);light(q);
  for(const z of [10,13])g.moveTo(iso(x+.05,yl+.18,z).x,iso(x+.05,yl+.18,z).y).lineTo(iso(x+.15,yl+.18,z).x,iso(x+.15,yl+.18,z).y).stroke({color:0x8496c4,width:1});},
 bike:(g,x,yl)=>{const a=iso(x+.02,yl+.24,3.2),e=iso(x+.26,yl+.24,3.2);for(const p of [a,e])g.circle(p.x,p.y,3.2).stroke({color:INK,width:1});
  const s=iso(x+.1,yl+.24,8),hb=iso(x+.22,yl+.24,9);g.moveTo(a.x,a.y).lineTo(s.x,s.y).lineTo(e.x,e.y).moveTo(s.x,s.y).lineTo(hb.x,hb.y).lineTo(e.x,e.y).stroke({color:0x5f79c4,width:1.1});
  g.moveTo(s.x-1.5,s.y-1).lineTo(s.x+1.5,s.y-1).stroke({color:INK,width:1.2});},
 pots:(g,x,yl)=>{for(let k=0;k<3;k++){const p=iso(x+k*.1,yl+.16+(k%2)*.06,0);g.poly([p.x-2.6,p.y-4,p.x+2.6,p.y-4,p.x+1.8,p.y,p.x-1.8,p.y]).fill(0xc58a5c).stroke({color:INK,width:.7});
  g.ellipse(p.x,p.y-5.5,3,2.2).fill(k===1?0xf08aa0:0x6dbf8b).stroke({color:INK,width:.6});}},
 board:(g,x,yl)=>{for(const u of [0,.3]){const a=iso(x+u,yl+.22,0),e=iso(x+u,yl+.22,14);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0x8c5d43,width:1.2});}
  polygon(g,wallQuad('L',x,yl+.22,0,.3,6,13),0x7d9b86,1);for(const [u,z] of [[.04,8],[.16,9]] as const)polygon(g,wallQuad('L',x,yl+.225,u,u+.09,z,z+3),0xfdfaf2,false);
  const r0=iso(x-.03,yl+.22,15),r1=iso(x+.33,yl+.22,15);g.moveTo(r0.x,r0.y).lineTo(r1.x,r1.y).stroke({color:0x8c5d43,width:1.6});},
};
// Rooftop props (#273): one main prop picked by the look, sometimes an AC unit as well, so a block of roofs does not repeat.
export type RoofProp='ac'|'planters'|'laundry'|'solar'|'antenna'|'garden'|'coop'|'tank'|'pergola'|'cistern';
type RoofSpot={prop:RoofProp;wide?:boolean;back?:boolean};
const ROOF_MAIN:RoofSpot[]=[{prop:'planters'},{prop:'laundry'},{prop:'solar',wide:true},{prop:'antenna'},{prop:'garden',wide:true},{prop:'coop'},{prop:'tank',wide:true,back:true},{prop:'pergola',wide:true},{prop:'cistern',back:true}];
export function roofProps(b:Look):RoofProp[]{
 let h=Math.imul(b.color+1,0x9e3779b1)^Math.imul(b.variant+7,0x85ebca6b)^Math.imul(b.floors+3,0xc2b2ae35)^Math.imul(b.w*5+b.d+11,0x27d4eb2f)^Math.imul(shopIndex(b)+2,0x165667b1)^(!housesPeople(ZONE_OF[b.kind])?0:b.wealth==='rich'?0x5bd1e995:b.wealth==='poor'?0x1b873593:0);
 h^=h>>>15;h=Math.imul(h,0x2c1b3c6d);h^=h>>>12;h>>>=0;
 const wide=b.w>1.06&&b.d>1.06,choices=ROOF_MAIN.filter(s=>wide||!s.wide),main=choices[h%choices.length];
 return (h>>>8)%10<3&&(wide||!main.back)?['ac',main.prop]:[main.prop];
}
type RoofArt=(g:Graphics,x0:number,y0:number,w:number,d:number,h:number,rand:()=>number)=>void;
const ROOF_ART:Record<RoofProp,RoofArt>={
 ac:(g,x0,y0,_w,_d,h)=>{block(g,x0+.25,y0+.25,.42,.36,h,11,0xf6f5f8,1.6);const fan=iso(x0+.46,y0+.61,h+5);g.circle(fan.x,fan.y,2.2).stroke({color:INK,width:1});},
 planters:(g,x0,y0,w,d,h,rand)=>{for(let i=0;i<5;i++){const p=iso(x0+.2+rand()*(w-.45),y0+.3+rand()*(d-.5),h);g.ellipse(p.x,p.y,4.2,2.6).fill(i%2?0x58b88a:0xf08aa0).stroke({color:INK,width:1.2});}},
 laundry:(g,x0,y0,w,d,h,rand)=>{const y=y0+d*.62,a=iso(x0+.18,y,h),e=iso(x0+w-.18,y,h),k=(rand()*5)|0;
  g.moveTo(a.x,a.y).lineTo(a.x,a.y-14).moveTo(e.x,e.y).lineTo(e.x,e.y-14).stroke({color:INK,width:1.2});
  g.moveTo(a.x,a.y-13).quadraticCurveTo((a.x+e.x)/2,(a.y+e.y)/2-9,e.x,e.y-13).stroke({color:INK,width:.9});
  for(let i=0;i<3;i++){const t=.25+i*.25,px=a.x+(e.x-a.x)*t,py=a.y+(e.y-a.y)*t-13+8*t*(1-t);const [hw,bw,gh]=GARMENT_SHAPES[(i+k)%GARMENT_SHAPES.length];
   g.poly([px-hw,py,px+hw,py,px+bw,py+gh,px-bw,py+gh]).fill(GARMENTS[(i*2+k)%GARMENTS.length]).stroke({color:INK,width:.8,join:'round'});}},
 solar:(g,x0,y0,w,d,h)=>solar(g,x0+.25,y0+d*.55,Math.min(w-.4,1.2),h),
 antenna:(g,x0,y0,w,_d,h)=>{const p=iso(x0+w-.18,y0+.2,h);g.moveTo(p.x,p.y).lineTo(p.x,p.y-24).stroke({color:INK,width:1.2});
  for(const [z,r] of [[-22,7],[-18,5.5],[-14,4]])g.moveTo(p.x-r,p.y+z+r*.5).lineTo(p.x+r,p.y+z-r*.5).stroke({color:INK,width:.9});},
 garden:(g,x0,y0,w,d,h)=>{const gx=x0+.22,gy=y0+d*.5,gw=Math.min(w-.44,1.1),gd=Math.min(d*.42,.7);block(g,gx,gy,gw,gd,h,3,0x9a6e4c,1.1,0x7a5a3e);
  for(let r=0;r<3;r++)for(let i=0;i<4;i++){const p=iso(gx+gw*(i+.5)/4,gy+gd*(r+.5)/3,h+3);g.ellipse(p.x,p.y-1,2.6,1.7).fill(r%2?0x7cbf6a:0x5fa864);}},
 coop:(g,x0,y0,w,d,h)=>{const cx=x0+w-.5,cy=y0+d-.48;block(g,cx,cy,.34,.3,h,9,0xd8b48a,1.1,0x8c6a4a);
  const door=iso(cx+.17,cy+.3,h+4);g.rect(door.x-1.6,door.y-2.5,3.2,4).fill(0x5a4a44);
  for(const [u,c] of [[.08,0xb8bcc8],[.24,0xe9e4dc]] as const){const p=iso(cx+u,cy+.12,h+9);g.ellipse(p.x,p.y-1.6,2.2,1.5).fill(c).stroke({color:INK,width:.6});g.circle(p.x+1.8,p.y-3,1).fill(c);}},
 tank:(g,_x0,y0,w,_d,h)=>waterTank(g,_x0+w-.45,y0+.45,h),
 pergola:(g,x0,y0,w,d,h)=>pergola(g,x0+w-.75,y0+d-.7,.55,.5,h),
 cistern:(g,x0,y0,w,_d,h)=>{const p=iso(x0+w-.45,y0+.45,h);g.ellipse(p.x,p.y+1,7,4).fill(0x7cc3a4).stroke({color:INK,width:1.2});g.ellipse(p.x,p.y-3,7,4).fill(0x9bd6bb).stroke({color:INK,width:1.2});},
};
function solar(g:Graphics,x:number,y:number,len:number,h:number){
 for(let i=0,n=Math.max(1,Math.round(len/.42));i<n;i++){const a=x+i*len/n,e=a+len/n-.06;
  polygon(g,[iso(a,y,h+3),iso(e,y,h+3),iso(e,y+.34,h+9),iso(a,y+.34,h+9)],0x5f79c4,1.2);
  const m1=iso((a+e)/2,y,h+3),m2=iso((a+e)/2,y+.34,h+9);g.moveTo(m1.x,m1.y).lineTo(m2.x,m2.y).stroke({color:0xc9d2dc,width:.8});}
}
function waterTank(g:Graphics,x:number,y:number,h:number){
 const t=iso(x,y,h);
 for(const dx of [-6,6])g.moveTo(t.x+dx,t.y).lineTo(t.x+dx*.7,t.y-10).stroke({color:INK,width:1.3});
 g.rect(t.x-7,t.y-22,14,12).fill(0xc58a5c);g.ellipse(t.x,t.y-10,7,3).fill(0xa86f47);
 for(const z of [14,18]){g.moveTo(t.x-7,t.y-z).lineTo(t.x+7,t.y-z).stroke({color:INK,width:.7,alpha:.6});}
 g.moveTo(t.x-7,t.y-22).lineTo(t.x-7,t.y-10).moveTo(t.x+7,t.y-22).lineTo(t.x+7,t.y-10).stroke({color:INK,width:1.3});g.arc(t.x,t.y-10,7,0,Math.PI).stroke({color:INK,width:1.3});
 g.poly([t.x-8,t.y-22,t.x,t.y-28,t.x+8,t.y-22]).fill(0x8c5d43).stroke({color:INK,width:1.2});
}
function pergola(g:Graphics,x:number,y:number,w:number,d:number,h:number){
 for(const [px,py] of [[x,y],[x+w,y],[x,y+d],[x+w,y+d]]){const a=iso(px,py,h),e=iso(px,py,h+13);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0x8c5d43,width:1.6});}
 for(let i=0;i<=3;i++){const a=iso(x,y+d*i/3,h+13),e=iso(x+w,y+d*i/3,h+13);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0x8c5d43,width:1.4});}
 const a=iso(x,y+d,h+12),e=iso(x+w,y+d,h+12);g.moveTo(a.x,a.y).quadraticCurveTo((a.x+e.x)/2,(a.y+e.y)/2+4,e.x,e.y).stroke({color:INK,width:.7});
 for(let k=1;k<5;k++){const t=k/5,px=a.x+(e.x-a.x)*t,py=a.y+(e.y-a.y)*t+8*t*(1-t);g.circle(px,py,1.3).fill(0xffe7a3);glow?.circle(px,py,3).fill({color:LIT,alpha:.8});}
 const p=iso(x+w*.5,y+d*.5,h);g.roundRect(p.x-5,p.y-4,10,3,1).fill(0xfdfaf2).stroke({color:INK,width:.8});
}
// The ridge runs along world x. Lay the far slope down first and show only the near gable.
function pitchedRoof(g:Graphics,x0:number,y0:number,w:number,d:number,h:number,c:number,color:number,rand:()=>number,hearth=false,snow=false){
 const xr=x0+w,yl=y0+d,ym=y0+d/2,rise=Math.min(18,8+d*7),e=.07,f=faces(ROOFS[color%ROOFS.length]),wall=faces(c);
 const nx=normalX(),ny=normalY(),near=ny>0?yl+e:y0-e,far=ny>0?y0-e:yl+e,gable=nx>0?xr:x0;
 const slope=(y:number,color:number)=>polygon(g,[iso(x0-e,y,h),iso(xr+e,y,h),iso(xr+e,ym,h+rise),iso(x0-e,ym,h+rise)],color,1.6);
 const chimney=()=>block(g,cx,y0+.15,.2,.18,h+rise*.4,rise*.6+6,mix(c,0x8c5d43,.4),1.3);
 const cx=x0+w*(.25+rand()*.4);
 if(hearth)chimneys?.push(iso(cx+.1,y0+.24,h+rise+6));
 slope(far,wallOnLeft('L',ny)?f.right:f.left);
 polygon(g,[iso(gable,y0,h),iso(gable,ym,h+rise),iso(gable,yl,h)],wallOnLeft('R',nx)?wall.left:wall.right,1.6);
 const v=iso(gable,ym,h+rise*.45);g.circle(v.x,v.y,2.6).fill(0xe2e7ea).stroke({color:INK,width:1});
 if(ny>0)chimney();
 slope(near,f.top);
 for(let k=1;k<4;k++){const t=k/4,y=ym+(near-ym)*t,z=h+rise*(1-t),a=iso(x0-e,y,z),b=iso(xr+e,y,z);g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color:f.left,width:1.2});}
 // Snow lies on the near slope from the ridge down, leaving a strip of tiles at the eave (#276).
 if(snow){const k=.82;polygon(g,[iso(x0-e,ym,h+rise),iso(xr+e,ym,h+rise),iso(xr+e,ym+(near-ym)*k,h+rise*(1-k)),iso(x0-e,ym+(near-ym)*k,h+rise*(1-k))],SNOW,false,.96);}
 const r1=iso(x0-e,ym,h+rise),r2=iso(xr+e,ym,h+rise);g.moveTo(r1.x,r1.y).lineTo(r2.x,r2.y).stroke({color:INK,width:2});
 if(ny<0)chimney();
}
const CREAM=0xfdf6ec,RED=0xdf8a86,BLUE=0x8496c4,GOLD=0xf6c343;
function cross(g:Graphics,cx:number,cy:number,r:number,color:number){g.poly([cx-r*.35,cy-r,cx+r*.35,cy-r,cx+r*.35,cy-r*.35,cx+r,cy-r*.35,cx+r,cy+r*.35,cx+r*.35,cy+r*.35,cx+r*.35,cy+r,cx-r*.35,cy+r,cx-r*.35,cy+r*.35,cx-r,cy+r*.35,cx-r,cy-r*.35,cx-r*.35,cy-r*.35]).fill(color).stroke({color:INK,width:1.2});}
function drawService(g:Graphics,kind:ServiceKind,floors:number,x0:number,y0:number,w:number,d:number,h:number,c:number,rand:()=>number){
 const xr=x0+w,yl=y0+d,f=faces(c),front=wallVisible('L');
 windows(g,'L',x0,yl,w,floors,kind==='fire'||kind==='utility'?1:0,rand);
 windows(g,'R',xr,y0,d,floors,0,rand);
 if(!front)windows(g,'L',x0,y0,w,floors,0,seeded(11),0,'mid',-1);
 if(!wallVisible('R'))windows(g,'R',x0,y0,d,floors,0,seeded(21),0,'mid',-1);
 const door=(u:number,dw:number,top:number,col:number)=>polygon(g,wallQuad('L',x0,yl,u,u+dw,0,top),col,1.6);
 if(kind==='police'){
  door(w*.4,.32,16,DARK);polygon(g,wallQuad('L',x0,yl,w*.2,w*.8,FLOOR+BASE+FLOOR-4,FLOOR+BASE+FLOOR+3),BLUE,1.4);
  const p=iso(x0+w*.5,yl,FLOOR+BASE+FLOOR-.5);if(front)g.circle(p.x,p.y,4).fill(0xfdfaf2).stroke({color:INK,width:1});
  block(g,x0+w*.4,y0+d*.4,.24,.16,h,5,RED,1.2);block(g,x0+w*.4+.24,y0+d*.4,.24,.16,h,5,BLUE,1.2);
  const a=iso(xr-.3,y0+.3,h),e=iso(xr-.3,y0+.3,h+22);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1.4});g.circle(e.x,e.y,1.8).fill(RED);
 }else if(kind==='fire'){
  if(front)for(const u of [.15,w/2+.05]){polygon(g,wallQuad('L',x0,yl,u,u+w/2-.25,0,18),0xb54f5a,1.6);for(let z=4;z<18;z+=4){const a=iso(x0+u,yl,z),e=iso(x0+u+w/2-.25,yl,z);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:.7,alpha:.5});}}
  block(g,xr-.42,y0+.06,.34,.34,h,26,c,1.6);polygon(g,wallQuad('L',xr-.42,y0+.4,.06,.28,h+14,h+21),0xe2e7ea,1.2);
  block(g,xr-.47,y0+.01,.44,.44,h+26,3,DARK,1.4);
  const p=iso(x0+w*.3,yl,FLOOR+BASE+FLOOR-2);if(front)g.circle(p.x,p.y,5).fill(GOLD).stroke({color:INK,width:1.2});
 }else if(kind==='school'){
  door(w*.42,.34,16,0x4a4f7a);
  if(front){const p=iso(x0+w*.5,yl,h-1);polygon(g,[iso(x0+w*.3,yl,h),iso(x0+w*.5,yl,h+12),iso(x0+w*.7,yl,h)],wallOnLeft('L')?f.left:f.right,1.6);
  g.circle(p.x,p.y+4,4.5).fill(0xfdfaf2).stroke({color:INK,width:1.2});g.moveTo(p.x,p.y+4).lineTo(p.x,p.y+1).moveTo(p.x,p.y+4).lineTo(p.x+2.5,p.y+4).stroke({color:INK,width:1});}
  const a=iso(xr-.35,y0+.35,h),e=iso(xr-.35,y0+.35,h+30);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1.5});
  g.poly([e.x,e.y,e.x+13,e.y+3,e.x,e.y+8]).fill(RED).stroke({color:INK,width:1.1});
 }else if(kind==='clinic'){
  door(w*.4,.36,16,0x8fc7b2);
  const r=iso(x0+w*.5,y0+d*.5,h);g.ellipse(r.x,r.y,15,8).fill(0xfdfaf2).stroke({color:INK,width:1.2});
  g.poly([r.x-11,r.y,r.x-3.5,r.y-3.8,r.x-3.5,r.y-7,r.x+3.5,r.y-7,r.x+3.5,r.y-3.8,r.x+11,r.y,r.x+3.5,r.y+3.8,r.x+3.5,r.y+7,r.x-3.5,r.y+7,r.x-3.5,r.y+3.8]).fill(RED).stroke({color:INK,width:1});
  const p=iso(x0+w*.22,yl,FLOOR+BASE+6);if(front)cross(g,p.x,p.y,5,RED);
 }else{
  // Utility: water tower on stilts plus a lightning sign.
  const p=iso(x0+w*.3,yl,13);if(front)g.poly([p.x-5,p.y-7,p.x+3,p.y-7,p.x-1,p.y-1,p.x+5,p.y-1,p.x-4,p.y+8,p.x-1,p.y+1,p.x-6,p.y+1]).fill(GOLD).stroke({color:INK,width:1.1});
  door(w*.6,.4,16,0xd3d5e2);
  const t=iso(xr-.55,y0+.55,h);
  for(const dx of [-8,8])g.moveTo(t.x+dx,t.y).lineTo(t.x+dx*.6,t.y-16).stroke({color:INK,width:1.6});
  g.moveTo(t.x,t.y+3).lineTo(t.x,t.y-16).stroke({color:INK,width:1.6});
  g.rect(t.x-10,t.y-30,20,14).fill(0x9fc2ea);g.ellipse(t.x,t.y-16,10,4).fill(0x7ea5d8);g.ellipse(t.x,t.y-30,10,4).fill(0xc6dcf5).stroke({color:INK,width:1.4});
  g.moveTo(t.x-10,t.y-30).lineTo(t.x-10,t.y-16).moveTo(t.x+10,t.y-30).lineTo(t.x+10,t.y-16).stroke({color:INK,width:1.4});
  g.arc(t.x,t.y-16,10,0,Math.PI).stroke({color:INK,width:1.4});
  for(let i=0;i<2;i++){const a=x0+.2+i*.45;polygon(g,[iso(a,y0+.2,h+3),iso(a+.38,y0+.2,h+3),iso(a+.38,y0+.6,h+8),iso(a,y0+.6,h+8)],0x6f86c9,1.2);}
 }
 return g;
}
// A bus stop (#57): paved pad, glass shelter with a roof, a bench and a round sign on a pole.
function drawStop(g:Graphics,season:Season){
 polygon(g,[iso(.06,.06),iso(.94,.06),iso(.94,.94),iso(.06,.94)],0xe9e2d6,1.4);
 polygon(g,[iso(.62,.2),iso(.86,.2),iso(.86,.32),iso(.62,.32)],SHADOW,false,.14);
 block(g,.22,.2,.1,.6,0,15,0xd8e6f2,1.1);
 block(g,.36,.3,.16,.44,0,3.5,0xc58a5c,1);
 block(g,.18,.16,.4,.68,15,2.5,season==='winter'?0xfdfcf8:0x4f8fd6,1.3);
 const pole=iso(.8,.26);g.roundRect(pole.x-1,pole.y-24,2,24,1).fill(0x7d8794).stroke({color:INK,width:.8});
 g.circle(pole.x,pole.y-26,5).fill(0xfdfaf2).stroke({color:INK,width:1.2});g.circle(pole.x,pole.y-26,2.6).fill(0x4f8fd6);
 return g;
}
function drawMetroStation(g:Graphics,season:Season){
 const purple=0x7056b8,stone=season==='winter'?0xf3f0ec:0xe3ded6;
 polygon(g,[iso(.04,.04),iso(1.96,.04),iso(1.96,1.96),iso(.04,1.96)],stone,1.4);
 for(const x of [.55,1,1.45]){const a=iso(x,.08),b=iso(x,1.92);g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color:0xc6beb7,width:.65});}
 polygon(g,[iso(.38,.42),iso(1.48,.42),iso(1.48,1.5),iso(.38,1.5)],0x344253,1.2);
 for(let k=0;k<6;k++){const y=.5+k*.15;polygon(g,[iso(.43,y),iso(1.43,y),iso(1.43,y+.1),iso(.43,y+.1)],0x8995a5,false);}
 for(const x of [.32,1.5])block(g,x,.36,.055,1.2,0,12,0xb0bfcd,.8);
 block(g,.28,.3,1.3,.08,12,15,purple,1);
 block(g,.28,1.54,1.3,.08,12,15,purple,1);
 polygon(g,[iso(.25,.26,28),iso(1.62,.26,28),iso(1.62,1.66,19),iso(.25,1.66,19)],season==='winter'?0xf8faf9:0xbcdbe4,1.4);
 const pane=[iso(.32,.35,28),iso(1.52,.35,28),iso(1.52,1.53,20),iso(.32,1.53,20)];
 polygon(g,pane,0xc6e6ee,1);
 light([iso(.43,1.5,4),iso(1.43,1.5,4),iso(1.43,1.5,12),iso(.43,1.5,12)]);
 glow?.poly(pane.flatMap(p=>[p.x,p.y])).fill({color:0xc6e6ee,alpha:.22});
 for(const x of [.6,1.2]){const a=iso(x,.3,28),b=iso(x,1.6,19);g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color:0x73859d,width:1.4});}
 block(g,1.7,.4,.045,.045,0,33,0x7d8794,.8);
 const p=iso(1.72,.42,36);g.circle(p.x,p.y,8).fill(purple).stroke({color:INK,width:1.2});
 g.moveTo(p.x-4,p.y+3).lineTo(p.x-4,p.y-3).lineTo(p.x,p.y+1).lineTo(p.x+4,p.y-3).lineTo(p.x+4,p.y+3).stroke({color:0xffffff,width:1.7,join:'round'});
 glow?.circle(p.x,p.y,11).fill({color:0xc7b7ff,alpha:.35});
 block(g,.2,1.75,.6,.14,0,4,0xc58a5c,1);
 return g;
}
// A tram stop (#108 step 2): a low stone platform with a yellow edge strip, a long slim canopy in tram green on two posts, a
// bench, and a square sign on a pole. Longer and lower than the bus shelter, so the two read apart at a glance.
function drawTramStop(g:Graphics,season:Season){
 polygon(g,[iso(.04,.04),iso(.96,.04),iso(.96,.96),iso(.04,.96)],0xd9d1c2,1.2);
 block(g,.1,.1,.8,.8,0,2.5,0xece5d8,1.1);
 polygon(g,[iso(.1,.84,2.5),iso(.9,.84,2.5),iso(.9,.9,2.5),iso(.1,.9,2.5)],0xf2cf72,false);
 polygon(g,[iso(.6,.2,2.5),iso(.86,.2,2.5),iso(.86,.32,2.5),iso(.6,.32,2.5)],SHADOW,false,.14);
 for(const y of [.22,.7])block(g,.2,y,.05,.05,2.5,16,0x7d8794,.8);
 block(g,.34,.36,.14,.36,2.5,5.5,0xc58a5c,1);
 block(g,.14,.12,.42,.76,16,2,season==='winter'?0xfdfcf8:0x2f8f83,1.3);
 const pole=iso(.82,.24,2.5);g.roundRect(pole.x-1,pole.y-24,2,24,1).fill(0x7d8794).stroke({color:INK,width:.8});
 g.roundRect(pole.x-5,pole.y-31,10,9,2).fill(0xfdfaf2).stroke({color:INK,width:1.1});g.roundRect(pole.x-3,pole.y-29,6,5,1.2).fill(0x2f8f83);
 return g;
}
function drawPark(g:Graphics,w:number,d:number,season:Season){
 const m=.06;polygon(g,[iso(m,m),iso(w-m,m),iso(w-m,d-m),iso(m,d-m)],season==='winter'?0xe6efe6:0xa6dcae,1.6);
 // Sandy footpaths crossing at a fountain.
 polygon(g,[iso(w/2-.12,m),iso(w/2+.12,m),iso(w/2+.12,d-m),iso(w/2-.12,d-m)],0xf1dfba,false);
 polygon(g,[iso(m,d/2-.12),iso(w-m,d/2-.12),iso(w-m,d/2+.12),iso(m,d/2+.12)],0xf1dfba,false);
 const f=iso(w/2,d/2);g.ellipse(f.x,f.y,15,7.5).fill(0xfdfaf2).stroke({color:INK,width:1.5});g.ellipse(f.x,f.y,10,5).fill(0x9fc2ea);g.moveTo(f.x,f.y).lineTo(f.x,f.y-9).stroke({color:0x9fc2ea,width:2.5});g.circle(f.x,f.y-10,2.5).fill(0xc6dcf5);
 // Bench, flowers, then trees back to front.
 const bnc=iso(w*.72,d*.22);g.roundRect(bnc.x-7,bnc.y-5,14,4,1.5).fill(0xc58a5c).stroke({color:INK,width:1});
 const q=seeded(w*13+d);for(let i=0;i<10;i++){const p=iso(m+.1+q()*(w*.35),d*.62+q()*(d*.3));g.circle(p.x,p.y,1.6).fill([0xf08aa0,0xf6c343,0xfdfaf2][i%3]);}
 for(const [tx,ty,kind] of [[.38,.38,1],[w-.38,.42,3],[.42,d-.38,3],[w-.4,d-.4,1]] as const){
  const p=iso(tx,ty),col=crownOf(kind,season);g.ellipse(p.x+5,p.y+2,10,4).fill({color:SHADOW,alpha:.14});
  g.roundRect(p.x-2.5,p.y-12,5,14,2).fill(0x8c5d43).stroke({color:INK,width:1.4});
  if(col<0){bare(g,p.x,p.y-10,.7);continue;}
  const fc=faces(col);g.ellipse(p.x,p.y-20,12,11).fill(fc.right);g.ellipse(p.x-2,p.y-22,9.5,8.5).fill(col);
  if(season==='winter')g.ellipse(p.x-1,p.y-26,9,5).fill(0xfdfcf8);
  g.ellipse(p.x,p.y-20,12,11).stroke({color:INK,width:1.8});
  g.ellipse(p.x-5,p.y-25,2.8,2).fill({color:0xffffff,alpha:.6});
 }
 return g;
}
export const landfillStage=(fill:number)=>Math.min(4,Math.floor(Math.max(0,fill)/GARBAGE.landfillCap*4));
function drawWaste(g:Graphics,kind:WasteKind,season:Season,fill:number){
 const n=kind==='garbage'?2:3,winter=season==='winter',roof=winter?0xf4f6f4:kind==='incinerator'?0xa38988:0x79a896;
 polygon(g,[iso(.04,.04),iso(n-.04,.04),iso(n-.04,n-.04),iso(.04,n-.04)],winter?0xe7ece8:PAVING,1);
 if(kind==='landfill'){
  block(g,.15,.15,2.7,2.1,0,5,0xbda68b);
  for(let j=0;j<=landfillStage(fill);j++)block(g,.35+j*.08,.4+j*.08,2.2-j*.18,1.5-j*.1,5+j*3,4,winter?0xeeeae1:j%2?0xa69a83:0x9cae8b,1);
  block(g,.2,2.3,.8,.5,0,15,0xe2d7bd);block(g,.15,2.25,.9,.6,15,3,roof);
 }else{
  const h=kind==='incinerator'?32:kind==='recycler'?25:19;
  block(g,.2,.25,n-.4,n-.7,0,h,0xeee4ce);block(g,.12,.17,n-.24,n-.54,h,4,roof);
  for(let x=.45;x<n-.4;x+=.6){polygon(g,wallQuad('L',0,n-.45,x,x+.35,9,15),0xa4bdc3,1);light(wallQuad('L',0,n-.45,x,x+.35,9,15));}
  if(kind==='incinerator'){block(g,2.1,.45,.4,.4,0,61,0xc9b3a1);block(g,2.07,.42,.46,.46,52,5,0xb9837b);}
  if(kind==='recycler')for(let x=.4;x<2.5;x+=.65)block(g,x,2.6,.45,.28,0,8,x<1?0x86a0b5:x<2?0xdab877:0x87ad8b,1);
  if(kind==='garbage'){block(g,.3,1.65,.55,.25,0,7,0x86a0b5,1);block(g,1,1.65,.55,.25,0,7,0x87ad8b,1);}
 }
}
function drawNeighborhood(g:Graphics,kind:CultureKind|CleanKind|'nursery'|'library',season:Season,rand:()=>number){
 const winter=season==='winter',snow=0xf4f6f4;
 const fill=kind==='shrine'?0xd8c3a2:kind==='windmill'?0xd4e0bc:PAVING;
 const size=kind==='solar'?1:2;
 polygon(g,[iso(.035,.035),iso(size-.035,.035),iso(size-.035,size-.035),iso(.035,size-.035)],winter?snow:fill,1.1);
 if(kind==='solar'){
  block(g,.13,.19,.73,.63,0,4,0xada9a6,1);
  const plate=(x:number,y:number)=>iso(x,y,18-(y-.14)*12);
  for(let y=0;y<3;y++)for(let x=0;x<3;x++){
   const u=.12+x*.255,v=.14+y*.24;
   polygon(g,[plate(u,v),plate(u+.255,v),plate(u+.255,v+.24),plate(u,v+.24)],(x+y)%2?0x426487:0x536fa0,.7);
  }
  return;
 }
 if(kind==='windmill'){
  block(g,.54,.58,.9,.84,0,5,0xada9a6,1);
  const cx=.98,cy=1;
  const base=[iso(cx-.20,cy+.17,5),iso(cx+.18,cy+.17,5),iso(cx+.18,cy-.17,5)];
  const cap=[iso(cx-.09,cy+.08,63),iso(cx+.08,cy+.08,63),iso(cx+.08,cy-.08,63)];
  polygon(g,[base[0],base[1],cap[1],cap[0]],0xeee9df,1.1);
  polygon(g,[base[1],base[2],cap[2],cap[1]],0xc6cbd1,1.1);
  block(g,.83,.86,.36,.32,61,10,0xf1eae4,1);
  const hub=iso(cx,cy+.19,66);
  for(let i=0;i<3;i++){
   const a=i*Math.PI*2/3-.4,pt=(r:number,d:number)=>({x:hub.x+Math.sin(a)*r+Math.cos(a)*d,y:hub.y+Math.cos(a)*r-Math.sin(a)*d});
   polygon(g,[pt(1,-2),pt(13,-3),pt(30,1),pt(13,4),pt(1,2)],0xf4f1e8,1);
   polygon(g,[pt(24,-.5),pt(30,1),pt(24,2.1)],0xd98172,false);
  }
  g.circle(hub.x,hub.y,3.8).fill(0xd1dce4).stroke({color:INK,width:1});
  return;
 }
 if(kind==='shrine'){
  polygon(g,[iso(.68,.23),iso(1.32,.23),iso(1.32,1.98),iso(.68,1.98)],winter?STONE:0xe8dfcb,1);
  block(g,.29,.23,1.42,.83,0,6,STONE,1);
  block(g,.35,.27,1.30,.73,6,18,0xbd5542);
  const roof=(y:number,z:number)=>[iso(.19,y,z),iso(1.81,y,z)];
  polygon(g,[...roof(.13,22),...roof(.61,40).reverse()],0x4c5961,1.3);
  polygon(g,[iso(1.7,.24,24),iso(1.7,.61,38),iso(1.7,1.04,24)],0x977057,1.2);
  polygon(g,[...roof(.61,40),...roof(1.14,22).reverse()],winter?snow:0x697b76,1.3);
  for(const [y,z] of [[.72,34],[.86,29],[1.04,24]]){const [a,b]=roof(y,z);g.moveTo(a.x,a.y).lineTo(b.x,b.y).stroke({color:0x4c5961,width:1});}
  block(g,.14,.56,1.72,.1,40,3,0x4c5961,.9);
  const door=wallQuad('L',.73,1.005,0,.54,6,20);
  polygon(g,door,0x71433d,1);light(door);
  const red=0xd55c48,gate=1.54;
  for(const x of [.52,1.37]){
   block(g,x,gate,.105,.12,0,33,red,1);
   block(g,x-.02,gate-.02,.14,.15,0,5,0x494750,.8);
  }
  block(g,.42,gate,1.10,.105,24,3,red,.9);
  block(g,.35,gate-.02,1.28,.14,33,4,red,.9);
  block(g,.29,gate-.04,1.40,.18,37,2.5,0x55515d,.9);
  block(g,.94,gate+.02,.16,.13,27,6,0xae784d,.8);
  return;
 }
 const bath=kind==='bathhouse',nursery=kind==='nursery',library=kind==='library',color=library?0xd6d1b9:nursery?0xf0d7ab:bath?0xe8d3ab:0xe5c8ad;
 block(g,.17,.22,1.63,1.39,0,28,color);
 pitchedRoof(g,.13,.18,1.71,1.48,28,color,library?0:bath?1:nursery?3:2,rand);
 if(winter)snowTop(g,.22,.88,1.54,.12,46);
 if(bath){
  block(g,1.36,.46,.25,.25,33,21,0x9e9094,1);
  block(g,1.34,.44,.29,.29,54,3,0x786b74,1);
  chimneys?.push(iso(1.485,.585,57));
  const x=.72,y=1.62;
  awning(g,'L',x,y,0,.70,13,[0x736492,0x8875a4],2);
  if(!wallVisible('L'))return;
  const p=iso(x+.35,y+.32,14);
  g.circle(p.x,p.y,5.5).fill(0xf6ead3);
  for(const dx of [-2.5,0,2.5])g.moveTo(p.x+dx,p.y+2).quadraticCurveTo(p.x+dx-2,p.y-.4,p.x+dx,p.y-2.6).stroke({color:0xa04f53,width:.9});
 }else if(library){
  const door=wallQuad('L',.78,1.615,0,.42,4,22);
  polygon(g,door,0x728c83,1);light(door);
  awning(g,'L',.28,1.62,0,1.38,24,[0x8fa597,0xd8dfc9],4);
  for(const x of [.30,1.30]){
   block(g,x,1.72,.34,.16,0,11,0x94765e,1);
   for(let j=0;j<4;j++)block(g,x+.035+j*.07,1.735,.045,.10,3,5,[0xb36e59,0x789582,0xc1a15f,0x818f9c][j],1);
  }
  const sign=wallQuad('L',.81,1.625,0,.35,25,32);
  polygon(g,sign,0xf1e7cb,1);
  if(wallVisible('L'))for(const x of [.88,1.02]){const p=iso(x,1.63,29);g.moveTo(p.x,p.y-2).lineTo(p.x,p.y+2).stroke({color:0x52695f,width:1.2});}
 }else if(nursery){
  const door=wallQuad('L',.82,1.615,0,.35,3,19);
  polygon(g,door,0x8ca99b,1);light(door);
  awning(g,'L',.30,1.62,0,1.34,21,[0xe7b974,0xf0e4c8],5);
  for(const [x,c] of [[.36,0xce8073],[.65,0x88a394],[1.32,0xdab366]]){
   block(g,x,1.78,.20,.18,0,4,c,1);
   const p=iso(x+.1,1.8,7);g.circle(p.x,p.y,2).fill(c).stroke({color:INK,width:.7});
  }
 }else{
  const door=wallQuad('L',.78,1.615,0,.42,4,20);
  polygon(g,door,0x7d8d82,1);light(door);
  block(g,.25,1.72,.43,.17,0,5,0xad7e64,1);
  block(g,1.28,1.72,.46,.17,0,5,0xad7e64,1);
  const board=wallQuad('L',.27,1.618,0,.42,9,19);
  polygon(g,board,0xf4e9cf,1);
  if(wallVisible('L'))for(const dx of [.33,.46,.59]){const p=iso(dx,1.62,15);g.rect(p.x-1,p.y-1,3,4).fill(0xcc8b72);}
 }
 for(const x of bath?[.27,1.42]:[1.42]){
  const pane=wallQuad('L',x,1.613,0,.25,7,21);
  polygon(g,pane,0x9cabb7,1.2);light(pane);
 }
}
// Large facilities (#78), 3×3: each on a paved lot, built from the small kind's look (drawService) plus what makes it big —
// a sports ground, a ward wing, a car park, a drill tower, a pond, a cooling tower. Windows glow at night like the rest.
function lot3(g:Graphics){polygon(g,[iso(.06,.06),iso(2.94,.06),iso(2.94,2.94),iso(.06,2.94)],PAVING,1.6);}
function serviceBlock(g:Graphics,kind:ServiceKind,floors:number,x0:number,y0:number,w:number,d:number,c:number,rand:()=>number){
 const h=floors*FLOOR+BASE,xr=x0+w,yl=y0+d,s=Math.min(1.1,h/70);
 polygon(g,[iso(xr,y0+.25),iso(xr+s,y0+.25+s*.15),iso(xr+s,yl+s*.15),iso(xr,yl)],SHADOW,false,.16);
 block(g,x0,y0,w,d,0,h,c);drawService(g,kind,floors,x0,y0,w,d,h,c,rand);return h;
}
function car(g:Graphics,x:number,y:number,col:number){block(g,x,y,.5,.26,0,6,col,1.1);block(g,x+.1,y+.03,.28,.2,6,4,0xe2e7ea,1);}
function drawLarge(g:Graphics,kind:LargeKind,season:Season,c:number,rand:()=>number){
 const winter=season==='winter';
 if(kind==='citypark')return drawCityPark(g,season);
 lot3(g);
 if(kind==='highschool'){
  // Running track and a green pitch in front, the three-storey school behind.
  polygon(g,[iso(.2,1.75),iso(2.8,1.75),iso(2.8,2.82),iso(.2,2.82)],0xd9806f,1.4);
  polygon(g,[iso(.42,1.93),iso(2.58,1.93),iso(2.58,2.64),iso(.42,2.64)],winter?0xeef1f7:0x9fd3a2,1.2);
  {const a=iso(1.5,1.93),e=iso(1.5,2.64);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0xfdfaf2,width:1.2});const m=iso(1.5,2.285);g.ellipse(m.x,m.y,7,3.5).stroke({color:0xfdfaf2,width:1.2});}
  for(const gx of [.5,2.5]){const a=iso(gx,2.2),e=iso(gx,2.2,9),f=iso(gx,2.37,9),k=iso(gx,2.37);g.moveTo(a.x,a.y).lineTo(e.x,e.y).lineTo(f.x,f.y).lineTo(k.x,k.y).stroke({color:0xfdfaf2,width:1.4});}
  serviceBlock(g,'school',3,.15,.15,2.7,1.4,c,rand);
 }else if(kind==='hospital'){
  // A five-storey ward tower at the back, a two-storey outpatient wing in front with the ambulance bay.
  serviceBlock(g,'clinic',5,.15,.15,1.5,1.5,c,rand);
  const wc=mix(c,0xfdfaf2,.45),h=2*FLOOR+BASE;block(g,.15,1.8,2.7,1.05,0,h,wc);
  windows(g,'L',.15,2.85,2.7,2,0,rand);windows(g,'R',2.85,1.8,1.05,2,0,rand);
  polygon(g,wallQuad('L',.15,2.85,1.9,2.5,0,17),0x8fc7b2,1.4);
  {const p=iso(1.2,2.85,h-6);if(wallVisible('L'))cross(g,p.x,p.y,5,RED);}
  car(g,2.05,.3,0xfdfaf2);{const p=iso(2.3,.43,8);g.circle(p.x,p.y,1.6).fill(RED);}
 }else if(kind==='policehq'){
  // The station across the back, a car park with two patrol cars in front.
  serviceBlock(g,'police',3,.15,.15,2.7,1.6,c,rand);
  for(let k=0;k<4;k++){const a=iso(.4+k*.6,2.05),e=iso(.4+k*.6,2.8);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0xfdfaf2,width:1.2});}
  car(g,.55,2.25,0xfdfaf2);car(g,1.75,2.3,0x8496c4);
  {const p=iso(.8,2.38,11);g.rect(p.x-3,p.y-1,3,2).fill(RED);g.rect(p.x,p.y-1,3,2).fill(BLUE);}
 }else if(kind==='firehq'){
  // Three engine bays along the front, a five-storey drill tower behind to the right.
  serviceBlock(g,'fire',3,.15,.15,1.95,2.7,c,rand);
  const tw=.55,tx=2.25,ty=.3;block(g,tx,ty,tw,tw,0,5*FLOOR,0xb54f5a,1.4);
  for(let f=1;f<5;f++){const q=wallQuad('L',tx,ty+tw,.12,.43,f*FLOOR,f*FLOOR+10);polygon(g,q,0xe2e7ea,1);light(q);}
  block(g,tx-.04,ty-.04,tw+.08,tw+.08,5*FLOOR,3,DARK,1.2);
  car(g,2.25,1.6,0xdf6b6b);car(g,2.25,2.3,0xdf6b6b);
 }else{
  // Power plant: the hall with its water tower, a cooling tower behind it to the right letting off a cloud.
  serviceBlock(g,'utility',2,.15,1.0,1.85,1.85,c,rand);
  const cx=2.35,cy=.75,r0=.52,top=70;
  for(let k=0;k<7;k++){const z=k*10,r=r0-.18*Math.sin(Math.PI*k/7);const p=iso(cx,cy,z),q=iso(cx,cy,z+10);g.ellipse(p.x,p.y,r*46,r*23).fill(0xd8d1c4);g.rect(p.x-r*46,q.y,r*92,p.y-q.y).fill(0xd8d1c4);}
  const p=iso(cx,cy,top);g.ellipse(p.x,p.y,r0*44,r0*22).fill(winter?SNOW:0xbfb7aa).stroke({color:INK,width:1.4});
  {const b=iso(cx,cy,0);g.moveTo(b.x-r0*46,b.y).lineTo(p.x-r0*44,p.y).moveTo(b.x+r0*46,b.y).lineTo(p.x+r0*44,p.y).stroke({color:INK,width:1.4});}
  for(const [dx,dy,r] of [[0,-12,12],[9,-22,10],[-6,-30,8]] as const)g.circle(p.x+dx,p.y+dy,r).fill({color:0xfdfcf8,alpha:.85});
 }
 return g;
}
// Freight (#103 step 4). A depot: a long warehouse with three roller doors across the back, stacked containers and a parked
// truck on the yard in front. A dock: a timber quay with bollards, a gantry crane over a row of containers and a small office.
const BOXES=[0xdf8a86,0x8496c4,0x76b094,0xeabf6c,0xcdbbf2];
function container(g:Graphics,x:number,y:number,z:number,along:boolean,col:number){block(g,x,y,along?.78:.32,along?.32:.78,z,9,col,1.1);}
function drawAirport(g:Graphics,season:Season){
 const snow=season==='winter';
 block(g,.3,.2,3.65,1.25,0,19,0xe4d2ae);
 block(g,.22,.14,3.82,1.38,19,3,snow?0xfaf9f4:0x83aaa8);
 for(let k=0;k<6;k++){
  const x=.5+k*.52,pts=[iso(x,1.455,4),iso(x+.35,1.455,4),iso(x+.35,1.455,15),iso(x,1.455,15)];
  polygon(g,pts,0xa3cad4,1);light(pts);
 }
 block(g,4.65,.25,.7,.7,0,29,0xe8dfc9);
 block(g,4.52,.12,.96,.96,29,10,0x9bc7d4);
 block(g,4.44,.04,1.12,1.12,39,3,snow?0xffffff:0x759594);
 light([iso(4.52,1.085,31),iso(5.48,1.085,31),iso(5.48,1.085,37),iso(4.52,1.085,37)]);
 const top=iso(5,.6,46);g.moveTo(top.x,top.y+5).lineTo(top.x,top.y-1).stroke({color:INK,width:1.3});g.circle(top.x,top.y-2,2.3).fill(0xe98b7a);
 for(let k=0;k<4;k++)block(g,.65+k*.78,1.8,.48,.28,0,4,[0xe5a39b,0x99bbae,0x9bafd0,0xebc376][k],.7);
}
function drawPassenger(g:Graphics,b:Look,season:Season){
 const station=b.kind==='station',axis=b.railAxis??'x',size=station?3:2;
 const p=(x:number,y:number,z=0)=>station&&axis==='y'?iso(y,x,z):iso(x,y,z);
 const box=(x:number,y:number,w:number,d:number,z:number,h:number,c:number)=>station&&axis==='y'?block(g,y,x,d,w,z,h,c):block(g,x,y,w,d,z,h,c);
 const line=(x:number,y:number,x1:number,y1:number,c:number,width=1)=>{const a=p(x,y),e=p(x1,y1);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:c,width});};
 polygon(g,[p(0,0),p(size,0),p(size,size),p(0,size)],station?0xd9d3c5:0xc9a57c);
 if(station){
  for(let x=.12;x<3;x+=.23)line(x,STATION_RAIL-.42,x,STATION_RAIL+.41,0x9a7d65,2);
  line(0,STATION_RAIL-.26,3,STATION_RAIL-.26,0x6e5e66,2);line(0,STATION_RAIL+.26,3,STATION_RAIL+.26,0x6e5e66,2);
  box(.35,.15,2.3,1.02,0,25,0xf3dfbd);box(.26,.05,2.48,1.22,25,7,season==='winter'?SNOW:0xc77e68);
  if(wallVisible(axis==='y'?'R':'L'))for(let x=.55;x<2.5;x+=.52){const q=[p(x,1.18,18),p(x+.28,1.18,18),p(x+.28,1.18,8),p(x,1.18,8)];polygon(g,q,0xcfe3e3,1);light(q);}
  const clock=p(1.5,1.2,23);if(wallVisible(axis==='y'?'R':'L')){g.circle(clock.x,clock.y,5).fill(0xfff8ec).stroke({color:INK,width:1});g.moveTo(clock.x,clock.y-3).lineTo(clock.x,clock.y).lineTo(clock.x+2,clock.y).stroke({color:INK,width:1});}
  box(.05,1.65,2.9,.36,0,4,0xe9d7b8);
  for(const x of [.3,1.5,2.7])box(x,1.71,.06,.06,4,25,0x769e99);
  box(.12,1.5,2.76,.65,29,4,season==='winter'?SNOW:0x6eaaa2);
 }else{
  for(let y=.1;y<2;y+=.2)line(.05,y,1.95,y,0x927352,.7);
  box(.2,.15,1.25,.85,0,18,0xf3dfbd);box(.12,.08,1.42,1.0,18,5,season==='winter'?SNOW:0x7c9fbc);
  if(wallVisible('L')){const q=[p(.42,1.01,14),p(1.2,1.01,14),p(1.2,1.01,6),p(.42,1.01,6)];polygon(g,q,0xcfe3e3,1);light(q);}
  box(.35,1.35,1.5,.22,0,3,0xf4e6cf);
  for(const [x,y] of [[.15,1.8],[.9,1.8],[1.8,1.8],[1.8,.3]])box(x,y,.08,.08,0,6,0x76625f);
  const flag=p(1.72,.8,24),foot=p(1.72,.8);g.moveTo(foot.x,foot.y).lineTo(flag.x,flag.y).stroke({color:INK,width:1.5});polygon(g,[flag,{x:flag.x+12,y:flag.y+3},{x:flag.x,y:flag.y+7}],0xe3a06c,1);
 }
 return g;
}
function drawFreight(g:Graphics,kind:'depot'|'dock',season:Season,rand:()=>number){
 const winter=season==='winter',roofTop=(x:number,y:number,w:number,d:number,z:number)=>{if(winter)polygon(g,[iso(x,y,z),iso(x+w,y,z),iso(x+w,y+d,z),iso(x,y+d,z)],SNOW,1);};
 if(kind==='depot'){
  lot3(g);
  for(let k=0;k<5;k++){const a=iso(.25+k*.55,1.7),e=iso(.25+k*.55,2.85);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0xfdfaf2,width:1.1});}
  const h=2*FLOOR,c=0xb9c6d6;block(g,.12,.12,2.76,1.3,0,h,c);roofTop(.12,.12,2.76,1.3,h);
  if(wallVisible('L'))for(let k=0;k<3;k++){const q=wallQuad('L',.12,1.42,.25+k*.9,.85+k*.9,0,26);polygon(g,q,0xd3d5e2,1.3);for(let z=4;z<26;z+=4.5){const a=iso(.12+.25+k*.9,1.42,z),e=iso(.12+.85+k*.9,1.42,z);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:.6,alpha:.5});}}
  {const q=wallQuad('R',2.88,.12,.3,1.0,h-12,h-5);polygon(g,q,0xffe7a3,1.1);light(q);}
  for(let k=0;k<3;k++)container(g,2.3,1.65+k*.0,k*9,false,BOXES[(k+Math.floor(rand()*5))%5]);
  container(g,1.35,2.45,0,true,BOXES[Math.floor(rand()*5)]);
  // A parked truck: cab and box.
  block(g,.35,2.1,.7,.36,0,14,0xfdfaf2,1.2);block(g,1.05,2.12,.26,.32,0,10,0x8496c4,1.2);
  return g;
 }
 // Dock: timber planks, bollards on the water side, the crane and its containers.
 polygon(g,[iso(.06,.06),iso(2.94,.06),iso(2.94,2.94),iso(.06,2.94)],0xc9a57c,1.6);
 for(let k=1;k<10;k++){const a=iso(.06,.06+k*.29),e=iso(2.94,.06+k*.29);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0x8c6a4a,width:.7,alpha:.6});}
 for(const [bx,by] of [[.3,.3],[1.5,.3],[2.7,.3],[.3,2.7],[2.7,2.7]] as const){const p=iso(bx,by);g.roundRect(p.x-2,p.y-5,4,5,1.5).fill(DARK).stroke({color:INK,width:1});}
 for(let k=0;k<4;k++)container(g,.35+k*.55,1.95,0,false,BOXES[(k+Math.floor(rand()*5))%5]);
 container(g,.35,1.95,9,false,BOXES[2]);container(g,1.45,1.95,9,false,BOXES[0]);
 // The office, and a gantry crane over the quay.
 block(g,2.35,2.05,.5,.75,0,FLOOR,0xfdfaf2);roofTop(2.35,2.05,.5,.75,FLOOR);
 {const q=wallQuad('L',2.35,2.8,.1,.4,8,15);polygon(g,q,0xffe7a3,1);light(q);}
 const legs:[number,number][]=[[.35,.75],[2.05,.75],[.35,1.6],[2.05,1.6]],top=62,col=0xe8a15a;
 for(const [x,y] of legs){const a=iso(x,y),e=iso(x,y,top);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:4.2,cap:'round'}).moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:col,width:2.6,cap:'round'});}
 block(g,.25,.65,1.95,1.05,top,6,col,1.3);
 {const a=iso(1.2,1.2,top),e=iso(1.2,1.2,top-26);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1});container(g,.85,1.04,top-35,true,BOXES[1]);}
 return g;
}
// City park (#78): a lawn with a pond and a pavilion, winding paths, benches and six trees; seasonal like the small park.
function drawCityPark(g:Graphics,season:Season){
 const winter=season==='winter',m=.06;
 polygon(g,[iso(m,m),iso(3-m,m),iso(3-m,3-m),iso(m,3-m)],winter?0xe6efe6:0xa6dcae,1.6);
 polygon(g,[iso(1.35,m),iso(1.6,m),iso(1.6,3-m),iso(1.35,3-m)],0xf1dfba,false);
 polygon(g,[iso(m,1.45),iso(3-m,1.45),iso(3-m,1.7),iso(m,1.7)],0xf1dfba,false);
 {const p=iso(.85,2.2);g.ellipse(p.x,p.y,30,15).fill(winter?0xdfe9f3:0x9fc2ea).stroke({color:INK,width:1.5});g.ellipse(p.x-6,p.y-2,9,3).fill({color:0xffffff,alpha:.5});}
 // Pavilion with a red roof by the pond.
 {const x=2.1,y=2.1;for(const [a,b] of [[0,0],[.5,0],[0,.5],[.5,.5]] as const){const q=iso(x+a,y+b),e=iso(x+a,y+b,14);g.moveTo(q.x,q.y).lineTo(e.x,e.y).stroke({color:0x8c5d43,width:2});}
  const t=iso(x+.25,y+.25,24);polygon(g,[iso(x-.1,y-.1,14),iso(x+.6,y-.1,14),iso(x+.6,y+.6,14),iso(x-.1,y+.6,14)],winter?SNOW:0xd9806f,1.4);g.moveTo(iso(x-.1,y+.6,14).x,iso(x-.1,y+.6,14).y).lineTo(t.x,t.y).lineTo(iso(x+.6,y+.6,14).x,iso(x+.6,y+.6,14).y).stroke({color:INK,width:1.2});}
 for(const [bx,by] of [[2.3,1.1],[.7,1.1]] as const){const b=iso(bx,by);g.roundRect(b.x-7,b.y-5,14,4,1.5).fill(0xc58a5c).stroke({color:INK,width:1});}
 const q=seeded(97);for(let i=0;i<14;i++){const p=iso(1.8+q()*1,.2+q()*1);g.circle(p.x,p.y,1.6).fill([0xf08aa0,0xf6c343,0xfdfaf2][i%3]);}
 for(const [tx,ty,kind] of [[.4,.4,1],[1.0,.35,3],[2.6,.4,1],[.35,1.05,3],[2.65,2.6,3],[1.1,2.75,1]] as const){
  const p=iso(tx,ty),col=crownOf(kind,season);g.ellipse(p.x+5,p.y+2,10,4).fill({color:SHADOW,alpha:.14});
  g.roundRect(p.x-2.5,p.y-12,5,14,2).fill(0x8c5d43).stroke({color:INK,width:1.4});
  if(col<0){bare(g,p.x,p.y-10,.7);continue;}
  const fc=faces(col);g.ellipse(p.x,p.y-20,12,11).fill(fc.right);g.ellipse(p.x-2,p.y-22,9.5,8.5).fill(col);
  if(winter)g.ellipse(p.x-1,p.y-26,9,5).fill(0xfdfcf8);
  g.ellipse(p.x,p.y-20,12,11).stroke({color:INK,width:1.8});
 }
 return g;
}
function drawFactory(g:Graphics,x0:number,y0:number,w:number,d:number,h:number,c:number,rand:()=>number,style:number){
 const xr=x0+w,yl=y0+d,f=faces(c);
 // Roller door and a high clerestory strip.
 const u=w*.15,dw=Math.min(.8,w*.5),nx=normalX(),ny=normalY();
 polygon(g,wallQuad('L',x0,yl,u,u+dw,0,17),0xd3d5e2,1.6);
 if(wallVisible('L'))for(let z=3;z<17;z+=3.5){const a=iso(x0+u,yl,z),e=iso(x0+u+dw,yl,z);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:.7,alpha:.6});}
 const band=(side:Axis,x:number,y:number,len:number,normal=1)=>{for(let i=0,n=Math.max(1,Math.round(len*2.2));i<n;i++){const a=.12+i*(len-.24)/n;const q=wallQuad(side,x,y,a,a+(len-.24)/n-.06,h-11,h-5,normal);polygon(g,q,rand()<.2?0xffe7a3:0xc9daf5,1.2);light(q);}};
 if(w>1.2&&ny>0)band('L',x0+u+dw,yl,w-u-dw);
 if(ny<0)band('L',x0,y0,w,ny);
 band('R',nx>0?xr:x0,y0,d,nx);
 // Sawtooth roof: each shed rises along x, glazed face toward +x.
 const n=Math.max(1,Math.round(w*1.5)),step=w/n,ya=y0+.06,yb=yl-.06,rise=style===1?18:9;
 if(style===0||style===1){
 for(let i=0;i<n;i++){const xa=x0+(nx>0?i:n-1-i)*step,xb=xa+step,sideY=ny>0?yb:ya;
  polygon(g,[iso(xa,ya,h),iso(xb,ya,h+rise),iso(xb,yb,h+rise),iso(xa,yb,h)],f.top,1.4);
  if(nx>0)polygon(g,[iso(xb,ya,h+rise),iso(xb,yb,h+rise),iso(xb,yb,h),iso(xb,ya,h)],0xb4c8ee,1.4);
  polygon(g,[iso(xa,sideY,h),iso(xb,sideY,h+rise),iso(xb,sideY,h)],wallOnLeft('L',ny)?f.left:f.right,1.4);
 }
 }
 if(style===1)return g;
 if(style===3){
  // Twin steel silos with curved caps, hoops and a connecting pipe.
  for(const t of [.3,.7]){
   const p=iso(x0+w*t,y0+d*.45,h),r=Math.min(w*.19*32,d*.23*32),sh=38;
   g.roundRect(p.x-r,p.y-sh,2*r,sh,r*.4).fill(0xb4c5cc).stroke({color:INK,width:1.6});
   for(const z of [6,18,30])g.ellipse(p.x,p.y-z,r,r*.38).stroke({color:INK,width:1});
   g.ellipse(p.x,p.y-sh,r,r*.48).fill(0xe6eeee).stroke({color:INK,width:1.6});
   const q=iso(x0+w*t,y0+d*.8,h);g.moveTo(p.x,p.y-sh+4).lineTo(q.x,q.y-sh+4).lineTo(q.x,q.y).stroke({color:INK,width:3});
  }
  return g;
 }
 // Striped chimney.
 const cx=x0+.2,cy=y0+.2,ch=style===2?72:34,cw=style===2?.36:.24;
 block(g,cx,cy,cw,cw,h,ch,style===2?0xbf826d:0xf3f1ee,1.6);
 const stripe=faces(0xdf8a86);
 for(const z of [h+ch-14,h+ch-6]){
  polygon(g,wallQuad('L',cx,ny>0?cy+cw:cy,0,cw,z,z+4,ny),wallOnLeft('L',ny)?stripe.left:stripe.right,1);
  polygon(g,wallQuad('R',nx>0?cx+cw:cx,cy,0,cw,z,z+4,nx),wallOnLeft('R',nx)?stripe.left:stripe.right,1);
 }
 chimneys?.push(iso(cx+cw/2,cy+cw/2,h+ch));
 return g;
}
// Tech park: pale glass curtain walls with mullions, a solar roof and a little rooftop dish.
function drawLab(g:Graphics,x0:number,y0:number,w:number,d:number,h:number,floors:number,rand:()=>number){
 const xr=x0+w,yl=y0+d;
 const glass=(side:Axis,x:number,y:number,len:number,normal:number)=>{
  for(let f=0;f<floors;f++){const z0=BASE+f*FLOOR+3,z1=z0+FLOOR-6;
   polygon(g,wallQuad(side,x,y,.08,len-.08,z0,z1,normal),wallOnLeft(side,normal)?0xbfe3ec:0xa5cfdc,1.2);
   for(let i=1,n=Math.max(2,Math.round(len*3));i<n;i++){const u=.08+i*(len-.16)/n,a=side==='L'?iso(x+u,y,z0):iso(x,y+u,z0),e=side==='L'?iso(x+u,y,z1):iso(x,y+u,z1);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:.8,alpha:.55});}
   if(rand()<.6)light(wallQuad(side,x,y,.08+rand()*(len*.4),.3+len*.5,z0,z1,normal));
  }};
 const ny=normalY(),nx=normalX();
 glass('L',x0,ny>0?yl:y0,w,ny);glass('R',nx>0?xr:x0,y0,d,nx);
 // Entrance canopy.
 const u=w*.35;if(ny>0)polygon(g,[iso(x0+u,yl,16),iso(x0+u+.5,yl,16),iso(x0+u+.5,yl+.25,14),iso(x0+u,yl+.25,14)],0xf3f1ee,1.2);
 if(w>.9)solar(g,x0+.2,y0+.2,Math.min(w-.4,1.2),h);
 const p=iso(xr-.35,yl-.35,h);g.moveTo(p.x,p.y).lineTo(p.x,p.y-8).stroke({color:INK,width:1.2});
 g.ellipse(p.x-2,p.y-10,5,3).fill(0xf3f1ee).stroke({color:INK,width:1});glow?.circle(p.x,p.y-8,3).fill({color:0x8fe3f0,alpha:.6});
 return g;
}
// Farmland: one solid crop field behind a low fence. Each plot grows one of five crops (picked by its colour) so a farm district reads
// as a patchwork: [field colour, speck colour or none] per season; winter is snow for all.
type Crop=Record<Exclude<Season,'winter'>,[number,number|null]>;
const CROPS:Crop[]=[
 {spring:[0xa8d77a,null],summer:[0x9cc65a,null],autumn:[0xf0c75a,0xe0a840]}, // wheat
 {spring:[0xf6d84a,0xfff3a0],summer:[0x7fbf6a,null],autumn:[0xc9a24e,null]}, // rapeseed
 {spring:[0x9fbf8a,null],summer:[0xb59be0,0xd8c8f4],autumn:[0x9d86c8,null]}, // lavender
 {spring:[0x7fcf8a,null],summer:[0x5fb86e,0x3f9a58],autumn:[0x8fbf5a,0xf08a3c]}, // vegetables, pumpkins in autumn
 {spring:[0xf4a3b6,0xfdf6ec],summer:[0x6dbf6b,0xe0525a],autumn:[0xd98a5a,null]}, // flowers / strawberries
];
const PLOT_M=.04,PLOT_IN=.02,PLOT_BLEED=.04;
function runs(len:number,pred:(k:number)=>boolean):[number,number][]{
 const out:[number,number][]=[];let start=-1;
 for(let k=0;k<len;k++){if(pred(k)){if(start<0)start=k;}else if(start>=0){out.push([start,k-1]);start=-1;}}
 if(start>=0)out.push([start,len-1]);
 return out;
}
function fillQuad(g:Graphics,x0:number,y0:number,x1:number,y1:number,col:number){
 polygon(g,[iso(x0,y0),iso(x1,y0),iso(x1,y1),iso(x0,y1)],col,false);
}
function drawSeamlessGround(g:Graphics,w:number,d:number,fill:number,mask:PlotMask){
 const M=PLOT_M,IN=PLOT_IN,BLEED=PLOT_BLEED;
 const hasPeer=(lx:number,ly:number):boolean=>{
  if(lx>=0&&lx<w&&ly>=0&&ly<d)return true;
  if(!mask)return false;
  if(ly===-1&&lx>=0&&lx<w)return (mask&(1<<lx))!==0;
  if(ly===d&&lx>=0&&lx<w)return (mask&(1<<(w+lx)))!==0;
  if(lx===-1&&ly>=0&&ly<d)return (mask&(1<<(2*w+ly)))!==0;
  if(lx===w&&ly>=0&&ly<d)return (mask&(1<<(2*w+d+ly)))!==0;
  const c=2*w+2*d;
  if(lx===-1&&ly===-1)return (mask&(1<<c))!==0;
  if(lx===w&&ly===-1)return (mask&(1<<(c+1)))!==0;
  if(lx===-1&&ly===d)return (mask&(1<<(c+2)))!==0;
  if(lx===w&&ly===d)return (mask&(1<<(c+3)))!==0;
  return false;
 };
 const inkLine=(x0:number,y0:number,x1:number,y1:number)=>{const a=iso(x0,y0),e=iso(x1,y1);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1.2,cap:'round'});};

 // 1. Ground fill: core + connected bands; +x/+y bleed sits underneath later-drawn neighbours to avoid AA seams.
 fillQuad(g,M,M,w-M,d-M,fill);
 const connN=runs(w,i=>hasPeer(i,-1)),connS=runs(w,i=>hasPeer(i,d)),connW=runs(d,j=>hasPeer(-1,j)),connE=runs(d,j=>hasPeer(w,j));
 for(const [i0,i1] of connN){
  const xa=hasPeer(i0-1,0)&&hasPeer(i0-1,-1)?i0:i0+M,xb=hasPeer(i1+1,0)&&hasPeer(i1+1,-1)?i1+1:i1+1-M;
  fillQuad(g,xa,0,xb,M+IN,fill);
 }
 for(const [i0,i1] of connS){
  const xa=hasPeer(i0-1,d-1)&&hasPeer(i0-1,d)?i0:i0+M,openSe=hasPeer(i1+1,d-1)&&hasPeer(i1+1,d);
  const xb=openSe?i1+1+(i1===w-1?BLEED:0):i1+1-M;
  fillQuad(g,xa,d-M-IN,xb,d+BLEED,fill);
 }
 for(const [j0,j1] of connW){
  const ya=hasPeer(0,j0-1)&&hasPeer(-1,j0-1)?j0:j0+M,yb=hasPeer(0,j1+1)&&hasPeer(-1,j1+1)?j1+1:j1+1-M;
  fillQuad(g,0,ya,M+IN,yb,fill);
 }
 for(const [j0,j1] of connE){
  const ya=hasPeer(w-1,j0-1)&&hasPeer(w,j0-1)?j0:j0+M,openSe=hasPeer(w-1,j1+1)&&hasPeer(w,j1+1);
  const yb=openSe?j1+1+(j1===d-1?BLEED:0):j1+1-M;
  fillQuad(g,w-M-IN,ya,w+BLEED,yb,fill);
 }

 // 2. Outer INK borders on non-matching edges + concave corner stubs.
 const openN=runs(w,i=>!hasPeer(i,-1)),openS=runs(w,i=>!hasPeer(i,d)),openW=runs(d,j=>!hasPeer(-1,j)),openE=runs(d,j=>!hasPeer(w,j));
 for(const [i0,i1] of openN)inkLine(i0===0?(hasPeer(-1,0)?0:M):i0-M,M,i1===w-1?(hasPeer(w,0)?w:w-M):i1+1+M,M);
 for(const [i0,i1] of openS)inkLine(i0===0?(hasPeer(-1,d-1)?0:M):i0-M,d-M,i1===w-1?(hasPeer(w,d-1)?w:w-M):i1+1+M,d-M);
 for(const [j0,j1] of openW)inkLine(M,j0===0?(hasPeer(0,-1)?0:M):j0-M,M,j1===d-1?(hasPeer(0,d)?d:d-M):j1+1+M);
 for(const [j0,j1] of openE)inkLine(w-M,j0===0?(hasPeer(w-1,-1)?0:M):j0-M,w-M,j1===d-1?(hasPeer(w-1,d)?d:d-M):j1+1+M);
 for(const [i0,i1] of connN){
  if(i0>0||(hasPeer(-1,0)&&!hasPeer(-1,-1)))inkLine(i0+M,0,i0+M,M);
  if(i1<w-1||(hasPeer(w,0)&&!hasPeer(w,-1)))inkLine(i1+1-M,0,i1+1-M,M);
 }
 for(const [i0,i1] of connS){
  if(i0>0||(hasPeer(-1,d-1)&&!hasPeer(-1,d)))inkLine(i0+M,d-M,i0+M,d);
  if(i1<w-1||(hasPeer(w,d-1)&&!hasPeer(w,d)))inkLine(i1+1-M,d-M,i1+1-M,d);
 }
 for(const [j0,j1] of connW){
  if(j0>0||(hasPeer(0,-1)&&!hasPeer(-1,-1)))inkLine(0,j0+M,M,j0+M);
  if(j1<d-1||(hasPeer(0,d)&&!hasPeer(-1,d)))inkLine(0,j1+1-M,M,j1+1-M);
 }
 for(const [j0,j1] of connE){
  if(j0>0||(hasPeer(w-1,-1)&&!hasPeer(w,-1)))inkLine(w-M,j0+M,w,j0+M);
  if(j1<d-1||(hasPeer(w-1,d)&&!hasPeer(w,d)))inkLine(w-M,j1+1-M,w,j1+1-M);
 }
 return {hasPeer,openN,openS,openW,openE};
}
type FarmMark=(g:Graphics,w:number,season:Season)=>void;
const scarecrow:FarmMark=(g,w)=>{const p=iso(w-.5,.45);g.moveTo(p.x,p.y).lineTo(p.x,p.y-16).moveTo(p.x-6,p.y-11).lineTo(p.x+6,p.y-11).stroke({color:0x8c5d43,width:1.4});
 g.circle(p.x,p.y-17,2.6).fill(0xf3e3c0).stroke({color:INK,width:.8});g.poly([p.x-5,p.y-19,p.x+5,p.y-19,p.x,p.y-23]).fill(0xd9b56a).stroke({color:INK,width:.8});
 g.poly([p.x-3.5,p.y-11,p.x+3.5,p.y-11,p.x+2.5,p.y-5,p.x-2.5,p.y-5]).fill(0x8496c4).stroke({color:INK,width:.7});};
const shed:FarmMark=(g,w)=>{block(g,w-.6,.18,.42,.34,0,10,0xb98a62,1.2,0x7d5a46);};
const greenhouse:FarmMark=(g,w,season)=>{const x=w-.95,y=.16,len=.8,dd=.42,h=9,tint=season==='winter'?0xeef1f4:0xe4f1ee;
 for(let i=0;i<=6;i++){const t=i/6,a=iso(x+len*t,y,0),b=iso(x+len*t,y+dd/2,h),c=iso(x+len*t,y+dd,0);g.moveTo(a.x,a.y).quadraticCurveTo(b.x,b.y-3,c.x,c.y);}
 g.stroke({color:0xb9c8c4,width:.8});
 const a=iso(x,y+dd/2,h),e=iso(x+len,y+dd/2,h);polygon(g,[iso(x,y,0),a,e,iso(x+len,y,0)],tint,.9,.8);polygon(g,[a,iso(x,y+dd,0),iso(x+len,y+dd,0),e],mix(tint,0xb9c8c4,.3),.9,.85);};
const FARM_MARKS:readonly(FarmMark|null)[]=[scarecrow,shed,greenhouse,scarecrow,null];
function drawFarm(g:Graphics,w:number,d:number,color:number,variant:number,season:Season,rand:()=>number,mask:PlotMask=0,marked=true){
 const M=PLOT_M,winter=season==='winter';
 // Winter fields lie fallow: dark turned soil with a dusting of snow, so they never read as plain snow (#271).
 const [crop,speck]=winter?[0x8a6a4e,0xf4f6fb]:CROPS[color%CROPS.length][season];
 const {hasPeer,openS}=drawSeamlessGround(g,w,d,crop,mask);

 // 3. One solid crop field (no furrows); specks scattered across the whole plot.
 if(speck!==null)for(let k=0;k<w*d*6;k++)if(rand()<.7){const p=iso(M+.1+rand()*(w-2*M-.2),M+.1+rand()*(d-2*M-.2));g.circle(p.x,p.y-1,1.5).fill(speck);}

 // 3b. Something a farm has, at the back corner (#271): a scarecrow, a shed or a plastic greenhouse, so a plot reads as a field from far out.
 const mark=marked&&FARM_MARKS[(variant+color*3)%FARM_MARKS.length];if(mark)mark(g,w,season);
 // 4. Fence posts and rail along open front (+y) runs only.
 for(const [i0,i1] of openS){
  const xa=i0===0?(hasPeer(-1,d-1)?0:M):i0-M,xb=i1===w-1?(hasPeer(w,d-1)?w:w-M):i1+1+M;
  const k=Math.max(1,Math.round((xb-xa)*3));
  for(let i=0;i<=k;i++){const t=xa+i*(xb-xa)/k,a=iso(t,d-M),e=iso(t,d-M,6);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0x9a7656,width:1.2});}
  const a=iso(xa,d-M,4),e=iso(xb,d-M,4);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0x9a7656,width:1});
 }
 return g;
}
// Forestry (#103): a stand of trees on mossy ground, planted in rows, with a log pile by the road. Broadleaf crowns follow the
// season (fresh green, deep green, gold and red, bare); the firs keep their green and wear snow in winter. color picks how
// many of the trees are firs, so a forestry district reads as mixed woods.
const WOOD_CROWN:Record<Season,number[]>={spring:[0xa8d98a,0x8fcf7e,0xc4e08a],summer:[0x5fa864,0x4f9a5a,0x6cb86a],autumn:[0xe8a24a,0xd9734a,0xf0c75a],winter:[]};
function drawForest(g:Graphics,w:number,d:number,color:number,variant:number,season:Season,rand:()=>number,mask:PlotMask=0){
 const winter=season==='winter',firs=.25+(color%3)*.2;
 drawSeamlessGround(g,w,d,winter?0xe4e8ee:variant%2?0x9fbf78:0x8fb56e,mask);
 // Two rows of trees per tile (#288), each drawn about as big as a street tree so the stand reads as woods, not saplings.
 const k=2,spots:[number,number,boolean,number][]=[];
 for(let j=0;j<d*k;j++)for(let i=0;i<w*k;i++)if(rand()<.85)spots.push([(i+.5+(rand()-.5)*.3)/k,(j+.5+(rand()-.5)*.3)/k,rand()<firs,rand()]);
 spots.sort((p,q)=>(p[0]+p[1])-(q[0]+q[1]));
 const left=iso(0,d).x,right=iso(w,0).x;
 for(const [x,y,fir,r] of spots){
  const p=iso(x,y),h=fir?34+r*10:26+r*8,rr=fir?8.5:10+r*3;
  p.x=Math.min(right-rr-1,Math.max(left+rr+1,p.x));
  g.ellipse(p.x+3,p.y+1,rr*.8,rr*.35).fill({color:SHADOW,alpha:.2});
  g.roundRect(p.x-1.6,p.y-h*.4,3.2,h*.4+1,1.2).fill(0x8c5d43).stroke({color:INK,width:1});
  if(fir){
   // Three stacked tiers, darkest at the bottom; snow caps each tier in winter.
   const f=faces(0x4a8a5e);
   for(let t=0;t<3;t++){const base=p.y-h*(.28+t*.22),top=base-h*.36,hw=rr*(1-t*.22);
    g.poly([p.x-hw,base,p.x,top,p.x+hw,base]).fill(t===2?f.left:f.right).stroke({color:INK,width:1});
    g.poly([p.x-hw*.55,base-1,p.x,top+1,p.x+hw*.1,base-1]).fill(f.left);
    if(winter)g.poly([p.x-hw*.45,top+h*.14,p.x,top,p.x+hw*.45,top+h*.14]).fill(SNOW);}
  }else if(!winter){
   const c=WOOD_CROWN[season][Math.floor(r*3)%3],f=faces(c),cy=p.y-h+rr;
   g.ellipse(p.x,cy,rr,rr*.92).fill(f.right);
   g.ellipse(p.x-1.8,cy-1.8,rr-2.2,rr*.92-2.2).fill(c);
   g.ellipse(p.x,cy,rr,rr*.92).stroke({color:INK,width:1.2});
   g.ellipse(p.x-rr*.4,cy-rr*.42,rr*.24,rr*.17).fill({color:0xffffff,alpha:.55});
  }else bare(g,p.x,p.y-h*.4,.5);
 }
 // Logs stacked by the front edge.
 const a=iso(w-.45,d-.14);for(let t=0;t<3;t++){const y=a.y-t*3.6,x=a.x+(t%2)*3;g.ellipse(x,y,7,2.2).fill(0xc99a6b).stroke({color:INK,width:.9});g.circle(x+7,y,2.2).fill(0xe8c79a).stroke({color:INK,width:.7});}
 return g;
}
const CROWNS=[0xf4a3b6,0x6cc497,0x86b9e8,0xf6c343,0xc3a5ec];
// Seasonal crowns for the two street trees: ginkgo (3) greens in spring, turns gold in autumn and is bare in winter;
// the round tree (1) blossoms pink in spring, goes amber in autumn and keeps a snowy crown in winter. -1 means bare.
const SEASON_CROWN:Record<number,Record<Season,number>>={
 3:{spring:0xc4e08a,summer:0x8fcf7e,autumn:0xf6c343,winter:-1},
 1:{spring:0xf6b9cb,summer:0x5fbb8a,autumn:0xeea25a,winter:0x6cb596},
};
export const crownOf=(color:number,season:Season)=>SEASON_CROWN[color]?.[season]??CROWNS[color]??CROWNS[3];
const LITTER:Record<Season,number[]>={spring:[0xf6b9cb,0xfbd5df],summer:[],autumn:[0xeaa92e,0xf6c343],winter:[0xfdfcf8,0xeef1f7]};
// Bare branches with a dusting of snow.
function bare(g:Graphics,x:number,y:number,k=1){
 for(const [dx,dy] of [[-11,-16],[-4,-24],[6,-22],[12,-13],[1,-30]]){g.moveTo(x,y).lineTo(x+dx*k,y+dy*k).stroke({color:0x8c5d43,width:2.2*k});g.moveTo(x,y).lineTo(x+dx*k,y+dy*k).stroke({color:INK,width:.6,alpha:.5});g.ellipse(x+dx*k,y+dy*k-1,2.6*k,1.4*k).fill(0xfdfcf8);}
}
function drawTree(g:Graphics,color:number,variant:number,season:Season){
 const c=crownOf(color,season),ginkgo=color===3,r=17+variant*1.5,litter=LITTER[season];
 g.ellipse(0,17,9,4).fill({color:SHADOW,alpha:.25});
 if(litter.length&&(ginkgo||season!=='autumn')){g.ellipse(0,17,17,7).fill({color:litter[0],alpha:season==='winter'?.9:.55});const q=seeded(variant+5);for(let i=0;i<10;i++)g.ellipse((q()-.5)*38,17+(q()-.5)*13,1.8,1.1).fill(litter[1]);}
 g.roundRect(-3,-12,6,30,2.5).fill(0x8c5d43).stroke({color:INK,width:1.8});
 if(c<0){bare(g,0,-8);return g;}
 const f=faces(c),cy=-10-r*.85;
 g.ellipse(0,cy,r,r*.92).fill(f.right);
 g.ellipse(-2.5,cy-2.5,r-3,r*.92-3).fill(c);
 if(season==='winter')g.ellipse(-1.5,cy-r*.42,r*.78,r*.4).fill(0xfdfcf8);
 g.ellipse(0,cy,r,r*.92).stroke({color:INK,width:LINE});
 g.ellipse(-r*.4,cy-r*.42,r*.24,r*.17).fill({color:0xffffff,alpha:.6});
 if(ginkgo||season==='spring'||season==='autumn')for(const [px,py] of [[5,cy+4],[-6,cy+6],[8,cy-5],[-1,cy+10]])g.circle(px,py,1.5).fill(season==='spring'&&!ginkgo?0xfdfaf2:f.right);
 return g;
}
// Street decorations (#78), drawn inside one tile: 0 花坛, 1 小广场, 2 喷泉. All follow the seasons (flowers, snow, a
// fountain drained for winter) and the plaza lamp and the fountain's basin light come on at night.
const BLOOMS:Record<Season,number[]>={spring:[0xf6b9cb,0xfdfaf2,0xf08aa0],summer:[0xe0525a,0xf6c343,0xfdfaf2],autumn:[0xeea25a,0xb48ad8,0xf6c343],winter:[]};
const PAVING=0xe9e2d6,STONE=0xd8d1c4;
function lamp(g:Graphics,x:number,y:number){const p=iso(x,y);
 g.roundRect(p.x-1,p.y-26,2,26,1).fill(0x5b6470).stroke({color:INK,width:.8});
 g.roundRect(p.x-3.5,p.y-33,7,8,2).fill(0xfdf3d6).stroke({color:INK,width:1.1});
 glow?.circle(p.x,p.y-29,9).fill({color:LIT,alpha:.45});glow?.circle(p.x,p.y-29,3.2).fill({color:0xfff4cf,alpha:.95});
 glow?.ellipse(p.x,p.y,13,6).fill({color:LIT,alpha:.22});}
function snowOn(g:Graphics,q:()=>number,n:number){for(let i=0;i<n;i++){const p=iso(.12+q()*.76,.12+q()*.76);g.ellipse(p.x,p.y,4+q()*4,1.8+q()*1.4).fill({color:0xfdfcf8,alpha:.9});}}
function drawDecor(g:Graphics,variant:number,season:Season){
 const q=seeded(variant*31+7),winter=season==='winter',p=iso(.5,.5);
 g.ellipse(p.x+6,p.y+4,22,7).fill({color:SHADOW,alpha:.12});
 if(variant===0){
  // 花坛: a low brick ring, soil, and the season's flowers (a few clipped shrubs keep it green in winter).
  block(g,.16,.16,.68,.68,0,5,0xd9806f,1.4);
  polygon(g,[iso(.22,.22,5),iso(.78,.22,5),iso(.78,.78,5),iso(.22,.78,5)],winter?0xeef1f7:0x9a7656,false);
  if(winter){for(const [x,y] of [[.35,.4],[.62,.36],[.5,.64]]){const p=iso(x,y,5);g.ellipse(p.x,p.y-3,5,4).fill(0x6cb596).stroke({color:INK,width:1});g.ellipse(p.x-1,p.y-5.5,4,1.6).fill(0xfdfcf8);}return g;}
  const bl=BLOOMS[season];
  for(let i=0;i<9;i++){const p=iso(.27+q()*.46,.27+q()*.46,5);g.moveTo(p.x,p.y).lineTo(p.x,p.y-4).stroke({color:0x5fbb8a,width:1.2});g.circle(p.x,p.y-5,2.4).fill(bl[i%bl.length]).stroke({color:INK,width:.7});}
  return g;
 }
 // 小广场 and 喷泉 stand on paving.
 polygon(g,[iso(.04,.04),iso(.96,.04),iso(.96,.96),iso(.04,.96)],PAVING,1.4);
 for(const t of [.35,.65]){let a=iso(t,.06),e=iso(t,.94);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:STONE,width:1});a=iso(.06,t);e=iso(.94,t);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:STONE,width:1});}
 if(variant===1){
  // 小广场: a bench facing the street corner, a planter, a street lamp.
  if(winter)snowOn(g,q,4);
  block(g,.6,.18,.22,.22,0,6,0xc58a5c,1.1);
  const pl=iso(.71,.29,6);g.ellipse(pl.x,pl.y-3,6,4.5).fill(winter?0xfdfcf8:0x6cc497).stroke({color:INK,width:1});
  const bn=iso(.4,.66);g.roundRect(bn.x-9,bn.y-7,18,3,1.5).fill(0xc58a5c).stroke({color:INK,width:1});
  g.roundRect(bn.x-9,bn.y-12,18,3,1.5).fill(0xc58a5c).stroke({color:INK,width:1});
  g.moveTo(bn.x-7,bn.y-4).lineTo(bn.x-7,bn.y).moveTo(bn.x+7,bn.y-4).lineTo(bn.x+7,bn.y).stroke({color:INK,width:1.2});
  lamp(g,.24,.28);
  return g;
 }
 // 喷泉: a stone basin with a jet; in winter it is drained and snow sits in the bowl.
 const c=iso(.5,.5);
 g.ellipse(c.x,c.y+2,23,11.5).fill(mix(STONE,SHADE,.2)).stroke({color:INK,width:1.4});
 g.ellipse(c.x,c.y-1,23,11.5).fill(STONE).stroke({color:INK,width:1.4});
 g.ellipse(c.x,c.y-1,18,9).fill(winter?0xeef1f7:0x9fc2ea);
 if(!winter){g.ellipse(c.x-5,c.y-3,5,1.6).fill({color:0xffffff,alpha:.6});glow?.ellipse(c.x,c.y-1,17,8.5).fill({color:0x8fe3f0,alpha:.4});}
 g.roundRect(c.x-3,c.y-14,6,13,2).fill(STONE).stroke({color:INK,width:1.1});
 g.ellipse(c.x,c.y-14,8,3.6).fill(mix(STONE,0xfff8ec,.3)).stroke({color:INK,width:1.1});
 if(winter){g.ellipse(c.x,c.y-15,6,2.4).fill(0xfdfcf8);snowOn(g,q,3);return g;}
 g.moveTo(c.x,c.y-15).lineTo(c.x,c.y-27).stroke({color:0xc6dcf5,width:3});
 for(const dx of [-1,1]){g.moveTo(c.x,c.y-27).quadraticCurveTo(c.x+dx*9,c.y-29,c.x+dx*12,c.y-6).stroke({color:0xc6dcf5,width:1.6});}
 g.circle(c.x,c.y-28,2.6).fill(0xe6f1fb);
 return g;
}
// Landmarks (#78), 3×3: a red-and-white lighthouse with a keeper's cottage, a white gallery with a colonnade and a sculpture,
// and a TV tower with an observation deck. Snow sits on their tops in winter; their lamps, windows and beacon glow at night.
const SNOW=0xfdfcf8;
export const LIGHTHOUSE_LANTERN={x:1.85,y:1.15,z:107};
export const LIGHTHOUSE_FANS=[
 {dx:-120,top:-26,bottom:8,alpha:.28},
 {dx:96,top:-12,bottom:18,alpha:.18},
];
export const LIGHTHOUSE_BEAM_COLOR=0xfff4cf;
function snowTop(g:Graphics,x:number,y:number,w:number,d:number,z:number){polygon(g,[iso(x+.04,y+.04,z),iso(x+w-.04,y+.04,z),iso(x+w-.04,y+d-.04,z),iso(x+.04,y+d-.04,z)],SNOW,false,.95);}
function plaza(g:Graphics,season:Season,lawn:boolean){
 polygon(g,[iso(.06,.06),iso(2.94,.06),iso(2.94,2.94),iso(.06,2.94)],PAVING,1.6);
 if(lawn){polygon(g,[iso(.14,2.3),iso(1.1,2.3),iso(1.1,2.86),iso(.14,2.86)],season==='winter'?0xeef1f7:0xa6dcae,1);polygon(g,[iso(1.9,2.3),iso(2.86,2.3),iso(2.86,2.86),iso(1.9,2.86)],season==='winter'?0xeef1f7:0xa6dcae,1);}
 for(const t of [1,2]){let a=iso(t,.1),e=iso(t,2.9);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:STONE,width:1});a=iso(.1,t);e=iso(2.9,t);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:STONE,width:1});}
}
function drawLandmark(g:Graphics,kind:'lighthouse'|'gallery'|'tvtower',season:Season){
 const winter=season==='winter';
 g.ellipse(iso(1.5,1.5).x+28,iso(1.5,1.5).y+10,92,30).fill({color:SHADOW,alpha:.12});
 if(kind==='lighthouse'){
  plaza(g,season,false);
  // Keeper's cottage at the front-left, then the tower behind it to the right.
  block(g,.3,1.75,.95,.95,0,22,0xf3e6d3);
  polygon(g,[iso(.24,1.7,22),iso(1.31,1.7,22),iso(1.31,2.76,22),iso(.24,2.76,22)],0x6f8fb0,1.4);if(winter)snowTop(g,.24,1.7,1.07,1.06,22);
  const door=wallQuad('L',.3,2.7,.36,.58,0,13);polygon(g,door,0x8c5d43,1);
  const win=wallQuad('L',.3,2.7,.7,.86,7,15);polygon(g,win,0xcfe3f2,1);light(win);
  const {x:cx,y:cy,z:lanternHeight}=LIGHTHOUSE_LANTERN;
  for(let k=0;k<6;k++){const sz=.98-k*.07;block(g,cx-sz/2,cy-sz/2,sz,sz,k*16,16,k%2?0xfdf6ec:0xdf8a86);}
  // Gallery deck, lantern room and cap.
  block(g,cx-.42,cy-.42,.84,.84,96,4,0x5b6470,1.2);
  const lw=.46;block(g,cx-lw/2,cy-lw/2,lw,lw,100,14,0xfff1c4,1.2);
  {const a=iso(cx-lw/2,cy+lw/2,100),e=iso(cx+lw/2,cy+lw/2,114);light([iso(cx-lw/2,cy+lw/2,100),iso(cx+lw/2,cy+lw/2,100),iso(cx+lw/2,cy+lw/2,114),iso(cx-lw/2,cy+lw/2,114)]);void a;void e;}
  const top=iso(cx,cy,114);g.poly([top.x-18,top.y+1,top.x,top.y-14,top.x+18,top.y+1,top.x,top.y+8]).fill(winter?SNOW:0xd9806f).stroke({color:INK,width:1.4});
  // The beam: two soft fans from the lantern, drawn only at night.
  if(glow){const c=iso(cx,cy,lanternHeight);for(const {dx,top,bottom,alpha} of LIGHTHOUSE_FANS)glow.poly([c.x,c.y,c.x+dx,c.y+top,c.x+dx,c.y+bottom]).fill({color:LIGHTHOUSE_BEAM_COLOR,alpha});glow.circle(c.x,c.y,12).fill({color:LIT,alpha:.6});}
  return g;
 }
 if(kind==='gallery'){
  plaza(g,season,true);
  const x0=.3,y0=.3,w=2.4,d=1.8,h=34,xr=x0+w,yl=y0+d;
  block(g,x0,y0,w,d,0,h,0xf3efe6);
  // A long skylight on the roof, and a flat cornice.
  polygon(g,[iso(x0+.5,y0+.6,h),iso(xr-.5,y0+.6,h),iso(xr-.5,y0+1.1,h),iso(x0+.5,y0+1.1,h)],winter?SNOW:0xb9d4ec,1.2);
  if(winter){snowTop(g,x0,y0,.5,d,h);snowTop(g,xr-.5,y0,.5,d,h);}
  // Front (+y) wall: tall windows between columns; the side (+x) wall: two slit windows.
  for(let k=0;k<5;k++){const u=.18+k*.46;const q=wallQuad('L',x0,yl,u,u+.26,6,28);polygon(g,q,0xcfe3f2,1);light(q);}
  for(let k=0;k<6;k++){const u=.06+k*.46,a=iso(x0+u,yl+.12,0),e=iso(x0+u,yl+.12,h);g.roundRect(a.x-2.2,e.y,4.4,a.y-e.y,1.5).fill(0xfdfaf2).stroke({color:INK,width:1});}
  polygon(g,[iso(x0-.04,yl+.18,h),iso(xr+.04,yl+.18,h),iso(xr+.04,yl+.18,h-5),iso(x0-.04,yl+.18,h-5)],0xe9e2d6,1.2);
  for(const u of [.5,1.2]){const q=wallQuad('R',xr,y0,u,u+.12,8,26);polygon(g,q,0xcfe3f2,1);light(q);}
  // Banners on the corner and a sculpture on the plaza.
  for(const [u,c] of [[.12,0xdf8a86],[.36,0x8496c4]] as [number,number][]){polygon(g,wallQuad('R',xr+.02,y0,u+.6,u+.78,12,30),c,1);}
  const sc=iso(1.5,2.6);g.roundRect(sc.x-6,sc.y-8,12,8,2).fill(STONE).stroke({color:INK,width:1});
  g.ellipse(sc.x,sc.y-16,5,9).fill(0xd9a35b).stroke({color:INK,width:1.2});g.circle(sc.x+3,sc.y-26,4).fill(0xd9a35b).stroke({color:INK,width:1.2});
  if(winter)g.ellipse(sc.x+3,sc.y-29,3.5,1.6).fill(SNOW);
  lamp(g,.2,2.5);lamp(g,2.8,2.5);
  return g;
 }
 // TV tower.
 plaza(g,season,true);
 block(g,.7,.7,1.6,1.6,0,14,0xe9e2d6);if(winter)snowTop(g,.7,.7,1.6,1.6,14);
 const cx=1.5,cy=1.5,sw=.36;
 block(g,cx-sw/2,cy-sw/2,sw,sw,14,150,0xf3f1ee,1.3);
 for(const z of [60,95,130])block(g,cx-sw/2-.01,cy-sw/2-.01,sw+.02,sw+.02,z,8,0xdf8a86,1);
 // Observation deck: a wide band with lit windows, a roof disc.
 const dw=1.05;block(g,cx-dw/2,cy-dw/2,dw,dw,150,16,0x8496c4,1.4);
 for(let k=0;k<3;k++){const u=.08+k*.33;let q=wallQuad('L',cx-dw/2,cy+dw/2,u,u+.24,154,163);polygon(g,q,0xcfe3f2,.8);light(q);q=wallQuad('R',cx+dw/2,cy-dw/2,u,u+.24,154,163);polygon(g,q,0xcfe3f2,.8);light(q);}
 block(g,cx-dw/2-.05,cy-dw/2-.05,dw+.1,dw+.1,166,4,0xf3f1ee,1.2);if(winter)snowTop(g,cx-dw/2-.05,cy-dw/2-.05,dw+.1,dw+.1,170);
 block(g,cx-.12,cy-.12,.24,.24,170,26,0xf3f1ee,1);
 const a=iso(cx,cy,196),e=iso(cx,cy,232);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0x5b6470,width:2});
 g.circle(e.x,e.y,2.6).fill(RED).stroke({color:INK,width:.8});glow?.circle(e.x,e.y,8).fill({color:RED,alpha:.75});
 lamp(g,.3,2.6);lamp(g,2.7,2.6);
 return g;
}
type Tex={texture:Texture;x:number;y:number};
type SpriteColumn={sprite:Sprite;left:number;right:number;frames:Map<Texture,{texture:Texture;offset:number}|null>};

export class BuildingSprite extends Sprite {
 private readonly columns=new Map<number,SpriteColumn>();
 private readonly baseX:number;
 constructor(art:Tex,origin:Point){
  super(art.texture);
  this.baseX=origin.x+art.x;this.position.set(this.baseX,origin.y+art.y);
 }
 column(left:number,right:number){
  if(left===-Infinity&&right===Infinity)return this;
  let column=this.columns.get(left);
  if(!column){column={sprite:new Sprite(),left:left-this.baseX,right:right-this.baseX,frames:new Map()};this.columns.set(left,column);}
  return column.sprite;
 }
 syncColumns(){
  for(const {sprite,left,right,frames} of this.columns.values()){
   const source=this.texture;
   let frame=frames.get(source);
   if(frame===undefined){
    const x=Math.max(0,left),w=Math.min(source.width,right)-x;
    frame=w>0?{offset:x,texture:new Texture({source:source.source,frame:new Rectangle(source.frame.x+x,source.frame.y,w,source.height)})}:null;
    frames.set(source,frame);
   }
   sprite.visible=this.visible&&!!frame;
   if(!frame)continue;
   if(sprite.texture!==frame.texture)sprite.texture=frame.texture;
   sprite.tint=this.tint;sprite.alpha=this.alpha;
   sprite.position.set(this.x+frame.offset*this.scale.x,this.y);
   sprite.scale.copyFrom(this.scale);
  }
 }
 override destroy(){
  for(const {sprite,frames} of this.columns.values()){
   sprite.destroy();
   for(const frame of frames.values())frame?.texture.destroy();
  }
  this.columns.clear();
  super.destroy();
 }
}

function drawUniversity(g:Graphics,season:Season,rand:()=>number){
 const winter=season==='winter';
 polygon(g,[iso(.06,.06),iso(3.94,.06),iso(3.94,3.94),iso(.06,3.94)],PAVING,1.6);
 polygon(g,[iso(.2,2.35),iso(3.8,2.35),iso(3.8,3.8),iso(.2,3.8)],winter?0xeef1f7:0xa6dcae,1);
 polygon(g,[iso(1.65,2.2),iso(2.35,2.2),iso(2.35,3.94),iso(1.65,3.94)],STONE,1);
 for(const [x,y,w,d] of [[.25,.25,3.5,1.25],[.25,1.5,.8,.65],[2.95,1.5,.8,.65]]){
  const h=BASE+2*FLOOR;
  block(g,x,y,w,d,0,h,0xe9d8bd);
  windows(g,'L',x,y+d,w,2,0,rand);windows(g,'R',x+w,y,d,2,0,rand);
  polygon(g,[iso(x-.05,y-.05,h),iso(x+w+.05,y-.05,h),iso(x+w+.05,y+d+.05,h),iso(x-.05,y+d+.05,h)],0x7b9b96,1.6);
  if(winter)snowTop(g,x-.05,y-.05,w+.1,d+.1,h);
 }
 block(g,1.55,1.05,.9,.9,0,100,0xe9d8bd);
 for(const side of ['L','R'] as const){
  const cx=side==='L'?1.55:2.45,cy=side==='L'?1.95:1.05;
  const q=wallQuad(side,cx,cy,.23,.67,73,91);polygon(g,q,0xfdf6ec,1.4);light(q);
  const p=side==='L'?iso(2,1.96,82):iso(2.46,1.5,82);
  g.moveTo(p.x,p.y-5).lineTo(p.x,p.y).lineTo(p.x+4,p.y+2).stroke({color:INK,width:1.5});
 }
 const peak=iso(2,1.5,121);
 polygon(g,[iso(1.45,.95,100),peak,iso(2.55,.95,100),iso(2.55,2.05,100),iso(1.45,2.05,100)],winter?SNOW:0x647e80,1.6);
 polygon(g,wallQuad('L',1.55,1.97,.22,.68,0,24),0x9b7256,1.4);
 for(const [x,y] of [[.6,3.15],[3.4,3.15]]){
  const p=iso(x,y);g.ellipse(p.x,p.y,10,5).fill({color:SHADOW,alpha:.12});
  block(g,x-.23,y-.14,.46,.28,0,5,STONE);
  const a=iso(x,y,5);g.circle(a.x,a.y-7,8).fill(winter?SNOW:0x78a985).stroke({color:INK,width:1});
 }
 lamp(g,1.35,3.65);lamp(g,2.65,3.65);
 return g;
}
// Season only changes trees and parks, so other buildings share one texture all year.
// A shop's kind stands in for its colour (the kind sets the wall colour), so kinds add looks without multiplying keys by colours.
function wealthKey(b:Look):''|'W0'|'W2'{
 if(!housesPeople(ZONE_OF[b.kind])||b.wealth===undefined)return '';
 switch(b.wealth){
  case 'poor':return 'W0';
  case 'mid':return '';
  case 'rich':return 'W2';
  default:{const _exhaustive:never=b.wealth;return _exhaustive;}
 }
}
export const artKey=(b:Look,season:Season,facade=false,angle:Facing=0)=>{
 const s=shopIndex(b),wk=wealthKey(b);
 const parts:(string|number)[]=[b.kind,b.w,b.d,b.floors,s<0?b.color:`s${s}`,b.variant,b.kind==='university'||b.kind==='tree'||b.kind==='decor'||isLandmark(b.kind)||b.kind==='park'||b.kind==='citypark'||b.kind==='powerplant'||b.kind==='farm'||b.kind==='forest'||b.kind==='stop'||b.kind==='tramstop'||b.kind==='metrostation'||b.kind==='depot'||b.kind==='dock'||b.kind==='station'||b.kind==='pier'||b.kind==='library'||b.kind==='nursery'||isCulture(b.kind)||isClean(b.kind)?season:season==='winter'&&hasFarArt(b.kind)?season:'',facade&&b.floors>=3?'F':''];
 if(b.kind==='station')parts.push(b.railAxis??'x');
 if(s>=0&&(b.promenade||b.shoppingFront))parts.push(b.promenade?'promenade':'shopping');
 if(s>=0&&b.waterfront&&!b.vacant)parts.push(`quay${b.waterfront}`);
 if(b.kind==='factory')parts.push(factoryStyle(b));
 if(b.kind==='airport')parts.push(season);
 if(isWaste(b.kind))parts.push(season,b.kind==='landfill'?landfillStage(b.fill??0):'');
 if(wk)parts.push(wk);
 if(angle)parts.push(`r${angle}`);
 if(b.far&&hasFarArt(b.kind))parts.push('lo');
 if(b.vacant)parts.push('vacant');
 if(isSeamlessPlot(b.kind)&&b.plotMask)parts.push(`m${b.plotMask.toString(36)}`);
 if(isSeamlessPlot(b.kind)&&b.field)parts.push(b.kind==='farm'?`f${b.field.color}${b.field.mark?'':'.u'}`:`f${b.field.color}.${b.field.variant}`);
 return parts.join('/');
};
// Each look gets a main texture, two bunting frames (if any) and a night-window texture made on first use.
export class ArtCache {
 private cache=new Map<string,Tex&{flags:Tex[]|null;glow:Graphics|null;lit:Tex|null;signs:Point[];chimneys:Point[];cast:Caster}>();
 private textures=0;
 constructor(private app:Application,private bakeOpts:{resolution?:number;antialias?:boolean}={}){}
 // Far art is only ever shown zoomed out, so it bakes at half the texels.
 private bake(g:Graphics,far=false):Tex|null{const b=g.getLocalBounds();if(!b.width){g.destroy();return null;}const res=this.bakeOpts.resolution??2,t={texture:this.app.renderer.generateTexture({target:g,frame:new Rectangle(b.x,b.y,b.width,b.height),resolution:far?Math.min(1,res):res,antialias:this.bakeOpts.antialias??true}),x:b.x,y:b.y};g.destroy();this.textures++;return t;}
 get(b:Look,season:Season,facade=false,angle:Facing=0){
  const key=artKey(b,season,facade,angle);let v=this.cache.get(key);
  if(!v){const art=drawBuilding(b,season,facade,angle),far=!!b.far&&hasFarArt(b.kind),main=this.bake(art.g,far)!,f=art.flags.map(g=>this.bake(g,far));
   if(b.kind==='tree'&&angle){const p=project(angle)(.5,.5);main.x+=p.x;main.y+=p.y-16;}
   v={...main,flags:f[0]&&f[1]?[f[0],f[1]]:null,glow:art.glow,lit:null,signs:art.signs,chimneys:art.chimneys,cast:art.cast};this.cache.set(key,v);}
  return v;
 }
 lit(b:Look,season:Season,facade=false,angle:Facing=0){const v=this.get(b,season,facade,angle);if(v.glow){v.lit=this.bake(v.glow,!!b.far&&hasFarArt(b.kind));v.glow=null;}return v.lit;}
 has(key:string){return this.cache.has(key);}
 get size(){return this.textures;}
 get rgbaBytes(){
  let bytes=0;
  for(const v of this.cache.values()){
   for(const {texture:{source}} of [v,...(v.flags??[]),...(v.lit?[v.lit]:[])])
    bytes+=source.pixelWidth*source.pixelHeight*4;
  }
  return bytes;
 }
 get keys(){return this.cache.size;}
 // Drop every baked texture. Call after sprites that used them are destroyed (replaceCity / long season loops).
 clear(){
  for(const v of this.cache.values()){
   v.texture.destroy(true);
   if(v.flags)for(const f of v.flags)f.texture.destroy(true);
   if(v.lit)v.lit.texture.destroy(true);
   v.glow?.destroy();
  }
  this.cache.clear();this.textures=0;
 }
 // Keep only the keys still in use this frame; destroys the rest. Safe once sprites for dropped keys are gone.
 retain(keep:Set<string>){
  for(const [k,v] of this.cache){
   if(keep.has(k))continue;
   v.texture.destroy(true);
   if(v.flags)for(const f of v.flags)f.texture.destroy(true);
   if(v.lit)v.lit.texture.destroy(true);
   v.glow?.destroy();
   this.cache.delete(k);
   this.textures -= 1+(v.flags?v.flags.length:0)+(v.lit?1:0);
  }
 }
}
