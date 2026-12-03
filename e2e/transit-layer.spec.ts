import { test, expect, expectClickable, boxOf, inside, overlaps, viewport } from './fixtures';
import { transitLayerCity } from './transit-layer-city';

test('公共交通图层：方式覆盖与实际客流图例完整可见、开关恢复 @layout', async ({ page, game }) => {
 await game.boot();
 await expect.poll(() => game.dc(d => d.ready)).toBe(true);
 await game.settled();
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('银杏街区');
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await page.locator('#import-file').setInputFiles({ name: 'transit-layer.json', mimeType: 'application/json', buffer: Buffer.from(transitLayerCity()) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('多方式换乘·公共交通图层');
 await game.settled();
 for (let i = 0; i < 8 && await page.locator('#guide:not([hidden]) #guide-skip').isVisible(); i++) await page.click('#guide-skip');
 await page.click('#rail-bus');
 await expect(page.locator('#layer-legend-name')).toHaveText('公共交通');
 await expect(page.locator('.transit-keys span')).toHaveCount(4);
 await expect(page.locator('#transit-legend')).toContainText('地铁 · 7 格');
 await expect(page.locator('.transit-scale')).toContainText('200+');
 const boxes = await boxOf(page, ['#layer-legend', '.info-rail', '.topbar', '.toolbar']);
 expect(inside(boxes[0], viewport(page))).toBe(true);
 for (const b of boxes.slice(1)) expect(overlaps(boxes[0], b), b.s).toBe(false);
 if (await page.locator('#toast').isVisible()) { const [toast] = await boxOf(page, ['#toast']); expect(overlaps(boxes[0], toast)).toBe(false); }
 await expectClickable(page, ['#rail-bus']);
 await page.click('#rail-bus'); await expect(page.locator('#layer-legend')).toBeHidden();
 await page.click('#rail-bus'); await expect(page.locator('#transit-legend')).toBeVisible();
});
