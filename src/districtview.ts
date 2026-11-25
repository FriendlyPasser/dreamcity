import { Container, Graphics, Text } from 'pixi.js';
import { project, type Camera } from './camera';
import { WATER, surfaceElev, type City, type Point } from './core';
import { districtBounds, districtName, type District, type DistrictKind, type DistrictName } from './districts';

function findSpots(city: City, block: number, focus?: Point) {
 const { x0, y0, x1, y1 } = districtBounds(city, block);
 const cx = focus?.x ?? (x0+x1)/2, cy = focus?.y ?? (y0+y1)/2;
 let anchor = { x: cx, y: cy }, best = Infinity;
 const corners: (Point & { rank: number })[] = [];
 for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
  const i = y*city.size+x, road = city.roads[i];
  if (city.terrain[i] === WATER || city.cells[i]) continue;
  const dist = (x+.5-cx)**2+(y+.5-cy)**2;
  const cost = dist+(road ? 0 : 24);
  if (cost < best) { best = cost; anchor = { x: x+.5, y: y+.5 }; }
  if (!focus || !road || dist > 100) continue;
  const left = city.road(x-1,y), right = city.road(x+1,y), top = city.road(x,y-1), bottom = city.road(x,y+1);
  if (road !== 4 && (!(left || right) || !(top || bottom))) continue;
  const curbX = !left ? .13 : !right ? .87 : .68;
  const curbY = !top ? .13 : !bottom ? .87 : .68;
  corners.push({ x: x+curbX, y: y+curbY, rank: (road === 4 ? 0 : 10)+dist });
 }
 corners.sort((a, b) => a.rank-b.rank);
 const first = corners[0], second = first && corners.find(p => Math.hypot(p.x-first.x, p.y-first.y) >= 4);
 return { anchor, accents: first ? second ? [first, second] : [first] : [] };
}

function seal(name: string) {
 const stamp = new Container();
 const t = new Text({ text: name, style: {
  fontFamily: '"Noto Serif SC","Noto Sans CJK SC","Songti SC",serif', fontSize: 32, fontWeight: '600', fill: 0x8a3126,
 } });
 t.anchor.set(.5);
 const w = t.width/2+16, h = 27, g = new Graphics();
 g.roundRect(-w, -h, 2*w, 2*h, 5).fill({ color: 0xfff2da, alpha: .4 }).stroke({ color: 0xb74135, width: 3 });
 g.roundRect(5-w, 5-h, 2*w-10, 2*h-10, 2).stroke({ color: 0xb74135, width: 1, alpha: .7 });
 stamp.addChild(g, t); stamp.alpha = .55;
 return stamp;
}

function accent(kind: DistrictKind) {
 const g = new Graphics();
 g.ellipse(0, 0, 13, 4).fill({ color: 0x583e31, alpha: .18 });
 if (kind === 'academy' || kind === 'harbor') {
  g.moveTo(-10, 0).lineTo(-10, -17).moveTo(10, 0).lineTo(10, -17).stroke({ color: 0x4e5955, width: 2 });
  g.poly([-14,-16,-9,-23,14,-18,10,-12]).fill(kind === 'academy' ? 0x628b82 : 0x758b9a).stroke({ color: 0x50585c, width: 1 });
  for (const x of [-6, 3]) g.circle(x, -4, 3).stroke({ color: 0x464741, width: 1.2 });
 } else if (kind === 'oldTown') {
  g.rect(-1.5, -20, 3, 20).fill(0x74513b);
  g.roundRect(-6, -29, 12, 13, 4).fill(0xc5643e).stroke({ color: 0x76503b, width: 1 });
  g.moveTo(-4,-25).lineTo(4,-25).moveTo(-4,-20).lineTo(4,-20).stroke({ color: 0xffc881, width: 1.3 });
 } else {
  g.rect(-10, -12, 20, 12).fill(0xa47d53).stroke({ color: 0x73543d, width: 1 });
  g.poly([-13,-12,-7,-18,13,-16,9,-10]).fill(0xdbb77d);
  for (const [x, color] of [[-8, 0x56877b], [-2, 0xca6b4c], [4, 0x6f819c]]) {
   if (kind === 'market') g.rect(x, -16, 4, 5).fill(color);
   else g.circle(x+2, -13, 2.5).fill(color);
  }
 }
 return g;
}

export class DistrictInk {
 readonly root = new Container();
 private readonly stamps = new Container();
 private readonly accents = new Container();
 private cache = new Map<number, { key: string; stamp: Container; accents: Graphics[] }>();
 private city?: City;
 private version = -1;
 private facing?: Camera['facing'];
 private names?: readonly DistrictName[];
 constructor() { this.root.addChild(this.accents, this.stamps); }

 paint(city: City, version: number, camera: Camera, districts: readonly District[], names: readonly DistrictName[], underground: boolean) {
  const { zoom, facing } = camera;
  this.root.visible = !underground && zoom >= .35;
  this.stamps.visible = zoom <= .75;
  if (!this.root.visible || (city === this.city && version === this.version && facing === this.facing && names === this.names)) return;
  this.city = city; this.version = version; this.facing = facing; this.names = names;
  const blocks = new Set([...districts.map(d => d.block), ...names.map(d => d.block)]);
  const iso = project(facing);
  for (const block of blocks) {
   if (!city.open[block]) { blocks.delete(block); continue; }
   const district = districts.find(d => d.block === block), name = districtName(block, districts, names);
   const { anchor, accents } = findSpots(city, block, district);
   const key = JSON.stringify([name, district?.kind, facing, anchor, accents]);
   if (this.cache.get(block)?.key === key) continue;
   this.remove(block);
   const stamp = seal(name), p = iso(anchor.x, anchor.y, surfaceElev(city, anchor.x, anchor.y));
   stamp.position.set(p.x, p.y); this.stamps.addChild(stamp);
   const art = district ? accents.map(({ x, y }) => {
    const g = accent(district.kind), p = iso(x, y, surfaceElev(city, x, y));
    g.position.set(p.x, p.y); this.accents.addChild(g); return g;
   }) : [];
   this.cache.set(block, { key, stamp, accents: art });
  }
  for (const block of this.cache.keys()) if (!blocks.has(block)) this.remove(block);
 }

 private remove(block: number) {
  const old = this.cache.get(block);
  if (!old) return;
  old.stamp.destroy({ children: true });
  for (const art of old.accents) art.destroy();
  this.cache.delete(block);
 }
}
