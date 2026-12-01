import { test, expect } from './fixtures';
import { readFile } from 'node:fs/promises';

// PR #43 review: keys typed into the city name must not fire global shortcuts; a pending city event survives Esc and loads.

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

// A real save from the game's own export, with a city event left unanswered.
let saved: Buffer | null = null;
async function pendingSave(page: any, game: any) {
  if (!saved) {
    await game.openSettings();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
    const g = JSON.parse(await readFile(await dl.path(), 'utf8'));
    g.sim.pendingEvent = 'neighbor';
    saved = Buffer.from(JSON.stringify(g));
  }
  return { name: 'pending.json', mimeType: 'application/json', buffer: saved };
}
async function importPending(page: any, game: any) {
  const file = await pendingSave(page, game);
  await game.openSettings();
  await page.locator('#import-file').setInputFiles(file);
}

test('待处理的城市小事：导入后弹出，Esc 搁置后可从提醒栏重开，换城后不残留', async ({ page, game }) => {
  // The longest UI flow here (four imports and a city switch, ~30 interactions): the same budget as the long flows in flow.spec.
  test.setTimeout(480_000);
  await game.boot();
  const dlg = page.locator('#event-dialog'), chip = page.locator('[data-alert="event"]');
  await expect(dlg).toBeHidden();

  await importPending(page, game);
  await expect(dlg).toBeVisible();
  await expect(page.locator('#event-title')).toHaveText('邻里小聚');

  // Esc = later: dialog closes, event stays pending, does not pop back by itself, and the alerts bar offers it.
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(chip).toBeVisible();
  const n = await game.dc(d => d.worker.snapshots);
  await expect.poll(() => game.dc(d => d.worker.snapshots)).toBeGreaterThan(n+2);
  await expect(dlg).toBeHidden();
  expect(await game.dc(d => d.sim.pendingEvent)).toBe('neighbor');

  await chip.click();
  await expect(dlg).toBeVisible();
  await page.click('#event-choices [data-choice="help"]');
  await expect(dlg).toBeHidden();
  await expect(chip).toHaveCount(0);
  await expect.poll(() => game.dc(d => d.sim.pendingEvent)).toBe(null);

  // Deferred, then another city is loaded: the old event neither lingers nor blocks; re-importing shows it again.
  await importPending(page, game);
  await expect(dlg).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(chip).toBeVisible();
  await game.openSettings();
  await page.click('#cities');
  await page.click('#start-demo');
  await expect.poll(() => game.dc(d => d.sim.pendingEvent)).toBe(null);
  await expect(chip).toHaveCount(0);
  await expect(dlg).toBeHidden();
  await importPending(page, game);
  await expect(dlg).toBeVisible();
});

test('待处理的城市小事不打断拖拽：只点亮提醒栏，松手后从提醒栏处理', async ({ page, game }) => {
  await game.boot();
  const dlg = page.locator('#event-dialog'), chip = page.locator('[data-alert="event"]');
  const file = await pendingSave(page, game);
  const vp = page.viewportSize()!, x = vp.width / 2, y = vp.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 20, { steps: 4 });
  await page.locator('#import-file').setInputFiles(file);
  await expect(chip).toBeVisible();
  await expect(dlg).toBeHidden();
  await page.mouse.move(x + 60, y + 30, { steps: 2 });
  await page.mouse.up();
  const n = await game.dc(d => d.worker.snapshots);
  await expect.poll(() => game.dc(d => d.worker.snapshots)).toBeGreaterThan(n + 2);
  await expect(dlg).toBeHidden();
  await chip.click();
  await expect(dlg).toBeVisible();
  await expect(page.locator('#event-title')).toHaveText('邻里小聚');
});

test('城市小事处理后镜头看一眼就回来；玩家拖动后不再回来', async ({ page, game }) => {
  test.setTimeout(120_000);
  const cam = () => game.dc(d => ({ ...d.camera }));
  await game.boot();
  const dlg = page.locator('#event-dialog');

  await importPending(page, game);
  await expect(dlg).toBeVisible();
  await game.look(30, 30, .8);
  const before = await cam();
  await page.click('#event-choices [data-choice="help"]');
  await expect.poll(cam).not.toEqual(before);
  await expect.poll(cam, { timeout: 7_000 }).toEqual(before);
  await expect(page.locator('#building-card')).toBeHidden();

  await importPending(page, game);
  await expect(dlg).toBeVisible();
  await game.look(30, 30, .8);
  const beforePan = await cam();
  await page.click('#event-choices [data-choice="help"]');
  await expect.poll(cam).not.toEqual(beforePan);
  const jumped = await cam();
  const vp = page.viewportSize()!, x = vp.width / 2, y = vp.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 48, y + 24, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const panned = await cam();
  expect(panned).not.toEqual(jumped);
  await page.waitForTimeout(5_300);
  expect(await cam()).toEqual(panned);
});
