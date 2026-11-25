import { BarClock, BEAT_SECONDS, musicColor, scoreBar, type MusicScene, type ScoreNote } from './score';

const hz = (pitch: number) => 440*2**((pitch-69)/12);
const TIMBRE = {
 keys: { harmonics: [1, .46, .23, .09, .035], attack: .018, cutoff: 2600, hold: .28 },
 pad: { harmonics: [1, .19, .08, .035], attack: .52, cutoff: 1500, hold: .82 },
 bass: { harmonics: [1, .18, .06], attack: .14, cutoff: 580, hold: .52 },
 bell: { harmonics: [1, .08, .22, .04, .053], attack: .035, cutoff: 2350, hold: .24 },
} as const;

function room(ctx: BaseAudioContext) {
 const length = Math.floor(ctx.sampleRate*1.45);
 const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
 let seed = 4831;
 for (let ch = 0; ch<2; ch++) {
  const data = impulse.getChannelData(ch);
  let color = 0;
  for (let i = 0; i<length; i++) {
   seed = (Math.imul(seed, 1664525)+1013904223)>>>0;
   color = .7*color+.3*(seed/2147483648-1);
   data[i] = color*Math.min(1, i/(ctx.sampleRate*.028))*(1-i/length)**2.8;
  }
 }
 return impulse;
}

export class Music {
 private clock = new BarClock();
 private waves = new Map<ScoreNote['voice'], PeriodicWave>();
 private input: GainNode;
 constructor(private ctx: BaseAudioContext, out: AudioNode) {
  this.input = ctx.createGain();
  this.input.connect(out);
  const verb = ctx.createConvolver(), wet = ctx.createGain();
  verb.buffer = room(ctx);
  wet.gain.value = .28;
  this.input.connect(verb).connect(wet).connect(out);
 }
 update(scene: MusicScene) {
  this.clock.tick(this.ctx.currentTime, (bar, at) => this.playBar(bar, at, scene));
 }
 private playBar(bar: number, at: number, scene: MusicScene) {
  const brightness = musicColor(scene).brightness;
  for (const note of scoreBar(bar, scene)) this.play(note, at, brightness);
 }
 private play(note: ScoreNote, at: number, brightness: number) {
  const { ctx } = this, timbre = TIMBRE[note.voice];
  const start = at+note.beat*BEAT_SECONDS, end = start+note.beats*BEAT_SECONDS;
  const osc = ctx.createOscillator(), filter = ctx.createBiquadFilter(), env = ctx.createGain();
  let wave = this.waves.get(note.voice);
  if (!wave) {
   wave = ctx.createPeriodicWave(new Float32Array(timbre.harmonics.length+1), Float32Array.of(0, ...timbre.harmonics));
   this.waves.set(note.voice, wave);
  }
  osc.setPeriodicWave(wave);
  osc.frequency.value = hz(note.pitch);
  filter.type = 'lowpass';
  filter.Q.value = .2;
  const cutoff = timbre.cutoff*brightness;
  filter.frequency.setValueAtTime(cutoff, start);
  filter.frequency.exponentialRampToValueAtTime(cutoff*.55, end);
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(note.level, start+timbre.attack);
  env.gain.exponentialRampToValueAtTime(note.level*timbre.hold, start+timbre.attack+(end-start)*.18);
  env.gain.exponentialRampToValueAtTime(.00005, end);
  env.gain.linearRampToValueAtTime(0, end+.015);
  const pan = ctx.createStereoPanner();
  pan.pan.value = note.pan;
  osc.connect(filter).connect(env).connect(pan).connect(this.input);
  osc.onended = () => { osc.disconnect(); filter.disconnect(); env.disconnect(); pan.disconnect(); };
  osc.start(start);
  osc.stop(end+.02);
 }
}
