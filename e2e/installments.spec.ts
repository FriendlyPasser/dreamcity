import { test, expect } from './fixtures';
import { createEmpty } from '../src/core';
import { newState } from '../src/sim';
import { encodeSaveFile } from '../src/savefile';

test('工程分期：放置时选择，财政抽屉记着待付款与月结利息', async ({ page, game }) => {
 await game.boot();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await game.openSettings();
 // Only prepare a quiet, unlocked reserve-funded city. Placement remains a real tool + canvas action.
 const city = createEmpty(256), sim = newState(7);
 sim.money = 60000; sim.milestone = 8; sim.day = 28;
 const save = encodeSaveFile({ city: city.serialize(), sim, savedAt: 0 });
 await page.locator('#import-file').setInputFiles({ name: 'reserve-city.json', mimeType: 'application/json', buffer: Buffer.from(save) });
 await expect.poll(async () => (await game.state()).money).toBe(60000);
 await page.keyboard.press('Escape'); await game.settled();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await game.dc(d => d.setMilestone(8)); await game.settled();
 const at = await game.dc(d => {
  for (let y = 110; y < 145; y++) for (let x = 105; x < 155; x++) {
   let free = true;
   for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const t = d.tile(x+i, y+j); if (t.road || t.building || t.water || !t.open) free = false; }
   if (free && [0, 1, 2].some(i => d.tile(x+i,y-1).road || d.tile(x+i,y+3).road || d.tile(x-1,y+i).road || d.tile(x+3,y+i).road)) return { x, y };
  }
  return null;
 }) as { x: number; y: number };
 expect(at).toBeTruthy();
 await game.look(at.x+3, at.y+3, 1.4);
 await game.tool('service');
 await page.click('[data-size="large"]');
 await page.click('[data-service="citypark"]');
 const option = page.locator('#installment-option');
 await expect(option).toBeVisible(); await expect(option).toContainText('分 12 个月付');
 await expect(option).toContainText('¥234');
 await page.check('#installment-toggle');
 const before = (await game.state()).money;
 const p = await game.screenOf(at.x, at.y); await page.mouse.move(p.x, p.y);
 await expect(page.locator('#cost-tag')).toContainText('分12个月');
 await expect(page.locator('#cost-tag')).not.toHaveClass(/bad/);
 if (process.env.FINANCE_SCREENSHOTS) await page.screenshot({ path: 'docs/finance-installments-placement.png' });
 await game.clickTile(at.x, at.y); await game.settled();
 await expect.poll(async () => (await game.tile(at.x, at.y)).kind).toBe('citypark');
 expect((await game.state()).money).toBe(before);
 await page.click('#hud-money');
 await expect(page.locator('#installment-list')).toContainText('城市公园 · 余 12 个月 · ¥2,808');
 await page.click('#hud-money');
 // Allow precisely one settlement, then freeze again; this avoids the 500ms calendar race.
 await game.dc(d => d.setDayMs([Infinity, 500, 80, 20]));
 if (await game.speed() === '0') await page.click('[data-speed="1"]');
 await page.waitForFunction(() => {
  const d = (window as any).dreamcity;
  if (d.sim.day < 30) return false;
  d.setDayMs([Infinity, Infinity, Infinity, Infinity]); return true;
 });
 await game.settled();
 await page.click('#hud-money');
 await expect(page.locator('#installment-list')).toContainText('余 11 个月 · ¥2,574');
 await expect(page.locator('#ledger')).toContainText('工程分期');
 await expect(page.locator('#ledger')).toContainText('储备金利息');
 if (process.env.FINANCE_SCREENSHOTS) {
  await page.locator('#drawer-finance .panel-body').evaluate(el => { el.scrollTop += document.querySelector('#installment-plans')!.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top - 50; });
  await page.screenshot({ path: 'docs/finance-installments-ledger.png' });
 }
 await page.click('#open-ledger');
 await expect(page.locator('[data-led-row="installments"]')).toContainText('¥234');
 await expect(page.locator('[data-led-row="reserveInterest"]')).toContainText('储备金利息');
});
