import { readFile } from 'node:fs/promises';
import { test, expect, inside, viewport } from './fixtures';

// #112 step 1: ledger modal, category drill-down sparklines, MTD, 6-month forecast, 1y/3y trends, and cash-depletion alert.
test('财政账本面板：分类明细可展开、含本月进行中与预测、1年/3年趋势切换，在四端视口内完整可见 @layout', async ({ page, game }) => {
 await game.boot();
 await page.click('[data-speed="3"]');
 await expect.poll(() => game.dc(d => d.sim.day), { timeout: 60_000 }).toBeGreaterThanOrEqual(31);
 // Open trends drawer section and toggle between 1 year / 3 years.
 await page.click('#hud-money');
 const fin = page.locator('#drawer-finance');
 await expect(fin).toBeVisible();

 await fin.locator('#trends summary').click();
 await expect(fin.locator('[data-trend-span="12"]')).toHaveAttribute('aria-pressed', 'true');
 await fin.locator('[data-trend-span="36"]').click();
 await expect(fin.locator('[data-trend-span="36"]')).toHaveAttribute('aria-pressed', 'true');
 await expect(fin.locator('#trend-note')).toContainText(/共 \d+ 个月/);

 // Open the detailed ledger dialog from finance drawer.
 await page.click('#open-ledger');
 const dlg = page.locator('#ledger-dialog');
 await expect(dlg).toBeVisible();

 const vp = viewport(page);
 const box = (await dlg.boundingBox())!;
 expect(inside(box, vp), `ledger dialog inside viewport ${JSON.stringify(box)}`).toBe(true);
 expect(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'no horizontal overflow').toBe(true);

 await expect(page.locator('#led-mtd')).toContainText('本月进行中');
 await expect(page.locator('#led-forecast')).toContainText('6 个月后预计');
 await expect(dlg.locator('.led-row')).toHaveCount(14);
 await expect(dlg.locator('.led-spark').first()).toBeVisible();

 // Expand road and utility categories to reveal specific road levels / facilities.
 const roadBtn = dlg.locator('[data-led-toggle="roads"]');
 await roadBtn.click();
 await expect(roadBtn).toHaveAttribute('aria-expanded', 'true');
 await expect(dlg.locator('[data-led-row="roads"] .led-items')).toBeVisible();
 await expect(dlg.locator('[data-led-row="roads"] .led-items')).toContainText('街道');

 const utilBtn = dlg.locator('[data-led-toggle="utility"]');
 await utilBtn.click();
 await expect(utilBtn).toHaveAttribute('aria-expanded', 'true');
 await expect(dlg.locator('[data-led-row="utility"] .led-items')).toBeVisible();

 await page.click('#ledger-close');
 await expect(dlg).toBeHidden();
});

test('财政趋势切换三年与资金见底预警：超 12 个月历史可切换，近 3 个月亏损时提醒区预警并可点击打开账本', async ({ page, game }) => {
 await game.boot();
 await page.click('[data-speed="1"]');
 await expect.poll(() => game.speed()).toBe('0');

 // Export save, craft 15 months history with recent 3-month deficit draining cash in 4 months, and import it.
 await game.openSettings();
 const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
 const raw = JSON.parse(await readFile(await dl.path(), 'utf8'));
 raw.sim.day = 450;
 raw.sim.money = 1200;
 raw.sim.history = Array.from({ length: 15 }, (_, idx) => ({
  day: 30 * (idx + 1), pop: 120, jobs: 90, employed: 80, jobless: 10, stranded: 0,
  income: 400, upkeep: idx >= 12 ? 700 : 300, money: 2000, happiness: 0.7, commute: 6,
  food: 120, fed: 1, imports: 0, exports: 0,
 }));
 await page.locator('#import-file').setInputFiles({ name: 'ledger-warn.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(raw)) });
 await page.keyboard.press('Escape');

 // Cash-depletion chip appears in #alerts and opens #ledger-dialog when clicked.
 const cashChip = page.locator('#alerts [data-alert="cash"]');
 await expect(cashChip).toBeVisible();
 await expect(cashChip).toContainText('预计 4 个月后');
 await expect(cashChip).toContainText('资金见底');
 await cashChip.click();
 await expect(page.locator('#ledger-dialog')).toBeVisible();
 await expect(page.locator('#led-forecast .led-warn')).toContainText('预计 4 个月后');
 await page.click('#ledger-close');

 // Trends span toggle switches between 12 and 15 months cleanly.
 await page.click('#hud-money');
 const fin = page.locator('#drawer-finance');
 await fin.locator('#trends summary').click();
 await expect(fin.locator('#trend-note')).toContainText('共 12 个月');
 await fin.locator('[data-trend-span="36"]').click();
 await expect(fin.locator('#trend-note')).toContainText('共 15 个月');
});
