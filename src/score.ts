import type { Season } from './seasons';

export type MusicScene = { time: number; night: number; rain: number; season: Season; population: number };
type Voice = 'keys' | 'pad' | 'bass' | 'bell';
export type ScoreNote = { voice: Voice; pitch: number; beat: number; beats: number; level: number; pan: number };

export const BEAT_SECONDS = 60/66;
export const BAR_SECONDS = 4*BEAT_SECONDS;
const LOOK_AHEAD = .25;
const START_DELAY = .06;

// D-major pentatonic melodies, over close, suspended or added-note voicings.
const HARMONY = [
 [38, 57, 62, 66, 69], // D
 [35, 54, 57, 62, 69], // Bm7
 [43, 55, 59, 62, 69], // Gadd9
 [33, 57, 62, 64, 71], // Asus4(add9)
 [42, 54, 57, 62, 64], // Dadd9/F#
 [40, 55, 59, 62, 66], // Em9
] as const;
const PHRASES = [
 [[0,0], [1,2], [2.5,3]],
 [[.5,1], [2,0]],
 [[0,2], [1.5,3], [3,4]],
 [[1,3], [2.5,1]],
 [[.5,0], [1.5,2], [3,5]],
 [[.5,4], [1.5,3], [2.5,2]],
 [[0,1], [2,0]],
 [],
] as const;
const SCALE = [62, 64, 66, 69, 71, 74];
// Opening, expansion, interlude, reprise. Each phrase has room for the city to be heard.
const FORM = [
 [[0,0],[1,1],[2,2],[3,3],[0,4],[4,5],[2,6],[3,7]],
 [[1,2],[2,5],[0,4],[4,1],[5,0],[2,2],[0,6],[3,7]],
 [[2,6],[0,7],[1,1],[4,3],[5,2],[2,1],[0,6],[3,7]],
 [[0,0],[1,1],[2,4],[3,5],[4,2],[2,3],[3,1],[0,6]],
] as const;
export const SCORE_BARS = FORM.length*FORM[0].length;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
export function musicColor(scene: MusicScene) {
 const dawn = clamp(1-Math.abs(scene.time-.24)/.12);
 const shade = Math.max(dawn*.72, scene.night, scene.rain*.8);
 const season = { spring: 1.04, summer: 1.08, autumn: .92, winter: 1.16 }[scene.season];
 return {
  shade,
  brightness: (1-.57*scene.night-.28*scene.rain)*season,
  level: 1-.28*scene.night-.26*scene.rain-.12*dawn,
  city: clamp(Math.log2(1+scene.population/150)/4),
 };
}

function randomOf(seed: number) {
 return () => {
  seed = (Math.imul(seed, 1664525)+1013904223)>>>0;
  return seed/4294967296;
 };
}

export function scoreBar(bar: number, scene: MusicScene): ScoreNote[] {
 const section = Math.floor(bar/8)%FORM.length, pos = bar%8, cycle = Math.floor(bar/SCORE_BARS);
 const [chord, phrase] = FORM[section][pos];
 const [bass, ...chordTones] = HARMONY[chord];
 const { shade, level, city } = musicColor(scene);
 const rand = randomOf(Math.imul(bar+1, 0x9e3779b9));
 const notes: ScoreNote[] = [];
 const add = (voice: Voice, pitch: number, beat: number, beats: number, volume: number, pan: number) =>
  notes.push({ voice, pitch, beat: beat+rand()*.028, beats, level: volume*level*(.88+.24*rand()), pan });
 add('bass', bass+12, 0, 3.25, .13, 0);
 chordTones.slice(0, 3).forEach((pitch, i) =>
  add('pad', pitch, i*.14, 3.4, .034*(1+city*.55), (i-1)*.4));

 const pattern = pos%2 ? [2, 1, 3, 0] : [0, 2, 1, 3];
 const steps = shade>.67 ? [1.5] : shade>.3 || section===2 ? [.5, 2.5] : [.5, 1.5, 2.5, 3.5];
 steps.forEach((beat, i) => add('keys', chordTones[pattern[i]], beat, 1.35, .065, -.24));
 const melody = PHRASES[phrase];
 melody.forEach(([beat, degree], i) => {
  if (i>0 && shade>.72) return;
  // An occasional changed ending after the first pass keeps the refrain recognizable.
  const variation = cycle>0 && i===melody.length-1 && i>0 && (pos+cycle)%3===0 ? -1 : 0;
  add('keys', SCALE[Math.max(0, degree+variation)], beat, 1.65, .12, .16);
 });
 if (city>.34 && shade<.7 && (pos%2===0 || city>.75) && section!==2) {
  add('bell', chordTones[3]+12, pos%2 ? 3.25 : 2.75, 1.75, .034*city, .5);
 }
 return notes;
}

// At most one bar per tick; never replay an overdue queue after a suspended/hidden tab.
export class BarClock {
 private next = 0;
 private bar = 0;
 tick(now: number, play: (bar: number, at: number) => void) {
  if (now+LOOK_AHEAD<this.next) return;
  const at = this.next<now || this.bar===0 ? now+START_DELAY : this.next;
  play(this.bar++, at);
  this.next = at+BAR_SECONDS;
 }
}
