import test from 'node:test';
import assert from 'node:assert/strict';
import { lerpNumbers } from '../src/motion';

test('card readings ease number by number and keep their format', () => {
 assert.equal(lerpNumbers('40%', '60%', .5), '50%');
 assert.equal(lerpNumbers('12 / 30', '20 / 30', .5), '16 / 30');
 assert.equal(lerpNumbers('¥1,000', '¥3,000', .5), '¥2,000');
 assert.equal(lerpNumbers('人均 ¥2.0', '人均 ¥3.0', .25), '人均 ¥2.3');
 assert.equal(lerpNumbers('40%', '60%', 1), '60%');
});

test('readings that changed wording or did not change are left alone', () => {
 assert.equal(lerpNumbers('40%', '40%', .5), null);
 assert.equal(lerpNumbers('覆盖 40%', '缺口 60%', .5), null);
 assert.equal(lerpNumbers('3 / 5', '3', .5), null);
 assert.equal(lerpNumbers('—', '12', .5), null);
});
