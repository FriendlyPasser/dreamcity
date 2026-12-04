import { test, expect } from './fixtures';

test('财政：档位操作可撤销，节日经费与育儿补贴分别入账 @smoke', async ({ page, game }) => {
 await page.addInitScript(() => {
  const frame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => window.setTimeout(() => frame(callback), 100);
 });
 await game.boot();
 await page.click('[data-speed="1"]');
 await page.click('#hud-money');
 const policy = page.locator('#funding-policies');
 await policy.locator('summary').click();
 const fare = policy.getByLabel('公交票价');
 await expect(fare).toHaveValue('full');
 await fare.selectOption('free');
 await game.settled();
 await expect.poll(() => game.dc(d => d.sim.funding.fare)).toBe('free');
 await policy.locator('summary').focus();
 await page.keyboard.press('Control+z');
 await game.settled();
 await expect(fare).toHaveValue('full');
 await policy.getByLabel('节日经费').selectOption('high');
 await policy.getByLabel('商业').selectOption('high');
 await policy.getByLabel('育儿补贴').selectOption('high');
 await game.settled();
 await policy.locator('summary').click();
 await game.dc(d => d.setDay(25));
 await game.settled();
 await page.click('[data-speed="3"]');
 await expect.poll(() => game.dc(d => d.sim.ledger.funding?.festival ?? 0)).toBeGreaterThan(0);
 await page.click('[data-speed="3"]');
 await page.click('#hud-money');
 await page.click('#open-ledger');
 const ledger = page.locator('#ledger-dialog');
 await expect(ledger.locator('[data-led-row="funding-festival"]')).toContainText('节日经费');
 await expect(ledger.locator('[data-led-row="funding-childcare"]')).toContainText('育儿补贴');
 await ledger.locator('[data-led-toggle="funding-festival"]').click();
 await expect(ledger.locator('[data-led-row="funding-festival"] .led-items')).toContainText('按实际补贴或拨款结算');
});
