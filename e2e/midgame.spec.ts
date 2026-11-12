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

test('游戏中出现的城市小事不自动弹窗，只在提醒栏等待处理（PR #43 评审）', async ({ page, game }) => {
  await game.boot();
  const dlg = page.locator('#event-dialog'), chip = page.locator('[data-alert="event"]');
  // An event queued by the simulation during play: the worker sets it, the next snapshot brings it to the main thread.
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0'); // paused: no month end interferes
  await game.dc(d => d.queueEvent('market'));
  await expect(chip).toBeVisible();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#toast')).toContainText('城市小事');
  // The map and shortcuts keep working while it waits.
  await page.keyboard.press('2');
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  await chip.click();
  await expect(dlg).toBeVisible();
  await page.click('#event-choices [data-choice="skip"]');
  await expect(chip).toHaveCount(0);
});

test('居民来信：信箱出现在提醒栏，点开可读，点击署名镜头移到住址', async ({ page, game }) => {
  await game.boot();
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.speed()).toBe('0');
  // The demo's shops sell daily goods made outside town, so it may already hold an imports letter (#103): read it first.
  const mail = page.locator('[data-alert="mail"]'), unread = page.locator('#mail-dialog [data-mail].unread');
  if (await mail.count()) {
    await mail.click();
    for (let i = 0; i < 10 && await unread.count(); i++) await unread.first().click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#mail-dialog')).toBeHidden();
  }
  const before = await game.dc(d => ({ cam: { ...d.camera }, money: d.sim.money }));
  await game.dc(d => d.queueLetter('shop'));
  const chip = page.locator('[data-alert="mail"]');
  await expect(chip).toBeVisible();
  await expect(chip).toContainText('未读');
  await expect(page.locator('#toast')).toContainText('收到一封来自');
  await chip.click();
  const dlg = page.locator('#mail-dialog');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#mail-from')).not.toBeEmpty();
  await expect(page.locator('#mail-body')).not.toBeEmpty();
  const from = (await page.locator('#mail-from').innerText()).trim();
  await page.click('#mail-locate');
  await expect(dlg).toBeHidden();
  const after = await game.dc(d => ({ cam: { ...d.camera }, money: d.sim.money, read: d.sim.letters.at(-1)?.read, from: d.sim.letters.at(-1)?.from }));
  expect(after.money, 'letters do not change money').toBe(before.money);
  expect(after.from).toBe(from);
  expect(after.read).toBe(true);
  expect(after.cam.x !== before.cam.x || after.cam.y !== before.cam.y, 'camera moved to the address').toBe(true);
  await expect(chip).toHaveText('✉ 信箱');
  await chip.click();
  await expect(dlg).toBeVisible();
  await expect(page.locator('#mail-from')).toHaveText(from);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

// Whether wish id is accepted, or null once it has left the list.
const wish = (page: import('@playwright/test').Page, id: number) => page.evaluate(id => {
  const w = (window as unknown as { dreamcity: { sim: { wishes: { id: number; accepted: boolean }[] } } }).dreamcity.sim.wishes.find(x => x.id === id);
  return w ? w.accepted : null;
}, id);
test('居民心愿：底栏的心愿入口带数量，列表可接下、撤销、婉拒，点标题镜头移到那里', async ({ page, game }) => {
  await game.boot();
  await expect.poll(() => game.dc(d => d.sim.wishes.length), { timeout: 15000 }).toBeGreaterThan(0);
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.speed()).toBe('0');
  const n = await game.dc(d => d.sim.wishes.length);
  await expect(page.locator('#wish-count')).toHaveText(String(n));
  await page.click('#wish-btn');
  const list = page.locator('#wish-list');
  await expect(list).toBeVisible();
  await expect(list.locator('li[data-wish]')).toHaveCount(n);
  const first = list.locator('li[data-wish]').first(), id = Number(await first.getAttribute('data-wish'));
  // Accept, then undo it with Ctrl+Z like any other edit.
  await first.locator('[data-accept]').click();
  await expect(first.locator('.wish-on')).toHaveText('进行中');
  expect(await wish(page, id)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect.poll(() => wish(page, id)).toBe(false);
  // The title jumps to the place.
  const cam = await game.dc(d => ({ ...d.camera }));
  await page.click('#wish-btn');
  await list.locator(`[data-go="${id}"]`).click();
  await expect(list).toBeHidden();
  await expect(page.locator('#toast')).toContainText('已定位');
  const moved = await game.dc(d => ({ ...d.camera }));
  expect(moved.x !== cam.x || moved.y !== cam.y, 'camera moved to the wish').toBe(true);
  // Decline: it leaves the list, and money is untouched.
  const money = await game.dc(d => d.sim.money);
  await page.click('#wish-btn');
  await list.locator(`[data-decline="${id}"]`).click();
  await expect(list.locator(`li[data-wish="${id}"]`)).toHaveCount(0);
  await expect.poll(() => wish(page, id)).toBe(null);
  expect(await game.dc(d => d.sim.money)).toBe(money);
});
