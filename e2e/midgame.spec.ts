import { test, expect } from './fixtures';

// PR #43 review: keys typed into the city name must not fire global shortcuts.

test('城市名称输入框里打字不触发全局快捷键，Esc 离开输入框后快捷键恢复', async ({ page, game }) => {
  await game.boot();
  await game.openSettings();
  const input = page.locator('#city-name');
  await input.click();
  await input.fill('');
  const before = await game.dc(d => ({ cam: d.camera, tool: d.tool, muted: d.muted }));
  const grid = await page.getAttribute('#grid', 'aria-pressed');
  expect(await game.speed()).toBe('1');
  await page.keyboard.type('h p g m wasd 123');
  await page.keyboard.press('Space');
  await expect(input).toHaveValue('h p g m wasd 123 ');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => document.body.classList.contains('ui-hidden')), 'H did not hide the UI').toBe(false);
  expect(await game.speed(), 'P / space did not pause').toBe('1');
  expect(await page.getAttribute('#grid', 'aria-pressed'), 'G did not toggle the grid').toBe(grid);
  const after = await game.dc(d => ({ cam: d.camera, tool: d.tool, muted: d.muted, panKeys: d.panKeys }));
  expect(after.tool, 'digits did not switch tools').toBe(before.tool);
  expect(after.muted, 'M did not mute').toBe(before.muted);
  expect(after.panKeys).toBe(0);
  expect(after.cam.x).toBe(before.cam.x); expect(after.cam.y).toBe(before.cam.y);
  await expect(page.locator('#drawer-settings')).toBeVisible();

  // Esc only leaves the field (and commits the name); the next H is a shortcut again.
  await page.keyboard.press('Escape');
  await expect(input).not.toBeFocused();
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('h p g m wasd 123');
  await page.keyboard.press('h');
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('ui-hidden'))).toBe(true);
  await page.keyboard.press('h');
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('ui-hidden'))).toBe(false);
});
