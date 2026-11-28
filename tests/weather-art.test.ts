import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Graphics } from 'pixi.js';
import { artKey, drawBuilding, type Look } from '../src/art';
import { drawLifeWalker, type LifeWalker } from '../src/pedestrians';
import { weatherTint } from '../src/seasons';
import { hazeOf } from '../src/haze';

const grey = (c: number) => { const r = (c>>16)&255, g = (c>>8)&255, b = c&255; return Math.max(r, g, b)-Math.min(r, g, b); };

test('rain no longer greys the whole picture; the far end hazes instead (#276)', () => {
 const dry = weatherTint(0xffffff, { cloud: 1, rain: 0, snow: 0 }), wet = weatherTint(0xffffff, { cloud: 1, rain: 1, snow: 0 });
 assert.ok(((wet>>16)&255) >= ((dry>>16)&255)-25, 'rain adds little over cloud');
 assert.ok(grey(wet) < 40);
 assert.equal(hazeOf({ rain: 0, snow: 0 }), 0);
 assert.ok(hazeOf({ rain: 1, snow: 0 }) > hazeOf({ rain: 0, snow: 1 }));
});

test('walkers open umbrellas in the rain, a resting elder does not', () => {
 const w: LifeWalker = { kind: 'adult', x: 3, y: 3, color: 1, walked: 0, subject: {} as LifeWalker['subject'] };
 const count = (walker: LifeWalker, rain: boolean) => { const g = new Graphics(); drawLifeWalker(g, walker, undefined, rain); return g.context.instructions.length; };
 for (const kind of ['adult', 'child', 'elder'] as const) assert.ok(count({ ...w, kind }, true) > count({ ...w, kind }, false), kind);
 assert.equal(count({ ...w, kind: 'elder', sitting: true }, true), count({ ...w, kind: 'elder', sitting: true }, false));
});

test('homes, shops and mixed-use carry snow on their roofs in winter, near and far', () => {
 const looks: Look[] = [
  { kind: 'home', w: 1, d: 1, floors: 3, color: 1, variant: 0 },
  { kind: 'cottage', w: 1, d: 1, floors: 1, color: 2, variant: 0 },
  { kind: 'shop', w: 2, d: 1, floors: 2, color: 0, variant: 0, id: 4 },
  { kind: 'mixed', w: 2, d: 2, floors: 4, color: 3, variant: 1 },
 ];
 for (const look of looks) for (const far of [false, true]) {
  const l = { ...look, far }, autumn = drawBuilding(l, 'autumn').g.context.instructions.length, winter = drawBuilding(l, 'winter').g.context.instructions.length;
  assert.ok(winter > autumn, `${look.kind}${far ? ' far' : ''}`);
  assert.notEqual(artKey(l, 'winter'), artKey(l, 'autumn'));
  assert.equal(artKey(l, 'spring'), artKey(l, 'autumn'), 'only winter adds a texture');
 }
});
