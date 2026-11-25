import test from 'node:test';
import assert from 'node:assert/strict';
import { XRay, XRAY_ALPHA, hidesCell } from '../src/xray';
import type { Facing } from '../src/camera';

const tower = { x: 10, y: 10, w: 2, d: 2, floors: 8 };

test('a tall building hides the cells just behind it from the default camera', () => {
 assert.equal(hidesCell(tower, { x: 9, y: 9 }, 0), true);
 assert.equal(hidesCell(tower, { x: 8, y: 8 }, 0), true);
});

test('cells in front of, beside or under the building, and short buildings, are left alone', () => {
 assert.equal(hidesCell(tower, { x: 13, y: 13 }, 0), false);
 assert.equal(hidesCell(tower, { x: 10, y: 10 }, 0), false);
 assert.equal(hidesCell(tower, { x: 4, y: 16 }, 0), false);
 assert.equal(hidesCell(tower, { x: 9, y: 2 }, 0), false);
 assert.equal(hidesCell({ ...tower, floors: 3 }, { x: 9, y: 9 }, 0), false);
});

test('what counts as behind turns with the camera', () => {
 const behind: Record<Facing, { x: number; y: number }> = { 0: { x: 9, y: 9 }, 1: { x: 9, y: 12 }, 2: { x: 12, y: 12 }, 3: { x: 12, y: 9 } };
 for (const f of [0, 1, 2, 3] as Facing[]) {
  assert.equal(hidesCell(tower, behind[f], f), true, `facing ${f}`);
  for (const g of [0, 1, 2, 3] as Facing[]) if (g !== f) assert.equal(hidesCell(tower, behind[g], f), false, `facing ${f}, cell behind for ${g}`);
 }
});

test('the fade eases toward its target, snaps under reduced motion and forgets settled or unseen buildings', () => {
 const x = new XRay();
 let k = x.step(0, false); assert.equal(x.of(1, true, k), 1);
 k = x.step(90, false); const a = x.of(1, true, k);
 assert.ok(a < 1 && a > XRAY_ALPHA);
 for (let t = 180; t < 2000; t += 16) k = x.step(t, false), x.of(1, true, k);
 assert.ok(Math.abs(x.of(1, true, 0) - XRAY_ALPHA) < .01);
 assert.deepEqual(x.faded(), [1]);
 k = x.step(5000, true); assert.equal(x.of(1, false, k), 1);
 assert.equal(x.size, 0);
 k = x.step(5016, true); assert.equal(x.of(2, true, k), XRAY_ALPHA);
 x.keep(new Set([3])); assert.equal(x.size, 0);
 assert.equal(x.step(4000, false), 0);
});

test('settle makes the next step land on the target once', () => {
 const x = new XRay();
 x.step(0, false); x.of(1, true, x.step(16, false));
 x.settle();
 assert.equal(x.step(32, false), 1);
 assert.equal(x.of(1, false, 1), 1);
 assert.ok(x.step(48, false) < 1);
});
