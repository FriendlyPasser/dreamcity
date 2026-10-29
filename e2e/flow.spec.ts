import { test, expect, expectClickable } from './fixtures';

// Whole play loops through the real canvas and controls (1440×900 only). The new city has a two-lane avenue on
// rows 127–128 from x = 94; tiles below are chosen next to it.

test('新城市：建水电站 → 铺路 → 划区 → 生长 → 存档 → 换城 → 读档恢复', async ({ page, game }) => {
  test.setTimeout(240_000);
  await game.boot();
  await game.newCity();
  await game.look(106, 121, 1.2);
  const money0 = (await game.state()).money;

  await game.tool('service');
  await page.click('[data-service="utility"]');
  await game.clickTile(100, 125);
  await expect.poll(() => game.dc(d => d.list().filter((b: any) => b.kind === 'utility').length)).toBe(1);

  await game.tool('road');
  let tag = '';
  await game.drag([106, 126], [106, 115], async () => { await expect(page.locator('#cost-tag')).toBeVisible(); tag = await page.locator('#cost-tag').innerText(); });
  expect(tag, 'cost preview while dragging a road').toMatch(/格.*¥|¥.*格/s);
  await game.settled();
  expect((await game.tile(106, 118)).road).toBe(true);

  await game.tool('zoneR');
  await game.drag([107, 115], [109, 126]);
  await game.tool('zoneC');
  await game.drag([103, 116], [105, 122]);
  await game.settled();
  expect((await game.tile(108, 120)).zone, 'residential zone painted').toBeGreaterThan(0);
  expect((await game.state()).money).toBeLessThan(money0);

  await page.click('[data-speed="3"]');
  await expect.poll(() => game.dc(d => d.list().filter((b: any) => b.kind !== 'utility').length), { timeout: 60_000, message: 'zoned lots grow' }).toBeGreaterThanOrEqual(2);
  await page.click('[data-speed="3"]'); // pause
  await expect.poll(() => game.speed()).toBe('0');
  await game.settled();
  const saved = await game.dc(d => ({ list: d.list().map((b: any) => `${b.kind}@${b.x},${b.y}`).sort(), day: d.sim.day, money: d.sim.money }));

  await game.openSettings();
  await page.click('#save');
  await expect(page.locator('#toast')).toContainText('已存档');
  await expect(page.locator('#slots')).toContainText('手动存档');

  await game.newCity();
  expect((await game.state()).buildings).toBe(0);

  await game.openSettings();
  await page.locator('#slots li', { hasText: '手动存档' }).locator('button').click();
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await page.click('#confirm-dialog [data-choice="ok"]');
  await expect.poll(() => game.dc(d => d.list().map((b: any) => `${b.kind}@${b.x},${b.y}`).sort())).toEqual(saved.list);
  const back = await game.state();
  expect(back.day).toBe(saved.day);
  expect(back.money).toBe(saved.money);
});

test('道路：费用预览、拆除、撤销；连按撤销逐步还原，资金一致（#10 回归）', async ({ page, game }) => {
  test.setTimeout(180_000);
  await game.boot();
  await game.newCity();
  await page.click('[data-speed="1"]'); // pause so money only moves with edits
  await expect.poll(() => game.speed()).toBe('0');
  await game.look(120, 122, 1.2);
  await game.settled();
  const m0 = (await game.state()).money;

  await game.tool('road');
  await game.drag([120, 126], [120, 119]);
  await game.settled();
  expect((await game.tile(120, 122)).road).toBe(true);
  const m1 = (await game.state()).money;
  expect(m1).toBeLessThan(m0);

  await game.tool('erase');
  let tag = '';
  await game.drag([120, 120], [120, 124], async () => { tag = await page.locator('#cost-tag').innerText(); });
  expect(tag, 'erase preview counts the road tiles').toMatch(/格路/);
  await game.settled();
  expect((await game.tile(120, 122)).road).toBe(false);

  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(async () => (await game.tile(120, 122)).road, { message: 'undo brings the erased road back' }).toBe(true);
  expect((await game.state()).money).toBe(m1);
  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(async () => (await game.tile(120, 122)).road).toBe(false);
  expect((await game.state()).money).toBe(m0);

  // #10: undo pressed before the worker has acknowledged the edit still lands exactly once.
  await game.tool('road');
  await game.drag([124, 126], [124, 120]);
  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(async () => (await game.tile(124, 123)).road).toBe(false);
  expect((await game.state()).money).toBe(m0);
  expect((await game.state()).depth).toBe(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#toast')).toContainText(/没有|撤销/);
});

test('覆盖图层：侧栏按钮打开 / 关闭图层与图例', async ({ page, game }) => {
  await game.boot();
  const btn = page.locator('.layer-btn[data-info="layer:police"]');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#layer-legend')).toBeVisible();
  await expect(page.locator('#layer-legend-name')).not.toBeEmpty();
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#layer-legend')).toBeHidden();
  await page.locator('#rail-commute').click();
  await expect(page.locator('#layer-legend')).toBeVisible();
});

test('隐藏界面：H 与按钮都能隐藏并恢复，恢复后控件可用', async ({ page, game }) => {
  await game.boot();
  await page.click('#hud-money');
  await expect(page.locator('#drawer-finance')).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.locator('body')).toHaveClass(/ui-hidden/);
  await expect(page.locator('.toolbar')).toBeHidden();
  await expect(page.locator('#drawer-finance')).toBeHidden();
  await expect(page.locator('#hide-ui')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('h');
  await expect(page.locator('body')).not.toHaveClass(/ui-hidden/);
  await expectClickable(page, ['[data-tool]', '#hud-money', '.info-rail .info-btn']);
  await page.click('#hide-ui');
  await expect(page.locator('.toolbar')).toBeHidden();
  await page.click('#hide-ui');
  await expect(page.locator('.toolbar')).toBeVisible();
});
