import { test, expect, expectClickable, inside, viewport } from './fixtures';
import { settleBuildingCards } from './monthstats';

test('图书馆切换大型设施时不会继续放置隐藏的图书馆', async ({ page, game }) => {
 await game.boot();
 await page.locator('[data-speed="1"]').click();
 await expect.poll(() => game.speed()).toBe('0');
 await game.dc(d => d.setMilestone(4));
 await game.tool('service');
 await page.locator('[data-service="library"]').click();
 await game.tool('service');
 await page.locator('[data-size="large"]').click();
 await expect(page.locator('[data-service="library"]')).toBeHidden();
 await expect(page.locator('[data-service="highschool"]')).toHaveAttribute('aria-pressed', 'true');
 await page.locator('[data-size="small"]').click();
 await expect(page.locator('[data-service="school"]')).toHaveAttribute('aria-pressed', 'true');
});

test('图书馆：公共服务选择器、实建与住宅助学卡适配四种视口 @layout', async ({ page, game }, info) => {
 await game.boot();
 await page.locator('[data-speed="1"]').click();
 await expect.poll(() => game.speed()).toBe('0');
 await game.dc(d => d.setMilestone(2));
 await game.tool('service');
 const library = page.locator('[data-service="library"]');
 await expect(library).toBeVisible(); await expect(library).toBeEnabled();
 await expect(page.locator('[data-service="nursery"] + [data-service="library"]')).toHaveCount(1);
 await library.click();
 await expect(page.locator('[data-facility-group="services"]')).toHaveAttribute('aria-pressed', 'true');
 await expect(page.locator('#tool-hint')).toContainText('教育增长最高 2×');
 await game.tool('service');
 const panel = await page.locator('.tool-context').boundingBox();
 expect(panel && inside(panel, viewport(page)), 'library picker and hint fit').toBeTruthy();
 await expectClickable(page, ['#services [data-service]:not([hidden])', '[data-facility-group]', '[data-tool]'], 'library picker');
 await page.screenshot({ path: info.outputPath('library-picker.png') });
 const site = await game.dc(d => {
  const homes = d.list().filter((b: any) => ['home', 'cottage'].includes(b.kind));
  for (const h of homes) for (let y = h.y-4; y <= h.y+4; y++) for (let x = h.x-4; x <= h.x+4; x++) {
   let ok = true;
   for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const t = d.tile(x+i, y+j); if (!t || t.road || t.building || t.zone || t.water || !t.open) ok = false;
   }
   if (ok && [0, 1].some(i => d.tile(x+i, y-1)?.road || d.tile(x+i, y+2)?.road || d.tile(x-1, y+i)?.road || d.tile(x+2, y+i)?.road)) return { x, y, home: h };
  }
  return null;
 });
 expect(site).not.toBeNull();
 if (!site) throw new Error('No street-fronting library site near a residence');
 const compact = viewport(page).width < 1100;
 if (compact) await page.keyboard.press('h');
 await game.look(site.x+3, site.y+3, 1.4);
 const p = await game.screenOf(site.x, site.y);
 await page.mouse.move(p.x, p.y+5); await page.mouse.move(p.x, p.y);
 await expect(page.locator('#cost-tag')).toHaveText('图书馆 · ¥1,500 · 月 ¥50');
 await expect(page.locator('#layer-legend-name')).toHaveText('图书馆覆盖');
 const money = (await game.state()).money;
 await game.clickTile(site.x, site.y); await game.settled();
 expect((await game.tile(site.x, site.y)).kind).toBe('library');
 expect(money-(await game.state()).money).toBe(1500);
 await settleBuildingCards(page);
 if (compact) await page.keyboard.press('h');
 await game.tool('select'); await game.look(site.x+1, site.y+1, 1.4); await game.clickTile(site.x, site.y);
 await expect(page.locator('#card-body')).toContainText('没有学校不会提高教育程度');
 await expect(page.locator('#card-body')).toContainText('最高 +2 个百分点');
 await page.screenshot({ path: info.outputPath('library-card.png') });
 await page.keyboard.press('Escape');
 await game.look(site.home.x+3, site.home.y+3, 1.4);
 await game.clickTile(site.home.x, site.home.y);
 await page.locator('#card-body details.card-more > summary').click();
 await expect(page.locator('#card-body')).toContainText('图书馆助学');
 await expect(page.locator('[data-library] details')).not.toHaveAttribute('open', '');
 await page.locator('[data-library] summary').click();
 await expect(page.locator('#card-body')).toContainText('只加快上升');
 await page.screenshot({ path: info.outputPath('library-home-card.png') });
});
