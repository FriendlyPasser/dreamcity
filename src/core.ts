export const TILE_W = 64, TILE_H = 32, MAP_SIZE = 128;
export type Point = { x: number; y: number };
export const iso = (x: number, y: number, z = 0): Point => ({ x: (x-y)*32, y: (x+y)*16-z });
export const uniso = (x: number, y: number): Point => ({ x: x/64+y/32, y: y/32-x/64 });
export const palette = ['#f5b3c1','#a3dabd','#b2c4f4','#f7d68a','#cdbbf2'];
export type Kind = 'home' | 'shop' | 'tower' | 'tree';
export type Building = { id: number; x: number; y: number; w: number; d: number; floors: number; color: number; kind: Kind; variant: number };
export const specs: Record<Kind, {w:number;d:number;floors:number;label:string}> = {
 home:{w:2,d:2,floors:2,label:'花园住宅'}, shop:{w:2,d:1,floors:1,label:'街角小店'},
 tower:{w:2,d:2,floors:4,label:'城市公寓'}, tree:{w:1,d:1,floors:0,label:'银杏树'}
};
export function seeded(seed:number) { return () => { seed = Math.imul(1664525,seed)+1013904223|0; return (seed>>>0)/4294967296; }; }
// Preset streets are two lanes wide on a 9-tile rhythm.
export const roadLine = (v:number) => v%9===4||v%9===5;
export class City {
 readonly size = MAP_SIZE;
 readonly cells = new Int32Array(MAP_SIZE*MAP_SIZE);
 readonly roads = new Uint8Array(MAP_SIZE*MAP_SIZE);
 readonly buildings = new Map<number,Building>();
 private nextId=1;
 canPlace(x:number,y:number,w:number,d:number) {
  if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x+w>this.size||y+d>this.size)return false;
  for(let j=y;j<y+d;j++)for(let i=x;i<x+w;i++)if(this.cells[j*this.size+i]||this.roads[j*this.size+i])return false;
  return true;
 }
 place(kind:Kind,x:number,y:number,color=0,variant=0) {
  const s=specs[kind]; if(!this.canPlace(x,y,s.w,s.d))return null;
  const b:Building={id:this.nextId++,x,y,...s,kind,color,variant}; this.buildings.set(b.id,b);
  for(let j=y;j<y+b.d;j++)for(let i=x;i<x+b.w;i++)this.cells[j*this.size+i]=b.id;
  return b;
 }
 remove(id:number) {
  const b=this.buildings.get(id);if(!b)return null;
  for(let j=b.y;j<b.y+b.d;j++)for(let i=b.x;i<b.x+b.w;i++)this.cells[j*this.size+i]=0;
  this.buildings.delete(id);return b;
 }
 at(x:number,y:number) { return x>=0&&y>=0&&x<this.size&&y<this.size?this.buildings.get(this.cells[y*this.size+x]):undefined; }
}
export function createDemo(dense=false) {
 const city=new City(),rand=seeded(42);
 const lo=dense?2:54,hi=dense?126:74;
 for(let y=lo;y<hi;y++)for(let x=lo;x<hi;x++)if(roadLine(x)||roadLine(y))city.roads[y*128+x]=1;
 for(let y=lo;y<hi-1;y+=2)for(let x=lo;x<hi-1;x+=2){
  if(rand()<.14)continue;
  const r=rand(),kind:Kind=r<.18?'tree':r<.35?'shop':r<.52?'tower':'home';
  city.place(kind,x,y,Math.floor(rand()*5),Math.floor(rand()*3));
 }
 // Street-side trees fill remaining small pockets.
 for(let y=lo;y<hi;y++)for(let x=lo;x<hi;x++)if(rand()<.32)city.place('tree',x,y,rand()<.35?1:3);
 return city;
}
export function zoomAt(camera:{x:number;y:number;zoom:number}, point:Point, zoom:number) {
 const k=zoom/camera.zoom;
 return {x:point.x-(point.x-camera.x)*k,y:point.y-(point.y-camera.y)*k,zoom};
}
