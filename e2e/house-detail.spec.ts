import { test, expect } from './fixtures';
import { City } from '../src/core';
import { newState } from '../src/sim';
import { inspectBuilding, formatBuildingCard } from '../src/inspect';

test('住宅消费分段条与助学说明 @layout', async ({ page, game }, info) => {
 await game.boot();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await page.locator('[data-speed="1"]').click();
 await expect.poll(() => game.speed()).toBe('0');
 const city = new City(32), home = city.place('home', 6, 11)!;
 const report = inspectBuilding(city, newState(), null, home, undefined, { days: 30, turnover: 0, profit: 0, raw: [0, 0, 0] });
 expect(formatBuildingCard(report)).not.toContain('purchase-grid');
 expect(formatBuildingCard(report)).not.toContain('NaN');
 const row = (good: string, label: string, demand: string, bought: number, short: number, poor: number) => ({ label, value: '', share: bought, purchase: { good, demand, bought, short, poor } });
 report.food = row('food', '食物', '8份/天', 1, 0, 0);
 report.goods = [row('daily', '日用品', '4件/天', .64, 0, .36), row('appl', '电器', '1台/天', 0, 0, 1)];
 report.homeMoney = { income: 24, wages: 18, tax: 1.2 }; report.library = .6;
 const html = formatBuildingCard(report);
 await page.evaluate(html => {
  document.querySelector('#card-body')!.innerHTML = html;
  const card = document.querySelector<HTMLElement>('#building-card')!;
  card.hidden = false;
  card.querySelector('.panel-body')!.scrollTop = 0;
 }, html);
 await page.locator('#card-body details.card-more > summary').click();
 const bars = page.locator('.purchase-bar');
 await expect(bars).toHaveCount(3);
 await expect(bars.nth(0)).toHaveAttribute('aria-label', /买到 100%/);
 await expect(bars.nth(1)).toHaveAttribute('aria-label', /钱不够（买不起） 36%/);
 await expect(bars.nth(2)).toHaveAttribute('aria-label', /钱不够（买不起） 100%/);
 const sizes = await bars.evaluateAll(els => els.map(el => ({ x: el.getBoundingClientRect().x, w: el.getBoundingClientRect().width })));
 expect(sizes.every(s => s.x === sizes[0].x && s.w === sizes[0].w)).toBe(true);
 for (const [good, seg, width] of [['food', 'bought', '100%'], ['daily', 'poor', '36%'], ['appl', 'poor', '100%']]) {
  await expect(page.locator(`[data-good="${good}"] [data-seg="${seg}"]`)).toHaveAttribute('style', `width:${width}`);
 }
 expect(await page.locator('#building-card .panel-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
 const details = page.locator('[data-library] details');
 await expect(details).not.toHaveAttribute('open', '');
 await page.locator('.purchase-grid').scrollIntoViewIfNeeded();
 await page.screenshot({ path: info.outputPath('house-detail.png') });
 await page.locator('[data-library]').scrollIntoViewIfNeeded();
 await page.screenshot({ path: info.outputPath('house-library.png') });
 await page.locator('[data-library] summary').click();
 await expect(details).toHaveAttribute('open', '');
 await expect(details).toContainText('只加快上升');
 // A stock shortage must remain a different segment from insufficient money.
 report.goods[0].purchase!.short = .2; report.goods[0].purchase!.bought = .44;
 expect(formatBuildingCard(report)).toContain('缺货（买不到） 20%');
});
