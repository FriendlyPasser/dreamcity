export const TILE_W = 64, TILE_H = 32, MAP_SIZE = 128;
export type Point = { x: number; y: number };
export const iso = (x: number, y: number, z = 0): Point => ({ x: (x-y)*32, y: (x+y)*16-z });
export const uniso = (x: number, y: number): Point => ({ x: x/64+y/32, y: y/32-x/64 });
export const palette = ['#f5b3c1','#a3dabd','#b2c4f4','#f7d68a','#cdbbf2'];
export type Kind = 'home' | 'shop' | 'tower' | 'tree' | 'factory';
export type Building = { id: number; x: number; y: number; w: number; d: number; floors: number; color: number; kind: Kind; variant: number };
export const specs: Record<Kind, {w:number;d:number;floors:number;label:string}> = {
 home:{w:2,d:2,floors:2,label:'花园住宅'}, shop:{w:2,d:1,floors:1,label:'街角小店'},
 tower:{w:2,d:2,floors:4,label:'城市公寓'}, tree:{w:1,d:1,floors:0,label:'银杏树'},
 factory:{w:2,d:2,floors:1,label:'小工坊'}
};
// Zones: 0 none, 1 residential, 2 commercial, 3 industrial.
export type Zone = 0 | 1 | 2 | 3;
export const ZONE_OF: Record<Kind, Zone> = { home:1, tower:1, shop:2, factory:3, tree:0 };
export function seeded(seed:number) { return () => { seed = Math.imul(1664525,seed)+1013904223|0; return (seed>>>0)/4294967296; }; }
// Preset streets are two lanes wide on a 9-tile rhythm.
export const roadLine = (v:number) => v%9===4||v%9===5;
export type CityData = { version: 1; roads: Uint8Array; zones: Uint8Array; buildings: Building[]; nextId: number };
export class City {
 readonly size = MAP_SIZE;
 readonly cells = new Int32Array(MAP_SIZE*MAP_SIZE);
 readonly roads = new Uint8Array(MAP_SIZE*MAP_SIZE);
 readonly zones = new Uint8Array(MAP_SIZE*MAP_SIZE);
 readonly buildings = new Map<number,Building>();
 private nextId=1;
 inside(x:number,y:number){return x>=0&&y>=0&&x<this.size&&y<this.size;}
 road(x:number,y:number){return this.inside(x,y)&&this.roads[y*this.size+x]===1;}
 canPlace(x:number,y:number,w:number,d:number) {
  if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x+w>this.size||y+d>this.size)return false;
  for(let j=y;j<y+d;j++)for(let i=x;i<x+w;i++)if(this.cells[j*this.size+i]||this.roads[j*this.size+i])return false;
  return true;
 }
 place(kind:Kind,x:number,y:number,color=0,variant=0,size?:{w:number;d:number;floors:number}) {
  const s={...specs[kind],...size}; if(!this.canPlace(x,y,s.w,s.d))return null;
  const b:Building={id:this.nextId++,x,y,w:s.w,d:s.d,floors:s.floors,kind,color,variant}; this.buildings.set(b.id,b);
  for(let j=y;j<y+b.d;j++)for(let i=x;i<x+b.w;i++)this.cells[j*this.size+i]=b.id;
  return b;
 }
 remove(id:number) {
  const b=this.buildings.get(id);if(!b)return null;
  for(let j=b.y;j<b.y+b.d;j++)for(let i=b.x;i<b.x+b.w;i++)this.cells[j*this.size+i]=0;
  this.buildings.delete(id);return b;
 }
 at(x:number,y:number) { return this.inside(x,y)?this.buildings.get(this.cells[y*this.size+x]):undefined; }
 serialize():CityData { return {version:1,roads:this.roads.slice(),zones:this.zones.slice(),buildings:[...this.buildings.values()].map(b=>({...b})),nextId:this.nextId}; }
 static from(data:CityData) {
  const c=new City();c.roads.set(data.roads);c.zones.set(data.zones);
  for(const b of data.buildings){c.buildings.set(b.id,{...b});for(let j=b.y;j<b.y+b.d;j++)for(let i=b.x;i<b.x+b.w;i++)c.cells[j*c.size+i]=b.id;}
  c.nextId=data.nextId;return c;
 }
}
// L-shaped road path: along x first, then along y.
export function lPath(a:Point,b:Point):Point[] {
 const out:Point[]=[],sx=Math.sign(b.x-a.x),sy=Math.sign(b.y-a.y);
 for(let x=a.x;;x+=sx){out.push({x,y:a.y});if(x===b.x)break;}
 for(let y=a.y+sy;sy!==0;y+=sy){out.push({x:b.x,y});if(y===b.y)break;}
 return out;
}
// Straight runs of 3+ tiles define a road's direction; the lane partner of a wide road does not count as a crossing road.
export function roadShape(c:City,x:number,y:number) {
 const run=(dx:number,dy:number)=>{let n=1;for(let k=1;k<3&&c.road(x+dx*k,y+dy*k);k++)n++;for(let k=1;k<3&&c.road(x-dx*k,y-dy*k);k++)n++;return n;};
 const alongX=run(1,0)>=3,alongY=run(0,1)>=3;
 return {alongX,alongY,cross:alongX&&alongY};
}
export function createDemo(dense=false) {
 const city=new City(),rand=seeded(42);
 const lo=dense?2:54,hi=dense?126:74;
 for(let y=lo;y<hi;y++)for(let x=lo;x<hi;x++)if(roadLine(x)||roadLine(y))city.roads[y*128+x]=1;
 for(let y=lo;y<hi-1;y+=2)for(let x=lo;x<hi-1;x+=2){
  if(rand()<.14)continue;
  const r=rand(),kind:Kind=r<.18?'tree':r<.35?'shop':r<.52?'tower':'home';
  const b=city.place(kind,x,y,Math.floor(rand()*5),Math.floor(rand()*3));
  if(b&&kind!=='tree')for(let j=y;j<y+b.d;j++)for(let i=x;i<x+b.w;i++)city.zones[j*128+i]=ZONE_OF[kind];
 }
 // Street-side trees fill remaining small pockets.
 for(let y=lo;y<hi;y++)for(let x=lo;x<hi;x++)if(rand()<.32)city.place('tree',x,y,rand()<.35?1:3);
 return city;
}
// A fresh map: a two-lane avenue running in from the map edge, ready for zoning.
export function createEmpty() {
 const city=new City();
 for(let x=30;x<128;x++)for(const y of [63,64])city.roads[y*128+x]=1;
 return city;
}
export function zoomAt(camera:{x:number;y:number;zoom:number}, point:Point, zoom:number) {
 const k=zoom/camera.zoom;
 return {x:point.x-(point.x-camera.x)*k,y:point.y-(point.y-camera.y)*k,zoom};
}
