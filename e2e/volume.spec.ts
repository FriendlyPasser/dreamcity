import { test, expect, expectClickable } from './fixtures';

// #76: the volume slider in 存档与设置, kept on this machine beside the mute switch; M still mutes, also while the slider has focus.
test('音量：设置里的滑块可见可拖，保存在本机，M 键照样静音', async ({ page, game }) => {
  await game.boot();
  await game.openSettings();
  const slider = page.locator('#volume'), label = page.locator('#volume-v');
  await slider.scrollIntoViewIfNeeded();
  await expectClickable(page, ['#volume', '#drawer-settings [data-close-drawer]'], 'settings open');
  await expect(label).toHaveText('50%');
  expect(await game.dc(d => d.volume)).toBe(.5);

  // Drag by mouse to the left end: silent but not muted.
  const box = (await slider.boundingBox())!;
  await page.mouse.click(box.x + 1, box.y + box.height / 2);
  await expect(label).toHaveText('0%');
  // Keyboard on the focused slider, then M while it still has focus.
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await expect(label).toHaveText('30%');
  expect(await page.evaluate(() => localStorage.getItem('dreamcity.volume'))).toBe('0.3');
  await page.keyboard.press('m');
  expect(await game.dc(d => d.muted)).toBe(true);
  await expect(label).toHaveText('静音');
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false');
  // Moving the slider while muted turns the sound back on at the new level.
  await page.keyboard.press('ArrowRight');
  expect(await game.dc(d => ({ m: d.muted, v: d.volume }))).toEqual({ m: false, v: .35 });
  await expect(label).toHaveText('35%');
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'true');

  // Survives a reload, together with the mute state.
  await page.keyboard.press('m');
  await page.reload();
  await page.waitForFunction(() => (window as any).dreamcity?.worker?.snapshots > 0, null, { timeout: 60_000 });
  expect(await game.dc(d => ({ m: d.muted, v: d.volume }))).toEqual({ m: true, v: .35 });
  // Read the closed drawer: a 城市小事 dialog can open right after a reload and would cover the settings button.
  await expect(label).toHaveText('静音');
  await expect(slider).toHaveValue('35');
});

test('@layout music and sound effects have independent accessible levels', async ({ page, game }) => {
  await page.addInitScript(() => localStorage.setItem('dreamcity.lang', 'en'));
  await game.boot();
  await game.openSettings();
  const master = page.getByRole('slider', { name: 'Master volume', exact: true });
  const music = page.getByRole('slider', { name: 'Music', exact: true });
  const effects = page.getByRole('slider', { name: 'Sound effects', exact: true });
  for (const slider of [master, music, effects]) {
    await slider.scrollIntoViewIfNeeded();
    await expect(slider).toBeInViewport({ ratio: 1 });
  }
  await music.press('Home');
  await expect(music).toHaveAttribute('aria-valuetext', '0%');
  await expect(effects).toHaveValue('100');
  await expect(master).toHaveValue('50');
  await effects.press('m');
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false');
  await effects.press('ArrowLeft');
  await expect(effects).toHaveValue('95');
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false');
  await expect(music).toHaveValue('0');

  await page.reload();
  await page.waitForFunction(() => (window as any).dreamcity?.worker?.snapshots > 0, null, { timeout: 60_000 });
  // The drawer is closed on reload, so its controls aren't in the accessibility tree yet.
  await expect(page.locator('#music-volume')).toHaveValue('0');
  await expect(page.locator('#effects-volume')).toHaveValue('95');
  await expect(page.locator('#volume')).toHaveValue('50');
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false');
});
