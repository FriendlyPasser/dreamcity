import test from 'node:test';
import assert from 'node:assert/strict';
import { boundTintCaches, trimTints, type TintUtils } from '../src/canvastint';

const fake = () => {
 let made = 0;
 const utils: TintUtils = {
  getTintedCanvas: (sprite, color) => { const c = (sprite.texture.tintCache ??= {}); const k = '#' + color; return (c[k] ??= { width: 8, height: 8, id: made++ }); },
  getTintedPattern: (texture, color) => { const c = (texture.patternCache ??= {}); const k = '#' + color; return (c[k] ??= { id: made++ }); },
 };
 return { utils, made: () => made };
};

test('a texture retinted every frame keeps only the most recent tinted copies', () => {
 const { utils } = fake();
 boundTintCaches(utils, 3);
 const texture: { tintCache?: Record<string, unknown> } = {};
 for (let color = 0; color < 500; color++) utils.getTintedCanvas({ texture }, color);
 assert.deepEqual(Object.keys(texture.tintCache!), ['#497', '#498', '#499']);
});

test('a recently used tint survives newer ones and an evicted canvas releases its pixels', () => {
 const { utils, made } = fake();
 boundTintCaches(utils, 2);
 const texture: { tintCache?: Record<string, unknown> } = {};
 const first = utils.getTintedCanvas({ texture }, 1) as { width: number; height: number };
 utils.getTintedCanvas({ texture }, 2);
 assert.equal(utils.getTintedCanvas({ texture }, 1), first);
 utils.getTintedCanvas({ texture }, 3);
 assert.deepEqual(Object.keys(texture.tintCache!), ['#1', '#3']);
 assert.equal(made(), 3);
 const evicted = { width: 8, height: 8 };
 const cache: Record<string, unknown> = { a: evicted, b: {}, c: {} };
 trimTints(cache, cache.c, 2);
 assert.deepEqual([evicted.width, evicted.height], [0, 0]);
});

test('patterns are bounded too and wrapping twice is harmless', () => {
 const { utils } = fake();
 boundTintCaches(utils, 2);
 boundTintCaches(utils, 2);
 const texture: { patternCache?: Record<string, unknown> } = {};
 for (let color = 0; color < 50; color++) utils.getTintedPattern(texture, color);
 assert.deepEqual(Object.keys(texture.patternCache!), ['#48', '#49']);
});
