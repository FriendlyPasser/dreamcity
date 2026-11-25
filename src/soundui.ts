import type { Sound } from './audio';
import { zh } from './i18n';

export function wireSoundControls(sound: Sound, status: (text: string) => void) {
 const button = document.querySelector<HTMLButtonElement>('#sound')!;
 const sliders = [
  { id: 'volume', get: () => sound.volume, set: (v: number) => sound.setVolume(v) },
  { id: 'music-volume', get: () => sound.musicVolume, set: (v: number) => sound.setMusicVolume(v) },
  { id: 'effects-volume', get: () => sound.effectsVolume, set: (v: number) => sound.setEffectsVolume(v) },
 ].map(binding => ({
  ...binding,
  input: document.querySelector<HTMLInputElement>(`#${binding.id}`)!,
  label: document.querySelector<HTMLElement>(`#${binding.id}-v`)!,
 }));
 function paint() {
  button.classList.toggle('muted', sound.muted);
  button.setAttribute('aria-pressed', String(!sound.muted));
  for (const { get, input, label } of sliders) {
   const pct = Math.round(get()*100);
   input.value = String(pct);
   label.textContent = sound.muted ? zh('静音') : `${pct}%`;
   input.setAttribute('aria-valuetext', sound.muted ? zh`静音（${pct}%）` : `${pct}%`);
  }
 }
 function toggleSound() {
  sound.start();
  sound.setMuted(!sound.muted);
  status(sound.muted ? zh('已静音。') : zh('声音已打开。'));
  paint();
 }
 // User activation is on pointerdown for a mouse, and pointerup for touch and pen.
 window.addEventListener('pointerdown', e => { if (e.pointerType==='mouse') sound.start(); }, { capture: true });
 window.addEventListener('pointerup', e => { if (e.pointerType!=='mouse') sound.start(); }, { capture: true });
 window.addEventListener('keydown', () => sound.start(), { capture: true });
 button.onclick = toggleSound;
 for (const { id, input, set } of sliders) input.oninput = () => {
  sound.start();
  set(Number(input.value)/100);
  // Keep the original master-slider shortcut; neither track slider changes global mute.
  if (id==='volume' && sound.muted) toggleSound(); else paint();
 };
 paint();
 return toggleSound;
}
