import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawBuilding, roofProps, type Look } from '../src/art';
import { sunShadow } from '../src/seasons';

test('cast shadows are long at dusk, short at noon and gone at night (#273)', () => {
 const noon=sunShadow(.5),dusk=sunShadow(.73),dawn=sunShadow(.27),night=sunShadow(.02);
 assert.ok(dusk.length>noon.length*2,`dusk ${dusk.length} vs noon ${noon.length}`);
 assert.ok(dawn.length>noon.length*2);
 assert.ok(Math.abs(Math.atan2(dusk.dv,dusk.du)-Math.atan2(dawn.dv,dawn.du))>1,'the sun swings across the day');
 assert.ok(noon.alpha>.2);
 assert.equal(night.alpha,0);
 assert.ok(sunShadow(.5,1).alpha<noon.alpha*.5,'overcast softens shadows');
});

test('boxes and trees report what they cast; flat ground art casts nothing', () => {
 const home:Look={kind:'home',w:1,d:1,floors:3,color:2,variant:0};
 assert.equal(drawBuilding(home).cast,3*20+6);
 assert.equal(drawBuilding({...home,kind:'tree',floors:0}).cast,'tree');
 assert.equal(drawBuilding({...home,kind:'park',w:2,d:2,floors:0}).cast,null);
});

test('rooftops mix several props and the AC unit is no longer on every roof', () => {
 const looks:Look[]=[];
 for(const kind of ['home','highrise'] as const)for(let color=0;color<6;color++)for(let variant=0;variant<3;variant++)for(const [w,d] of [[1,1],[2,1],[2,2]])
  looks.push({kind,color,variant,w,d,floors:kind==='home'?3:5});
 const props=looks.map(roofProps),kinds=new Set(props.flat());
 assert.ok(kinds.size>=8,[...kinds].join());
 const ac=props.filter(p=>p.includes('ac')).length/props.length;
 assert.ok(ac>.1&&ac<.5,`AC share ${ac}`);
 for(const l of looks)assert.deepEqual(roofProps(l),roofProps({...l}),'the same look always gets the same roof');
});
