import { test, expect, inside, viewport } from './fixtures';
import { runToDay } from './monthstats';

// #109: service panel & per-service budget sliders.
test('服务面板：开局可从信息条与财政抽屉打开，滑块独立调整预算，最缺按钮可定位 @layout', async ({ page, game }) => {
 await game.boot();
 await runToDay(page, 30);
 await expect.poll(() => game.dc(d => d.sim.pop)).toBeGreaterThan(0);

 // 1. Open from info rail (#rail-power); all seven services are reachable inside the scrolling dialog.
 await page.click('#rail-power');
 const dlg = page.locator('#service-dialog');
 await expect(dlg).toBeVisible();
 await expect(dlg.locator('.svc-row')).toHaveCount(7);
 if (viewport(page).width === 1440) await page.screenshot({ path: 'test-results/services-settled.png' });

 const vp = viewport(page);
 const box = (await dlg.boundingBox())!;
 expect(inside(box, vp), `panel inside viewport ${JSON.stringify(box)}`).toBe(true);
 expect(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'no sideways overflow').toBe(true);
 await dlg.locator('[data-svc="garbage"]').scrollIntoViewIfNeeded();
 await expect(dlg.locator('#garbage-sorting')).toBeInViewport();

 // 2. Adjusting a per-service slider in the dialog updates only that service budget.
 const polSlider = dlg.locator('.svc-row[data-svc="police"] input[type="range"]');
 await polSlider.fill('140');
 await polSlider.dispatchEvent('input');
 await expect.poll(() => game.dc(d => d.sim.budgets.police)).toBeCloseTo(1.4, 2);
 await expect.poll(() => game.dc(d => d.sim.budgets.fire)).toBeCloseTo(1.0, 2);

 // 3. Jumping to layer closes panel and activates that layer.
 await dlg.locator('.svc-row[data-svc="police"] .svc-layer').click();
 await expect(dlg).toBeHidden();
 await expect(page.locator('#layer-legend-name')).toHaveText('治安到场时间');

 // 4. Reopen panel and click an enabled worst-district locate button if present.
 await page.click('#rail-power');
 await expect(dlg).toBeVisible();
 const worstBtn = dlg.locator('.svc-worst:not([disabled])').first();
 if (await worstBtn.count()) {
  await worstBtn.click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#toast')).toContainText('服务缺口');
 } else {
  await page.click('#service-close');
  await expect(dlg).toBeHidden();
 }

 // 5. Finance drawer exposes all seven per-service budget sliders + service panel shortcut.
 await page.click('#hud-money');
 const fin = page.locator('#drawer-finance');
 await expect(fin).toBeVisible();
 await expect(fin.locator('input[data-budget]')).toHaveCount(7);
 const schoolSlider = fin.locator('input[data-budget="school"]');
 await schoolSlider.fill('80');
 await schoolSlider.dispatchEvent('input');
 await expect.poll(() => game.dc(d => d.sim.budgets.school)).toBeCloseTo(0.8, 2);
 await page.click('#open-services');
 await expect(dlg).toBeVisible();
});

test('服务统计：月内预算与分类即时生效，覆盖与垃圾统计等到结算', async ({ page, game }) => {
 await game.boot(); await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await page.click('#rail-power');
 await expect(page.locator('#service-wait')).toHaveText('首月结算后可查看');
 const slider = page.locator('[data-svc="police"] input[type="range"]');
 await slider.fill('140'); await slider.dispatchEvent('input');
 await expect.poll(() => game.dc(d => d.sim.budgets.police)).toBe(1.4);
 await runToDay(page, 30);
 const title = page.locator('#service-title');
 await expect(title).toHaveText('设施预算与覆盖 · 建城第 1 年 · 9 月');
 const metrics = () => page.locator('.svc-meta, .svc-stats, .svc-worst, #garbage-facilities').allTextContents();
 const frozen = await metrics();
 await slider.fill('80'); await slider.dispatchEvent('input');
 await expect.poll(() => game.dc(d => d.sim.budgets.police)).toBe(0.8);
 await page.locator('#garbage-sorting').check();
 await expect.poll(() => game.dc(d => d.sim.sorting)).toBe(true);
 expect(await metrics()).toEqual(frozen);
 await runToDay(page, 45); expect(await metrics()).toEqual(frozen);
 await page.keyboard.press('Escape'); await page.click('#rail-power'); expect(await metrics()).toEqual(frozen);
 await expect(slider).toHaveValue('80'); await expect(page.locator('#garbage-sorting')).toBeChecked();
 await runToDay(page, 60);
 await expect(title).toHaveText('设施预算与覆盖 · 建城第 1 年 · 10 月');
 expect(await metrics()).not.toEqual(frozen);
});
