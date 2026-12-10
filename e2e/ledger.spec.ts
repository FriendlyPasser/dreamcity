import { readFile } from 'node:fs/promises';
import { test, expect, inside, viewport } from './fixtures';

// #112 step 1: ledger modal, category drill-down sparklines, MTD, 6-month forecast, 1y/3y trends, and cash-depletion alert.
test('财政账本面板：分类明细可展开、含本月进行中与预测、1年/3年趋势切换，在四端视口内完整可见 @layout @smoke', async ({ page, game }) => {
 await game.boot();
 await page.click('[data-speed="3"]');
 await page.waitForFunction(() => {
  if ((window as any).dreamcity.sim.day < 31) return false;
  document.querySelector<HTMLButtonElement>('[data-speed="3"]')!.click();
  return true;
 }, null, { timeout: 60_000 });
 await expect.poll(() => game.speed()).toBe('0');
 await game.settled();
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
 await expect(dlg.locator('.led-row')).toHaveCount(17);
 await expect(dlg.locator('[data-led-row="facilityPayroll"]')).toContainText('工资');
 await expect(dlg.locator('[data-led-row="garbage"]')).toContainText('垃圾');
 await expect(dlg.locator('[data-led-row="touristTax"]')).toContainText('游客消费');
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

test('信用金库面板：可开户借款与提前还清、实时更新账本与头寸、自由建造模式隐去金库 @layout', async ({ page, game }) => {
 await game.boot();
 await page.click('[data-speed="1"]');
 await expect.poll(() => game.speed()).toBe('0');

 // Open finance drawer and verify Credit Treasury summary entry exists.
 await page.click('#hud-money');
 const fin = page.locator('#drawer-finance');
 await expect(fin).toBeVisible();
 const tBox = fin.locator('#treasury-box');
 await expect(tBox).toBeVisible();
 await expect(fin.locator('#treasury-sum')).toContainText(/授信 ¥[\d,]+ · 在贷 0 笔/);

 // Click open-treasury to open #ledger-dialog and bring treasury into view.
 await page.click('#open-treasury');
 const dlg = page.locator('#ledger-dialog');
 await expect(dlg).toBeVisible();

 const treasury = dlg.locator('#ledger-treasury');
 await expect(treasury).toBeVisible();
 await expect(dlg.locator('#treasury-limit')).toContainText('¥');
 await expect(dlg.locator('#treasury-avail')).toContainText('¥');
 await expect(dlg.locator('#treasury-count')).toContainText('0 / 3 笔');
 await expect(dlg.locator('#treasury-loans-empty')).toBeVisible();

 const initMoney = (await game.state()).money;
 const smallBtn = dlg.locator('[data-loan-tier="small"]');
 await expect(smallBtn).toBeEnabled();
 await expect(smallBtn).toContainText('小额贷款');
 await expect(smallBtn).toContainText('+¥5,000');

 // Borrow small loan (+¥5,000). Money updates immediately.
 await smallBtn.click();
 await expect.poll(async () => (await game.state()).money).toBe(initMoney + 5_000);
 await expect(dlg.locator('#treasury-count')).toContainText('1 / 3 笔');
 await expect(dlg.locator('#treasury-loans-empty')).toBeHidden();

 const loanItem = dlg.locator('.treasury-loan-item').first();
 await expect(loanItem).toContainText('小额贷款 #1');
 await expect(loanItem).toContainText('待还 ¥5,000');
 await expect(loanItem).toContainText('剩余 12 期');

 // Early repay button is clickable.
 const repayBtn = loanItem.locator('[data-loan-repay="1"]');
 await expect(repayBtn).toBeVisible();
 await expect(repayBtn).toContainText('提前还清 ¥5,000');
 await repayBtn.click();

 // Loan is removed and money reverts back.
 await expect.poll(async () => (await game.state()).money).toBe(initMoney);
 await expect(dlg.locator('#treasury-count')).toContainText('0 / 3 笔');
 await expect(dlg.locator('#treasury-loans-empty')).toBeVisible();

 await page.click('#ledger-close');
 await expect(dlg).toBeHidden();

 // Turn into free build: verify #treasury-box is hidden and #ledger-treasury shows free notice.
 await game.openSettings();
 await page.click('#go-free');
 await page.click('#confirm-choices [data-choice="ok"]');
 await page.keyboard.press('Escape');

 await page.click('#hud-money');
 await expect(fin.locator('#treasury-box')).toBeHidden();
 await page.click('#open-ledger');
 await expect(dlg).toBeVisible();
 await expect(dlg.locator('.treasury-free')).toBeVisible();
 await expect(dlg.locator('.treasury-free')).toContainText('自由建造模式下资金不限，无需借贷。');
 await expect(dlg.locator('.treasury-content')).toBeHidden();
 await page.click('#ledger-close');
});

test('财政紧缩状态：赤字触发紧缩预警、禁发新建与新贷、预算强制上限 100%，视口无水平溢出 @layout', async ({ page, game }) => {
 await game.boot();
 await page.click('[data-speed="1"]');
 await expect.poll(() => game.speed()).toBe('0');

 // Export save and craft active austerity state with negative cash.
 await game.openSettings();
 const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
 const raw = JSON.parse(await readFile(await dl.path(), 'utf8'));
 raw.sim.money = -500;
 raw.sim.austerity = { active: true, deficitMonths: 3 };
 raw.sim.loans = [];
 await page.locator('#import-file').setInputFiles({ name: 'ledger-austerity.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(raw)) });
 await page.keyboard.press('Escape');

 // Persistent austerity warning chip appears in alerts.
 const chip = page.locator('#alerts [data-alert="austerity"]');
 await expect(chip).toBeVisible();
 await expect(chip).toContainText('⚠ 财政紧缩中');

 const vp = viewport(page);
 const chipBox = (await chip.boundingBox())!;
 expect(inside(chipBox, vp), 'austerity alert inside viewport').toBe(true);

 // Drawer budget sliders are capped to max="100".
 await page.click('#hud-money');
 const fin = page.locator('#drawer-finance');
 await expect(fin).toBeVisible();
 const finSliders = fin.locator('[data-budget]');
 const finCount = await finSliders.count();
 for (let i = 0; i < finCount; i++) {
  expect(await finSliders.nth(i).getAttribute('max')).toBe('100');
 }
 expect(await fin.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'finance drawer no horizontal overflow').toBe(true);

 // Service dialog sliders are capped to max="100".
 await page.click('#open-services');
 const svcDlg = page.locator('#service-dialog');
 await expect(svcDlg).toBeVisible();
 const svcSliders = svcDlg.locator('.svc-slider input');
 const svcCount = await svcSliders.count();
 for (let i = 0; i < svcCount; i++) {
  expect(await svcSliders.nth(i).getAttribute('max')).toBe('100');
 }
 await page.click('#service-close');

 // Clicking austerity alert opens ledger dialog and displays austerity banner.
 await chip.click();
 const dlg = page.locator('#ledger-dialog');
 await expect(dlg).toBeVisible();

 const dlgBox = (await dlg.boundingBox())!;
 expect(inside(dlgBox, vp), 'ledger dialog inside viewport').toBe(true);
 expect(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'ledger dialog no horizontal overflow').toBe(true);

 const banner = dlg.locator('.treasury-austerity');
 await expect(banner).toBeVisible();
 await expect(banner).toContainText('连续 3 个月底资金为负触发财政紧缩');

 // Loan borrowing is frozen under austerity.
 const tierBtns = dlg.locator('.treasury-tier');
 const tierCount = await tierBtns.count();
 for (let i = 0; i < tierCount; i++) {
  await expect(tierBtns.nth(i)).toBeDisabled();
 }
 await page.click('#ledger-close');

 // Construction is refused under austerity.
 await game.tool('road');
 await game.look(110, 120, 1);
 const tilePt = await game.screenOf(104, 114);
 await page.mouse.move(tilePt.x, tilePt.y);
 await expect(page.locator('#cost-tag')).toContainText('紧缩');
 await game.clickTile(104, 114);
 await expect(page.locator('#toast')).toContainText('紧缩');
});
