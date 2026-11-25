// Procedural score, UI cues, and a soft ambient bed (birdsong by day, crickets at night, rain).
// No sample files. The context starts on the first user gesture, as browsers require.
import { Music } from './music';
import type { MusicScene } from './score';
import { SoundscapeEngine, SoundscapePlayer, type SoundscapeInput } from './soundscape';

const PENTA = [0, 2, 4, 7, 9, 12, 14];
const hz = (semi: number, base = 523.25) => base*2**(semi/12);
// Master volume 0–1, kept on this machine beside the mute switch (#76). 0.5 was the fixed level before the slider.
export const VOLUME_KEY = 'dreamcity.volume', DEFAULT_VOLUME = .5;
export const MUSIC_VOLUME_KEY = 'dreamcity.musicVolume', DEFAULT_MUSIC_VOLUME = .7;
export const EFFECTS_VOLUME_KEY = 'dreamcity.effectsVolume', DEFAULT_EFFECTS_VOLUME = 1;
export const readVolume = (raw: string | null, fallback = DEFAULT_VOLUME) => {
 const v = raw === null || raw.trim() === '' ? NaN : Number(raw);
 return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
};
export class Sound {
 private ctx: AudioContext | null = null;
 private master!: GainNode;
 private scoreGain!: GainNode;
 private effectsGain!: GainNode;
 private music?: Music;
 private soundscapeEngine = new SoundscapeEngine();
 private soundscapePlayer?: SoundscapePlayer;
 private rainGain!: GainNode;
 private humGain!: GainNode;
 private noise!: AudioBuffer;
 private lastGrow = 0;
 private nextChirp = 0;
 muted = localStorage.getItem('dreamcity.muted')==='1';
 volume = readVolume(localStorage.getItem(VOLUME_KEY));
 musicVolume = readVolume(localStorage.getItem(MUSIC_VOLUME_KEY), DEFAULT_MUSIC_VOLUME);
 effectsVolume = readVolume(localStorage.getItem(EFFECTS_VOLUME_KEY), DEFAULT_EFFECTS_VOLUME);
 // Call from a user gesture; later calls are no-ops.
 start() {
  if (this.ctx) { if (this.ctx.state!=='running') void this.ctx.resume().catch(() => {}); return; }
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  const ctx = this.ctx = new Ctx();
  this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.volume; this.master.connect(ctx.destination);
  this.scoreGain = ctx.createGain(); this.scoreGain.gain.value = this.musicVolume; this.scoreGain.connect(this.master);
  this.effectsGain = ctx.createGain(); this.effectsGain.gain.value = this.effectsVolume; this.effectsGain.connect(this.master);
  const len = ctx.sampleRate*2, buf = this.noise = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random()*2-1;
  // Rain: looped noise through a band-pass. Distant traffic: low-passed noise.
  const bed = (freq: number, type: BiquadFilterType, q: number) => {
   const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
   src.buffer = buf; src.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
   src.connect(f).connect(g).connect(this.effectsGain); src.start(); return g;
  };
  this.rainGain = bed(1800, 'bandpass', .6);
  this.humGain = bed(220, 'lowpass', .7);
 }
 setMuted(m: boolean) {
  this.muted = m; localStorage.setItem('dreamcity.muted', m ? '1' : '0');
  this.applyGain();
 }
 setVolume(v: number) {
  this.volume = readVolume(String(v)); localStorage.setItem(VOLUME_KEY, String(this.volume));
  this.applyGain();
 }
 setMusicVolume(v: number) {
  this.musicVolume = readVolume(String(v), DEFAULT_MUSIC_VOLUME);
  localStorage.setItem(MUSIC_VOLUME_KEY, String(this.musicVolume));
  if (this.ctx) this.scoreGain.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, .05);
 }
 setEffectsVolume(v: number) {
  this.effectsVolume = readVolume(String(v), DEFAULT_EFFECTS_VOLUME);
  localStorage.setItem(EFFECTS_VOLUME_KEY, String(this.effectsVolume));
  if (this.ctx) this.effectsGain.gain.setTargetAtTime(this.effectsVolume, this.ctx.currentTime, .05);
 }
 soundtrack(scene: MusicScene) {
  const ctx = this.ctx;
  if (!ctx || ctx.state!=='running' || this.muted || !this.volume || !this.musicVolume) return;
  (this.music ??= new Music(ctx, this.scoreGain)).update(scene);
 }
 get soundscapeState() { return this.soundscapeEngine.state; }
 soundscape(input: SoundscapeInput) {
  const step = this.soundscapeEngine.step(input);
  const ctx = this.ctx;
  if (!ctx) return;
  const audible = ctx.state==='running' && !this.muted && this.volume>0 && this.effectsVolume>0;
  if (!audible && !this.soundscapePlayer) return;
  (this.soundscapePlayer ??= new SoundscapePlayer(ctx, this.effectsGain, this.noise)).apply(step, audible);
 }
 private applyGain() { if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, .05); }
 private tone(freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine', slide = 0) {
  const ctx = this.ctx; if (!ctx || this.muted || !this.effectsVolume) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime+at;
  o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(freq*slide, t+dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t+.008); g.gain.exponentialRampToValueAtTime(.0001, t+dur);
  o.connect(g).connect(this.effectsGain); o.start(t); o.stop(t+dur+.02);
 }
 private burst(at: number, dur: number, vol: number, freq: number, type: BiquadFilterType = 'bandpass') {
  const ctx = this.ctx; if (!ctx || this.muted || !this.effectsVolume) return;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime+at;
  s.buffer = this.noise; f.type = type; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t+dur);
  s.connect(f).connect(g).connect(this.effectsGain); s.start(t, Math.random()); s.stop(t+dur+.02);
 }
 click() { this.tone(1320, 0, .05, .06, 'triangle'); }
 tool() { this.tone(880, 0, .07, .07, 'triangle'); this.tone(1175, .04, .08, .05, 'triangle'); }
 road(tiles: number) { for (let i = 0; i < Math.min(5, 1+tiles/6); i++) this.burst(i*.05, .07, .22, 380, 'lowpass'); this.tone(196, 0, .12, .08, 'sine', .7); }
 zone() { this.burst(0, .18, .12, 3200, 'highpass'); this.tone(660, .02, .12, .05, 'sine', 1.2); }
 build() { this.tone(392, 0, .12, .12, 'triangle'); this.tone(587, .07, .16, .1, 'triangle'); this.burst(0, .06, .15, 600, 'lowpass'); }
 plant() { this.tone(784, 0, .1, .07, 'sine', 1.3); this.tone(1047, .06, .14, .06, 'sine'); }
 demolish() { this.burst(0, .35, .3, 300, 'lowpass'); for (let i = 0; i < 4; i++) this.burst(.05+i*.06, .06, .12, 900+i*300); }
 error() { this.tone(220, 0, .12, .08, 'square', .9); this.tone(196, .1, .16, .07, 'square', .9); }
 coin() { this.tone(1568, 0, .08, .06, 'square'); this.tone(2093, .07, .2, .05, 'square'); }
 // A new building: one soft pentatonic note, at most a few per second.
 grow() {
  if (!this.ctx || this.ctx.currentTime-this.lastGrow < .35) return; this.lastGrow = this.ctx.currentTime;
  this.tone(hz(PENTA[(Math.random()*PENTA.length)|0]), 0, .5, .045, 'sine');
 }
 milestone() { [0, 4, 7, 12, 16].forEach((s, i) => this.tone(hz(s, 392), i*.11, .7, .08, 'triangle')); this.tone(hz(24, 392), .6, 1.2, .05, 'sine'); }
 // Called every frame with the scene state; sets bed levels and schedules birdsong or crickets.
 ambient(o: { night: number; rain: number; traffic: number; running: boolean }) {
  const ctx = this.ctx; if (!ctx) return;
  const t = ctx.currentTime, on = o.running && !this.muted;
  this.rainGain.gain.setTargetAtTime(on ? o.rain*.09 : 0, t, .4);
  this.humGain.gain.setTargetAtTime(on ? Math.min(.05, o.traffic*.00004)*(1-o.night*.6) : 0, t, .6);
  if (!on || !this.effectsVolume || t < this.nextChirp) return;
  if (o.night > .6) { // cricket: three quick high pulses
   this.nextChirp = t+.9+Math.random()*1.6;
   for (let i = 0; i < 3; i++) this.tone(4200+Math.random()*200, i*.06, .035, .018, 'sine');
  } else if (o.night < .3 && o.rain < .3) { // songbird: a short rising and falling phrase
   this.nextChirp = t+2.5+Math.random()*6;
   const base = 2400+Math.random()*900;
   for (let i = 0, n = 2+((Math.random()*4)|0); i < n; i++) this.tone(base*(1+(i%2)*.18), i*.09, .07, .02, 'sine', 1.25);
  } else this.nextChirp = t+2;
 }
}
