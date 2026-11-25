import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Facing } from '../src/camera';
import { City, TERRACE1 } from '../src/core';
import { GamepadInput, PAD, stick, tileCenter } from '../src/gamepad';
import { cell } from '../src/input';

test('stick drift is ignored and diagonal speed is capped', () => {
 assert.deepEqual(stick(.1, -.1), { x: 0, y: 0 });
 assert.ok(Math.abs(stick(.6, 0).x - .5) < 1e-12);
 const { x, y } = stick(1, -1);
 assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-12);
});

test('only active standard pads take control; buttons are edge-triggered', () => {
 const buttons = Array.from({ length: 8 }, () => ({ pressed: false, value: 0, touched: false }));
 const pad = { mapping: 'standard' as const, connected: true, axes: [.1, 0, 0, 0], buttons };
 const pads = [{ ...pad, mapping: '' as const, axes: [1, 0, 0, 0] }, pad];
 const input = new GamepadInput(() => pads);
 assert.equal(input.poll(), null);
 buttons[PAD.next].pressed = true;
 assert.equal(input.poll()?.pressed(PAD.next), true);
 assert.equal(input.poll()?.pressed(PAD.next), false);
 buttons[PAD.next].pressed = false;
 assert.equal(input.poll()?.released(PAD.next), true);
 assert.equal(input.poll()?.active, false);
 pad.axes = [0, 0, -.8, 1];
 buttons[PAD.zoom].pressed = true;
 const zoom = input.poll()!;
 assert.equal(zoom.zoom, true);
 assert.ok(zoom.right.x < 0 && zoom.right.y > 0);
 pad.connected = false;
 assert.equal(input.poll(), null);
});

test('unavailable or blocked Gamepad API is a no-op', () => {
 assert.equal(new GamepadInput(() => []).poll(), null);
 assert.equal(new GamepadInput(() => { throw new Error('blocked'); }).poll(), null);
});

test('cursor centers on the picked raised road at every camera facing', () => {
 const city = new City(), tile = { x: 100, y: 101 };
 city.terrain[tile.y * city.size + tile.x] = TERRACE1;
 city.roads[tile.y * city.size + tile.x] = 1;
 for (const facing of [0, 1, 2, 3] as Facing[]) {
  const camera = { x: 650, y: 410, zoom: .9, facing };
  const p = tileCenter(camera, tile, city), flat = tileCenter(camera, tile);
  assert.ok(p.y < flat.y);
  assert.deepEqual(cell(camera, p.x + 2, p.y - 2, city), tile);
  assert.deepEqual(cell(camera, flat.x + 2, flat.y - 2), tile);
 }
});
