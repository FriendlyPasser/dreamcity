import { test, expect, expectClickable } from './fixtures';
import { settleBuildingCards } from './monthstats';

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
 await game.look(h.x+h.w/2, h.y+h.d/2, 1.2);
 const vp = page.viewportSize()!;
 await page.mouse.click(vp.width/2, vp.height/2);
 await expect(page.locator('#building-card')).toBeVisible();
 await page.locator('#card-body details.card-more > summary').click();
 for (const label of ['健康度', '健康因素', '污染', '噪音', '健康与收入']) await expect(page.locator('#card-body')).toContainText(label);
 await page.screenshot({ path: info.outputPath('health-card.png') });
});
