import test from 'node:test';
import assert from 'node:assert/strict';
import { City, iso, uniso, zoomAt, createDemo } from '../src/core';
test('projection round trips corners and fractional positions',()=>{
 for(const [x,y] of [[0,0],[127,127],[12.25,63.75],[-2,5],[127,0]]){const p=iso(x,y),r=uniso(p.x,p.y);assert.equal(r.x,x);assert.equal(r.y,y);}
});
test('multi-cell placement rejects partial overlap, roads, and map overflow; removal frees all cells',()=>{
 const c=new City(128),b=c.place('home',20,20)!;assert.ok(b);assert.equal(c.at(21,21)?.id,b.id);
 assert.equal(c.place('shop',21,21),null);assert.equal(c.place('tower',127,127),null);assert.equal(c.place('tree',-1,0),null);
 c.roads[10*128+11]=1;assert.equal(c.place('shop',10,10),null);
 assert.equal(c.remove(b.id)?.id,b.id);assert.equal(c.at(21,21),undefined);assert.ok(c.place('tower',21,21));assert.equal(c.remove(b.id),null);
});
test('cursor world position remains invariant when zooming',()=>{
 const c={x:123,y:-987,zoom:.8},p={x:682,y:413};const next=zoomAt(c,p,1.7);
 assert.ok(Math.abs((p.x-c.x)/c.zoom-(p.x-next.x)/next.zoom)<1e-9);
 assert.ok(Math.abs((p.y-c.y)/c.zoom-(p.y-next.y)/next.zoom)<1e-9);
});
test('demo and stress cities are deterministic with valid occupancy',()=>{
 for(const dense of [false,true]){const a=createDemo(dense,128),b=createDemo(dense,128);assert.deepEqual([...a.buildings.values()],[...b.buildings.values()]);
 for(const v of a.buildings.values())for(let y=v.y;y<v.y+v.d;y++)for(let x=v.x;x<v.x+v.w;x++){assert.equal(a.at(x,y)?.id,v.id);assert.equal(a.roads[y*128+x],0);}
 if(dense)assert.ok(a.buildings.size>2000);}
});
