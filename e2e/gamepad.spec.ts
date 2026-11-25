import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { PAD } from '../src/gamepad';
import { expect, test } from './fixtures';

test.use({ locale: 'en-US' });

async function stubPad(page: Page) {
  await page.addInitScript(() => {
    const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
    const state = { pad, reads: 0 };
    Object.assign(window, { stubGamepad: state });
    Object.defineProperty(navigator, 'getGamepads', { value: () => { state.reads++; return [pad]; } });
  });
  const change = async (button: number, down: boolean) => {
    const reads = await page.evaluate(([i, pressed]) => {
      const state = (window as any).stubGamepad;
      state.pad.buttons[i].pressed = pressed;
      return state.reads;
    }, [button, down] as const);
    await page.waitForFunction(n => (window as any).stubGamepad.reads > n, reads);
  };
  const tap = async (button: number) => { await change(button, true); await change(button, false); };
  const axes = async (values: number[]) => {
    await page.evaluate(next => { (window as any).stubGamepad.pad.axes = next; }, values);
  };
  return { change, tap, axes };
}

test('controller snaps to map tiles, confirms edits, cancels drafts and cycles tools', async ({ page, game }) => {
  const { change, tap, axes } = await stubPad(page);
  const hints = page.locator('#gamepad-hints'), cursor = page.locator('#gamepad-cursor');
  await game.boot();
  await page.keyboard.press('p');
  await expect.poll(() => game.speed()).toBe('0');
  await expect(hints).toBeHidden();
  const start = await game.state();
  await axes([.09, 0, 0, 0]);
  await expect(hints).toBeHidden();
  await axes([0, 0, 1, 1]);
  await expect.poll(async () => { const { camera } = await game.state(); return camera.x < start.camera.x && camera.y < start.camera.y; }).toBe(true);
  await axes([0, 0, 0, 0]);
  await change(PAD.zoom, true);
  await axes([0, 0, 0, -.8]);
  await expect.poll(async () => (await game.state()).camera.zoom).toBeGreaterThan(start.camera.zoom);
  await axes([0, 0, 0, 0]);
  await change(PAD.zoom, false);

  const transform = await cursor.evaluate(el => el.style.transform);
  await axes([1, 0, 0, 0]);
  await expect.poll(() => cursor.evaluate(el => el.style.transform)).not.toBe(transform);
  await axes([0, 0, 0, 0]);
  await page.mouse.move(730, 430);
  await expect(hints).toBeHidden();

  const site = await game.dc(d => {
    const empty = (x: number, y: number) => {
      const t = d.tile(x, y);
      return t.open && !t.road && !t.building && !t.terrain && !t.zone;
    };
    for (let y = 120; y < 145; y++) for (let x = 170; x < 195; x++) {
      if (empty(x, y) && empty(x + 1, y)) return { x, y };
    }
    return null;
  });
  expect(site, 'two adjoining blank tiles in the demo city').not.toBeNull();
  const { x, y } = site!;
  await game.look(x + .5, y + .5, 1.2);
  await tap(PAD.next);
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(hints).toBeVisible();
  await expect(hints.locator('kbd')).toHaveText(['L', 'R', 'RT + R', 'LB / RB', 'A', 'B']);
  await expect(cursor).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 720, 450)');
  await change(PAD.confirm, true);
  await tap(PAD.cancel);
  await change(PAD.confirm, false);
  await game.settled();
  expect((await game.state()).depth).toBe(start.depth);
  expect((await game.tile(x, y)).road).toBe(false);
  await tap(PAD.confirm);
  await expect.poll(async () => (await game.tile(x, y)).road).toBe(true);

  await tap(PAD.next);
  await expect(page.locator('[data-tool="zoneR"]')).toHaveAttribute('aria-pressed', 'true');
  await game.look(x + 1.5, y + .5, 1.2);
  await tap(PAD.confirm);
  await expect.poll(async () => (await game.tile(x + 1, y)).zone).toBe(1);
  const shots = process.env.DREAMCITY_GAMEPAD_SCREENSHOTS;
  if (shots) {
    await game.dc(d => { d.setTime(.5); d.setWeather('clear'); });
    await expect.poll(() => game.dc(d => d.night)).toBe(0);
    await page.screenshot({ path: join(shots, 'gamepad-day.png') });
    await game.dc(d => d.setTime(.03));
    await expect.poll(() => game.dc(d => d.night)).toBeGreaterThan(.9);
    await page.screenshot({ path: join(shots, 'gamepad-night.png') });
    await game.dc(d => { d.setDay(120); d.setTime(.5); d.setWeather('snow'); });
    await game.settled();
    await expect.poll(() => game.dc(d => ({ season: d.season, weather: d.weather, ready: !d.chunks.pending && !d.transitions.ground }))).toEqual({ season: 'winter', weather: 'snow', ready: true });
    await page.screenshot({ path: join(shots, 'gamepad-winter.png') });
  }
  await tap(PAD.previous);
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  await tap(PAD.cancel);
  await expect(page.locator('[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => { (window as any).stubGamepad.pad.connected = false; });
  await expect(cursor).toBeHidden();
  await expect(hints).toBeHidden();
});

test('A and B confirm or cancel the map expansion dialog', async ({ page, game }) => {
  const { tap } = await stubPad(page);
  await game.boot();
  await game.newCity();
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await game.dc(d => d.setMilestone(1));
  await game.openSettings();
  await page.click('#expand-open');
  const x = 95, y = 121;
  await game.look(x + .5, y + .5, 1.2);
  const dialog = page.locator('#confirm-dialog');
  expect((await game.tile(x, y)).open).toBe(false);
  await tap(PAD.confirm);
  await expect(dialog.locator('[data-choice="ok"]')).toBeVisible();
  await tap(PAD.cancel);
  await expect(dialog).toBeHidden();
  expect((await game.tile(x, y)).open).toBe(false);

  await tap(PAD.confirm);
  await expect(dialog).toBeVisible();
  await tap(PAD.right);
  await expect(dialog.locator('[data-choice="ok"]')).toBeFocused();
  await tap(PAD.confirm);
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await game.tile(x, y)).open).toBe(true);
});

test('A on the focused Cancel button preserves a saved city', async ({ page, game }) => {
  const { tap } = await stubPad(page);
  await game.boot();
  await game.newCity();
  await game.openSettings();
  await page.click('#cities');
  const parked = page.locator('#city-list li:not(.current)');
  const remove = parked.getByRole('button', { name: /^Delete / });
  const dialog = page.locator('#confirm-dialog');
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  const confirm = dialog.getByRole('button', { name: 'Delete' });

  await remove.click();
  await expect(cancel).toBeFocused();
  await tap(PAD.confirm);
  await expect(dialog).toBeHidden();
  await expect(remove).toBeFocused();
  await expect(parked).toHaveCount(1);

  await remove.click();
  await expect(cancel).toBeFocused();
  await page.mouse.move(0, 0);
  const neutralBackground = await confirm.evaluate(button => getComputedStyle(button).backgroundColor);
  const neutralShadow = await confirm.evaluate(button => getComputedStyle(button).boxShadow);
  await expect(cancel).not.toHaveCSS('background-color', neutralBackground);
  await tap(PAD.right);
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveCSS('outline-style', 'solid');
  await expect(confirm).toHaveCSS('outline-width', '2px');
  await expect(cancel).toHaveCSS('outline-style', 'none');
  await expect(cancel).toHaveCSS('background-color', neutralBackground);
  await expect(cancel).toHaveCSS('box-shadow', neutralShadow);
  await tap(PAD.left);
  await expect(cancel).toBeFocused();
  await expect(cancel).toHaveCSS('outline-style', 'solid');
  await expect(confirm).toHaveCSS('outline-style', 'none');
  await tap(PAD.confirm);
  await expect(dialog).toBeHidden();
  await expect(parked).toHaveCount(1);

  await remove.click();
  await expect(cancel).toBeFocused();
  await cancel.evaluate(button => button.blur());
  await expect(cancel).not.toBeFocused();
  await tap(PAD.confirm);
  await expect(dialog).toBeHidden();
  await parked.locator('[data-open]').click();
  await expect(page.locator('#welcome')).toBeHidden();
});

test('Hide UI keeps the active controller cursor visible without restoring the HUD', async ({ page, game }) => {
  const { tap } = await stubPad(page);
  await game.boot();
  await page.click('#hide-ui');
  await expect(page.locator('#hide-ui')).toHaveAttribute('aria-pressed', 'true');
  await tap(PAD.zoom);
  await expect(page.locator('#gamepad-cursor')).toBeVisible();
  await expect(page.locator('#gamepad-hints')).toBeHidden();
  await expect(page.locator('.topbar .hud')).toBeHidden();
});
