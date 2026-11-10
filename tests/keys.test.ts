import test from 'node:test';
import assert from 'node:assert/strict';
import { PanKeys, type KeyLike } from '../src/keys';
// Key events as a browser delivers them. `mods` mirrors the modifier flags the browser sets while a modifier is held.
const ev = (code: string, key: string, mods: Partial<KeyLike> = {}): KeyLike => ({ code, key, ctrlKey: false, metaKey: false, altKey: false, ...mods });
const A = ev('KeyA', 'a'), META = ev('MetaLeft', 'Meta', { metaKey: true }), CTRL = ev('ControlLeft', 'Control', { ctrlKey: true }), ALT = ev('AltLeft', 'Alt', { altKey: true });
const still = (k: PanKeys) => { const d = k.direction(); return d.dx === 0 && d.dy === 0; };

test('macOS: A held → ⌘ down → A released (no keyup) → ⌘ up leaves no drift', () => {
 const k = new PanKeys();
 assert.equal(k.down(A), true); assert.deepEqual(k.direction(), { dx: 1, dy: 0 });
 k.down(META); // macOS will not send A's keyup while ⌘ is down
 k.up(META);
 assert.equal(k.size, 0); assert.ok(still(k));
});
test('the same with an arrow key, with Control and with Alt', () => {
 for (const [code, key] of [['ArrowRight', 'ArrowRight'], ['ArrowUp', 'ArrowUp'], ['KeyS', 's']]) for (const m of [META, CTRL, ALT]) {
  const k = new PanKeys();
  k.down(ev(code, key)); assert.equal(k.size, 1);
  k.down(m); k.up(m);
  assert.ok(still(k), `${code} + ${m.key}`);
 }
});
test('pressing the modifier alone already stops the pan (keyup of the modifier may be lost too)', () => {
 const k = new PanKeys(); k.down(A); k.down(META);
 assert.ok(still(k));
});
test('keys pressed while a modifier is held are shortcuts, not pans (⌘A, Ctrl+D…)', () => {
 const k = new PanKeys();
 k.down(META); assert.equal(k.down(ev('KeyA', 'a', { metaKey: true })), false);
 assert.equal(k.down(ev('KeyD', 'd', { ctrlKey: true })), false);
 assert.equal(k.size, 0);
});
test('ordinary WASD / arrows: hold, combine, cancel, release', () => {
 const k = new PanKeys();
 k.down(ev('KeyW', 'w')); k.down(ev('ArrowLeft', 'ArrowLeft'));
 assert.deepEqual(k.direction(), { dx: 1, dy: 1 });
 k.down(ev('KeyD', 'd')); assert.deepEqual(k.direction(), { dx: 0, dy: 1 });
 k.up(ev('KeyW', 'w')); k.up(ev('ArrowLeft', 'ArrowLeft'));
 assert.deepEqual(k.direction(), { dx: -1, dy: 0 });
 k.up(ev('KeyD', 'd')); assert.equal(k.size, 0);
 // Auto-repeat keydowns do not stack.
 k.down(A); k.down(A); k.down(A); k.up(A); assert.equal(k.size, 0);
});
test('non-pan keys and Shift do not touch the held set', () => {
 const k = new PanKeys(); k.down(A);
 assert.equal(k.down(ev('Space', ' ')), false); assert.equal(k.down(ev('KeyG', 'g')), false);
 k.down(ev('ShiftLeft', 'Shift', { })); k.up(ev('ShiftLeft', 'Shift'));
 assert.deepEqual(k.direction(), { dx: 1, dy: 0 });
});
test('clear() (blur / hidden tab / dialog) drops everything; a fresh press pans again', () => {
 const k = new PanKeys(); k.down(A); k.down(ev('KeyW', 'w'));
 k.clear(); assert.ok(still(k));
 k.down(A); assert.deepEqual(k.direction(), { dx: 1, dy: 0 });
});

test('typing targets: inputs, textareas, selects and contenteditable own the keyboard; the canvas and buttons do not', async () => {
 const { isTypingTarget } = await import('../src/keys');
 for (const t of [{ tagName: 'INPUT' }, { tagName: 'INPUT', type: 'text' }, { tagName: 'textarea' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }]) assert.equal(isTypingTarget(t), true, JSON.stringify(t));
 for (const t of [null, undefined, { tagName: 'CANVAS' }, { tagName: 'BUTTON' }, { tagName: 'BODY', isContentEditable: false }, { tagName: 'INPUT', type: 'range' }]) assert.equal(isTypingTarget(t), false, JSON.stringify(t));
});
