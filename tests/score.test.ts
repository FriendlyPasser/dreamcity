import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_EFFECTS_VOLUME, DEFAULT_MUSIC_VOLUME, readVolume } from '../src/audio';
import { BAR_SECONDS, BarClock, musicColor, SCORE_BARS, scoreBar, type MusicScene } from '../src/score';

const day: MusicScene = { time: .5, night: 0, rain: 0, season: 'summer', population: 3000 };

test('the score has bounded polyphony, planned rests and varied returns', () => {
 const notePatterns = new Set<string>();
 for (let bar = 0; bar<3*SCORE_BARS; bar++) {
  const notes = scoreBar(bar, day);
  assert.deepEqual(notes, scoreBar(bar, day));
  assert.ok(notes.length>=5 && notes.length<=12);
  assert.ok(notes.every(n => n.beat>=0 && n.beat<4 && n.pitch>=45 && n.pitch<=83 && n.level>0 && n.level<.15));
  if (bar<SCORE_BARS) notePatterns.add(notes.map(n=>n.pitch).join(','));
 }
 const melody = (bar: number) => scoreBar(bar, day).filter(n=>n.voice==='keys' && n.pan>0).map(n=>n.pitch);
 assert.ok(notePatterns.size>=20);
 assert.equal(melody(7).length, 0);
 assert.deepEqual(melody(0), melody(24));
 assert.notDeepEqual(melody(2), melody(2+SCORE_BARS));
});

test('the arrangement responds to light, rain, season and city size', () => {
 for (const scene of [{ ...day, time: .24 }, { ...day, night: 1 }, { ...day, rain: 1 }]) {
  assert.ok(scoreBar(0, scene).length<scoreBar(0, day).length);
  assert.ok(musicColor(scene).level<musicColor(day).level);
 }
 assert.ok(musicColor({ ...day, night: 1 }).brightness<musicColor(day).brightness);
 assert.ok(musicColor({ ...day, season: 'winter' }).brightness>musicColor({ ...day, season: 'autumn' }).brightness);
 assert.ok(scoreBar(0, day).some(n => n.voice==='bell'));
 assert.ok(!scoreBar(0, { ...day, population: 0 }).some(n => n.voice==='bell'));
});

test('the clock schedules ahead without double-playing or catching up stale bars', () => {
 const clock = new BarClock(), bars: [number, number][] = [];
 const tick = (at: number) => clock.tick(at, (index, start) => bars.push([index, start]));
 tick(0); tick(0); tick(1);
 assert.equal(bars.length, 1);
 tick(BAR_SECONDS-.1);
 assert.deepEqual(bars.map(b=>b[0]), [0, 1]);
 assert.ok(Math.abs(bars[1][1]-bars[0][1]-BAR_SECONDS)<1e-9);
 tick(90); tick(90); tick(91);
 assert.deepEqual(bars.map(b=>b[0]), [0, 1, 2]);
 assert.ok(bars[2][1]>90 && bars[2][1]<91);
});

test('mixer defaults are separate and a stored zero stays silent', () => {
 assert.equal(readVolume(null, DEFAULT_EFFECTS_VOLUME), 1);
 assert.equal(readVolume('invalid', DEFAULT_MUSIC_VOLUME), .7);
 assert.equal(readVolume('0', DEFAULT_MUSIC_VOLUME), 0);
 assert.equal(readVolume('2', DEFAULT_MUSIC_VOLUME), 1);
});
