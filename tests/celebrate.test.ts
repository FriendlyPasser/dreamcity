import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Celebration, PLAN, MAX_SPARKS, MAX_CONFETTI, builtBox, cameraAt, wholeCity, glowAt, type Cam } from '../src/celebrate';
import { iso } from '../src/core';
import { createNew } from '../src/terrain';

// #83 part 3: milestone celebration. Presentation only; skippable; the camera always comes home.

const screen = { w: 1440, h: 900 };
const g = (): any => new Proxy({}, { get: () => function (this: any) { return this; } });
const from: Cam = { x: 300, y: -2000, zoom: 1.2 };
const box = { x0: 100, y0: 110, x1: 140, y1: 140 };
const near = (a: Cam, b: Cam) => Math.abs(a.x-b.x) < 1e-6 && Math.abs(a.y-b.y) < 1e-6 && Math.abs(a.zoom-b.zoom) < 1e-9;

test('the built-up bounds ignore seeded wilderness but include player-planted trees', () => {
 const city = createNew();
 assert.ok(city.buildings.size > 0);
 assert.equal(builtBox(city), null);
 assert.ok(city.place('home', 99, 102));
 assert.deepEqual(builtBox(city), { x0: 99, y0: 102, x1: 101, y1: 104 });
 assert.ok(city.place('tree', 105, 104));
 assert.deepEqual(builtBox(city), { x0: 99, y0: 102, x1: 106, y1: 105 });
});

test('the whole-city view fits the built-up area, never zooms in past where the player was', () => {
 const to = wholeCity(box, screen, from, iso);
 assert.ok(to.zoom <= from.zoom && to.zoom >= .3);
 for (const [x, y] of [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]]) {
  const p = iso(x, y), sx = to.x+p.x*to.zoom, sy = to.y+p.y*to.zoom;
  assert.ok(sx >= 0 && sx <= screen.w && sy >= 0 && sy <= screen.h, `corner ${x},${y} on screen: ${sx},${sy}`);
 }
 const close = { ...from, zoom: .4 };
 assert.equal(wholeCity(box, screen, close, iso).zoom <= .4, true);
});

test('camera path: from → whole city → hold → back to exactly where it was', () => {
 const to = wholeCity(box, screen, from, iso), p = PLAN.big;
 assert.ok(near(cameraAt(0, from, to, screen), from));
 assert.ok(near(cameraAt(p.out, from, to, screen), to));
 assert.ok(near(cameraAt(p.out+p.hold*.5, from, to, screen), to));
 assert.ok(near(cameraAt(p.out+p.hold+p.back, from, to, screen), from));
 // Zoom eases out monotonically.
 let last = from.zoom;
 for (let t = 0; t <= p.out; t += .1) { const z = cameraAt(t, from, to, screen).zoom; assert.ok(z <= last+1e-9); last = z; }
});

test('window flash pulses and stays within its strength', () => {
 for (let t = 0; t < 3; t += .05) { const v = glowAt(t, 1); assert.ok(v >= 0 && v <= 1); }
 assert.ok(Math.max(...Array.from({ length: 50 }, (_, i) => glowAt(i*.05, 1))) > .6);
 assert.equal(glowAt(2.5, 1), 0);
 assert.ok(Math.max(...Array.from({ length: 50 }, (_, i) => glowAt(i*.05, .5))) <= .5);
});

function runOut(c: Celebration, secs: number, step = 1/60) {
 const seen = { holds: 0, done: 0, last: null as Cam | null, phases: new Set<string>(), maxSparks: 0, maxPaper: 0 };
 for (let t = 0; t < secs; t += step) {
  const f = c.frame(step, screen);
  if (f.hold) seen.holds++; if (f.done) seen.done++; if (f.camera) seen.last = f.camera;
  if (c.phase) seen.phases.add(c.phase);
  seen.maxSparks = Math.max(seen.maxSparks, c.sparkCount); seen.maxPaper = Math.max(seen.maxPaper, c.confettiCount);
 }
 return seen;
}

test('a milestone runs out, holds, comes back and ends with the camera exactly home; particles stay under their caps', () => {
 const c = new Celebration(g()), to = wholeCity(box, screen, from, iso);
 c.start('big', from, to);
 const s = runOut(c, 10);
 assert.deepEqual([...s.phases], ['out', 'hold', 'back', 'party']);
 assert.equal(s.holds, 1); assert.equal(s.done, 1);
 assert.deepEqual(s.last, from);
 assert.equal(c.active, false);
 assert.ok(c.bursts === PLAN.big.bursts, `bursts ${c.bursts}`);
 assert.ok(s.maxSparks > 0 && s.maxSparks <= MAX_SPARKS && s.maxPaper > 0 && s.maxPaper <= MAX_CONFETTI);
 assert.equal(c.sparkCount+c.confettiCount, 0, 'every particle is gone afterwards');
});

test('skipping puts the camera back at once and says whether the hold moment (album picture) is still due', () => {
 const c = new Celebration(g()), to = wholeCity(box, screen, from, iso);
 c.start('big', from, to);
 for (let i = 0; i < 30; i++) c.frame(1/60, screen);
 assert.equal(c.phase, 'out');
 const r = c.skip();
 assert.deepEqual(r, { camera: from, hold: true });
 assert.equal(c.active, false); assert.equal(c.sparkCount+c.confettiCount, 0); assert.equal(c.skipped, 1);
 assert.deepEqual(c.skip(), { camera: null, hold: false }, 'nothing to skip');
});

test('small celebrations never move the camera; a milestone during one takes over, one during a milestone just adds sparkle', () => {
 const c = new Celebration(g());
 c.start('small', from, null);
 const s = runOut(c, 1);
 assert.equal(s.last, null); assert.equal(c.moving, false);
 c.start('big', from, wholeCity(box, screen, from, iso));
 assert.equal(c.moving, true); assert.equal(c.size, 'big');
 c.start('small', { x: 0, y: 0, zoom: 1 }, null);
 assert.equal(c.size, 'big', 'still the milestone');
 const t = runOut(c, 8);
 assert.deepEqual(t.last, from, 'home is where the player was before the first one');
 assert.equal(c.count, 3);
});

test('main: reduced motion keeps only the banner, skips on click / wheel / key, the album waits out the pull-out', () => {
 const main = readFileSync('src/main.ts', 'utf8');
 assert.match(main, /function party\(size:CelebSize\)\{\n if\(reducedMotion\.matches\)\{stillWhy='reduced';return;\}/);
 assert.match(main, /bindCelebrationInput\(app\.canvas,\(\)=>celeb,endParty\)/);
 const input = readFileSync('src/input.ts', 'utf8');
 assert.match(input, /addEventListener\('pointerdown',e=>\{if\(!state\(\)\.active\)return;/);
 assert.match(input, /addEventListener\('wheel',\(\)=>\{if\(state\(\)\.active\)skip\(\);\}/);
 assert.match(input, /addEventListener\('keydown',e=>\{if\(!state\(\)\.active\|\|isModifier\(e\)\)return;skip\(\);/);
 assert.match(main, /if\(albumDue\.length&&celeb\.phase!=='out'\)/);
 assert.doesNotMatch(readFileSync('src/celebrate.ts', 'utf8'), /from '\.\/(sim|edits|save|savefile|simlink|simhost)'/);
});
