import { Graphics, type Application, type Texture } from 'pixi.js';
import { iso, palette, seeded, isService, type Building, type Point, type ServiceKind } from './core';
// Style tokens follow the reference: dark navy ink, three-tone faces (top lightest, left base, right darkest).
export const INK=0x2f3150, LINE=2;
export const FLOOR=20, BASE=6;
export const heightOf=(b:Pick<Building,'floors'>)=>b.floors*FLOOR+BASE;
const hex=(s:string)=>parseInt(s.slice(1),16);
export function mix(a:number,b:number,t:number){const m=(s:number)=>Math.round(((a>>s)&255)*(1-t)+((b>>s)&255)*t);return m(16)<<16|m(8)<<8|m(0);}
export const faces=(c:number)=>({top:mix(c,0xffffff,.38),left:c,right:mix(c,0x5b5596,.24)});
export function polygon(g:Graphics,pts:Point[],color:number,stroke:number|false=LINE,alpha=1){g.poly(pts.flatMap(p=>[p.x,p.y])).fill({color,alpha});if(stroke)g.stroke({color:INK,width:stroke,join:'round'});}
function block(g:Graphics,x:number,y:number,w:number,d:number,z:number,h:number,c:number,lw=LINE){
 const f=faces(c),a=iso(x,y,z+h),b=iso(x+w,y,z+h),c1=iso(x+w,y+d,z+h),e=iso(x,y+d,z+h);
 polygon(g,[e,c1,iso(x+w,y+d,z),iso(x,y+d,z)],f.left,lw);
 polygon(g,[b,c1,iso(x+w,y+d,z),iso(x+w,y,z)],f.right,lw);
 polygon(g,[a,b,c1,e],f.top,lw);
}
// Quad on the +y (left) wall or +x (right) wall; u runs along the wall, z is height.
const wallQuad=(side:'L'|'R',x:number,y:number,u0:number,u1:number,z0:number,z1:number)=>side==='L'
 ?[iso(x+u0,y,z1),iso(x+u1,y,z1),iso(x+u1,y,z0),iso(x+u0,y,z0)]
 :[iso(x,y+u0,z1),iso(x,y+u1,z1),iso(x,y+u1,z0),iso(x,y+u0,z0)];
const STRIPES:[number,number][]=[[0xe8707c,0xfdf6ec],[0x5d7ad6,0xfdf6ec],[0x4fae8a,0xfdf6ec],[0xf0b545,0xfdf6ec]];
const FLAGS=[0xe8707c,0x5d7ad6,0xf0b545,0x4fae8a,0xfdf6ec];
function awning(g:Graphics,side:'L'|'R',x:number,y:number,u0:number,u1:number,z:number,pair:[number,number]){
 const n=Math.max(4,Math.round((u1-u0)*5)),out=.32,step=(u1-u0)/n;
 for(let i=0;i<n;i++){const a=u0+i*step,e=a+step,col=pair[i%2];
  const pts=side==='L'?[iso(x+a,y,z+9),iso(x+e,y,z+9),iso(x+e,y+out,z),iso(x+a,y+out,z)]:[iso(x,y+a,z+9),iso(x,y+e,z+9),iso(x+out,y+e,z),iso(x+out,y+a,z)];
  polygon(g,pts,col,false);}
 const o=side==='L'?[iso(x+u0,y,z+9),iso(x+u1,y,z+9),iso(x+u1,y+out,z),iso(x+u0,y+out,z)]:[iso(x,y+u0,z+9),iso(x,y+u1,z+9),iso(x+out,y+u1,z),iso(x+out,y+u0,z)];
 g.poly(o.flatMap(p=>[p.x,p.y])).stroke({color:INK,width:1.6,join:'round'});
 // Scalloped valance.
 for(let i=0;i<n;i++){const p=side==='L'?iso(x+u0+(i+.5)*step,y+out,z):iso(x+out,y+u0+(i+.5)*step,z);g.circle(p.x,p.y,2.2).fill(pair[i%2]).stroke({color:INK,width:1});}
}
function windows(g:Graphics,side:'L'|'R',x:number,y:number,len:number,floors:number,from:number,rand:()=>number){
 const cols=Math.max(1,Math.round(len*1.5)),ww=.26,gap=len/cols;
 for(let f=from;f<floors;f++)for(let i=0;i<cols;i++){
  const z=BASE+f*FLOOR+5,u=(i+.5)*gap-ww/2,r=rand();
  const glass=r<.16?0xffe7a3:side==='L'?0xd6e8fb:0xb9cdf0;
  polygon(g,wallQuad(side,x,y,u,u+ww,z,z+11),glass,1.4);
  if(r>=.16&&r<.5){const a=wallQuad(side,x,y,u+.05,u+.11,z+3,z+9);polygon(g,a,0xffffff,false,.75);} // glint
  if(r>.82){const p=side==='L'?iso(x+u+ww/2,y+.05,z+2):iso(x+.05,y+u+ww/2,z+2);g.ellipse(p.x,p.y,4.5,2.6).fill(0x6dbf8b).stroke({color:INK,width:1});}
  const s=wallQuad(side,x,y,u-.03,u+ww+.03,z-1.5,z);polygon(g,s,0xfdfaf2,1);
 }
}
export function drawBuilding(b:Pick<Building,'w'|'d'|'floors'|'color'|'kind'|'variant'>){
 const g=new Graphics(),c=hex(palette[b.color]),rand=seeded(b.color*131+b.variant*17+b.floors*7+b.w*3+b.d+(b.kind==='shop'?999:0));
 if(b.kind==='tree')return drawTree(g,b.color,b.variant);
 if(b.kind==='park')return drawPark(g,b.w,b.d);
 const x0=.08,y0=.08,w=b.w-.16,d=b.d-.16,h=heightOf(b),xr=x0+w,yl=y0+d;
 // Cast shadow toward +x (light from upper left), then a soft contact shadow.
 const s=Math.min(1.1,h/70);
 polygon(g,[iso(xr,y0+.25),iso(xr+s,y0+.25+s*.15),iso(xr+s,yl+s*.15),iso(xr,yl)],0x55508c,false,.16);
 polygon(g,[iso(x0-.04,yl),iso(xr,yl),iso(xr+.06,yl+.06),iso(x0,yl+.06)],0x55508c,false,.12);
 block(g,x0,y0,w,d,0,h,c);
 if(b.kind==='factory')return drawFactory(g,x0,y0,w,d,h,c,rand);
 if(isService(b.kind))return drawService(g,b.kind,b.floors,x0,y0,w,d,h,c,rand);
 const shopFront=b.kind==='shop'||b.variant===1;
 windows(g,'L',x0,yl,w,b.floors,shopFront?1:0,rand);
 windows(g,'R',xr,y0,d,b.floors,0,rand);
 // Ground floor: storefront band + awning, or a simple door.
 if(shopFront){
  const top=b.kind==='shop'?FLOOR+BASE-2:FLOOR+2;
  polygon(g,wallQuad('L',x0,yl,.12,w-.12,0,top-6),0x3d4068,1.6);
  for(let i=0,n=Math.round(w*2);i<n;i++){const u=.2+i*(w-.4)/n;polygon(g,wallQuad('L',x0,yl,u,u+(w-.4)/n-.08,2,top-9),i%3===1?0xfbe3a6:0xa9c4ef,1);}
  awning(g,'L',x0,yl,.08,w-.08,top-6,STRIPES[(b.color+b.variant)%STRIPES.length]);
  const sign=mix(c,0xe8707c,.55);polygon(g,wallQuad('L',x0,yl,w*.25,w*.75,top-2,top+5),sign,1.4);
 }else{
  const u=w*.62;polygon(g,wallQuad('L',x0,yl,u,u+.28,0,15),0x4a4f7a,1.6);
  polygon(g,wallQuad('L',x0,yl,u-.06,u+.34,15,17),0xfdfaf2,1.2);
 }
 // Roof: inner parapet line, then props.
 const ins=.1,R=(px:number,py:number)=>iso(px,py,h);
 g.poly([R(x0+ins,y0+ins),R(xr-ins,y0+ins),R(xr-ins,yl-ins),R(x0+ins,yl-ins)].flatMap(p=>[p.x,p.y])).stroke({color:INK,width:1,alpha:.35});
 const style=(b.variant+b.color)%3;
 block(g,x0+.25,y0+.25,.42,.36,h,11,0xf6f5f8,1.6); // AC unit
 const fan=iso(x0+.46,y0+.61,h+5);g.circle(fan.x,fan.y,2.2).stroke({color:INK,width:1});
 if(style===0){for(let i=0;i<5;i++){const p=iso(x0+.6+rand()*(w-.9),y0+.5+rand()*(d-.75),h);g.ellipse(p.x,p.y,4.2,2.6).fill(i%2?0x58b88a:0xf08aa0).stroke({color:INK,width:1.2});}}
 else if(style===1&&b.w>1)block(g,xr-.6,y0+.22,.36,.32,h,8,0xdfe3ee,1.6);
 else{const p=iso(xr-.45,y0+.45,h);g.ellipse(p.x,p.y+1,7,4).fill(0x7cc3a4).stroke({color:INK,width:1.2});g.ellipse(p.x,p.y-3,7,4).fill(0x9bd6bb).stroke({color:INK,width:1.2});}
 // Bunting strung along the front roof edge.
 if(b.variant!==1||b.kind==='tower'){
  const a=iso(x0+.05,yl,h+7),e=iso(xr-.05,yl,h+7),n=Math.round(w*4);
  g.moveTo(a.x,a.y).quadraticCurveTo((a.x+e.x)/2,(a.y+e.y)/2+6,e.x,e.y).stroke({color:INK,width:1});
  for(let i=1;i<n;i++){const t=i/n,px=a.x+(e.x-a.x)*t,py=a.y+(e.y-a.y)*t+12*t*(1-t);
   g.poly([px-2.5,py-1,px+2.5,py+1.5,px,py+7]).fill(FLAGS[(i+b.color)%FLAGS.length]).stroke({color:INK,width:.8});}
  g.moveTo(a.x,a.y).lineTo(a.x,a.y+7).moveTo(e.x,e.y).lineTo(e.x,e.y+7).stroke({color:INK,width:1.2});
 }
 return g;
}
const RED=0xe8707c,BLUE=0x5d7ad6,GOLD=0xf6c343;
function cross(g:Graphics,cx:number,cy:number,r:number,color:number){g.poly([cx-r*.35,cy-r,cx+r*.35,cy-r,cx+r*.35,cy-r*.35,cx+r,cy-r*.35,cx+r,cy+r*.35,cx+r*.35,cy+r*.35,cx+r*.35,cy+r,cx-r*.35,cy+r,cx-r*.35,cy+r*.35,cx-r,cy+r*.35,cx-r,cy-r*.35,cx-r*.35,cy-r*.35]).fill(color).stroke({color:INK,width:1.2});}
function star(g:Graphics,cx:number,cy:number,r:number,color:number){const p:number[]=[];for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,k=i%2?r*.45:r;p.push(cx+Math.cos(a)*k,cy+Math.sin(a)*k);}g.poly(p).fill(color).stroke({color:INK,width:1.1});}
function drawService(g:Graphics,kind:ServiceKind,floors:number,x0:number,y0:number,w:number,d:number,h:number,c:number,rand:()=>number){
 const xr=x0+w,yl=y0+d,f=faces(c);
 windows(g,'L',x0,yl,w,floors,kind==='fire'||kind==='utility'?1:0,rand);
 windows(g,'R',xr,y0,d,floors,0,rand);
 const door=(u:number,dw:number,top:number,col:number)=>polygon(g,wallQuad('L',x0,yl,u,u+dw,0,top),col,1.6);
 if(kind==='police'){
  door(w*.4,.32,16,0x3d4068);polygon(g,wallQuad('L',x0,yl,w*.2,w*.8,FLOOR+BASE+FLOOR-4,FLOOR+BASE+FLOOR+3),BLUE,1.4);
  const p=iso(x0+w*.5,yl,FLOOR+BASE+FLOOR-.5);g.circle(p.x,p.y,4).fill(0xfdfaf2).stroke({color:INK,width:1});
  block(g,x0+w*.4,y0+d*.4,.24,.16,h,5,RED,1.2);block(g,x0+w*.4+.24,y0+d*.4,.24,.16,h,5,BLUE,1.2);
  const a=iso(xr-.3,y0+.3,h),e=iso(xr-.3,y0+.3,h+22);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1.4});g.circle(e.x,e.y,1.8).fill(RED);
 }else if(kind==='fire'){
  for(const u of [.15,w/2+.05]){polygon(g,wallQuad('L',x0,yl,u,u+w/2-.25,0,18),0xb54f5a,1.6);for(let z=4;z<18;z+=4){const a=iso(x0+u,yl,z),e=iso(x0+u+w/2-.25,yl,z);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:.7,alpha:.5});}}
  block(g,xr-.42,y0+.06,.34,.34,h,26,c,1.6);polygon(g,wallQuad('L',xr-.42,y0+.4,.06,.28,h+14,h+21),0xd6e8fb,1.2);
  block(g,xr-.47,y0+.01,.44,.44,h+26,3,0x3d4068,1.4);
  const p=iso(x0+w*.3,yl,FLOOR+BASE+FLOOR-2);g.circle(p.x,p.y,5).fill(GOLD).stroke({color:INK,width:1.2});
 }else if(kind==='school'){
  door(w*.42,.34,16,0x4a4f7a);
  const p=iso(x0+w*.5,yl,h-1);polygon(g,[iso(x0+w*.3,yl,h),iso(x0+w*.5,yl,h+12),iso(x0+w*.7,yl,h)],f.left,1.6);
  g.circle(p.x,p.y+4,4.5).fill(0xfdfaf2).stroke({color:INK,width:1.2});g.moveTo(p.x,p.y+4).lineTo(p.x,p.y+1).moveTo(p.x,p.y+4).lineTo(p.x+2.5,p.y+4).stroke({color:INK,width:1});
  const a=iso(xr-.35,y0+.35,h),e=iso(xr-.35,y0+.35,h+30);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:1.5});
  g.poly([e.x,e.y,e.x+13,e.y+3,e.x,e.y+8]).fill(RED).stroke({color:INK,width:1.1});
 }else if(kind==='clinic'){
  door(w*.4,.36,16,0x8fc7b2);
  const r=iso(x0+w*.5,y0+d*.5,h);g.ellipse(r.x,r.y,15,8).fill(0xfdfaf2).stroke({color:INK,width:1.2});
  g.poly([r.x-11,r.y,r.x-3.5,r.y-3.8,r.x-3.5,r.y-7,r.x+3.5,r.y-7,r.x+3.5,r.y-3.8,r.x+11,r.y,r.x+3.5,r.y+3.8,r.x+3.5,r.y+7,r.x-3.5,r.y+7,r.x-3.5,r.y+3.8]).fill(RED).stroke({color:INK,width:1});
  const p=iso(x0+w*.22,yl,FLOOR+BASE+6);cross(g,p.x,p.y,5,RED);
 }else{
  // Utility: water tower on stilts plus a lightning sign.
  const p=iso(x0+w*.3,yl,13);g.poly([p.x-5,p.y-7,p.x+3,p.y-7,p.x-1,p.y-1,p.x+5,p.y-1,p.x-4,p.y+8,p.x-1,p.y+1,p.x-6,p.y+1]).fill(GOLD).stroke({color:INK,width:1.1});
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
function drawPark(g:Graphics,w:number,d:number){
 const m=.06;polygon(g,[iso(m,m),iso(w-m,m),iso(w-m,d-m),iso(m,d-m)],0xa6dcae,1.6);
 // Sandy footpaths crossing at a fountain.
 polygon(g,[iso(w/2-.12,m),iso(w/2+.12,m),iso(w/2+.12,d-m),iso(w/2-.12,d-m)],0xf1dfba,false);
 polygon(g,[iso(m,d/2-.12),iso(w-m,d/2-.12),iso(w-m,d/2+.12),iso(m,d/2+.12)],0xf1dfba,false);
 const f=iso(w/2,d/2);g.ellipse(f.x,f.y,15,7.5).fill(0xfdfaf2).stroke({color:INK,width:1.5});g.ellipse(f.x,f.y,10,5).fill(0x9fc2ea);g.moveTo(f.x,f.y).lineTo(f.x,f.y-9).stroke({color:0x9fc2ea,width:2.5});g.circle(f.x,f.y-10,2.5).fill(0xc6dcf5);
 // Bench, flowers, then trees back to front.
 const bnc=iso(w*.72,d*.22);g.roundRect(bnc.x-7,bnc.y-5,14,4,1.5).fill(0xc58a5c).stroke({color:INK,width:1});
 const q=seeded(w*13+d);for(let i=0;i<10;i++){const p=iso(m+.1+q()*(w*.35),d*.62+q()*(d*.3));g.circle(p.x,p.y,1.6).fill([0xf08aa0,0xf6c343,0xfdfaf2][i%3]);}
 for(const [tx,ty,col] of [[.38,.38,0x6cc497],[w-.38,.42,0xf6c343],[.42,d-.38,0xf6c343],[w-.4,d-.4,0x6cc497]] as const){
  const p=iso(tx,ty),fc=faces(col);g.ellipse(p.x+5,p.y+2,10,4).fill({color:0x55508c,alpha:.14});
  g.roundRect(p.x-2.5,p.y-12,5,14,2).fill(0x8c5d43).stroke({color:INK,width:1.4});
  g.ellipse(p.x,p.y-20,12,11).fill(fc.right);g.ellipse(p.x-2,p.y-22,9.5,8.5).fill(col);g.ellipse(p.x,p.y-20,12,11).stroke({color:INK,width:1.8});
  g.ellipse(p.x-5,p.y-25,2.8,2).fill({color:0xffffff,alpha:.6});
 }
 return g;
}
function drawFactory(g:Graphics,x0:number,y0:number,w:number,d:number,h:number,c:number,rand:()=>number){
 const xr=x0+w,yl=y0+d,f=faces(c);
 // Roller door and a high clerestory strip.
 const u=w*.15,dw=Math.min(.8,w*.5);
 polygon(g,wallQuad('L',x0,yl,u,u+dw,0,17),0xd3d5e2,1.6);
 for(let z=3;z<17;z+=3.5){const a=iso(x0+u,yl,z),e=iso(x0+u+dw,yl,z);g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:INK,width:.7,alpha:.6});}
 const band=(side:'L'|'R',x:number,y:number,len:number)=>{for(let i=0,n=Math.max(1,Math.round(len*2.2));i<n;i++){const a=.12+i*(len-.24)/n;polygon(g,wallQuad(side,x,y,a,a+(len-.24)/n-.06,h-11,h-5),rand()<.2?0xffe7a3:0xc9daf5,1.2);}};
 if(w>1.2)band('L',x0+u+dw,yl,w-u-dw);band('R',xr,y0,d);
 // Sawtooth roof: each shed rises along x, glazed face toward +x.
 const n=Math.max(1,Math.round(w*1.5)),step=w/n,ya=y0+.06,yb=yl-.06,rise=9;
 for(let i=0;i<n;i++){const xa=x0+i*step,xb=xa+step;
  polygon(g,[iso(xa,ya,h),iso(xb,ya,h+rise),iso(xb,yb,h+rise),iso(xa,yb,h)],f.top,1.4);
  polygon(g,[iso(xb,ya,h+rise),iso(xb,yb,h+rise),iso(xb,yb,h),iso(xb,ya,h)],0xb4c8ee,1.4);
  polygon(g,[iso(xa,yb,h),iso(xb,yb,h+rise),iso(xb,yb,h)],f.left,1.4);
 }
 // Striped chimney with a soft puff.
 const cx=x0+.2,cy=y0+.2;block(g,cx,cy,.24,.24,h,34,0xf3f1ee,1.6);
 for(const z of [h+20,h+28]){polygon(g,wallQuad('L',cx,cy+.24,0,.24,z,z+4),0xe8707c,1);polygon(g,wallQuad('R',cx+.24,cy,0,.24,z,z+4),mix(0xe8707c,0x5b5596,.24),1);}
 const top=iso(cx+.12,cy+.12,h+34);
 for(const [dx,dy,r] of [[3,-8,5],[10,-15,6.5],[19,-20,5]])g.circle(top.x+dx,top.y+dy,r).fill({color:0xffffff,alpha:.85}).stroke({color:INK,width:1,alpha:.35});
 return g;
}
const CROWNS=[0xf4a3b6,0x6cc497,0x86b9e8,0xf6c343,0xc3a5ec];
function drawTree(g:Graphics,color:number,variant:number){
 const c=CROWNS[color]??CROWNS[3],ginkgo=color===3,f=faces(c),r=17+variant*1.5;
 g.ellipse(8,17,19,7).fill({color:0x55508c,alpha:.15});
 if(ginkgo){g.ellipse(0,17,17,7).fill({color:0xf6c343,alpha:.6});const q=seeded(variant+5);for(let i=0;i<10;i++)g.ellipse((q()-.5)*38,17+(q()-.5)*13,1.8,1.1).fill(0xeaa92e);}
 g.roundRect(-3,-12,6,30,2.5).fill(0x8c5d43).stroke({color:INK,width:1.8});
 const cy=-10-r*.85;
 g.ellipse(0,cy,r,r*.92).fill(f.right);
 g.ellipse(-2.5,cy-2.5,r-3,r*.92-3).fill(c);
 g.ellipse(0,cy,r,r*.92).stroke({color:INK,width:LINE});
 g.ellipse(-r*.4,cy-r*.42,r*.24,r*.17).fill({color:0xffffff,alpha:.6});
 if(ginkgo)for(const [px,py] of [[5,cy+4],[-6,cy+6],[8,cy-5],[-1,cy+10]])g.circle(px,py,1.5).fill(f.right);
 return g;
}
export class ArtCache {
 private cache=new Map<string,{texture:Texture;x:number;y:number}>();
 constructor(private app:Application){}
 get(b:Building){
  const key=[b.kind,b.w,b.d,b.floors,b.color,b.variant].join('/');let v=this.cache.get(key);
  if(!v){const g=drawBuilding(b),bounds=g.getLocalBounds();v={texture:this.app.renderer.generateTexture({target:g,resolution:2,antialias:true}),x:bounds.x,y:bounds.y};g.destroy();this.cache.set(key,v);}return v;
 }
 get size(){return this.cache.size;}
}
