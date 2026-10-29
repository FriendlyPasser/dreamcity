import { Graphics, type Application, type Texture } from 'pixi.js';
import { iso, palette, type Building } from './core';
export const INK=0x586775;
const hex=(s:string)=>parseInt(s.slice(1),16);
function shade(c:number,k:number){const r=Math.min(255,Math.round((c>>16)*k)),g=Math.min(255,Math.round((c>>8&255)*k)),b=Math.min(255,Math.round((c&255)*k));return r<<16|g<<8|b;}
export function polygon(g:Graphics,pts:{x:number;y:number}[],color:number,stroke=true){g.poly(pts.flatMap(p=>[p.x,p.y])).fill(color);if(stroke)g.stroke({color:INK,width:1.3,join:'round'});}
function block(g:Graphics,x:number,y:number,w:number,d:number,z:number,h:number,c:number){
 const a=iso(x,y,z+h),b=iso(x+w,y,z+h),c1=iso(x+w,y+d,z+h),e=iso(x,y+d,z+h);
 polygon(g,[e,c1,iso(x+w,y+d,z),iso(x,y+d,z)],shade(c,.94));
 polygon(g,[b,c1,iso(x+w,y+d,z),iso(x+w,y,z)],shade(c,.83));
 polygon(g,[a,b,c1,e],shade(c,1.09));
}
export function drawBuilding(b:Pick<Building,'w'|'d'|'floors'|'color'|'kind'|'variant'>){
 const g=new Graphics(),c=hex(palette[b.color]);
 if(b.kind==='tree'){
  g.ellipse(0,19,17,7).fill({color:0x71826e,alpha:.14});
  g.moveTo(0,16).lineTo(0,-22).stroke({color:INK,width:3});
  g.moveTo(0,-5).lineTo(-8,-14).moveTo(0,-10).lineTo(9,-19).stroke({color:INK,width:1.5});
  g.moveTo(-16,-19).bezierCurveTo(-27,-26,-19,-41,-10,-40).bezierCurveTo(-8,-56,12,-54,15,-40).bezierCurveTo(31,-37,27,-18,14,-17).bezierCurveTo(4,-13,-8,-15,-16,-19).fill(c).stroke({color:INK,width:1.5});
  g.circle(-7,-36,3).fill({color:0xffffff,alpha:.25});return g;
 }
 const w=b.w-.12,d=b.d-.12,h=b.floors*22+8;
 polygon(g,[iso(.12,.12),iso(w+.4,.12),iso(w+.4,d+.35),iso(.12,d+.35)],0xdeddd1,false);
 block(g,.06,.06,w,d,0,h,c);
 // Windows follow both wall planes, with frames and softly lit lower panes.
 const cols=3;
 for(let f=0;f<b.floors;f++)for(let i=0;i<cols;i++){
  const z=10+f*22,t=.22+i*(w-.28)/cols,ww=.31;
  polygon(g,[iso(t,d+.06,z+11),iso(t+ww,d+.06,z+11),iso(t+ww,d+.06,z),iso(t,d+.06,z)],0xd7eaf0);
  const q=.18+i*(d-.2)/cols;
  polygon(g,[iso(w+.06,q,z+11),iso(w+.06,q+ww,z+11),iso(w+.06,q+ww,z),iso(w+.06,q,z)],0xb7d3de);
 }
 // Roof parapet, skylight, water tank / AC box.
 const roof=[iso(.16,.16,h+1),iso(w-.03,.16,h+1),iso(w-.03,d-.03,h+1)];
 g.moveTo(roof[0].x,roof[0].y).lineTo(roof[1].x,roof[1].y).lineTo(roof[2].x,roof[2].y).stroke({color:0xffffff,width:2,alpha:.7});
 block(g,.28,.28,.32,.28,h+1,9,0xe6e9e4);
 if(b.variant%2===0)block(g,w-.55,.3,.3,.3,h+1,6,0xb7c8c7);
 else {const p=iso(w-.4,.4,h+2);g.ellipse(p.x,p.y,5,3).fill(0x81b5a5).stroke({color:INK,width:1});}
 if(b.kind==='shop'){
  polygon(g,[iso(.24,d+.07,18),iso(w-.12,d+.07,18),iso(w-.12,d+.07,3),iso(.24,d+.07,3)],0x60798a);
  for(let i=0;i<6;i++){
   const a=.15+i*(w-.15)/6,e=a+(w-.15)/6;
   polygon(g,[iso(a,d,24),iso(e,d,24),iso(e,d+.3,18),iso(a,d+.3,18)],i%2?0xf8eee0:0xe6a3a1,false);
  }
  const p=iso(.65,d+.08,29);g.roundRect(p.x-14,p.y-5,28,8,2).fill(0xfff5d9).stroke({color:INK,width:1});
 } else {
  polygon(g,[iso(.75,d+.07,16),iso(1.06,d+.07,16),iso(1.06,d+.07,0),iso(.75,d+.07,0)],0x728c92);
 }
 return g;
}
export class ArtCache {
 private cache=new Map<string,{texture:Texture;x:number;y:number}>();
 constructor(private app:Application){}
 get(b:Building){
  const key=[b.kind,b.w,b.d,b.floors,b.color,b.variant].join('/');let v=this.cache.get(key);
  if(!v){const g=drawBuilding(b),bounds=g.getLocalBounds();v={texture:this.app.renderer.generateTexture({target:g,resolution:2}),x:bounds.x,y:bounds.y};g.destroy();this.cache.set(key,v);}return v;
 }
 get size(){return this.cache.size;}
}
