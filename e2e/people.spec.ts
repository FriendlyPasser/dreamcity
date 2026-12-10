import { test, expect, inside, viewport } from './fixtures';
import { runToDay } from './monthstats';
import { analyze } from '../src/sim';
import { workAccessCity } from './work-access-city';

// #111: population dialog, 5-need happiness breakdown, and residential building card .needs-bar.
test('人口面板与建筑卡需求拆解：从信息条与左下角人口打开，完整可见，可跳图层并定位最差街区 @layout', async ({ page, game }) => {
 await game.boot();
 await runToDay(page, 30);
 await expect.poll(() => game.dc(d => d.sim.pop)).toBeGreaterThan(0);
 await page.click('[data-speed="3"]');
 await expect.poll(() => game.speed()).toBe('0');

 // 1. Open from info rail (#rail-jobs) and verify layout fits cleanly in viewport.
 await page.click('#rail-jobs');
 const dlg = page.locator('#pop-dialog');
 await expect(dlg).toBeVisible();
 await expect(dlg.locator('.pop-need')).toHaveCount(5);
 await expect(page.locator('#pop-summary')).toContainText('居民');
 await expect(page.locator('#pop-flow')).toContainText('统计月迁移');
 await expect(page.locator('#pop-flow')).toContainText('富裕程度');
 await expect(page.locator('#pop-flow .pop-wealth-line')).toContainText(/均蓄 ¥\d+\.\d/);
 const ageBox = page.locator('#pop-age');
 await expect(ageBox).toContainText('全城年龄');
 await expect(ageBox.locator('.pop-age-bar i')).toHaveCount(3);
 await expect(ageBox).toContainText('3 月 1 日');
 if (viewport(page).width === 1440) await page.screenshot({ path: 'test-results/people-settled.png' });

 const vp = viewport(page);
 const box = (await dlg.boundingBox())!;
 expect(inside(box, vp), `panel inside viewport ${JSON.stringify(box)}`).toBe(true);
 expect(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'no sideways overflow').toBe(true);
 expect(await dlg.evaluate(e => e.scrollHeight <= e.clientHeight + 1), 'panel fits without scrollbars').toBe(true);

 // 2. Layer shortcut closes dialog and activates overlay.
 await dlg.locator('.pop-need[data-need="safety"] .pop-layer').click();
 await expect(dlg).toBeHidden();
 await expect(page.locator('#layer-legend-name')).toHaveText('派出所覆盖');

 // 3. Clicking #pop in .city-pop opens #pop-dialog too.
 await page.click('#pop');
 await expect(dlg).toBeVisible();

 const worstBtn = dlg.locator('.pop-worst:not([disabled])').first();
 if (await worstBtn.count()) {
  await worstBtn.click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#toast')).toContainText('偏低的街区');
  // Clicking a low residential district locates onto a home and opens its card with 5-cell .needs-bar.
  const bar = page.locator('#building-card .needs-bar');
  if (await bar.count()) await expect(bar.locator('.need-cell')).toHaveCount(5);
 } else {
  await page.click('#pop-close');
  await expect(dlg).toBeHidden();
 }

 // 4. Age structure layer in rail shows legend with 老人多 / 儿童多.
 await page.locator('[data-info="layer:age"]').click();
 await expect(page.locator('#layer-legend')).toBeVisible();
 await expect(page.locator('#layer-legend-name')).toHaveText('年龄结构');
 await expect(page.locator('#layer-legend-low')).toHaveText('老人多');
 await expect(page.locator('#layer-legend-high')).toHaveText('儿童多');

 await page.locator('[data-info="layer:wealth"]').click();
 await expect(page.locator('#layer-legend')).toBeVisible();
 await expect(page.locator('#layer-legend-name')).toHaveText('富裕程度');
 await expect(page.locator('#layer-legend-low')).toHaveText('拮据');
 await expect(page.locator('#layer-legend-high')).toHaveText('宽裕');
 await expect(page.locator('#layer-legend-note')).toHaveText('人均积蓄');

 const card = page.locator('#building-card');
 if (await page.locator('#building-card:not([hidden])').isVisible()) await page.click('#card-close');
 const home = await game.dc(d =>
  d.list().find((b: { kind: string; x: number; y: number; w: number; d: number; wealth?: string }) => b.kind === 'home' || b.kind === 'cottage'),
 );
 expect(home, 'demo district has a residential home').toBeTruthy();
 expect(['poor', 'mid', 'rich']).toContain(home.wealth);
 const tileInfo = await game.tile(home.x, home.y);
 expect(tileInfo.wealth).toBe(home.wealth);
 expect(typeof tileInfo.savings).toBe('number');
 await game.look(home.x + home.w / 2, home.y + home.d / 2, 1.2);
 await page.mouse.click(vp.width / 2, vp.height / 2);
 await expect(card).toBeVisible();
 await page.locator('#card-body details.card-more > summary').click();
 await expect(card).toContainText('富裕程度');
 await expect(card.locator('.wealth-pill')).toHaveText(/^(拮据|小康|宽裕)$/);
});

test('人口统计：首月等待，月内与重开不变，结算后切换', async ({ page, game }) => {
 await game.boot(); await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await page.click('#rail-jobs');
 const title = page.locator('#pop-title'), summary = page.locator('#pop-summary');
 await expect(summary).toHaveText('首月结算后可查看');
 await expect(page.locator('#pop-needs')).toBeHidden();
 await runToDay(page, 30);
 await expect(title).toHaveText('居民生活得怎么样 · 建城第 1 年 · 9 月');
 const read = () => page.locator('#pop-summary, #pop-flow, #pop-age, #pop-needs').allTextContents();
 const frozen = await read();
 await runToDay(page, 45); expect(await read()).toEqual(frozen);
 await page.keyboard.press('Escape'); await page.click('#rail-jobs'); expect(await read()).toEqual(frozen);
 await runToDay(page, 60);
 await expect(title).toHaveText('居民生活得怎么样 · 建城第 1 年 · 10 月');
 const pop = await game.dc(d => d.sim.monthStats.people.pop);
 await expect(summary).toContainText(`居民 ${pop.toLocaleString('zh-CN')} 人`);
 expect(await read()).not.toEqual(frozen);
});

test('工作搬出：统计月入口定位当前住宅，改善后不再标记', async ({ page, game }) => {
 await game.boot();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 async function load(improved = false) {
  const { city, sim, save } = workAccessCity(improved);
  const e = analyze(city, sim).traffic.employment;
  expect(e.jobs).toBeGreaterThan(e.workers);
  await page.locator('#import-file').setInputFiles({ name: 'work-access.json', mimeType: 'application/json', buffer: Buffer.from(save) });
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe(sim.cityName);
  await game.settled();
 }
 await load();
 const dialog = page.locator('#pop-dialog');
 await page.click('#rail-jobs');
 const entry = dialog.locator('#pop-work-map');
 await expect(entry).toContainText(/工作 \d+ 人/);
 const monthlyCount = (await entry.innerText()).match(/工作 \d+ 人/)![0];
 const help = dialog.locator('summary.pop-work-note');
 const explanation = dialog.getByText(/统计月只记录搬出人数和原因/);
 await expect(help).toHaveText('统计月 ≠ 当前地图');
 await expect(help).toHaveAttribute('title', /不是搬出地点/);
 await expect(explanation).toBeHidden();
 await help.press('Enter');
 await expect(explanation).toBeVisible();
 await expect(help).toBeFocused();
 await runToDay(page, (await game.state()).day + 1);
 await expect(explanation).toBeVisible();
 await expect(help).toBeFocused();
 expect(await help.evaluate(el => {
  const style = getComputedStyle(el);
  const outlineBottom = el.getBoundingClientRect().bottom + parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
  const detail = el.nextElementSibling!.getBoundingClientRect();
  const wealth = document.querySelector('.pop-wealth-line')!.getBoundingClientRect();
  return el.matches(':focus-visible') && outlineBottom < detail.top && detail.bottom < wealth.top;
 })).toBe(true);
 await help.press('Space');
 await expect(explanation).toBeHidden();
 await help.click();
 await expect(explanation).toBeVisible();
 await help.click();
 await expect(explanation).toBeHidden();
 await expect(dialog.locator('.pop-work-score')).toHaveCount(0);
 await entry.click();
 await expect(dialog).toBeHidden();
 await expect(page.locator('#layer-legend-name')).toHaveText('当前就业可达性');
 await expect(page.locator('[data-work-issue="unreachable"]')).toContainText('道路到不了岗位 · 2 栋');
 await expect(page.locator('[data-work-issue="long"]')).toContainText('平均通勤超过 25 分钟 · 1 栋');
 await expect(page.locator('[data-work-issue="noVacancy"]')).toContainText('可达岗位已满或无合适空缺 · 1 栋');
 const first = await game.screenOf(70.5, 141.5);
 await page.locator('[data-work-issue="unreachable"]').click();
 const second = await game.screenOf(74.5, 141.5);
 expect(second.x).toBeCloseTo(first.x);
 expect(second.y).toBeCloseTo(first.y);
 await page.keyboard.press('e');
 await page.locator('[data-work-issue="unreachable"]').click();
 const rotated = await game.screenOf(70.5, 141.5);
 expect(await game.dc(d => d.camera.facing)).toBe(1);
 expect(rotated.x).toBeCloseTo(first.x);
 expect(rotated.y).toBeCloseTo(first.y);
 await page.keyboard.press('q');
 await page.click('#layer-return');
 await expect(page.locator('#layer-legend')).toBeHidden();

 await load(true);
 await page.click('#rail-jobs');
 await expect(dialog.locator('#pop-flow')).toContainText(monthlyCount);
 await expect(dialog.locator('.pop-work-note')).toHaveText('当前未发现就业可达性问题。');
 await expect(dialog.locator('[data-need="work"] .pop-need-head b')).toHaveText('8%');
 await expect(dialog.locator('.pop-work-score')).toHaveText('工作满意度（当前）：白百合町二丁目（34%） · 住宅税率 −66 点');
 await expect(entry).toHaveCount(0);
});
