import { BufferImageSource, Sprite, Texture, type Container, type Graphics } from 'pixi.js';
import { project, type Facing } from './camera';
import type { Building, Point } from './core';

// One soft amber stamp for the glass, the pavement and every shop. Premultiply
// before uploading so bilinear filtering doesn't leave a dark fringe.
function lightTexture() {
 const size=96, pixels=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const r=Math.min(1,Math.hypot(x+.5-size/2,y+.5-size/2)/(size/2));
  const a=(1-r*r)**3, i=(y*size+x)*4;
  pixels[i]=Math.round(255*a);
  pixels[i+1]=Math.round((211-109*r)*a);
  pixels[i+2]=Math.round((136-108*r)*a);
  pixels[i+3]=pixels[i];
 }
 return new Texture({source:new BufferImageSource({
  resource:pixels,width:size,height:size,format:'rgba8unorm',alphaMode:'premultiplied-alpha'
 })});
}
const amber=lightTexture();

export function halo(g: Graphics, x: number, y: number, radius: number, alpha: number) {
 g.setFillStyle({alpha}).texture(amber,0xffffff,x-radius,y-radius,radius*2,radius*2);
}

export function streetLamp(g: Graphics, {x,y}: Point, detail: boolean) {
 g.setFillStyle({alpha:.54}).texture(amber,0xffffff,x-39,y-19.5,78,39);
 if(!detail)return;
 g.ellipse(x,y,3,1.5).fill({color:0x392d36,alpha:.55});
 g.moveTo(x,y).lineTo(x,y-17).stroke({color:0x292638,width:1.8});
 g.moveTo(x+.7,y-2).lineTo(x+.7,y-16).stroke({color:0xffc079,width:.65});
 halo(g,x,y-19,14,.64);
 g.roundRect(x-2.3,y-22,4.6,5.8,1.4).fill(0xffebad);
 g.moveTo(x-3.5,y-22).lineTo(x,y-24.5).lineTo(x+3.5,y-22).fill(0x27283b);
}

// These sprites belong below cars and buildings. Recycle the visible set rather
// than allocating one per building in the city. The parent fades at sunrise.
export function shopLights(parent: Container) {
 const lights: Sprite[]=[];
 let used=0, previous=0;
 function place(p: Point, alpha: number) {
  let light=lights[used++];
  if(!light){
   light=new Sprite(amber);
   light.anchor.set(.5);
   light.scale.set(1.12,.56);
   lights.push(parent.addChild(light));
  }
  light.position.set(p.x,p.y);
  light.alpha=alpha;
  light.visible=true;
 }
 return {
  begin(){used=0;},
  add(b: Building, facing: Facing, elevation: number, alpha: number){
   // The shop faces +y in world space. Corner shops also have a +x window.
   const iso=project(facing);
   place(iso(b.x+b.w/2,b.y+b.d+.22,elevation),alpha*.82);
   if(b.variant===2)place(iso(b.x+b.w+.22,b.y+b.d/2,elevation),alpha*.65);
  },
  end(){
   for(let i=used;i<previous;i++)lights[i].visible=false;
   previous=used;
  }
 };
}
