// Utility poles and overhead wires (#275): the most Japanese thing on a side street. A pole stands on one curb of every
// ordinary street (街道 and 小路) every third tile; avenues and pedestrian shopping streets have none. Each pole wires to the
// next pole on the same line within a few tiles, so the wires also span the crossings. Picture only.
import type { Graphics } from 'pixi.js';
import { roadShape, rampSlope, WATER, type City, type Point } from './core';
import { INK } from './art';

export type Pole = { x: number; y: number; to: { x: number; y: number } | null; transformer: boolean };
const SPACING = 3, REACH = SPACING*2;

export function polesOf(city: City): Pole[] {
 const S = city.size, at = new Map<string, { x: number; y: number }>(), list: { x: number; y: number; axis: 'x' | 'y'; line: number; pos: number }[] = [];
 for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const level = city.level(x, y);
  if (level !== 1 && level !== 2) continue;
  if (city.terrain[y*S+x] === WATER || rampSlope(city, x, y)) continue;
  const sh = roadShape(city, x, y);
  if (sh.cross) continue;
  if (sh.alongX && !sh.alongY && x%SPACING === 0 && !city.road(x, y-1)) list.push({ x: x+.5, y: y+.07, axis: 'x', line: y, pos: x });
  else if (sh.alongY && !sh.alongX && y%SPACING === 0 && !city.road(x-1, y)) list.push({ x: x+.07, y: y+.5, axis: 'y', line: x, pos: y });
 }
 for (const p of list) at.set(`${p.axis}:${p.line}:${p.pos}`, p);
 return list.map(p => {
  let to: { x: number; y: number } | null = null;
  for (let k = 1; k <= REACH && !to; k++) to = at.get(`${p.axis}:${p.line}:${p.pos+k}`) ?? null;
  return { x: p.x, y: p.y, to, transformer: (p.pos/SPACING+p.line)%4 === 0 };
 });
}

const POST = 0x9a9188, TOP = 36;
// base and next are the ground points of this pole and the next one, already projected.
export function drawPole(g: Graphics, base: Point, next: Point | null, transformer: boolean) {
 const top = { x: base.x, y: base.y-TOP };
 g.moveTo(base.x, base.y).lineTo(top.x, top.y).stroke({ color: POST, width: 2.2 });
 g.moveTo(base.x, base.y).lineTo(top.x, top.y).stroke({ color: INK, width: .6, alpha: .45 });
 g.moveTo(top.x-7, top.y+3).lineTo(top.x+7, top.y+3).moveTo(top.x-5, top.y+8).lineTo(top.x+5, top.y+8).stroke({ color: INK, width: 1.1 });
 if (transformer) g.roundRect(top.x+1.2, top.y+11, 5, 7, 1.5).fill(0xb7b4ad).stroke({ color: INK, width: .7 });
 if (!next) return;
 for (const [dx, dy] of [[-7, 3], [7, 3], [-5, 8]] as const) {
  const a = { x: top.x+dx, y: top.y+dy }, e = { x: next.x+dx, y: next.y-TOP+dy }, sag = Math.min(9, Math.hypot(e.x-a.x, e.y-a.y)*.06);
  g.moveTo(a.x, a.y).quadraticCurveTo((a.x+e.x)/2, (a.y+e.y)/2+sag, e.x, e.y).stroke({ color: INK, width: .7, alpha: .7 });
 }
}
