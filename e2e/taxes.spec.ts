import { test, expect } from './fixtures';
import { residentialTaxRate } from '../src/wages';

test('财政：总滑杆带动细分税率，展开后可单独调整，账本列出细分 @smoke', async ({ page, game }) => {
 await game.boot();
 await page.click('#hud-money');
 const split = page.locator('#tax-split-i');
 await expect(split).not.toHaveAttribute('open', '');
 await split.locator('summary').click();
 await split.getByLabel('农田税率').fill('4');
 await game.settled();
 await expect.poll(() => game.dc(d => d.sim.taxes.ind)).toEqual({ works: 9, tech: 9, farm: 4, forest: 9 });
 await expect(page.locator('#tax-ind-farm')).toHaveText('4%');
 await expect(page.locator('#tax-split-i-note')).toHaveText('（已细分）');
 await page.locator('[data-tax="i"]').fill('12');
 await game.settled();
 await expect.poll(() => game.dc(d => d.sim.taxes)).toMatchObject({ i: 12, ind: { works: 12, tech: 12, farm: 7, forest: 12 } });
 await expect(page.locator('#tax-ind-works')).toHaveText('12%');
 await expect(page.locator('#tax-ind-farm')).toHaveText('7%');
 const res = page.locator('#tax-split-r');
 await res.locator('summary').click();
 await res.getByLabel('宽裕税率').fill('14');
 await game.settled();
 await expect.poll(() => game.dc(d => d.sim.taxes.res)).toEqual({ poor: 9, mid: 9, rich: 14 });
 await expect(page.locator('#tax-r')).toHaveText('9 点');
 const resTiers = { poor: 9, mid: 9, rich: 14 };
 const pct = (tier: keyof typeof resTiers) => residentialTaxRate({ r: 9, c: 9, i: 12, res: resTiers }, tier)
  .toLocaleString('zh-CN', { style: 'percent', maximumFractionDigits: 2 });
 await expect(page.locator('#tax-res-mid')).toHaveText(pct('mid'));
 await expect(page.locator('#tax-res-rich')).toHaveText(pct('rich'));
 await page.click('#open-ledger');
 const ledger = page.locator('#ledger-dialog');
 await ledger.locator('[data-led-toggle="taxI"]').click();
 await expect(ledger.locator('[data-led-row="taxI"] .led-items')).toContainText('农田 7%');
 await ledger.locator('[data-led-toggle="taxR"]').click();
 await expect(ledger.locator('[data-led-row="taxR"] .led-items')).toContainText(`宽裕 ${pct('rich')}`);
});
