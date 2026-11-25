import test from 'node:test';
import assert from 'node:assert/strict';
import { drawOrder, depthKey, iso, type Building } from '../src/core';
import { orderBuildings, viewDepth, viewFootprint, type Facing } from '../src/camera';
import { depthItems, depthSlot } from '../src/depth';
import { hitBuilding } from '../src/input';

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

test('large rectangles use contiguous projected 1×1 columns at each facing', () => {
 for(const [w,d] of [[6,2],[2,6],[4,3],[1,4],[4,1]])for(const f of [0,1,2,3] as const){
  const b={x:10,y:20,w,d},box=viewFootprint(b,f);
  const strips=depthItems([b],f).sort((a,b)=>a.left===b.left?0:a.left<b.left?-1:1);
  assert.equal(strips.length,w+d-1);
  assert.equal(strips[0].left,-Infinity);
  assert.equal(strips.at(-1)!.right,Infinity);
  for(const [i,s] of strips.entries()){
   assert.equal(s.building,b);
   assert.equal(s.key,depthKey(s.box));
   assert.equal(s.box.w,1);
   assert.equal(s.box.d,1);
   assert.ok(s.box.x===box.x+box.w-1||s.box.y===box.y+box.d-1);
   if(i)assert.equal(s.left,strips[i-1].right);
  }
 }
 for(const [w,d] of [[1,1],[2,1],[1,2],[4,4]]){
  const b={x:10,y:20,w,d};
  assert.deepEqual(depthItems([b],0),[{building:b,box:b,left:-Infinity,right:Infinity,key:depthKey(b)}]);
 }
});

test('the clicked column, not the rectangle centre, determines which building is in front', () => {
 const home=(id:number,x:number,y:number,w:number,d:number)=>({id,x,y,w,d,kind:'home',floors:5}) as Building;
 const wide=home(1,0,0,6,2),near=home(2,0,2,1,1),far=home(3,5,-1,1,1);
 const buildings=orderBuildings([wide,near,far],0),columns=depthItems(buildings,0);
 const camera={x:0,y:0,zoom:1};
 const a=iso(.75,2.45,45),b=iso(5.4,-.35,45);
 assert.equal(hitBuilding(camera,buildings,a.x,a.y),wide);
 assert.equal(hitBuilding(camera,buildings,b.x,b.y),far);
 assert.equal(hitBuilding(camera,columns,a.x,a.y),near);
 assert.equal(hitBuilding(camera,columns,b.x,b.y),wide);
});

test('movers on either side of a tall rectangular building use the matching column’s depth at every facing', () => {
 for(const facing of [0,1,2,3] as Facing[]){
  const building={x:3,y:5,w:6,d:2},box=viewFootprint(building,facing),items=depthItems([building],facing);
  for(const [x,y,front] of [[box.x+.55,box.y+box.d+.3,true],[box.x+box.w-.55,box.y-.47,false]] as const){
   const screen=iso(x,y);
   const index=items.findIndex(item=>screen.x>=item.left&&screen.x<item.right);
   assert.ok(index>=0);
   assert.equal(depthSlot(items,viewDepth(x,y,0))>index,front);
   assert.equal(depthSlot(items,items[index].key)>index,true);
  }
 }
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
