import { test, expect, expectClickable } from './fixtures';
import { settleBuildingCards } from './monthstats';
import { clickBuildingRoof } from './building-card';

test('健康图层：信息栏按钮可见，图例和住宅卡解释医疗与环境 @layout', async ({ page, game }, info) => {
 await game.boot();
 await page.locator('[data-speed="1"]').click();
 await expect.poll(() => game.speed()).toBe('0');
 await settleBuildingCards(page);
 const button = page.locator('[data-info="layer:health"]');
 await expect(button).toBeVisible();
 await expectClickable(page, ['.rail-layers .layer-btn'], 'health layer grid fits');
 await button.click();
 await expect(button).toHaveAttribute('aria-pressed', 'true');
 await expect(page.locator('#layer-legend-name')).toHaveText('健康');
 await expect(page.locator('#layer-legend-low')).toHaveText('欠佳');
 await expect(page.locator('#layer-legend-high')).toHaveText('健康');
 await page.screenshot({ path: info.outputPath('health-layer.png') });
 await game.tool('select');
 const h = await game.dc(d => d.list().find((b: any) => b.kind === 'home'));
 expect(h, 'demo district has a residential home').toBeTruthy();
 await clickBuildingRoof(game, h);
 await expect(page.locator('#building-card')).toBeVisible();
 await page.locator('#card-body details.card-more > summary').click();
 for (const label of ['健康度', '健康因素', '污染', '噪音', '健康与收入']) await expect(page.locator('#card-body')).toContainText(label);
 await page.screenshot({ path: info.outputPath('health-card.png') });
});
