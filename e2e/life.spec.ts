import { test, expect } from './fixtures';
import { lifeCity } from './life-city';

test('生活的小人：清晨孩子去学校、午后公园老人、减弱动态时全部停用', async ({ page, game }, info) => {
 const played = lifeCity();
 expect(played.sim.history.length).toBeGreaterThanOrEqual(12);
 expect(played.sim.yearReport!.income).toBeGreaterThan(0);
 await game.boot();
 await page.locator('#import-file').setInputFiles({ name: 'spring.json', mimeType: 'application/json', buffer: Buffer.from(played.save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('春风街区');
 await game.settled();
 const speed = await game.speed(); if (speed !== '0') await page.click(`[data-speed="${speed}"]`);
 for (let i = 0; i < 8 && await page.locator('#guide-skip').isVisible(); i++) await page.click('#guide-skip');
 await game.dc(d => d.setTime(8/24)); await game.look(124, 125, 1.7);
 await expect.poll(() => game.dc(d => d.pedestrians.child)).toBeGreaterThan(0);
 const child = await game.dc(d => d.pedestrianSpots.find((p: any) => p.kind === 'child'));
 await game.look(child.x, child.y, 3.2);
 await page.screenshot({ path: info.outputPath('morning-children.png') });
 await page.emulateMedia({ reducedMotion: 'reduce' });
 await expect.poll(() => game.dc(d => d.pedestrians.child+d.pedestrians.elder+d.pedestrians.adult)).toBe(0);
 await page.emulateMedia({ reducedMotion: 'no-preference' });
 await expect.poll(() => game.dc(d => d.pedestrians.child)).toBeGreaterThan(0);
 await game.dc(d => d.setTime(12/24)); await game.look(129, 130, 2);
 await expect.poll(() => game.dc(d => d.pedestrians.elder)).toBeGreaterThan(0);
 const elder = await game.dc(d => d.pedestrianSpots.find((p: any) => p.kind === 'elder'));
 await game.look(elder.x, elder.y, 3);
 await page.screenshot({ path: info.outputPath('park-elders.png') });
 await page.emulateMedia({ reducedMotion: 'reduce' });
 await expect.poll(() => game.dc(d => d.pedestrians.elder)).toBe(0);
});

test('年度小结与年龄口吻：真实经营十八个月的账本和老人心愿 @layout', async ({ page, game }, info) => {
 const played = lifeCity();
 await game.boot();
 await page.locator('#import-file').setInputFiles({ name: 'spring.json', mimeType: 'application/json', buffer: Buffer.from(played.save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('春风街区'); await game.settled();
 const speed = await game.speed(); if (speed !== '0') await page.click(`[data-speed="${speed}"]`);
 await page.keyboard.press('Escape');
 for (let i = 0; i < 8 && await page.locator('#guide-skip').isVisible(); i++) await page.click('#guide-skip');
 await expect(page.locator('[data-alert="yearbook"]')).toBeVisible();
 await page.screenshot({ path: info.outputPath('annual-notice.png') });
 await page.click('[data-alert="yearbook"]');
 await expect(page.locator('#pop-yearbook')).toContainText('比去年');
 expect(await game.dc(d => d.sim.yearReport.months)).toBe(12);
 expect(await game.dc(d => d.sim.yearReport.income)).toBeGreaterThan(0);
 expect(await game.dc(d => d.sim.yearReport.spend)).toBeGreaterThan(0);
 expect(await page.locator('#pop-dialog').evaluate(e => e.scrollWidth <= e.clientWidth+1)).toBe(true);
 await page.screenshot({ path: info.outputPath('annual-comparison.png') });
 await page.click('#pop-close'); await page.click('#wish-btn');
 await expect(page.locator('#wish-items')).toContainText('老人想走得近一些');
 await page.screenshot({ path: info.outputPath('elder-wish.png') });
 const elderWish = played.sim.wishes.find(w => w.kind === 'elder')!;
 await page.click(`[data-go="${elderWish.id}"]`);
 await expect(page.locator('#card-body .voice')).toContainText('住了很多年的老人');
 await page.screenshot({ path: info.outputPath('age-voice.png') });
});

test('年龄城市小事：实际经营中选中的新事件可读可回应', async ({ page, game }, info) => {
 const played = lifeCity(true);
 expect(['school_entry', 'coming_age', 'wedding', 'golden_wedding']).toContain(played.sim.pendingEvent);
 await game.boot();
 await page.locator('#import-file').setInputFiles({ name: 'event.json', mimeType: 'application/json', buffer: Buffer.from(played.save) });
 await expect(page.locator('#event-dialog')).toBeVisible();
 await expect(page.locator('#event-title')).toHaveText(/入学式|成人式|街区里的婚礼|金婚纪念/);
 await page.screenshot({ path: info.outputPath('age-event.png') });
 await page.locator('#event-choices button').first().click();
 await expect(page.locator('#event-dialog')).toBeHidden();
});
