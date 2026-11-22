import { test, expect, inside, viewport } from './fixtures';

// #109: service panel & per-service budget sliders.
test('服务面板：开局可从信息条与财政抽屉打开，滑块独立调整预算，最缺按钮可定位 @layout', async ({ page, game }) => {
 await game.boot();
 await expect.poll(() => game.dc(d => d.sim.pop)).toBeGreaterThan(0);

 // 1. Open from info rail (#rail-power); all seven services are reachable inside the scrolling dialog.
 await page.click('#rail-power');
 const dlg = page.locator('#service-dialog');
 await expect(dlg).toBeVisible();
 await expect(dlg.locator('.svc-row')).toHaveCount(7);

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
 await expect(page.locator('#layer-legend-name')).toHaveText('派出所覆盖');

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
