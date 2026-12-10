import { test, expect, expectClickable, inside, viewport, boxOf } from './fixtures';
import { readFile } from 'node:fs/promises';
import { industryRows } from '../src/industry';
import { City, MAP_SIZE } from '../src/core';
import { encodeSaveFile } from '../src/savefile';
import { newState, step } from '../src/sim';
import { runToDay } from './monthstats';

test('运料货车到厂前，建筑卡显示等待，厂内产量为零', async ({ page, game }) => {
  const city = new City(MAP_SIZE), sim = newState(7), y = 124;
  sim.cityName = '到货验收';
  for (let x = 120; x <= 155; x++) city.roads[y*city.size+x] = 1;
  city.place('highrise', 126, y-2, 0, 0, { w: 2, d: 2, floors: 4 });
  city.place('farm', 126, y+1, 0, 0, { w: 2, d: 2, floors: 1 });
  city.place('home', 152, y-2, 0, 0, { w: 2, d: 2, floors: 3 });
  const mill = city.place('factory', 152, y+1, 0, 0, { w: 2, d: 2, floors: 1 })!;
  step(city, sim);
  const trip = sim.workshopFleet.trips.find(t => t.factory === mill.id && t.cargo === 'raw' && !t.unloaded)!;
  expect(trip).toBeDefined();
  const nextTile = trip.path[Math.floor(trip.position)], truckX = nextTile % city.size + .5;
  await game.boot();
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  const runningSpeed = page.locator('[data-speed][aria-pressed="true"]');
  if (await runningSpeed.count()) await runningSpeed.click();
  await game.openSettings();
  const text = encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
  await page.locator('#import-file').setInputFiles({ name: 'raw-delivery.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe(sim.cityName);
  await expect.poll(() => game.speed()).toBe('0');
  await game.tool('select');
  await game.look(mill.x+1, mill.y+1, 1.4);
  await game.clickTile(mill.x+1, mill.y+1);
  const delivery = page.locator('#building-card [data-raw-delivery]');
  await expect(delivery).toBeVisible();
  await expect(delivery).toContainText('等货车到厂');
  await expect(delivery).toContainText('已产 0');
  await expect(delivery).toContainText(/🚚.*\d+ \/ \d+/);
  expect(await game.dc(d => d.sim.food.local)).toBe(0);
  await game.look(139, y, .7);
  await expect.poll(() => page.evaluate(({ x, y }) => (window as any).dreamcity.vehicleSpots.some(
    (v: { kind: string; x: number; y: number }) => v.kind === 'truck' && Math.abs(v.x-x) <= 1 && Math.floor(v.y) === y,
  ), { x: truckX, y })).toBe(true);
  await game.dc(d => d.setDayMs([Infinity, 1500, Infinity, Infinity]));
  await page.locator('[data-speed="1"]').click();
  await page.waitForFunction(() => {
    const game = (window as any).dreamcity;
    const card = document.querySelector('#building-card [data-raw-delivery]');
    if (game.sim.food.local <= 0 || !/已产 [1-9]/.test(card?.textContent ?? '')) return false;
    game.setDayMs([Infinity, Infinity, Infinity, Infinity]);
    return true;
  }, null, { polling: 50 });
  await expect(delivery).toContainText(/已产 [1-9]/);
});

// #103 step 5: the industry panel. Opens from the 产业 entry on the info rail; one row per commodity, fully visible at every
// viewport (@layout: 1440×900, 1280×800, 960×600, 390×844); a link jumps to that commodity's supply layer.
test('产业面板：三种商品各一张流量卡，在视口内完整可见，点一格跳到对应的供应图层 @layout', async ({ page, game }) => {
  await game.boot();
  await runToDay(page, 30);
  await expect.poll(() => game.dc(d => d.sim.food.want)).toBeGreaterThan(0);
  const vp = viewport(page);
  await page.click('#rail-food');
  const dlg = page.locator('#industry-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.ind-row')).toHaveCount(3);
  await expect(dlg.locator('.ind-name')).toHaveText([/食物/, /日用品/, /电器/]);
  if (vp.width === 1440) await page.screenshot({ path: 'test-results/industry-settled.png' });
  const [box] = await boxOf(page, ['#industry-dialog']);
  expect(inside(box, vp), `panel inside the viewport ${JSON.stringify(box)}`).toBe(true);
  expect(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'no sideways overflow').toBe(true);
  // Fully visible: the dialog does not scroll, and every card and station is on screen and not covered.
  expect(await dlg.evaluate(e => e.scrollHeight <= e.clientHeight + 1), 'the whole panel fits without scrolling').toBe(true);
  await expectClickable(page, ['#industry-dialog .ind-name', '#industry-dialog .ind-node:not([hidden]) button', '#industry-close'], 'industry panel');
  await expect(dlg.locator('#industry-title')).toContainText('产业 · 建城第 1 年 · 9 月');
  await expect(dlg.locator('.ind-note, .ind-sub')).toHaveCount(0);
  const rows = await dlg.locator('.ind-row').evaluateAll(elements => elements.map(row => ({
    stations: row.querySelectorAll('.ind-node:not([data-stage="export"])').length,
    fed: row.querySelector('.ind-fed')?.textContent,
    bands: Array.from(row.querySelectorAll('.ind-band'), path => ({
      amount: path.getAttribute('data-amount'),
      geometry: path.getAttribute('d'),
    })),
  })));
  for (const { stations, fed, bands } of rows) {
    expect(stations).toBe(5);
    expect(fed).toContain('买到');
    for (const { amount, geometry } of bands) {
      expect(amount).not.toBeNull();
      expect(Number(amount)).toBeGreaterThanOrEqual(0);
      expect(geometry).toMatch(/^M .* C /);
    }
  }
  const stationButtonSizes = await dlg.locator('.ind-node:not([hidden]) button').evaluateAll(buttons => buttons.map(e => {
    const { width, height } = e.getBoundingClientRect();
    const label = e.querySelector('.ind-label')!;
    return { width, height, fits: e.scrollWidth <= e.clientWidth+1 && e.scrollHeight <= e.clientHeight+1, labelVisible: label.getClientRects().length > 0 };
  }));
  for (const size of stationButtonSizes) {
    expect(size, 'station text fits without clipping and its icon stands alone').toEqual({ width: 32, height: 32, fits: true, labelVisible: false });
  }
  if (vp.width < 600) {
    expect(await dlg.locator('.ind-label:visible, .ind-parts:visible').count()).toBe(0);
  }
  const station = await dlg.locator('[data-chain="daily"] [data-stage="proc"]').elementHandle();
  const band = await dlg.locator('[data-chain="daily"] [data-flow="stock"]').elementHandle();
  await runToDay(page, 32);
  expect(await station!.evaluate(e => e === document.querySelector('[data-chain="daily"] [data-stage="proc"]')), 'station survives live refresh').toBe(true);
  expect(await band!.evaluate(e => e === document.querySelector('[data-chain="daily"] [data-flow="stock"]')), 'ribbon survives live refresh').toBe(true);
  // 日用品 row, its processing link: the daily-goods supply layer.
  await dlg.locator('.ind-row[data-chain="daily"] .ind-node[data-stage="proc"] button').click();
  await expect(dlg.locator('.ind-detail')).toContainText('加工');
  await expect(dlg).toBeVisible();
  await dlg.locator('.ind-detail button').click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#layer-legend-name')).toHaveText('日用品供应');
  await page.mouse.move(0, 0);
  await page.locator('#rail-food').press('Enter');
  await expect(dlg).toBeVisible();
  const keyboardNode = dlg.locator('.ind-row[data-chain="daily"] .ind-node[data-stage="proc"] button');
  await keyboardNode.focus();
  await expect(dlg.locator('.ind-detail')).toContainText('加工');
  await page.keyboard.press('Enter');
  await expect(dlg).toBeHidden();
  await expect(page.locator('#layer-legend-name')).toHaveText('日用品供应');
  await page.click('#rail-food');
  await dlg.locator('.ind-row[data-chain="appl"] .ind-name').click();
  await expect(page.locator('#layer-legend-name')).toHaveText('电器供应');
  await page.click('#rail-food');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

test.describe('触屏流量详情', () => {
test.use({ hasTouch: true });
test('产业流量图：空城无假流量，自由建造的大数量保留完整数字且不溢出 @layout', async ({ page, game }) => {
  await game.boot();
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await game.newCity();
  if (await page.locator('#guide:not([hidden]) #guide-skip').isVisible()) await page.click('#guide-skip');
  // Guided starts leave the utility picker open; close it before using the rail on a phone.
  await game.tool('select');
  if (await game.speed() !== '0') await page.click(`[data-speed="${await game.speed()}"]`);
  await expect.poll(() => game.speed()).toBe('0');
  await page.click('#rail-food');
  const dlg = page.locator('#industry-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#industry-rows')).toHaveText('首月结算后可查看');
  await runToDay(page, 30);
  await expect(dlg.locator('#industry-rows')).toHaveAttribute('data-month', '30');
  const bands = await dlg.locator('.ind-band').evaluateAll(paths => paths.map(path => ({
    amount: path.getAttribute('data-amount'),
    display: getComputedStyle(path).display,
  })));
  for (const band of bands) {
    expect(band).toEqual({ amount: '0', display: 'none' });
  }
  const procWidths = await dlg.locator('[data-stage="proc"] .ind-meter i')
    .evaluateAll(meters => meters.map(meter => meter.style.width));
  expect(procWidths).toEqual(['0%', '0%', '0%']);
  await page.keyboard.press('Escape');
  await game.openSettings();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  // A valid saved-day snapshot with deliberately large balanced amounts: imports must not be sent through processing.
  const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
  const g: unknown = JSON.parse(await readFile((await dl.path())!, 'utf8'));
  if (!object(g) || !object(g.sim)) throw new Error('export did not contain a simulation');
  const sim = g.sim;
  Object.assign(sim, { free:1, money:1_000_000_000, cityName:'大数量流量校验' });
  for (const id of ['food', 'daily', 'appl']) {
    const stats = sim[id];
    if (!object(stats)) throw new Error(`missing saved ${id} totals`);
    Object.assign(stats, {
    raw: 1_500_000, rawIn: 200_000, local: 1_700_000, proc: 2_000_000, rawOut: 0,
    exported: 500_000, imported: 1_000_000, sold: 2_200_000, want: 3_000_000, need: 3_000_000,
    retail: 3_000_000, fed: 2_200_000/3_000_000,
    });
  }
  sim.monthStats = { ...(sim.monthStats as object), day: 30, industry: industryRows({ food: { stats: sim.food as any }, daily: { stats: sim.daily as any }, appl: { stats: sim.appl as any } }) };
  await page.locator('#import-file').setInputFiles({ name:'large-flow.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(g)) });
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('大数量流量校验');
  await expect(page.locator('#money')).toHaveText('不限');
  await page.click('#rail-food');
  await expect(dlg).toBeVisible();
  expect(await dlg.evaluate(e => e.scrollHeight <= e.clientHeight+1 && e.scrollWidth <= e.clientWidth+1)).toBe(true);
  const nodeDimensions = await dlg.locator('.ind-node:not([hidden]) button').evaluateAll(nodes => nodes.map(e => ({
    label: e.getAttribute('aria-label'),
    width: e.clientWidth,
    scrollWidth: e.scrollWidth,
    height: e.clientHeight,
    scrollHeight: e.scrollHeight,
  })));
  for (const dimensions of nodeDimensions) {
    expect(dimensions.scrollHeight <= dimensions.height+1 && dimensions.scrollWidth <= dimensions.width+1, `large numbers stay complete: ${JSON.stringify(dimensions)}`).toBe(true);
  }
  await expect(dlg.locator('[data-chain="food"] [data-stage="want"] button')).toHaveAttribute('aria-label', /2,200,000 \/ 3,000,000 份/);
  await expect(dlg.locator('.ind-label').first()).toBeHidden();
  await expect(dlg.locator('.ind-stages')).toContainText('居民');
  if (process.env.SHOTS174 && viewport(page).width === 1440) {
    await page.screenshot({ path:'/home/ubuntu/shots174/industry-flow.png' });
  }
  await dlg.locator('[data-chain="appl"] [data-stage="want"] button').tap();
  await expect(dlg.locator('.ind-detail')).toContainText('2,200,000 / 3,000,000');
  await expect(dlg.locator('.ind-detail')).toContainText('台');
  if (process.env.SHOTS174 && viewport(page).width === 1440) {
    await page.screenshot({ path:'/home/ubuntu/shots174/industry-detail.png' });
  }
  await expect(dlg.locator('[data-chain="food"] [data-flow="imported"]')).toHaveAttribute('data-amount','1000000');
  await expect(dlg.locator('[data-chain="food"] [data-flow="exported"]')).toHaveAttribute('data-amount','500000');
  await expect(dlg.locator('[data-chain="food"] [data-flow="gap"]')).toHaveAttribute('data-amount','800000');
  await expect(dlg.locator('.ind-note, .ind-sub')).toHaveCount(0);
  await dlg.locator('[data-chain="appl"] [data-stage="want"] button').tap();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#layer-legend-name')).toHaveText('电器供应');
});
});

test('产业面板：断了城外的路，日用品那一行标出短的一环（没有林场），点击跳到日用品供应图层', async ({ page, game }) => {
  await game.boot();
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  // The demo exported, its roads on the map edge taken out, and imported again: no road reaches the outside.
  await game.openSettings();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const g = JSON.parse(await readFile(await dl.path(), 'utf8'));
  const n = g.city.size, roads = Buffer.from(g.city.roads['$bytes'], 'base64');
  for (let i = 0; i < n; i++) for (const [x, y] of [[i, 0], [i, n-1], [0, i], [n-1, i]]) roads[y*n+x] = 0;
  g.city.roads = { '$bytes': roads.toString('base64') };
  await page.locator('#import-file').setInputFiles({ name: 'cut.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(g)) });
  await expect.poll(() => game.dc(d => { const n = d.mapSize; let k = 0; for (let i = 0; i < n; i++) for (const [x, y] of [[i, 0], [i, n-1], [0, i], [n-1, i]]) if (d.tile(x, y).road) k++; return k; })).toBe(0);
  await page.keyboard.press('Escape');
  await runToDay(page, Math.floor(g.sim.day/30)*30+30);
  await game.settled();
  await page.click('#rail-food');
  const row = page.locator('#industry-dialog .ind-row[data-chain="daily"]');
  await expect(row).toHaveClass(/warn/);
  await expect(row.locator('.ind-node.short')).toHaveCount(1);
  await expect(row.locator('.ind-node.short[data-stage="raw"]')).toHaveCount(1);
  await expect(row.locator('.ind-node.short .ind-short')).toHaveAttribute('aria-label', '原料不够');
  await expect(row.locator('.ind-node.short button')).toHaveAttribute('aria-label', /木材不够：划一片林业区/);
  await expect(row.locator('.ind-note')).toHaveCount(0);
  expect(await row.locator('.ind-node.short button').evaluate(e => e.scrollWidth <= e.clientWidth+1 && e.scrollHeight <= e.clientHeight+1), 'shortage badge must not overflow station text').toBe(true);
  await expect(row.locator('[data-flow="gap"]')).toHaveAttribute('data-amount', /[1-9]/);
  await row.locator('.ind-node.short button').click();
  await expect(page.locator('.ind-detail')).toContainText('木材不够');
  await page.locator('.ind-detail button').click();
  await expect(page.locator('#industry-dialog')).toBeHidden();
  await expect(page.locator('#layer-legend-name')).toHaveText('日用品供应');
});

test('产业统计：首月等待、月内稳定、打开时原子切换至上月', async ({ page, game }) => {
 await game.boot();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await game.newCity();
 if (await page.locator('#guide:not([hidden]) #guide-skip').isVisible()) await page.click('#guide-skip');
 await game.tool('select');
 await page.click('#rail-food');
 const rows = page.locator('#industry-rows'), title = page.locator('#industry-title');
 await expect(rows).toHaveText('首月结算后可查看');
 await page.screenshot({ path: 'test-results/industry-first-month.png' });
 await runToDay(page, 30);
 await expect(title).toHaveText('产业 · 建城第 1 年 · 9 月');
 const frozen = await rows.innerHTML();
 await runToDay(page, 45);
 expect(await rows.innerHTML()).toBe(frozen);
 await page.keyboard.press('Escape'); await page.click('#rail-food');
 expect(await rows.innerHTML()).toBe(frozen);
 await runToDay(page, 60);
 await expect(title).toHaveText('产业 · 建城第 1 年 · 10 月');
 await expect(rows).toHaveAttribute('data-month', '60');
 expect(await game.dc(d => d.sim.monthStats.day)).toBe(60);
 await page.screenshot({ path: 'test-results/monthstats-rollover.png' });
});

test('财政抽屉：按商品列出今天的进出口，另列上月工资总额和按收入交的税', async ({ page, game }) => {
  await game.boot();
  await runToDay(page, 31);
  await page.click('[data-speed="3"]');
  await expect.poll(() => game.speed()).toBe('0');
  await game.settled();
  await page.click('#hud-money');
  const L = page.locator('#ledger');
  await expect(L).toContainText('进出口 · 今天');
  for (const name of ['食物 · 进', '日用品 · 进', '电器 · 进']) await expect(L).toContainText(name);
  await expect(L).toContainText('工资总额');
  await expect(L).toContainText('其中按收入交的税');
  await expect(L).toContainText('住宅税（按收入）');
});

test('建筑卡：上月营业额、利润和供应冻结到下次月结；住宅写想买和买到的', async ({ page, game }, info) => {
  await game.boot();
  await game.dc(d => d.setDayMs([Infinity, 20, 20, 20]));
  await expect.poll(() => game.dc(d => {
    if (!d.sim.buildingMonth || d.sim.day % 30 > 10) return false;
    d.setDayMs([Infinity, Infinity, Infinity, Infinity]);
    return true;
  }), { intervals: [50] }).toBe(true);
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0');
  await game.tool('select');
  const list = await game.dc(d => d.list());
  const read = async (kinds: string[], want: string) => {
    for (const b of list.filter((b: any) => kinds.includes(b.kind))) {
      const x = b.x+b.w-1, y = b.y+b.d-1;
      await game.look(x, y, 1.4); await game.clickTile(x, y);
      await page.locator('#card-body details.card-more > summary').click();
      const card = await page.locator('#building-card').innerText().catch(() => '');
      if (card.includes(want)) return card;
    }
    return '';
  };
  const shop = await read(['shop'], '货从哪里来');
  expect(shop).toContain('上月营业额'); expect(shop).toContain('上月利润'); expect(shop).toMatch(/货从哪里来\s*\S+ (本地|城外)/);
  expect(shop).toMatch(/建城第 \d+ 年 · \d+ 月 统计/);
  const before = await page.locator('#card-body').innerHTML();
  const settledDay = await game.dc(d => d.sim.buildingMonth.day);
  const day = await game.dc(d => d.sim.day);
  await runToDay(page, day+2);
  expect(await page.locator('#card-body').innerHTML()).toBe(before);
  await game.dc(d => d.setDayMs([Infinity, 20, 20, 20]));
  await page.waitForFunction(day => {
    const d = (window as any).dreamcity;
    if (d.sim.buildingMonth.day <= day) return false;
    d.setDayMs([Infinity, Infinity, Infinity, Infinity]);
    return true;
  }, settledDay);
  await expect.poll(() => page.locator('#card-body').innerHTML()).not.toBe(before);
  await expect(page.locator('#card-body details.card-more')).toHaveAttribute('open', '');
  await expect(page.locator('#card-body')).toContainText(await game.dc(d => d.sim.buildingMonth.label));
  await page.screenshot({ path: info.outputPath('building-month.png') });
  await expect(page.locator('#card-body .reasons, #card-body .ok-line')).toHaveCount(0);
  expect(shop).not.toMatch(/空置或不生长|状态尚可/);
  const home = await read(['home', 'highrise', 'house'], '钱不够');
  await expect(page.locator('[data-good="food"] .purchase-bar')).toHaveAttribute('aria-label', /买到 \d+%.*缺货.*钱不够/);
  expect(home).toContain('收入');
  await expect(page.locator('#card-body .reasons, #card-body .ok-line')).toHaveCount(0);
  expect(home).not.toMatch(/空置或不生长|状态尚可/);
});
