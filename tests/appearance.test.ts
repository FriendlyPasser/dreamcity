import test from 'node:test';
import assert from 'node:assert/strict';
import { APPEAR_MS, appearanceScale, recordAppearances } from '../src/appearance';

test('only new snapshot IDs animate, not existing or re-shown buildings', () => {
 const previous = new Map([[1, {}]]), born = new Map<number, number>();
 const next = [{id:1}, {id:2}];
 recordAppearances(previous,next,born,10,true,false);
 assert.deepEqual([...born], [[2,10]]);
 born.clear();
 recordAppearances(new Map(next.map(b=>[b.id,b])),next,born,20,true,false);
 assert.equal(born.size,0);
});

test('loads, reduced motion and empty snapshots do not start animations', () => {
 for(const [advancing,reduced] of [[false,false],[true,true]]) {
  const born = new Map<number,number>();
  recordAppearances(new Map(),[{id:1}],born,0,advancing,reduced);
  assert.equal(born.size,0);
 }
 const born = new Map([[1,0]]);
 recordAppearances(new Map([[1,{}]]),[],born,10,true,false);
 assert.equal(born.size,0);
});

test('appearance is bounded, smooth and settled at 420ms, including out-of-range times', () => {
 assert.equal(appearanceScale(-100),.82);
 assert.equal(appearanceScale(0),.82);
 assert.equal(appearanceScale(APPEAR_MS),1);
 assert.equal(appearanceScale(10000),1);
 let previous = .82;
 for(let ms=1;ms<=APPEAR_MS;ms++) {
  const scale=appearanceScale(ms);
  assert.ok(scale>=previous&&scale<=1);
  assert.ok(scale-previous<.002);
  previous=scale;
 }
});
