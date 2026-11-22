import { test } from 'node:test';
import assert from 'node:assert/strict';
import { City } from '../src/core';
import { artKey, drawBuilding, factoryStyle, type Look } from '../src/art';

test('adjacent factories mix four stable styles without changing saved variants or footprints', () => {
 const city=new City();
 const buildings=Array.from({length:12},(_,i)=>city.place('factory',120+i*2,124,2,0,{w:2,d:2,floors:1})!);
 const styles=buildings.map(factoryStyle);
 assert.equal(new Set(styles).size,4);
 for(let i=1;i<styles.length;i++)assert.notEqual(styles[i],styles[i-1]);
 const saved=JSON.stringify(city.serialize());
 assert.deepEqual(JSON.parse(saved).buildings.map(factoryStyle),styles);
 for(const b of buildings){
  assert.equal(factoryStyle({...b}),factoryStyle(b));
  assert.equal(b.variant,0);
  assert.equal(b.w,b.d);
 }
 assert.equal(JSON.stringify(city.serialize()),saved);
});

test('factory cache keys follow the resolved style, not the unique id', () => {
 const b:Look={kind:'factory',w:2,d:2,floors:1,color:2,variant:0};
 assert.equal(factoryStyle(b),0);
 assert.equal(artKey(b,'summer'),artKey({...b,id:4},'summer'));
 assert.equal(new Set([0,1,2,3].map(id=>artKey({...b,id},'summer'))).size,4);
 assert.equal(artKey({...b,kind:'home',id:1},'summer'),artKey({...b,kind:'home',id:2},'summer'));
});

test('factory styles render distinct geometry for all square lot sizes', () => {
 for(const size of [1,2,3]){
  const signatures=new Set<string>();
  for(let id=0;id<4;id++){
   const art=drawBuilding({kind:'factory',id,w:size,d:size,floors:1,color:2,variant:0});
   try{
    const bounds=art.g.getLocalBounds();
    assert.ok(Number.isFinite(bounds.width)&&bounds.width>0);
    assert.ok(Number.isFinite(bounds.height)&&bounds.height>0);
    signatures.add(`${bounds.height}/${art.g.context.instructions.length}`);
   }finally{
    art.g.destroy();art.glow.destroy();for(const flag of art.flags)flag.destroy();
   }
  }
  assert.equal(signatures.size,4);
 }
});
