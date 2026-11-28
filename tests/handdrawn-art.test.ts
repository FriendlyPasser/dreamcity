import { test } from 'node:test';
import assert from 'node:assert/strict';
import { artKey, drawBuilding, hasFarArt, type Look } from '../src/art';
import { paperPixels } from '../src/paper';

const strokes = (look: Look) => {
 const art = drawBuilding(look);
 return art.g.context.instructions.filter(i => i.action === 'stroke').map(i => (i.data as { style: { width: number } }).style.width);
};

test('outlines are drawn heavier than inner details, with a slight hand-drawn waver (#274)', () => {
 const widths = strokes({ kind: 'home', w: 2, d: 1, floors: 3, color: 1, variant: 0 });
 const heavy = widths.filter(w => w >= 1.8), fine = widths.filter(w => w <= 1.1);
 assert.ok(heavy.length >= 3 && fine.length >= 20, `${heavy.length} heavy, ${fine.length} fine`);
 assert.ok(Math.min(...heavy) > Math.max(...fine) * 1.6);
 assert.ok(new Set(widths.map(w => w.toFixed(2))).size > 10, 'widths waver');
 assert.deepEqual(strokes({ kind: 'home', w: 2, d: 1, floors: 3, color: 1, variant: 0 }), widths, 'the same look bakes the same lines');
});

test('far art drops windows and roof props but keeps the night windows', () => {
 const near: Look = { kind: 'highrise', w: 2, d: 2, floors: 5, color: 3, variant: 1 }, far = { ...near, far: true };
 const a = drawBuilding(near), b = drawBuilding(far);
 assert.ok(b.g.context.instructions.length < a.g.context.instructions.length * .4, `${b.g.context.instructions.length} vs ${a.g.context.instructions.length}`);
 assert.ok(b.glow.context.instructions.length > 0);
 assert.equal(b.glow.context.instructions.length, a.glow.context.instructions.length);
 assert.notEqual(artKey(far, 'summer'), artKey(near, 'summer'));
});

test('only homes and shops get far art, so other kinds keep one texture at every zoom', () => {
 for (const kind of ['home', 'shop', 'mixed', 'highrise', 'cottage'] as const) assert.ok(hasFarArt(kind), kind);
 for (const kind of ['tree', 'park', 'factory', 'school', 'lighthouse', 'farm'] as const) {
  assert.ok(!hasFarArt(kind), kind);
  const look: Look = { kind, w: 1, d: 1, floors: 1, color: 1, variant: 0 };
  assert.equal(artKey({ ...look, far: true }, 'summer'), artKey(look, 'summer'));
 }
});

test('paper grain only darkens a few levels and tiles without a seam', () => {
 const size = 64, px = paperPixels(size);
 let max = 0, edge = 0, inner = 0;
 for (let i = 0; i < size * size; i++) max = Math.max(max, px[i * 4 + 3]);
 assert.ok(max > 8 && max <= 40, `strongest grain alpha ${max}`);
 // Over the page background (238, 231, 218) the darkest grain moves a channel by under 20 levels.
 assert.ok(Math.round(238 - (238 - px[0]) * max / 255) >= 218);
 for (let y = 0; y < size; y++) { edge += Math.abs(px[(y * size) * 4 + 3] - px[(y * size + size - 1) * 4 + 3]); inner += Math.abs(px[(y * size + 31) * 4 + 3] - px[(y * size + 32) * 4 + 3]); }
 assert.ok(edge < inner * 2 + size * 2, `edge ${edge} vs inner ${inner}`);
});
