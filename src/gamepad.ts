import { project, type Camera } from './camera';
import { surfaceElev, type City, type Point } from './core';
import { zh } from './i18n';

const DEAD_ZONE = .2;
export const PAD = { confirm: 0, cancel: 1, previous: 4, next: 5, zoom: 7 } as const;

export function stick(x = 0, y = 0): Point {
 const length = Math.hypot(x, y);
 if (length <= DEAD_ZONE) return { x: 0, y: 0 };
 const scale = (Math.min(length, 1) - DEAD_ZONE) / ((1 - DEAD_ZONE) * length);
 return { x: x * scale, y: y * scale };
}

type Pad = Pick<Gamepad, 'axes' | 'buttons' | 'connected' | 'mapping'>;

export class GamepadInput {
 private index: number | undefined;
 private buttons = 0;
 private available = true;

 constructor(private read: () => ArrayLike<Pad | null> = () => navigator.getGamepads?.() ?? []) {}

 poll() {
  if (!this.available) return null;
  let pads: ArrayLike<Pad | null>;
  try { pads = this.read(); } catch { this.available = false; return null; }
  const current = this.index === undefined ? null : pads[this.index];
  if (!current?.connected || current.mapping !== 'standard') {
   this.index = undefined;
   this.buttons = 0;
  }
  for (let i = 0; i < pads.length; i++) {
   const pad = pads[i];
   if (!pad?.connected || pad.mapping !== 'standard' || (this.index !== undefined && this.index !== i)) continue;
   const left = stick(pad.axes[0], pad.axes[1]), right = stick(pad.axes[2], pad.axes[3]);
   let buttons = 0;
   for (const button of [PAD.confirm, PAD.cancel, PAD.previous, PAD.next, PAD.zoom]) {
    if (pad.buttons[button]?.pressed) buttons |= 1 << button;
   }
   const active = !!(left.x || left.y || right.x || right.y || buttons);
   if (this.index === undefined && !active) continue;
   this.index = i;
   const last = this.buttons;
   this.buttons = buttons;
   return {
    left, right, active, zoom: !!(buttons & (1 << PAD.zoom)),
    pressed: (button: number) => !!((buttons & ~last) & (1 << button)),
    released: (button: number) => !!((last & ~buttons) & (1 << button)),
   };
  }
  return null;
 }
}

export function tileCenter(camera: Camera, tile: Point, city?: City): Point {
 const x = tile.x + .5, y = tile.y + .5;
 const p = project(camera.facing)(x, y, city ? surfaceElev(city, x, y) : 0);
 return { x: camera.x + p.x * camera.zoom, y: camera.y + p.y * camera.zoom };
}

export function gamepadOverlay(parent: HTMLElement) {
 const cursor = document.createElement('div'), hints = document.createElement('div');
 cursor.id = 'gamepad-cursor';
 cursor.setAttribute('aria-hidden', 'true');
 hints.id = 'gamepad-hints';
 for (const [glyph, label] of [
  ['L', zh('光标')], ['R', zh('平移')], ['RT + R', zh('缩放')],
  ['LB / RB', zh('切换工具')], ['A', zh('确认')], ['B', zh('取消')],
 ]) {
  const item = document.createElement('span'), key = document.createElement('kbd');
  key.textContent = glyph;
  item.append(key, label);
  hints.append(item);
 }
 parent.append(cursor, hints);
 return {
  show(p: Point) {
   hints.hidden = cursor.hidden = false;
   cursor.style.transform = `translate(${p.x}px,${p.y}px)`;
  },
  hide() { hints.hidden = cursor.hidden = true; },
 };
}
