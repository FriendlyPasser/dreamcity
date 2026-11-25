// Zoom-aware spatial city soundscape (#233 C.1).
// Pure presentation: never reads or writes simulation state, sim.rng, or save fields.
import { project, type Camera } from './camera';
import type { Building } from './core';
import type { Season } from './seasons';

export const SOUNDSCAPE_MIN_ZOOM = 0.75;
export const SOUNDSCAPE_SAMPLE_INTERVAL = 0.5;

export type SoundscapeSource = 'tram' | 'ferry' | 'school' | 'shrine' | 'shop' | 'factory' | 'ginkgo';
export type SoundscapeCue = 'tram' | 'ferry' | 'school' | 'shrine' | 'factory';
export type SoundscapeMover = { kind: 'tram' | 'ferry'; x: number; y: number };

export type SoundscapeInput = {
 dt: number;
 camera: Camera;
 viewport: { w: number; h: number };
 buildings: readonly Pick<Building, 'kind' | 'x' | 'y' | 'w' | 'd' | 'color'>[];
 movers: () => readonly SoundscapeMover[];
 time: number;
 night: number;
 rain: number;
 season: Season;
 running: boolean;
};

export type SoundscapeSample = {
 weights: Record<SoundscapeSource, number>;
 pan: Record<SoundscapeSource, number>;
};

export type SoundscapeCueEvent = {
 kind: SoundscapeCue;
 gain: number;
 pan: number;
};

export type SoundscapeStep = {
 active: boolean;
 zoomGain: number;
 beds: { shop: { gain: number; pan: number }; ginkgo: { gain: number; pan: number } };
 cues: SoundscapeCueEvent[];
};

export type SoundscapeState = {
 active: boolean;
 zoomGain: number;
 weights: Record<SoundscapeSource, number>;
 beds: { shop: number; ginkgo: number };
 cues: Record<SoundscapeCue, number>;
};

const SOURCES: readonly SoundscapeSource[] = ['tram', 'ferry', 'school', 'shrine', 'shop', 'factory', 'ginkgo'];
const SCALE: Record<SoundscapeSource, number> = {
 tram: 0.8,
 ferry: 0.8,
 school: 0.9,
 shrine: 0.9,
 shop: 3.5,
 factory: 2.5,
 ginkgo: 3.0,
};
const SCHOOL_KINDS = new Set(['school', 'highschool', 'university', 'nursery']);
const CHIME_NOTES = [2637.02, 2959.96, 3135.96, 3520, 3951.07];
const SCHOOL_BELL_NOTES = [698.46, 880, 783.99, 523.25];

const zeroSources = (): Record<SoundscapeSource, number> => ({
 tram: 0, ferry: 0, school: 0, shrine: 0, shop: 0, factory: 0, ginkgo: 0,
});
const emptySample = (): SoundscapeSample => ({ weights: zeroSources(), pan: zeroSources() });

// Returns 0 below SOUNDSCAPE_MIN_ZOOM so zooming out fades the street-level soundscape smoothly away.
export function zoomAttenuation(zoom: number): number {
 if (!Number.isFinite(zoom) || zoom < SOUNDSCAPE_MIN_ZOOM) return 0;
 return 0.25 + 0.75 * Math.min(1, (zoom - SOUNDSCAPE_MIN_ZOOM) / 0.75);
}

// School bell rings at 08:00 and 16:00 (20-minute window in visual day time 0..1).
export function schoolBellSlotOf(time: number): 'morning' | 'afternoon' | null {
 const t = time >= 0 && time < 1 ? time : ((time % 1) + 1) % 1;
 const mins = t * 1440;
 if (mins >= 480 - 1e-6 && mins < 500) return 'morning';
 if (mins >= 960 - 1e-6 && mins < 980) return 'afternoon';
 return null;
}

// Compute distance-attenuated weights and stereo pans for visible entities in the current viewport.
export function sampleSoundscape(
 camera: Camera,
 viewport: { w: number; h: number },
 buildings: readonly Pick<Building, 'kind' | 'x' | 'y' | 'w' | 'd' | 'color'>[],
 movers: readonly SoundscapeMover[],
 season: Season,
): SoundscapeSample {
 const raw = zeroSources(), panSum = zeroSources();
 const proj = project(camera.facing);
 const cx = viewport.w * 0.5, cy = viewport.h * 0.5;
 const hx = Math.max(1, cx), hy = Math.max(1, cy);
 const add = (source: SoundscapeSource, tx: number, ty: number) => {
  const p = proj(tx, ty);
  const nx = (camera.x + p.x * camera.zoom - cx) / hx;
  const ny = (camera.y + p.y * camera.zoom - cy) / hy;
  if (Math.abs(nx) > 1.15 || Math.abs(ny) > 1.15) return;
  const atten = Math.max(0, 1 - Math.hypot(nx, ny) / 1.35);
  const w = atten * atten;
  if (w <= 0) return;
  raw[source] += w;
  panSum[source] += w * Math.max(-0.85, Math.min(0.85, nx * 0.75));
 };

 for (const b of buildings) {
  let source: SoundscapeSource | null = null;
  if (SCHOOL_KINDS.has(b.kind)) source = 'school';
  else if (b.kind === 'shrine') source = 'shrine';
  else if (b.kind === 'shop' || b.kind === 'mixed') source = 'shop';
  else if (b.kind === 'factory') source = 'factory';
  else if (b.kind === 'tree' && b.color === 3 && season === 'autumn') source = 'ginkgo';
  if (source) add(source, b.x + b.w * 0.5, b.y + b.d * 0.5);
 }
 for (const m of movers) add(m.kind, m.x, m.y);

 const weights = zeroSources(), pan = zeroSources();
 for (const k of SOURCES) {
  if (raw[k] > 0) {
   weights[k] = 1 - Math.exp(-raw[k] / SCALE[k]);
   pan[k] = panSum[k] / raw[k];
  }
 }
 return { weights, pan };
}

// Pure, deterministic scheduler for spatial beds and low-frequency environmental cues.
export class SoundscapeEngine {
 private seed = 7331;
 private sampleTimer = SOUNDSCAPE_SAMPLE_INTERVAL;
 private wasActive = false;
 private sample: SoundscapeSample = emptySample();
 private cooldowns: Record<Exclude<SoundscapeCue, 'school'>, number> = {
  tram: 1.5,
  ferry: 3.5,
  shrine: 2.0,
  factory: 1.8,
 };
 private schoolBellSlot: 'morning' | 'afternoon' | null = null;
 private cueCounts: Record<SoundscapeCue, number> = { tram: 0, ferry: 0, school: 0, shrine: 0, factory: 0 };
 private lastState: SoundscapeState = {
  active: false,
  zoomGain: 0,
  weights: zeroSources(),
  beds: { shop: 0, ginkgo: 0 },
  cues: { tram: 0, ferry: 0, school: 0, shrine: 0, factory: 0 },
 };

 private rand() {
  this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
  return this.seed / 4294967296;
 }

 get state(): SoundscapeState {
  return {
   active: this.lastState.active,
   zoomGain: this.lastState.zoomGain,
   weights: { ...this.lastState.weights },
   beds: { ...this.lastState.beds },
   cues: { ...this.lastState.cues },
  };
 }

 step(input: SoundscapeInput): SoundscapeStep {
  const dt = Number.isFinite(input.dt) ? Math.max(0, Math.min(0.25, input.dt)) : 0;
  const zg = input.running ? zoomAttenuation(input.camera.zoom) : 0;
  const active = zg > 0;
  const slot = schoolBellSlotOf(input.time);
  if (slot === null) this.schoolBellSlot = null;

  if (!active) {
   if (this.wasActive) {
    this.wasActive = false;
    this.sample = emptySample();
    this.sampleTimer = SOUNDSCAPE_SAMPLE_INTERVAL;
   }
   this.lastState = {
    active: false,
    zoomGain: 0,
    weights: zeroSources(),
    beds: { shop: 0, ginkgo: 0 },
    cues: { ...this.cueCounts },
   };
   return {
    active: false,
    zoomGain: 0,
    beds: { shop: { gain: 0, pan: 0 }, ginkgo: { gain: 0, pan: 0 } },
    cues: [],
   };
  }

  this.sampleTimer += dt;
  if (!this.wasActive || this.sampleTimer >= SOUNDSCAPE_SAMPLE_INTERVAL) {
   this.sampleTimer = 0;
   this.wasActive = true;
   this.sample = sampleSoundscape(input.camera, input.viewport, input.buildings, input.movers(), input.season);
  }

  const { weights, pan } = this.sample;
  const shopGain = weights.shop * zg * (1 - input.night * 0.75) * (1 - input.rain * 0.35) * 0.028;
  const ginkgoGain = input.season === 'autumn' ? weights.ginkgo * zg * (1 - input.rain * 0.6) * 0.022 : 0;
  const cues: SoundscapeCueEvent[] = [];

  if (slot !== null && slot !== this.schoolBellSlot && weights.school > 0.05) {
   this.schoolBellSlot = slot;
   cues.push({ kind: 'school', gain: weights.school * zg * 0.04, pan: pan.school });
  }

  this.cooldowns.tram -= dt;
  if (this.cooldowns.tram <= 0) {
   if (weights.tram > 0.05) {
    cues.push({ kind: 'tram', gain: weights.tram * zg * 0.036, pan: pan.tram });
    this.cooldowns.tram = 5.5 + this.rand() * 6.5 - weights.tram * 1.5;
   } else this.cooldowns.tram = 1.0;
  }

  this.cooldowns.ferry -= dt;
  if (this.cooldowns.ferry <= 0) {
   if (weights.ferry > 0.05) {
    cues.push({ kind: 'ferry', gain: weights.ferry * zg * 0.045, pan: pan.ferry });
    this.cooldowns.ferry = 11 + this.rand() * 10;
   } else this.cooldowns.ferry = 1.5;
  }

  this.cooldowns.shrine -= dt;
  if (this.cooldowns.shrine <= 0) {
   if (weights.shrine > 0.05 && input.season === 'summer' && input.night >= 0.35) {
    const gain = weights.shrine * zg * (1 - input.rain * 0.5) * 0.026;
    if (gain > 0.001) cues.push({ kind: 'shrine', gain, pan: pan.shrine });
    this.cooldowns.shrine = 4.5 + this.rand() * 6.0;
   } else this.cooldowns.shrine = 1.0;
  }

  this.cooldowns.factory -= dt;
  if (this.cooldowns.factory <= 0) {
   if (weights.factory > 0.05) {
    const gain = weights.factory * zg * (1 - input.night * 0.65) * 0.032;
    if (gain > 0.001) cues.push({ kind: 'factory', gain, pan: pan.factory });
    this.cooldowns.factory = 4.2 + this.rand() * 4.0;
   } else this.cooldowns.factory = 1.0;
  }

  for (const c of cues) this.cueCounts[c.kind]++;
  this.lastState = {
   active: true,
   zoomGain: zg,
   weights: { ...weights },
   beds: { shop: shopGain, ginkgo: ginkgoGain },
   cues: { ...this.cueCounts },
  };
  return {
   active: true,
   zoomGain: zg,
   beds: {
    shop: { gain: shopGain, pan: pan.shop },
    ginkgo: { gain: ginkgoGain, pan: pan.ginkgo },
   },
   cues,
  };
 }
}

// Web Audio synthesizer for the spatial beds and street-level cues.
export class SoundscapePlayer {
 private shopGain: GainNode;
 private shopPan: StereoPannerNode;
 private ginkgoGain: GainNode;
 private ginkgoPan: StereoPannerNode;
 private seed = 9187;

 constructor(private ctx: AudioContext, private out: AudioNode, private noise: AudioBuffer) {
  const bed = (freq: number, q: number) => {
   const src = ctx.createBufferSource();
   const filter = ctx.createBiquadFilter();
   const gain = ctx.createGain();
   const pan = ctx.createStereoPanner();
   src.buffer = noise;
   src.loop = true;
   filter.type = 'bandpass';
   filter.frequency.value = freq;
   filter.Q.value = q;
   gain.gain.value = 0;
   src.connect(filter).connect(gain).connect(pan).connect(out);
   src.start();
   return { gain, pan };
  };
  const shop = bed(820, 1.5);
  this.shopGain = shop.gain;
  this.shopPan = shop.pan;
  const ginkgo = bed(3000, 1.3);
  this.ginkgoGain = ginkgo.gain;
  this.ginkgoPan = ginkgo.pan;
 }

 private rand() {
  this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
  return this.seed / 4294967296;
 }

 apply(step: SoundscapeStep, audible: boolean) {
  const t = this.ctx.currentTime;
  this.shopGain.gain.setTargetAtTime(audible ? step.beds.shop.gain : 0, t, 0.35);
  this.shopPan.pan.setTargetAtTime(step.beds.shop.pan, t, 0.25);
  this.ginkgoGain.gain.setTargetAtTime(audible ? step.beds.ginkgo.gain : 0, t, 0.35);
  this.ginkgoPan.pan.setTargetAtTime(step.beds.ginkgo.pan, t, 0.25);
  if (!audible) return;
  for (const cue of step.cues) this.playCue(cue);
 }

 private playCue(cue: SoundscapeCueEvent) {
  if (cue.kind === 'tram') this.playTramBell(cue.gain, cue.pan);
  else if (cue.kind === 'ferry') this.playFerryHorn(cue.gain, cue.pan);
  else if (cue.kind === 'school') this.playSchoolBell(cue.gain, cue.pan);
  else if (cue.kind === 'shrine') this.playShrineChime(cue.gain, cue.pan);
  else this.playWorkshopRhythm(cue.gain, cue.pan);
 }

 private tone(freq: number, at: number, dur: number, amp: number, pan: number, type: OscillatorType = 'sine', attack = 0.008, slideTo = 0) {
  const ctx = this.ctx, start = ctx.currentTime + at, end = start + dur;
  const osc = ctx.createOscillator(), env = ctx.createGain(), p = ctx.createStereoPanner();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo > 0) osc.frequency.exponentialRampToValueAtTime(slideTo, end);
  p.pan.value = pan;
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(amp, start + attack);
  env.gain.exponentialRampToValueAtTime(0.00005, end);
  env.gain.linearRampToValueAtTime(0, end + 0.015);
  osc.connect(env).connect(p).connect(this.out);
  osc.onended = () => { osc.disconnect(); env.disconnect(); p.disconnect(); };
  osc.start(start);
  osc.stop(end + 0.02);
 }

 private playTramBell(gain: number, pan: number) {
  this.tone(1568, 0, 0.34, gain, pan, 'sine', 0.005);
  this.tone(3136, 0, 0.22, gain * 0.24, pan, 'sine', 0.004);
  this.tone(1975.5, 0.16, 0.42, gain * 0.92, pan, 'sine', 0.005);
  this.tone(3951, 0.16, 0.26, gain * 0.2, pan, 'sine', 0.004);
 }

 private playFerryHorn(gain: number, pan: number) {
  const ctx = this.ctx, start = ctx.currentTime, dur = 1.48, end = start + dur;
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
  const g1 = ctx.createGain(), g2 = ctx.createGain();
  const filter = ctx.createBiquadFilter(), env = ctx.createGain(), p = ctx.createStereoPanner();
  o1.type = 'triangle'; o1.frequency.setValueAtTime(130.81, start);
  o2.type = 'triangle'; o2.frequency.setValueAtTime(196, start);
  g1.gain.value = 1; g2.gain.value = 0.42;
  filter.type = 'lowpass'; filter.frequency.value = 420; filter.Q.value = 0.8;
  p.pan.value = pan;
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(gain, start + 0.18);
  env.gain.setValueAtTime(gain * 0.92, start + 0.86);
  env.gain.exponentialRampToValueAtTime(0.00005, end);
  env.gain.linearRampToValueAtTime(0, end + 0.02);
  o1.connect(g1).connect(filter);
  o2.connect(g2).connect(filter);
  filter.connect(env).connect(p).connect(this.out);
  o1.onended = () => { o1.disconnect(); o2.disconnect(); g1.disconnect(); g2.disconnect(); filter.disconnect(); env.disconnect(); p.disconnect(); };
  o1.start(start); o2.start(start);
  o1.stop(end + 0.025); o2.stop(end + 0.025);
 }

 private playSchoolBell(gain: number, pan: number) {
  SCHOOL_BELL_NOTES.forEach((freq, i) => {
   const at = i * 0.48;
   this.tone(freq, at, 0.72, gain, pan, 'sine', 0.012);
   this.tone(freq * 2, at, 0.45, gain * 0.22, pan, 'sine', 0.01);
  });
 }

 private playShrineChime(gain: number, pan: number) {
  let at = 0;
  const strikes = [1, 0.72, 0.54];
  for (let i = 0; i < strikes.length; i++) {
   const freq = CHIME_NOTES[(this.rand() * CHIME_NOTES.length) | 0];
   const amp = gain * strikes[i];
   this.tone(freq, at, 0.38, amp, pan, 'sine', 0.004);
   this.tone(freq * 2.41, at, 0.2, amp * 0.16, pan, 'sine', 0.003);
   at += 0.11 + this.rand() * 0.11;
  }
 }

 private playWorkshopRhythm(gain: number, pan: number) {
  const accents = [1, 0.62, 0.85, 0.58];
  const ctx = this.ctx, now = ctx.currentTime;
  for (let i = 0; i < accents.length; i++) {
   const at = i * 0.22, a = accents[i];
   this.tone(148, at, 0.065, gain * a * 0.65, pan, 'triangle', 0.004, 108);
   const start = now + at, dur = 0.045;
   const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), env = ctx.createGain(), p = ctx.createStereoPanner();
   src.buffer = this.noise;
   f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 1.8;
   p.pan.value = pan;
   env.gain.setValueAtTime(gain * a * 0.72, start);
   env.gain.exponentialRampToValueAtTime(0.00005, start + dur);
   src.connect(f).connect(env).connect(p).connect(this.out);
   src.onended = () => { src.disconnect(); f.disconnect(); env.disconnect(); p.disconnect(); };
   src.start(start, this.rand());
   src.stop(start + dur + 0.015);
  }
 }
}
