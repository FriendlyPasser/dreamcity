import { test, expect, expectClickable, boxOf, inside, viewport } from './fixtures';

// Free build (#84): a new city picked as 自由建造 in the welcome dialog, and a usual city converted from settings.
const FIND = `d => { const n = d.mapSize; for (let y = 4; y < n-8; y++) for (let x = 4; x < n-8; x++) { let ok = true;
 for (let j = 0; j < 3 && ok; j++) for (let i = 0; i < 3 && ok; i++) { const t = d.tile(x+i, y+j); ok = !t.road && !t.building && !t.water && t.open; }
 if (ok && [0, 1, 2].some(i => d.tile(x+i, y+3).road)) return { x, y }; } return null; }`;

test('自由建造：新城市选「自由建造」，资金显示不限、整张地图开放、电视塔第一天就能建，城市列表标明', async ({ page, game }) => {
  test.setTimeout(240_000);
  await game.boot();
  await game.openSettings(); await page.click('#cities');
  await expect(page.locator('#welcome')).toBeVisible();
  await page.fill('#new-name', '风铃町');
  await page.locator('label.preset', { hasText: '自由建造' }).click();
  await page.click('#start-guided');
  await page.waitForFunction(() => (window as any).dreamcity.sim.free === 1 && (window as any).dreamcity.sim.pop === 0, null, { timeout: 30_000 });
  await expect(page.locator('#money')).toHaveText('不限');
  const land = await game.dc(d => d.land());
  expect(land.open.every((v: number) => v === 1)).toBe(true);
  await game.settled();
  expect(await game.dc(d => d.sim.free)).toBe(1);

  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  await game.tool('service');
  await page.click('[data-size="large"]');
  const tv = page.locator('[data-service="tvtower"]');
  await expect(tv).toBeEnabled(); await tv.click();
  const at = await page.evaluate(`(${FIND})(window.dreamcity)`) as { x: number; y: number } | null;
  expect(at).not.toBeNull();
  await game.look(at!.x+1, at!.y+1, 1.4);
  await game.clickTile(at!.x, at!.y); await game.settled();
  expect((await game.tile(at!.x+1, at!.y+1)).kind).toBe('tvtower');
  await expect(page.locator('#toast')).toContainText('电视塔落成了');
  await expect(page.locator('#money')).toHaveText('不限');
  await page.screenshot({ path: test.info().outputPath('free-city.png') });

  await game.openSettings();
  await expect(page.locator('#go-free')).toBeHidden();
  await page.click('#cities');
  await expect(page.locator('#city-list .slot.current')).toContainText('自由建造');
});

test('自由建造：普通城市在设置里转换，先确认；取消不变，确认后不能转回', async ({ page, game }) => {
  await game.boot();
  // Paused, so a letter or festival notice from the running demo cannot take the toast before the convert message.
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  await expect(page.locator('#money')).not.toHaveText('不限');
  await game.openSettings();
  await page.click('#go-free');
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await expect(page.locator('#confirm-body')).toContainText('不能再改回经营');
  await page.click('[data-choice="cancel"]');
  await game.settled();
  expect(await game.dc(d => d.sim.free)).toBe(0);
  await expect(page.locator('#money')).not.toHaveText('不限');

  await game.openSettings(); await page.click('#go-free');
  await page.click('[data-choice="ok"]'); await game.settled();
  expect(await game.dc(d => d.sim.free)).toBe(1);
  await expect(page.locator('#money')).toHaveText('不限');
  await expect(page.locator('#toast')).toContainText('改成了自由建造');
  await game.openSettings();
  await expect(page.locator('#go-free')).toBeHidden();
  await expect(page.locator('#expand-note')).toContainText('整张地图都已开放');
});

test('自由建造：欢迎框多了「玩法」一行，四种视口里仍完整可见 @layout', async ({ page, game }) => {
  await game.boot({ welcome: true });
  await expect(page.locator('#welcome')).toBeVisible();
  await expect(page.locator('[aria-label="新城市玩法"]')).toBeVisible();
  await expect(page.locator('input[name="new-mode"][value="build"]')).toBeChecked();
  const vp = viewport(page);
  const [b] = await boxOf(page, ['#welcome']); expect(inside(b, vp), 'welcome inside the viewport').toBe(true);
  await page.locator('label.preset', { hasText: '自由建造' }).click();
  await expect(page.locator('input[name="new-mode"][value="free"]')).toBeChecked();
  await expectClickable(page, ['#start-guided', '#start-demo', 'label.preset:not(#challenge-row *)'], 'welcome with the mode row');
  await page.screenshot({ path: test.info().outputPath('welcome.png') });
});
