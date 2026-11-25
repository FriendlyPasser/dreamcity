import { test, expect } from './fixtures';
import { City } from '../src/core';
import { encodeSaveFile } from '../src/savefile';
import { newState } from '../src/sim';
import { FINAL_ACT } from '../src/stories';

test('finish a cross-year story, read its plaque and confirm demolition', async ({ page, game }, info) => {
 const city = new City(), sim = newState();
 const x = 127, y = 126, shop = city.place('shop', x, y)!;
 city.roads.fill(1, (y+1)*city.size, (y+2)*city.size);
 sim.cityName = '铭牌测试城'; sim.day = 451;
 sim.stories = [{ building: shop.id, started: 30, act: FINAL_ACT, days: 140, wait: 140, pending: true, choice: 0 }];
 const save = encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });

 await page.emulateMedia({ reducedMotion: 'reduce' });
 await game.boot();
 const speed = await game.speed();
 if (speed !== '0') await page.locator(`[data-speed="${speed}"]`).click();
 await page.locator('#import-file').setInputFiles({ name: 'old-shop.json', mimeType: 'application/json', buffer: Buffer.from(save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe(sim.cityName);
 await game.settled();
 await game.look(x+.5, y+.5, 1.35);
 await game.dc(d => { d.setTime(.5); d.setWeather('clear'); });
 await expect(page.locator('#confirm-title')).toHaveText(/第 4 幕，共 4 幕/);
 await expect(page.locator('#confirm-body')).toContainText('旧照片挂在墙上');
 await page.screenshot({ path: info.outputPath('story.png') });

 await page.locator('#confirm-choices [data-choice="cancel"]').click();
 await expect(page.locator('#confirm-dialog')).toBeHidden();
 await page.locator('#story-notice').click();
 await page.locator('#confirm-choices [data-choice="0"]').click();
 await game.settled();
 await game.tool('select');
 await game.clickTile(x, y);
 await expect(page.locator('.keepsake-badge')).toHaveText('老店铭牌 · 街角常明 · 建城第 2 年');
 await page.screenshot({ path: info.outputPath('plaque.png') });

 await page.locator('#story-notice').click();
 await expect(page.locator('#confirm-body')).toContainText('街角常明');
 await page.locator('#confirm-choices [data-choice="close"]').click();
 await game.tool('erase');
 await game.clickTile(x, y);
 await expect(page.locator('#confirm-title')).toHaveText('要和老店道别吗？');
 await page.locator('#confirm-choices [data-choice="cancel"]').click();
 expect((await game.tile(x, y)).kind).toBe('shop');
 await game.drag([x, y], [x+1, y]);
 await expect(page.locator('#confirm-title')).toHaveText('要和老店道别吗？');
 await page.locator('#confirm-choices [data-choice="ok"]').click();
 await game.settled();
 expect((await game.tile(x, y)).kind).toBeFalsy();
});
