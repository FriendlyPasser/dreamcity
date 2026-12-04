import test from 'node:test';
import assert from 'node:assert/strict';
import { garbageScenario } from '../src/balance';

test('an unstepped garbage comparison has no processed waste or invented outputs', () => {
 const r=garbageScenario('sorting',0);
 assert.deepEqual(r.rows,[]);assert.equal(r.processed,0);assert.equal(r.wood,0);assert.equal(r.parts,0);assert.equal(r.fill,0);
});
