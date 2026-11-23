import { test, expect } from './fixtures';
import { settleBuildingCards } from './monthstats';

test('大学：新城解锁、真实公共工具建造4×4、唯一拒绝与退款、昼夜冬季和建筑卡', async ({ page, game }, info) => {
 test.setTimeout(240_000);
 await game.boot(); await page.locator('[data-speed="1"]').click();
 await expect.poll(() => game.speed()).toBe('0');
 await game.dc(d => d.setMilestone(4));
 await game.tool('service'); await page.locator('[data-size="large"]').click();
 const button = page.locator('[data-service="university"]');
 await expect(button).toBeDisabled(); await expect(button).toContainText('居民 5000 解锁');
 await game.dc(d => d.setMilestone(7)); await expect(button).toBeEnabled();
 await button.click(); await expect(page.locator('#tool-hint')).toContainText('4×4');
 await expect(page.locator('#tool-hint')).toContainText('+20%');
 const sites = await game.dc(d => {
  const out: { x: number; y: number }[] = [];
  for (let y = 100; y < 160 && out.length < 2; y++) for (let x = 100; x < 175 && out.length < 2; x++) {
   let free = true, road = false;
   for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const t = d.tile(x+i, y+j); if (!t || t.road || t.building || t.zone || t.water || !t.open) free = false;
   }
   for (let i = 0; i < 4; i++) if (d.tile(x+i, y-1)?.road || d.tile(x+i, y+4)?.road || d.tile(x-1, y+i)?.road || d.tile(x+4, y+i)?.road) road = true;
   if (free && road && out.every(p => Math.abs(p.x-x) > 5 || Math.abs(p.y-y) > 5)) out.push({ x, y });
  }
  return out;
 });
 expect(sites).toHaveLength(2); const [a, b] = sites;
 const money = (await game.state()).money;
 await page.keyboard.press('h');
 await game.look(a.x+2, a.y+2, 1.3); await game.clickTile(a.x, a.y); await game.settled();
 expect((await game.tile(a.x+3, a.y+3)).kind).toBe('university');
 expect(money-(await game.state()).money).toBe(16000); await expect(button).toContainText('已建成');
 await game.look(b.x+2, b.y+2, 1.3); await game.clickTile(b.x, b.y); await game.settled();
 await expect(page.locator('#toast')).toContainText(`已经建在 (${a.x}, ${a.y})`);
 expect((await game.tile(b.x, b.y)).kind).toBeUndefined();
 await page.keyboard.press('Control+z'); await game.settled(); expect((await game.state()).money).toBe(money);
 await game.clickTile(b.x, b.y); await game.settled(); expect((await game.tile(b.x+3, b.y+3)).kind).toBe('university');
 await settleBuildingCards(page);
 await page.keyboard.press('h'); await game.tool('select'); await game.clickTile(b.x+1, b.y+1);
 for (const text of ['大学', '4×4', '+20%', '+15%', '10 格', '¥600']) await expect(page.locator('#card-body')).toContainText(text);
 await page.screenshot({ path: info.outputPath('university-card.png') });
 await page.keyboard.press('Escape');
 for (const [name, day, time] of [['day', 10, .5], ['night', 10, .02], ['winter', 120, .5]] as const) {
  await page.evaluate(`window.dreamcity.setDay(${day}); window.dreamcity.setTime(${time})`);
  await page.screenshot({ path: info.outputPath(`university-${name}.png`) });
 }
});
