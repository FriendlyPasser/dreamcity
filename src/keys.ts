// Held arrow / WASD keys for camera panning, kept apart from main.ts so the key-state rules can be tested without a browser.
// A key stays "held" from its keydown until its keyup — but browsers do not always deliver that keyup:
//  - macOS sends no keyup for keys released while ⌘ is down (hold A → press ⌘ → release A → release ⌘ leaves A held forever);
//  - a window that loses focus, a hidden tab or a modal dialog swallows the keyup too.
// So any modifier press/release, blur, hidden tab or open dialog drops every held key; the player re-presses to pan again.
export const PAN_CODES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
// KeyboardEvent.key values of the modifiers that can eat a keyup ('OS' is the old Firefox name for Meta).
export const MODIFIER_KEYS = new Set(['Meta', 'OS', 'Control', 'Alt', 'AltGraph']);
export type KeyLike = { code: string; key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean };
export const isModifier = (e: Pick<KeyLike, 'key'>) => MODIFIER_KEYS.has(e.key);
export class PanKeys {
 private held = new Set<string>();
 get size() { return this.held.size; }
 has(code: string) { return this.held.has(code); }
 // keydown. Returns true when the key was taken as a pan key (caller should preventDefault).
 down(e: KeyLike): boolean {
  if (isModifier(e)) { this.clear(); return false; }
  // A shortcut with a modifier (⌘A, Ctrl+S…) is not a pan; its keyup may never come anyway.
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (!PAN_CODES.has(e.code)) return false;
  this.held.add(e.code);
  return true;
 }
 // keyup. Releasing a modifier also drops everything: keys released while it was down never sent their keyup.
 up(e: KeyLike) {
  if (isModifier(e)) this.clear(); else this.held.delete(e.code);
 }
 clear() { this.held.clear(); }
 // Screen-space pan direction from the held keys (+x pans toward the left keys, +y toward the up keys); opposite keys cancel.
 direction(): { dx: number; dy: number } {
  const h = this.held;
  let dx = 0, dy = 0;
  if (h.has('ArrowLeft') || h.has('KeyA')) dx += 1;
  if (h.has('ArrowRight') || h.has('KeyD')) dx -= 1;
  if (h.has('ArrowUp') || h.has('KeyW')) dy += 1;
  if (h.has('ArrowDown') || h.has('KeyS')) dy -= 1;
  return { dx, dy };
 }
}

// Focus in a text field (or select / contenteditable) owns the keyboard: no global shortcut, no pan, no space-to-pause (#43 review).
// A range slider (the volume) types nothing, so M, H and the other shortcuts still work while it has focus (#76).
// Duck-typed on tagName / isContentEditable so it is testable without a DOM.
export type TargetLike = { tagName?: string; type?: string; isContentEditable?: boolean } | null | undefined;
export const isTypingTarget = (t: TargetLike) => !!t && (t.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes((t.tagName ?? '').toUpperCase()) && t.type !== 'range');
