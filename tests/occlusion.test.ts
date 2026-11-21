import test from 'node:test';
import assert from 'node:assert/strict';
import { drawOrder, depthKey } from '../src/core';

// #78 part one: large footprints draw in the right order. The rule: box a is behind box b when a lies wholly on the lower side
// of one axis (a.x+a.w <= b.x, or a.y+a.d <= b.y) and not wholly on the higher side of the other. Only pairs that overlap on
// screen (their screen x ranges, x−y, intersect) can hide each other.
type Box = { x: number; y: number; w: number; d: number };
const behind = (a: Box, b: Box) => (a.x+a.w <= b.x && !(b.y+b.d <= a.y)) || (a.y+a.d <= b.y && !(b.x+b.w <= a.x));
const screenOverlap = (a: Box, b: Box) => a.x-(a.y+a.d) < b.x+b.w-b.y && b.x-(b.y+b.d) < a.x+a.w-a.y;
const SQUARES = Array.from({ length: 8 }, (_, i) => i+1);
const SIZES: [number, number][] = [...SQUARES.map((s): [number, number] => [s, s]), [2, 1], [1, 2]];

test('draw order puts squares through 8×8 and existing 2×1 / 1×2 footprints back to front', () => {
 let pairs = 0;
 const wrong: string[] = [];
 for (const [w, d] of SIZES) {
  const a = { x: 0, y: 0, w, d };
  for (const [bw, bd] of SIZES) for (let x = -18; x <= 18; x++) for (let y = -18; y <= 18; y++) {
   const b = { x, y, w: bw, d: bd };
   if (x < w && 0 < x+bw && y < d && 0 < y+bd) continue; // overlapping footprints never happen
   if (!screenOverlap(a, b)) continue;
   const ab = behind(a, b), ba = behind(b, a); if (ab === ba) continue;
   pairs++;
   const c = drawOrder(a, b);
   if (ab ? c >= 0 : c <= 0) wrong.push(JSON.stringify({ a, b }));
  }
 }
 assert.ok(pairs > 40000, `pairs checked: ${pairs}`);
 assert.deepEqual(wrong, []);
});

test('the order is a total order on the same footprints (consistent sort)', () => {
 const boxes: Box[] = [];
 for (const [w, d] of SIZES) for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) boxes.push({ x, y, w, d });
 for (const a of boxes) for (const b of boxes) for (const c of [boxes[7], boxes[100], boxes[200]]) {
  if (drawOrder(a, b) <= 0 && drawOrder(b, c) <= 0) assert.ok(drawOrder(a, c) <= 0);
 }
});

// Walkers stand on streets, never inside a footprint. main.ts slots a walker at (px, py) after every building whose
// depthKey is at most 2(px+py); that must match the same rule, for a point.
test('walkers passing a 1×1 … 8×8 building on any side are drawn behind or in front of it correctly', () => {
 const wrong: string[] = [];
 for (const s of SQUARES) {
  const R = { x: 0, y: 0, w: s, d: s };
  for (let i = -24; i <= (s+3)*8; i++) for (let j = -24; j <= (s+3)*8; j++) {
   const px = i/8, py = j/8;
   if (px > 0 && px < s && py > 0 && py < s) continue;
   if (!(px-py > -s && px-py < s)) continue;
   const back = (px <= 0 && py < s) || (py <= 0 && px < s), front = (px >= s && py > 0) || (py >= s && px > 0);
   if (back === front) continue;
   if ((depthKey(R) <= 2*(px+py)) !== front) wrong.push(`${s}×${s} at ${px},${py}`);
  }
 }
 assert.deepEqual(wrong, []);
});
