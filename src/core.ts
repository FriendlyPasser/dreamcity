// MAP_SIZE is the default for new maps; older saves were 128×128 (LEGACY_SIZE).
import { zh, LOCALE } from './i18n';
import { JOB_BUCKETS } from './publicwork';
export const MAP_SIZE = 256, LEGACY_SIZE = 128, CHUNK = 32;
export type Point = { x: number; y: number };
export const iso = (x: number, y: number, z = 0): Point => ({ x: (x-y)*32, y: (x+y)*16-z });
export const uniso = (x: number, y: number): Point => ({ x: x/64+y/32, y: y/32-x/64 });
export const palette = ['#f5b3c1','#a3dabd','#b2c4f4','#f7d68a','#cdbbf2'];
export type ServiceKind = 'garbage' | 'utility' | 'police' | 'fire' | 'school' | 'clinic' | 'park';
export type CultureKind = 'shrine' | 'bathhouse' | 'community';
export type CleanKind = 'solar' | 'windmill';
export type Kind = 'home' | 'shop' | 'tower' | 'tree' | 'decor' | 'factory' | 'cottage' | 'highrise' | 'mixed' | 'lab' | 'farm' | 'forest' | 'stop' | 'tramstop' | 'metrostation' | ServiceKind | 'lighthouse' | 'gallery' | 'tvtower'
 | 'landfill' | 'incinerator' | 'recycler' | 'airport' | 'university' | 'library' | 'nursery' | 'highschool' | 'hospital' | 'policehq' | 'firehq' | 'citypark' | 'powerplant' | 'depot' | 'dock' | 'station' | 'pier' | CultureKind | CleanKind;
export const SERVICE_KINDS: ServiceKind[] = ['utility','police','fire','school','clinic','park','garbage'];
export const isService = (k: Kind): k is ServiceKind => (SERVICE_KINDS as string[]).includes(k);
// occ: share of capacity in use (residents or workers), 0..1; missing means full.
// age: [children, adults, seniors] proportions summing to 1 (#111 step 2), only on residential buildings.
// wealth: omitted when 'mid' so baseline buildings carry no extra field (#111 step 4).
export type AgeShare = [number, number, number];
export type WealthTier = 'poor' | 'mid' | 'rich';
export const WEALTH_TIERS = ['poor', 'mid', 'rich'] as const satisfies readonly WealthTier[];
export const SAVINGS_SCALE = 1000;
export const SAVINGS_CAP = 40;
export const SAVINGS_RAW_MAX = SAVINGS_CAP * SAVINGS_SCALE;
export type Building = { id: number; x: number; y: number; w: number; d: number; floors: number; color: number; kind: Kind; variant: number; wild?: true; occ?: number; age?: AgeShare; wealth?: WealthTier; edu?: number; health?: number; trash?: number; store?: number; recyclable?: number; fill?: number; thrivingDays?: number; damagedDays?: number };
export const cloneBuilding = (b: Building): Building => {
 const copy = { ...b };
 if (b.age) copy.age = [...b.age];
 return copy;
};
export const specs: Record<Kind, {w:number;d:number;floors:number;label:string}> = {
 university:{w:4,d:4,floors:4,label:zh('大学')},
 airport:{w:6,d:6,floors:2,label:zh('地方小机场')},
 home:{w:2,d:2,floors:2,label:zh('花园住宅')}, shop:{w:2,d:1,floors:1,label:zh('街角小店')},
 tower:{w:2,d:2,floors:4,label:zh('城市公寓')}, tree:{w:1,d:1,floors:0,label:zh('银杏树')}, decor:{w:1,d:1,floors:0,label:zh('街景装饰')},
 factory:{w:2,d:2,floors:1,label:zh('小工坊')}, lab:{w:2,d:2,floors:1,label:zh('科技厂房')}, farm:{w:2,d:2,floors:1,label:zh('农场')}, forest:{w:2,d:2,floors:1,label:zh('林场')}, stop:{w:1,d:1,floors:0,label:zh('公交站')}, tramstop:{w:1,d:1,floors:0,label:zh('电车站')}, metrostation:{w:2,d:2,floors:0,label:zh('地铁站')},
 cottage:{w:2,d:2,floors:1,label:zh('独栋小屋')}, highrise:{w:2,d:2,floors:3,label:zh('高层公寓')}, mixed:{w:2,d:2,floors:2,label:zh('商住楼')},
 utility:{w:2,d:2,floors:1,label:zh('水电站')}, police:{w:2,d:2,floors:2,label:zh('派出所')}, fire:{w:2,d:2,floors:2,label:zh('消防站')},
 garbage:{w:2,d:2,floors:1,label:zh('垃圾站')}, landfill:{w:3,d:3,floors:1,label:zh('填埋场')}, incinerator:{w:3,d:3,floors:3,label:zh('焚烧厂')}, recycler:{w:3,d:3,floors:2,label:zh('回收中心')},
 school:{w:2,d:2,floors:2,label:zh('小学')}, library:{w:2,d:2,floors:1,label:zh('图书馆')}, nursery:{w:2,d:2,floors:1,label:zh('保育园')}, clinic:{w:2,d:2,floors:3,label:zh('社区诊所')}, park:{w:2,d:2,floors:0,label:zh('街心公园')},
 shrine:{w:2,d:2,floors:2,label:zh('神社')}, bathhouse:{w:2,d:2,floors:2,label:zh('澡堂')}, community:{w:2,d:2,floors:2,label:zh('社区中心')},
 solar:{w:1,d:1,floors:1,label:zh('太阳能板')}, windmill:{w:2,d:2,floors:5,label:zh('风车')},
 // Landmarks (#78, landmarks.ts): 3×3. floors only sets the click box height (art.ts draws them taller or lower).
 lighthouse:{w:3,d:3,floors:6,label:zh('河港灯塔')}, gallery:{w:3,d:3,floors:2,label:zh('梦城美术馆')}, tvtower:{w:3,d:3,floors:12,label:zh('电视塔')},
 // Large facilities (#78, large.ts): 3×3, the big brother of one service each.
 highschool:{w:3,d:3,floors:3,label:zh('中学')}, hospital:{w:3,d:3,floors:5,label:zh('综合医院')}, policehq:{w:3,d:3,floors:3,label:zh('公安分局')},
 firehq:{w:3,d:3,floors:3,label:zh('消防总站')}, citypark:{w:3,d:3,floors:0,label:zh('城市公园')}, powerplant:{w:3,d:3,floors:2,label:zh('大型水电站')},
 // Freight (#103 step 4, freight.ts): 3×3. A freight depot on an avenue, a dock on the water's edge.
 station:{w:3,d:3,floors:2,label:zh('火车站')}, pier:{w:2,d:2,floors:1,label:zh('客运码头')},
 depot:{w:3,d:3,floors:2,label:zh('货运站')}, dock:{w:3,d:3,floors:1,label:zh('码头')}
};
// Zones: 0 none, 1 residential (medium density), 2 commercial, 3 industrial, 4 low-density residential,
// 5 high-density residential, 6 mixed-use (shops on the ground floor, homes above; medium density),
// 7 tech park (clean light industry), 8 farmland, 9 forestry (#103: wood for daily goods). 3, 7, 8 and 9 all offer industrial
// jobs and grow on industrial demand.
export type Zone = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export const ZONE_NAME = ['', zh('中密度住宅区'), zh('商业区'), zh('工业区'), zh('低密度住宅区'), zh('高密度住宅区'), zh('商住一体区'), zh('科技园区'), zh('农业区'), zh('林业区')] as const;
export const ZONE_OF: Record<Kind, Zone> = { garbage:0, landfill:0, incinerator:0, recycler:0, home:1, tower:1, shop:2, factory:3, cottage:4, highrise:5, mixed:6, lab:7, farm:8, forest:9, tree:0, decor:0, stop:0, tramstop:0, metrostation:0, utility:0, police:0, fire:0, school:0, nursery:0, library:0, airport:0, university:0, clinic:0, park:0, lighthouse:0, gallery:0, tvtower:0, highschool:0, hospital:0, policehq:0, firehq:0, citypark:0, powerplant:0, depot:0, dock:0, station:0, pier:0, shrine:0, bathhouse:0, community:0, solar:0, windmill:0 };
// Zones whose buildings house residents, and zones whose buildings offer jobs (mixed-use does both).
export const housesPeople = (z: Zone) => z===1 || z===4 || z===5 || z===6;
export const isIndustry = (z: Zone) => z===3 || z===7 || z===8 || z===9;
export const offersJobs = (z: Zone) => z===2 || z===6 || isIndustry(z);
// Capacity by use: r residents, c shop jobs, i industrial jobs. Residents per tile and floor: low 3, medium 4, high 5.
// Industrial jobs per tile: workshops 5 per floor plus 5, tech parks 4 per floor, farms a flat 3 (fields do not stack), forestry a flat 2.
// Mixed-use keeps its ground floor for shops (its only jobs) and houses people on the floors above.
export function uses(b: Pick<Building,'w'|'d'|'floors'|'kind'>) {
 const area = b.w*b.d, z = ZONE_OF[b.kind], u = { r: 0, c: 0, i: 0 };
 if (z===1) u.r = area*b.floors*4; else if (z===4) u.r = area*b.floors*3; else if (z===5) u.r = area*b.floors*5;
 else if (z===6) { u.r = area*Math.max(0, b.floors-1)*4; u.c = area*3; }
 else if (z===2) u.c = area*b.floors*3; else if (z===3) u.i = area*(b.floors+1)*5;
 else if (z===7) u.i = area*b.floors*4; else if (z===8) u.i = area*3; else if (z===9) u.i = area*2;
 return u;
}
// One definition of people and jobs, shared by the census, demand, traffic and the building card (#26):
// residents and jobs scale with occupancy; adult workforce share is computed in age.ts (#111).
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const yuan = (n: number) => `¥${Math.round(n).toLocaleString(LOCALE)}`;
export const reservedOccupancy = (b: Pick<Building, 'occ'>) => b.occ ?? 1;
export const occOf = (b: Pick<Building, 'occ' | 'damagedDays'>) => b.damagedDays ? 0 : reservedOccupancy(b);
export const residentsOf = (b: Building) => Math.round(uses(b).r*occOf(b));
export const reservedJobs = (b: Building) => { const u = uses(b), o = reservedOccupancy(b); return Math.round(u.c*o)+Math.round(u.i*o); };
export const jobsOf = (b: Building) => b.damagedDays ? 0 : reservedJobs(b);
export const SERVICE_COLOR: Record<ServiceKind, number> = { garbage:1, utility:4, police:2, fire:0, school:3, clinic:1, park:1 };
export function seeded(seed:number) { return () => { seed = Math.imul(1664525,seed)+1013904223|0; return (seed>>>0)/4294967296; }; }
// Preset streets are two lanes wide on a 9-tile rhythm.
export const roadLine = (v:number) => v%9===4||v%9===5;
// size is missing on saves made before M5 (always 128). terrain / open / land are missing before #58: flat, every block open.
export type CityData = { version: 1; size?: number; roads: Uint8Array; zones: Uint8Array; buildings: Building[]; nextId: number; terrain?: Uint8Array; open?: Uint8Array; land?: Land; savings?: Uint8Array; commute?: Uint8Array; workplaces?: Uint8Array };
// #355: where a home's workers hold their jobs, by workplace building (internal: the home's own id), with the job zone the
// wages follow and the minutes the commute took when last priced.
export type Workplace = { id: number; z: number; n: number; minutes: number };
// Saved as little-endian uint32 words: home id, count, then per workplace: id, zone, workers, minutes × 100.
export function packWorkplaces(map: ReadonlyMap<number, readonly Workplace[]>): Uint8Array {
 const homes = [...map].filter(([, l]) => l.length).sort((a, b) => a[0]-b[0]);
 const buf = new Uint8Array(4*homes.reduce((s, [, l]) => s+2+4*l.length, 0)), view = new DataView(buf.buffer);
 let o = 0;
 const put = (v: number) => { view.setUint32(o, v, true); o += 4; };
 for (const [id, list] of homes) { put(id); put(list.length); for (const p of list) { put(p.id); put(p.z); put(p.n); put(Math.round(p.minutes*100)); } }
 return buf;
}
// null when the bytes are not a well-formed record list.
export function unpackWorkplaces(bytes: Uint8Array): Map<number, Workplace[]> | null {
 if (bytes.byteLength%4) return null;
 const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), words = bytes.byteLength/4, out = new Map<number, Workplace[]>();
 let i = 0;
 const get = () => view.getUint32(4*i++, true);
 while (i < words) {
  if (i+2 > words) return null;
  const id = get(), count = get();
  if (!id || !count || out.has(id) || i+4*count > words) return null;
  const list: Workplace[] = [];
  for (let k = 0; k < count; k++) {
   const p = { id: get(), z: get(), n: get(), minutes: get()/100 };
   if (!p.id || p.z < 1 || p.z >= JOB_BUCKETS || !p.n || (list.length && p.id <= list[list.length-1].id)) return null;
   list.push(p);
  }
  out.set(id, list);
 }
 return out;
}
// Terrain (#58, #233 D.3): 0 flat land, 1 water, 2 step-1 terrace (+14px), 3 step-2 terrace (+28px).
export const WATER = 1, TERRACE1 = 2, TERRACE2 = 3, TERRAIN_MAX = 3, TERRACE_PX = 14;
export const terrainStep = (t: number) => t === TERRACE1 ? 1 : t === TERRACE2 ? 2 : 0;
export const terrainElev = (t: number) => terrainStep(t) * TERRACE_PX;
export type Preset = 'plain' | 'valley' | 'bay' | 'terrace';
export const PRESET_LABEL: Record<Preset, string> = { plain: zh('平原'), valley: zh('河谷'), bay: zh('海湾'), terrace: zh('台地') };
// How a map's terrain was made, kept so the same seed and preset rebuild the same map.
export type Land = { preset: Preset; seed: number; nature?: 1 };
// Map expansion (#58): the map is cut into BLOCK×BLOCK blocks (aligned with ground chunks); open[k] = 1 when block k can be built on.
export const BLOCK = 32;
const RAMP_DIRS: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const roadConnected = (city: City, i: number, j: number) => Math.abs(terrainStep(city.terrain[i]) - terrainStep(city.terrain[j])) <= 1;
// A road tile is a ramp when it meets a road tile one step higher; the ramp rises across the lower tile toward that neighbour.
export function rampSlope(city: City, x: number, y: number): { dx: number; dy: number } | null {
 if (!city.road(x, y)) return null;
 const s = city.step(x, y);
 let fallback: { dx: number; dy: number } | null = null;
 for (const [dx, dy] of RAMP_DIRS) {
  if (!city.road(x+dx, y+dy) || city.step(x+dx, y+dy) !== s+1) continue;
  if (city.road(x-dx, y-dy)) return { dx, dy };
  if (!fallback) fallback = { dx, dy };
 }
 return fallback;
}
export const isRoadRamp = (city: City, i: number) => rampSlope(city, i % city.size, (i / city.size) | 0) !== null;
export function surfaceElev(city: City, x: number, y: number): number {
 const tx = Math.floor(x), ty = Math.floor(y);
 if (!city.inside(tx, ty)) return 0;
 const s = city.step(tx, ty), slope = rampSlope(city, tx, ty);
 if (!slope) return s * TERRACE_PX;
 const fx = x - tx, fy = y - ty;
 const u = slope.dx > 0 ? fx : slope.dx < 0 ? 1 - fx : slope.dy > 0 ? fy : 1 - fy;
 return (s + Math.max(0, Math.min(1, u))) * TERRACE_PX;
}
export class City {
 readonly cells: Int32Array; readonly roads: Uint8Array; readonly zones: Uint8Array; readonly terrain: Uint8Array; readonly open: Uint8Array;
 readonly buildings = new Map<number,Building>();
 readonly savings = new Map<number,number>();
 readonly workplaces = new Map<number,Workplace[]>();
 private savedCommute?: { data: Uint8Array; roads: Uint8Array; terrain: Uint8Array; cells: Int32Array };
 nextId=1; land:Land|null=null;
 constructor(readonly size=MAP_SIZE){const N=size*size,B=Math.ceil(size/BLOCK);this.cells=new Int32Array(N);this.roads=new Uint8Array(N);this.zones=new Uint8Array(N);this.terrain=new Uint8Array(N);this.open=new Uint8Array(B*B).fill(1);}
 savingsOf(id: number): number { return (this.savings.get(id) ?? 0) / SAVINGS_SCALE; }
 setSavings(id: number, yuan: number): void {
  const clamped = Number.isFinite(yuan) ? Math.max(0, Math.min(SAVINGS_CAP, yuan)) : 0;
  const raw = Math.round(clamped * SAVINGS_SCALE);
  if (raw <= 0) this.savings.delete(id);
  else this.savings.set(id, raw);
 }
 get blocks(){return Math.ceil(this.size/BLOCK);}
 water(x:number,y:number){return this.inside(x,y)&&this.terrain[y*this.size+x]===WATER;}
 step(x:number,y:number){return this.inside(x,y)?terrainStep(this.terrain[y*this.size+x]):0;}
 elev(x:number,y:number){return this.step(x,y)*TERRACE_PX;}
 blockOf(x:number,y:number){return Math.floor(y/BLOCK)*this.blocks+Math.floor(x/BLOCK);}
 isOpen(x:number,y:number){return this.inside(x,y)&&this.open[this.blockOf(x,y)]===1;}
 // Every tile of the rectangle is in an open block.
 openRect(x0:number,y0:number,x1:number,y1:number){for(let by=Math.floor(y0/BLOCK);by<=Math.floor(y1/BLOCK);by++)for(let bx=Math.floor(x0/BLOCK);bx<=Math.floor(x1/BLOCK);bx++)if(!this.open[by*this.blocks+bx])return false;return true;}
 inside(x:number,y:number){return x>=0&&y>=0&&x<this.size&&y<this.size;}
 road(x:number,y:number){return this.inside(x,y)&&this.roads[y*this.size+x]!==0;}
 level(x:number,y:number){return this.inside(x,y)?this.roads[y*this.size+x]:0;}
 canPlace(x:number,y:number,w:number,d:number,clearWild=false) {
  if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x+w>this.size||y+d>this.size)return false;
  const base=this.terrain[y*this.size+x];
  if(base===WATER)return false;
  for(let j=y;j<y+d;j++)for(let i=x;i<x+w;i++){const k=j*this.size+i;if(this.roads[k]||this.terrain[k]!==base||(this.cells[k]&&!(clearWild&&this.buildings.get(this.cells[k])?.wild)))return false;}
  return true;
 }
 place(kind:Kind,x:number,y:number,color=0,variant=0,size?:{w:number;d:number;floors:number},clearWild=false) {
  const s={...specs[kind],...size}; if(!this.canPlace(x,y,s.w,s.d,clearWild))return null;
  if(clearWild)for(let j=y;j<y+s.d;j++)for(let i=x;i<x+s.w;i++){const id=this.cells[j*this.size+i];if(id)this.remove(id);}
  const b:Building={id:this.nextId++,x,y,w:s.w,d:s.d,floors:s.floors,kind,color,variant}; this.buildings.set(b.id,b);
  for(let j=y;j<y+b.d;j++)for(let i=x;i<x+b.w;i++)this.cells[j*this.size+i]=b.id;
  return b;
 }
 remove(id:number) {
  const b=this.buildings.get(id);if(!b)return null;
  for(let j=b.y;j<b.y+b.d;j++)for(let i=b.x;i<b.x+b.w;i++)this.cells[j*this.size+i]=0;
  this.buildings.delete(id);this.savings.delete(id);this.workplaces.delete(id);return b;
 }
 // Put back a building exactly as it was (same id), e.g. when undoing a demolition. Fails if its footprint is taken.
 restore(b:Building, savedYuan=0) {
  if(this.buildings.has(b.id)||!this.canPlace(b.x,b.y,b.w,b.d))return false;
  const c=cloneBuilding(b);this.buildings.set(c.id,c);for(let j=c.y;j<c.y+c.d;j++)for(let i=c.x;i<c.x+c.w;i++)this.cells[j*this.size+i]=c.id;
  if(savedYuan>0)this.setSavings(c.id,savedYuan);else this.savings.delete(c.id);
  this.nextId=Math.max(this.nextId,c.id+1);return true;
 }
 at(x:number,y:number) { return this.inside(x,y)?this.buildings.get(this.cells[y*this.size+x]):undefined; }
 private pendingCommute() {
  const saved = this.savedCommute;
  if (saved && (this.roads.some((v,i)=>v!==saved.roads[i]) || this.terrain.some((v,i)=>v!==saved.terrain[i]) || this.cells.some((v,i)=>v!==saved.cells[i]))) this.savedCommute = undefined;
  return this.savedCommute?.data;
 }
 takeCommute() { const data = this.pendingCommute(); this.savedCommute = undefined; return data; }
 serialize():CityData { const d:CityData={version:1,size:this.size,roads:this.roads.slice(),zones:this.zones.slice(),buildings:[...this.buildings.values()].map(cloneBuilding),nextId:this.nextId};
  const commute = this.pendingCommute(); if (commute) d.commute = commute.slice();
  // Flat, fully open maps (every save before #58, the demo and test cities) keep the old shape.
  if(this.terrain.some(v=>v!==0))d.terrain=this.terrain.slice();
  if(this.open.some(v=>v!==1))d.open=this.open.slice();
  if(this.land)d.land={...this.land};
  if(this.savings.size>0){
   const entries=[...this.savings.entries()].sort((a,b)=>a[0]-b[0]);
   const buf=new Uint8Array(entries.length*8),view=new DataView(buf.buffer);
   for(let i=0;i<entries.length;i++){view.setUint32(i*8,entries[i][0],true);view.setUint32(i*8+4,entries[i][1],true);}
   d.savings=buf;
  }
  if(this.workplaces.size>0)d.workplaces=packWorkplaces(this.workplaces);
  return d; }
 // Replace all buildings (e.g. with a simulation snapshot) and rebuild the occupancy grid.
 setBuildings(list:Building[],nextId:number) {
  this.buildings.clear();this.cells.fill(0);
  for(const b of list){this.buildings.set(b.id,b);for(let j=b.y;j<b.y+b.d;j++)for(let i=b.x;i<b.x+b.w;i++)this.cells[j*this.size+i]=b.id;}
  if(this.savings.size>0)for(const id of this.savings.keys())if(!this.buildings.has(id))this.savings.delete(id);
  for(const id of this.workplaces.keys())if(!this.buildings.has(id))this.workplaces.delete(id);
  this.nextId=nextId;
 }
 // A smaller map (an old 128×128 save) is centred inside a map of at least minSize.
 static from(data:CityData,minSize=0) {
  const from=data.size??LEGACY_SIZE,size=Math.max(from,minSize),o=(size-from)>>1,c=new City(size);
  for(let y=0;y<from;y++){c.roads.set(data.roads.subarray(y*from,(y+1)*from),(y+o)*size+o);c.zones.set(data.zones.subarray(y*from,(y+1)*from),(y+o)*size+o);if(data.terrain)c.terrain.set(data.terrain.subarray(y*from,(y+1)*from),(y+o)*size+o);}
  if(data.open&&from===size)c.open.set(data.open);
  if(data.land)c.land={...data.land};
  c.setBuildings(data.buildings.map(b=>({ ...cloneBuilding(b), x:b.x+o, y:b.y+o })),data.nextId);
  if(data.commute&&from===size)c.savedCommute={data:data.commute.slice(),roads:c.roads.slice(),terrain:c.terrain.slice(),cells:c.cells.slice()};
  if(data.savings&&data.savings.byteLength%8===0){
   const view=new DataView(data.savings.buffer,data.savings.byteOffset,data.savings.byteLength);
   for(let off=0;off<data.savings.byteLength;off+=8){
    const id=view.getUint32(off,true),raw=view.getUint32(off+4,true);
    if(c.buildings.has(id)&&raw>0)c.savings.set(id,Math.min(SAVINGS_RAW_MAX,raw));
   }
  }
  if(data.workplaces&&from===size)for(const [id,list] of unpackWorkplaces(data.workplaces)??[])if(c.buildings.has(id))c.workplaces.set(id,list);
  return c;
 }
}
// Back-to-front draw order of buildings (#78 part one). Sort by footprint centre; ties (same-shape lots offset diagonally) go by
// the axis the lot is long on. tests/occlusion.test.ts checks it against the footprint rule (a box is behind another when it
// lies wholly on the lower side of one axis and not wholly on the higher side of the other) for every pair of
// squares through 8×8 and existing 2×1 / 1×2 footprints that overlap on screen. The renderer splits larger rectangles first.
type Box = Pick<Building,'x'|'y'|'w'|'d'>;
export const depthKey = (b: Box) => 2*(b.x+b.y)+b.w+b.d;
export const drawOrder = (a: Box, b: Box) => depthKey(a)-depthKey(b) || (a.x*a.d+a.y*a.w)-(b.x*b.d+b.y*b.w);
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
// The demo district sits in the middle of the map (o shifts the original 128-map layout); the stress city fills the whole map.
export function createDemo(dense=false,size=MAP_SIZE) {
 const city=new City(size),rand=seeded(42),o=dense?0:(size-LEGACY_SIZE)>>1,n=size;
 const lo=dense?2:54+o,hi=dense?size-2:74+o;
 for(let y=lo;y<hi;y++)for(let x=lo;x<hi;x++)if(roadLine(x-o)||roadLine(y-o))city.roads[y*n+x]=1;
 // Public services sit on block corners so they always front a road.
 const civic:[ServiceKind,number,number][]=dense?[]:([['utility',56,56],['police',60,60],['school',65,60],['fire',69,60],['park',65,65],['clinic',60,69],
  // A second ring (#80): one more of each, and a third police station in the north-east, so the homes on the district's
  // edges are covered too. Not a third park: three parks and the street trees would hand the player 「绿意满城」 on opening.
  ['park',54,56],['police',65,72],['fire',60,62],['clinic',62,60],['school',55,69],['police',69,56]] as [ServiceKind,number,number][]).map(([k,x,y])=>[k,x+o,y+o]);
 if(dense)for(let by=6,j=0;by<hi;by+=9,j++)for(let bx=6,i=0;bx<hi;bx+=9,i++)if(bx>=lo&&by>=lo&&(i+j)%3===0)civic.push([(['utility','police','fire','school','clinic','park'] as ServiceKind[])[(i*7+j*3)%6],bx,by]);
 for(const [k,x,y] of civic)city.place(k,x,y,SERVICE_COLOR[k]);
 for(let y=lo;y<hi-1;y+=2)for(let x=lo;x<hi-1;x+=2){
  if(rand()<.14)continue;
  const r=rand(),kind:Kind=r<.18?'tree':r<.35?'shop':r<.52?'tower':'home';
  const b=city.place(kind,x,y,Math.floor(rand()*5),Math.floor(rand()*3));
  if(b&&kind!=='tree')for(let j=y;j<y+b.d;j++)for(let i=x;i<x+b.w;i++)city.zones[j*n+i]=ZONE_OF[kind];
 }
 // Street-side trees fill remaining small pockets.
 for(let y=lo;y<hi;y++)for(let x=lo;x<hi;x++)if(rand()<.32)city.place('tree',x,y,rand()<.35?1:3);
 if(!dense)demoAnnex(city,o,hi);
 // A home whose corner lies more than ROAD_REACH (3) tiles off every street gets no police, school or park cover there (#80);
 // those two corner lots of the district are street trees instead.
 if(!dense)for(const b of [...city.buildings.values()])if(housesPeople(ZONE_OF[b.kind])&&offStreet(city,b.x,b.y)){
  city.remove(b.id);for(let j=b.y;j<b.y+b.d;j++)for(let i=b.x;i<b.x+b.w;i++){city.zones[j*n+i]=0;city.place('tree',i,j,rand()<.35?1:3);}}
 // A two-lane road out of town (#53): east from the annex for the demo, along the top street for the stress city.
 const out=dense?[4,5]:[67+o,68+o];
 for(const y of out)for(let x=dense?0:91+o;x<size;x++)if(dense?x<lo||x>=hi:true)city.roads[y*n+x]=1;
 // The stress city's 140 000 people trade far more than one road out carries (#103 step 4: freight caps per lane), so every
 // street of its grid runs on to the map edge on all four sides.
 if(dense)for(let v=lo;v<hi;v++)if(roadLine(v))for(let u=0;u<size;u++)if(u<lo||u>=hi){city.roads[v*n+u]=1;city.roads[u*n+v]=1;}
 // Farmland along the way out (#53): the start of the food chain, partly planted, partly zoned to grow.
 if(!dense){const r=seeded(44);for(let y=64+o;y<72+o;y++)for(let x=93+o;x<107+o;x++)if(y<67+o||y>68+o)city.zones[y*n+x]=8;
  for(const y of [64+o,69+o])for(let x=93+o;x<107+o;x+=2)if(r()<.6)city.place('farm',x,y+(y===64+o?1:0),Math.floor(r()*5),Math.floor(r()*3));}
 // A small river east of the farms (#58), crossed by the road out of town on a bridge. Far from every lot, so the
 // demo's growth is the same as before.
 if(!dense&&size>=MAP_SIZE)for(let y=0;y<size;y++){const x0=Math.round(size*.78+3*Math.sin(y/11)+2*Math.sin(y/29)),w=y%37<20?4:5;for(let x=x0;x<x0+w;x++)city.terrain[y*n+x]=1;}
 if(!dense){
  city.place('garbage',83+o,51+o,0);for(let y=51;y<=54;y++)city.roads[(y+o)*n+85+o]=1;
  for(const x of [56,65]){city.place('garbage',x+o,75+o,0);for(let y=73;y<=77;y++)city.roads[(y+o)*n+x+2+o]=1;}
  for(let x=91;x<=112;x++)city.roads[(68+o)*n+x+o]=1;
  for(let y=69;y<=81;y++)city.roads[(y+o)*n+112+o]=1;
  city.place('landfill',113+o,77+o,0);city.place('landfill',113+o,81+o,0);
 }
 return city;
}
const REACH=3; // sim.ts ROAD_REACH
const offStreet=(city:City,x:number,y:number)=>{for(let j=y-REACH;j<=y+REACH;j++)for(let i=x-REACH;i<=x+REACH;i++)if(Math.abs(i-x)+Math.abs(j-y)<=REACH&&city.road(i,j))return false;return true;};
// East of the demo district: a strip of shops and a small workshop quarter, partly built and partly zoned, so residents
// have jobs and the city keeps growing slowly instead of shrinking. openDemo (sim.ts) then opens every building at the
// occupancy it settles at.
function demoAnnex(city:City,o:number,x0:number) {
 const n=city.size,rand=seeded(43),x1=91+o,y0=54+o,y1=74+o;
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(roadLine(x-o)||roadLine(y-o))city.roads[y*n+x]=1;
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=y*n+x;if(!city.roads[i]&&!city.cells[i])city.zones[i]=x-o<76?2:3;}
 for(let y=y0;y<y1-1;y+=2)for(let x=x0;x<x1-1;x+=2){
  const z=city.zones[y*n+x];if(!z||rand()<(z===2?.4:.55))continue;
  city.place(z===2?'shop':'factory',x,y,Math.floor(rand()*5),Math.floor(rand()*3),z===2?{w:2,d:2,floors:1+Math.floor(rand()*2)}:undefined);
 }
 // The shop strip faces the workshops across the street: a shop that grew on one of its empty lots would sit in their smoke and
 // close again (#80), so those lots are street trees instead.
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=y*n+x;if(city.zones[i]===2&&!city.cells[i]){city.zones[i]=0;city.place('tree',x,y,rand()<.35?1:3);}}
}
// A fresh map: a two-lane avenue running from just west of the centre to the east edge (the way into town, #53), ready for zoning.
export const avenueStart=(size:number)=>size/2-34;
export const emptyRoads=(size:number)=>2*(size-avenueStart(size));
export function createEmpty(size=MAP_SIZE) {
 const city=new City(size),c=size/2;
 for(let x=avenueStart(size);x<size;x++)for(const y of [c-1,c])city.roads[y*size+x]=1;
 return city;
}
export function zoomAt(camera:{x:number;y:number;zoom:number}, point:Point, zoom:number) {
 const k=zoom/camera.zoom;
 return {x:point.x-(point.x-camera.x)*k,y:point.y-(point.y-camera.y)*k,zoom};
}
