import test from 'node:test';
import assert from 'node:assert/strict';
import { brighten, hexs, mul, SCENE } from '../src/scene';

test('celebration flash preserves tint at zero and rounds each channel toward white',()=>{
 assert.equal(brighten(0x123456,0),0x123456);
 assert.equal(brighten(0x123456,1),0xffffff);
 assert.equal(brighten(0x000000,.5),0x808080);
 assert.equal(brighten(0x123456,.5),0x899aab);
 assert.equal(brighten(0xffffff,.25),0xffffff);
});

test('scene tint multiplication retains black, white, channel isolation and rounding',()=>{
 assert.equal(mul(0x123456,0xffffff),0x123456);
 assert.equal(mul(0x123456,0),0);
 assert.equal(mul(0xff0000,0x00ffff),0);
 assert.equal(mul(0x808080,0x808080),0x404040);
 assert.equal(mul(0x123456,0xabcdef),mul(0xabcdef,0x123456));
});

test('scene backgrounds keep their original colors and six-digit CSS formatting',()=>{
 assert.deepEqual(SCENE,[0xfdfaf3,0xf7f2e6]);
 assert.equal(hexs(0),'#000000');
 assert.equal(hexs(0x123),'#000123');
 assert.equal(hexs(0xffffff),'#ffffff');
});
