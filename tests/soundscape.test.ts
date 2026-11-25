import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project, type Camera } from '../src/camera';
import type { Building } from '../src/core';
import {
 SOUNDSCAPE_MIN_ZOOM,
 SOUNDSCAPE_SAMPLE_INTERVAL,
 SoundscapeEngine,
 sampleSoundscape,
 schoolBellSlotOf,
 zoomAttenuation,
 type SoundscapeInput,
 type SoundscapeMover,
} from '../src/soundscape';

const VIEWPORT = { w: 1200, h: 800 };

function cameraAt(tx: number, ty: number, zoom: number, facing: Camera['facing'] = 0): Camera {
 const p = project(facing)(tx, ty);
 return { x: VIEWPORT.w * 0.5 - p.x * zoom, y: VIEWPORT.h * 0.5 - p.y * zoom, zoom, facing };
}

function building(kind: Building['kind'], x: number, y: number, w = 2, d = 2, color = 0): Pick<Building, 'kind' | 'x' | 'y' | 'w' | 'd' | 'color'> {
 return { kind, x, y, w, d, color };
}

test('zoomAttenuation fades out below 0.75 and ramps smoothly when zoomed in', () => {
 assert.equal(zoomAttenuation(0.3), 0);
 assert.equal(zoomAttenuation(0.749), 0);
 assert.equal(zoomAttenuation(Number.NaN), 0);
 const atMin = zoomAttenuation(SOUNDSCAPE_MIN_ZOOM);
 const mid = zoomAttenuation(1.1);
 const high = zoomAttenuation(1.6);
 assert.ok(atMin > 0 && atMin < mid && mid < high);
 assert.equal(high, 1);
});

test('sampleSoundscape computes distance-attenuated weights and stereo pan for all 7 sources', () => {
 const cam = cameraAt(50, 50, 1.0);
 const buildings = [
  building('school', 49, 49, 2, 2),
  building('shrine', 49, 49, 2, 2),
  building('shop', 49, 49, 2, 1),
  building('mixed', 50, 50, 2, 2),
  building('factory', 49, 49, 2, 2),
  building('tree', 50, 50, 1, 1, 3), // ginkgo
  building('tree', 50, 50, 1, 1, 1), // non-ginkgo
 ];
 const movers: SoundscapeMover[] = [
  { kind: 'tram', x: 50, y: 50 },
  { kind: 'ferry', x: 50, y: 50 },
 ];

 const autumn = sampleSoundscape(cam, VIEWPORT, buildings, movers, 'autumn');
 for (const k of ['tram', 'ferry', 'school', 'shrine', 'shop', 'factory', 'ginkgo'] as const) {
  assert.ok(autumn.weights[k] > 0.2, `expected positive weight for ${k}, got ${autumn.weights[k]}`);
 }
 const summer = sampleSoundscape(cam, VIEWPORT, buildings, movers, 'summer');
 assert.equal(summer.weights.ginkgo, 0);

 // Distance attenuation: centered entity outweighs off-center entity; off-screen entity (even just above top edge) is 0.
 const near = sampleSoundscape(cam, VIEWPORT, [building('shrine', 49, 49)], [], 'summer');
 const edge = sampleSoundscape(cam, VIEWPORT, [building('shrine', 60, 46)], [], 'summer');
 const far = sampleSoundscape(cam, VIEWPORT, [building('shrine', 120, 120)], [], 'summer');
 const justAbove = sampleSoundscape(cam, VIEWPORT, [], [{ kind: 'ferry', x: 36, y: 36 }], 'summer');
 assert.ok(near.weights.shrine > edge.weights.shrine);
 assert.ok(edge.weights.shrine > 0);
 assert.equal(far.weights.shrine, 0);
 assert.equal(justAbove.weights.ferry, 0);

 // Stereo pan: screen-right (higher x, lower y in facing 0) pans positive; screen-left pans negative.
 const right = sampleSoundscape(cam, VIEWPORT, [building('factory', 56, 44)], [], 'summer');
 const left = sampleSoundscape(cam, VIEWPORT, [building('factory', 44, 56)], [], 'summer');
 assert.ok(right.pan.factory > 0.2, `expected right pan > 0.2, got ${right.pan.factory}`);
 assert.ok(left.pan.factory < -0.2, `expected left pan < -0.2, got ${left.pan.factory}`);

 // Rotated camera still centers and detects the entity under the rotated projection.
 const rotated = sampleSoundscape(cameraAt(50, 50, 1.0, 2), VIEWPORT, [building('highschool', 49, 49, 3, 3)], [], 'spring');
 assert.ok(rotated.weights.school > 0.5);
});

test('SoundscapeEngine samples every 0.5s and fades out when zoomed out or paused', () => {
 const engine = new SoundscapeEngine();
 let moverCalls = 0;
 const base: SoundscapeInput = {
  dt: 0.1,
  camera: cameraAt(50, 50, 1.0),
  viewport: VIEWPORT,
  buildings: [building('shop', 49, 49, 2, 1), building('tree', 50, 50, 1, 1, 3)],
  movers: () => { moverCalls++; return []; },
  time: 0.5,
  night: 0,
  rain: 0,
  season: 'autumn',
  running: true,
 };

 const first = engine.step(base);
 assert.equal(first.active, true);
 assert.equal(moverCalls, 1);
 assert.ok(first.beds.shop.gain > 0);
 assert.ok(first.beds.ginkgo.gain > 0);

 // Next 4 frames (0.4s total) reuse cached sample without rescanning movers.
 for (let i = 0; i < 4; i++) engine.step(base);
 assert.equal(moverCalls, 1);

 // Crossing 0.5s triggers a fresh sample.
 engine.step({ ...base, dt: SOUNDSCAPE_SAMPLE_INTERVAL - 0.35 });
 assert.equal(moverCalls, 2);

 // Zooming below 0.75 immediately fades out.
 const zoomedOut = engine.step({ ...base, camera: cameraAt(50, 50, 0.6) });
 assert.equal(zoomedOut.active, false);
 assert.equal(zoomedOut.zoomGain, 0);
 assert.equal(zoomedOut.beds.shop.gain, 0);
 assert.equal(zoomedOut.beds.ginkgo.gain, 0);
 assert.deepEqual(zoomedOut.cues, []);

 // Pausing also fades out.
 const paused = engine.step({ ...base, running: false });
 assert.equal(paused.active, false);
 assert.equal(paused.beds.shop.gain, 0);
});

test('school bell fires once at 08:00 and 16:00; shrine chimes only on summer nights', () => {
 assert.equal(schoolBellSlotOf(8 / 24), 'morning');
 assert.equal(schoolBellSlotOf(16 / 24), 'afternoon');
 assert.equal(schoolBellSlotOf(12 / 24), null);

 const engine = new SoundscapeEngine();
 const cam = cameraAt(50, 50, 1.1);
 const makeInput = (over: Partial<SoundscapeInput>): SoundscapeInput => ({
  dt: 0.2,
  camera: cam,
  viewport: VIEWPORT,
  buildings: [building('school', 49, 49), building('shrine', 49, 49)],
  movers: () => [],
  time: 0.5,
  night: 0,
  rain: 0,
  season: 'summer',
  running: true,
  ...over,
 });

 // Noon: no school bell, no shrine chime (daytime).
 const noon = engine.step(makeInput({ time: 12 / 24, night: 0 }));
 assert.ok(!noon.cues.some(c => c.kind === 'school'));

 // 08:00: fires once even across multiple ticks in the same window.
 const bell8a = engine.step(makeInput({ time: 8 / 24 + 0.001 }));
 const bell8b = engine.step(makeInput({ time: 8 / 24 + 0.004 }));
 assert.equal(bell8a.cues.filter(c => c.kind === 'school').length, 1);
 assert.equal(bell8b.cues.filter(c => c.kind === 'school').length, 0);

 // 16:00: fires once.
 const bell16 = engine.step(makeInput({ time: 16 / 24 + 0.001 }));
 assert.equal(bell16.cues.filter(c => c.kind === 'school').length, 1);

 // Winter night: no shrine chime even over 12 seconds.
 let winterChimes = 0;
 for (let i = 0; i < 60; i++) {
  winterChimes += engine.step(makeInput({ season: 'winter', night: 0.9, time: 0.95 })).cues.filter(c => c.kind === 'shrine').length;
 }
 assert.equal(winterChimes, 0);

 // Summer night: shrine wind chime triggers.
 let summerChimes = 0;
 for (let i = 0; i < 60; i++) {
  summerChimes += engine.step(makeInput({ season: 'summer', night: 0.85, time: 0.95 })).cues.filter(c => c.kind === 'shrine').length;
 }
 assert.ok(summerChimes >= 1, `expected summer-night shrine chimes, got ${summerChimes}`);
});

test('tram, ferry, and factory cues fire deterministically with local LCG', () => {
 const run = () => {
  const engine = new SoundscapeEngine();
  const cam = cameraAt(50, 50, 1.2);
  const fired: string[] = [];
  for (let i = 0; i < 120; i++) {
   const step = engine.step({
    dt: 0.2,
    camera: cam,
    viewport: VIEWPORT,
    buildings: [building('factory', 49, 49)],
    movers: () => [{ kind: 'tram', x: 50, y: 50 }, { kind: 'ferry', x: 50, y: 50 }],
    time: 0.5,
    night: 0,
    rain: 0,
    season: 'spring',
    running: true,
   });
   for (const c of step.cues) fired.push(`${i}:${c.kind}:${c.gain.toFixed(5)}:${c.pan.toFixed(3)}`);
  }
  return { fired, counts: engine.state.cues };
 };

 const a = run(), b = run();
 assert.deepEqual(a, b);
 assert.ok(a.counts.tram >= 2);
 assert.ok(a.counts.ferry >= 1);
 assert.ok(a.counts.factory >= 2);
});
