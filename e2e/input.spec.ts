import { test, expect } from './fixtures';

// Keyboard and pointer handling (1440×900). Synthetic key events: the macOS case where Cmd swallows a native keyup is
// replayed as the event sequence the browser delivers, which is not a substitute for the manual check on a real Mac.

const camX = (game: any) => game.dc((d: any) => d.camera.x) as Promise<number>;
async function still(game: any, ms = 400) { const a = await camX(game); await game.page.waitForTimeout(ms); return a === await camX(game); }

test('WASD / 方向键平移，松开即停；修饰键组合不平移（#8 回归）', async ({ page, game }) => {
  await game.boot();
  await page.mouse.click(720, 300);
  const x0 = await camX(game);
  await page.keyboard.down('KeyA');
  await expect.poll(() => camX(game)).not.toBe(x0);
  await page.keyboard.up('KeyA');
  await expect.poll(() => game.dc(d => d.panKeys)).toBe(0);
  expect(await still(game), 'camera stops after keyup').toBe(true);

  await page.keyboard.down('ArrowRight');
  await expect.poll(() => game.dc(d => d.panKeys)).toBe(1);
  await page.keyboard.up('ArrowRight');
  expect(await still(game)).toBe(true);

  // Ctrl / Alt / Meta + a pan key is a shortcut, not a pan.
  for (const mod of ['Control', 'Alt', 'Meta']) {
    await page.keyboard.down(mod); const a = await camX(game);
    await page.keyboard.down('KeyD'); await page.waitForTimeout(400);
    expect(await camX(game), `${mod}+D does not pan`).toBe(a);
    await page.keyboard.up('KeyD'); await page.keyboard.up(mod);
  }
});

test('Mac：按住 A 时按下 Cmd（A 的 keyup 丢失）后不再持续平移（#8 回归）', async ({ page, game }) => {
  await game.boot();
  await page.mouse.click(720, 300);
  await page.keyboard.down('KeyA');
  await expect.poll(() => game.dc(d => d.panKeys)).toBe(1);
  await page.keyboard.down('Meta'); await page.keyboard.up('Meta'); // no KeyA keyup is sent, as on macOS
  await expect.poll(() => game.dc(d => d.panKeys)).toBe(0);
  expect(await still(game, 600), 'camera does not keep sliding').toBe(true);
  await page.keyboard.up('KeyA');

  // A dialog opening while a pan key is held also stops the pan.
  await page.keyboard.down('ArrowLeft');
  await expect.poll(() => game.dc(d => d.panKeys)).toBe(1);
  await page.click('#help');
  await expect(page.locator('#help-dialog')).toBeVisible();
  await page.keyboard.up('ArrowLeft');
  expect(await still(game, 500)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#help-dialog')).toBeHidden();
});

test('空格：轻按暂停 / 继续，按住拖动平移且不改变速度', async ({ page, game }) => {
  await game.boot();
  await page.mouse.click(720, 300);
  expect(await game.speed()).toBe('1');
  await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('1');

  await game.tool('road'); // even with a build tool, Space + drag pans instead of building
  await game.openSettings();
  const grid = page.locator('#grid');
  await grid.click();
  await expect(grid).toBeFocused();
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  const before = await game.state();
  await page.keyboard.down('Space');
  await page.mouse.move(700, 400); await page.mouse.down();
  await page.mouse.move(900, 450, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const after = await game.state();
  expect(Math.round(after.camera.x - before.camera.x)).toBe(200);
  expect(Math.round(after.camera.y - before.camera.y)).toBe(50);
  expect(await game.speed(), 'held Space does not toggle pause').toBe('1');
  expect(after.depth, 'nothing was built').toBe(before.depth);
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
});

test('数字键切换工具，Esc 依次关闭建筑卡 / 抽屉，再回到浏览', async ({ page, game }) => {
  await game.boot();
  await page.mouse.click(720, 300);
  await page.keyboard.press('2');
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#btn-settings');
  await expect(page.locator('#drawer-settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#drawer-settings')).toBeHidden();
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-tool="select"]')).toHaveAttribute('aria-pressed', 'true');
});

test('I 和浏览时 Alt + 点击可拾取大道，不修改地图', async ({ page, game }) => {
  await game.boot();
  await game.look(182, 131, .8);
  await game.tool('road');
  await page.locator('[data-road-level="3"]').click();
  await game.drag([180, 131], [184, 131]);
  await game.settled();
  expect((await game.tile(182, 131)).level).toBe(3);
  await game.tool('erase');
  await page.keyboard.press('i');
  await game.clickTile(182, 131);
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-road-level="3"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-road-level="2"]').click();
  await game.tool('select');
  await page.keyboard.down('Alt');
  await game.clickTile(182, 131);
  await page.keyboard.up('Alt');
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-road-level="3"]')).toHaveAttribute('aria-pressed', 'true');
  expect((await game.tile(182, 131)).level).toBe(3);
});
