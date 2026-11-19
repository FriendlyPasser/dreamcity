import { test, expect, inside, viewport } from './fixtures';

// #111: population dialog, 5-need happiness breakdown, and residential building card .needs-bar.
test('人口面板与建筑卡需求拆解：从信息条与左下角人口打开，完整可见，可跳图层并定位最差街区 @layout', async ({ page, game }) => {
 await game.boot();
 await expect.poll(() => game.dc(d => d.sim.pop)).toBeGreaterThan(0);
 await page.click('[data-speed="1"]');
 await expect.poll(() => game.speed()).toBe('0');

 // 1. Open from info rail (#rail-jobs) and verify layout fits cleanly in viewport.
 await page.click('#rail-jobs');
 const dlg = page.locator('#pop-dialog');
 await expect(dlg).toBeVisible();
 await expect(dlg.locator('.pop-need')).toHaveCount(5);
 await expect(page.locator('#pop-summary')).toContainText('居民');
 await expect(page.locator('#pop-flow')).toContainText('本月迁移');
 await expect(page.locator('#pop-flow')).toContainText('富裕程度');
 await expect(page.locator('#pop-flow .pop-wealth-line')).toContainText(/均蓄 ¥\d+\.\d/);
 const ageBox = page.locator('#pop-age');
 await expect(ageBox).toContainText('全城年龄');
 await expect(ageBox.locator('.pop-age-bar i')).toHaveCount(3);
 await expect(ageBox).toContainText('3 月 1 日');

 const vp = viewport(page);
 const box = (await dlg.boundingBox())!;
 expect(inside(box, vp), `panel inside viewport ${JSON.stringify(box)}`).toBe(true);
 expect(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'no sideways overflow').toBe(true);
 expect(await dlg.evaluate(e => e.scrollHeight <= e.clientHeight + 1), 'panel fits without scrollbars').toBe(true);

 // 2. Layer shortcut closes dialog and activates overlay.
 await dlg.locator('.pop-need[data-need="safety"] .pop-layer').click();
 await expect(dlg).toBeHidden();
 await expect(page.locator('#layer-legend-name')).toHaveText('派出所覆盖');

 // 3. Clicking #pop in .city-pop opens #pop-dialog too (while #wish-btn stays independent).
 await page.click('#pop');
 await expect(dlg).toBeVisible();

 const worstBtn = dlg.locator('.pop-worst:not([disabled])').first();
 if (await worstBtn.count()) {
  await worstBtn.click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#toast')).toContainText('偏低的街区');
  // Clicking a low residential district locates onto a home and opens its card with 5-cell .needs-bar.
  const bar = page.locator('#building-card .needs-bar');
  if (await bar.count()) await expect(bar.locator('.need-cell')).toHaveCount(5);
 } else {
  await page.click('#pop-close');
  await expect(dlg).toBeHidden();
 }

 // 4. Age structure layer in rail shows legend with 老人多 / 儿童多.
 await page.locator('[data-info="layer:age"]').click();
 await expect(page.locator('#layer-legend')).toBeVisible();
 await expect(page.locator('#layer-legend-name')).toHaveText('年龄结构');
 await expect(page.locator('#layer-legend-low')).toHaveText('老人多');
 await expect(page.locator('#layer-legend-high')).toHaveText('儿童多');

 // 5. Wealth layer in rail shows legend with 拮据 / 宽裕 / 人均积蓄.
 await page.locator('[data-info="layer:wealth"]').click();
 await expect(page.locator('#layer-legend')).toBeVisible();
 await expect(page.locator('#layer-legend-name')).toHaveText('富裕程度');
 await expect(page.locator('#layer-legend-low')).toHaveText('拮据');
 await expect(page.locator('#layer-legend-high')).toHaveText('宽裕');
 await expect(page.locator('#layer-legend-note')).toHaveText('人均积蓄');

 // 6. Clicking a residential home opens #building-card with 富裕程度 and .wealth-pill.
 const card = page.locator('#building-card');
 if (await card.isVisible()) await page.click('#card-close');
 const home = await game.dc(d => d.list().find((b: any) => b.kind === 'home' || b.kind === 'cottage'));
 expect(home, 'demo district has a residential home').toBeTruthy();
 expect(['poor', 'mid', 'rich']).toContain(home.wealth);
 const tileInfo = await game.tile(home.x, home.y);
 expect(tileInfo.wealth).toBe(home.wealth);
 expect(typeof tileInfo.savings).toBe('number');
 await game.look(home.x + home.w / 2, home.y + home.d / 2, 1.2);
 await page.mouse.click(vp.width / 2, vp.height / 2);
 await expect(card).toBeVisible();
 await expect(card).toContainText('富裕程度');
 await expect(card.locator('.wealth-pill')).toHaveText(/^(拮据|小康|宽裕)$/);
});
