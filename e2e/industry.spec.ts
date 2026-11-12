import { test, expect, expectClickable, inside, viewport, boxOf } from './fixtures';
import { readFile } from 'node:fs/promises';

// #103 step 5: the industry panel. Opens from the 产业 entry on the info rail; one row per commodity, fully visible at every
// viewport (@layout: 1440×900, 1280×800, 960×600, 390×844); a link jumps to that commodity's supply layer.
test('产业面板：三种商品各一行，在视口内完整可见，点一格跳到对应的供应图层 @layout', async ({ page, game }) => {
  await game.boot();
  await expect.poll(() => game.dc(d => d.sim.food.want)).toBeGreaterThan(0);
  const vp = viewport(page);
  await page.click('#rail-food');
  const dlg = page.locator('#industry-dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.ind-row')).toHaveCount(3);
  await expect(dlg.locator('.ind-name')).toHaveText([/食物/, /日用品/, /电器/]);
  const [box] = await boxOf(page, ['#industry-dialog']);
  expect(inside(box, vp), `panel inside the viewport ${JSON.stringify(box)}`).toBe(true);
  expect(await dlg.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'no sideways overflow').toBe(true);
  // Fully visible: the dialog does not scroll, and every row, node and note is on screen and not covered.
  expect(await dlg.evaluate(e => e.scrollHeight <= e.clientHeight + 1), 'the whole panel fits without scrolling').toBe(true);
  await expectClickable(page, ['#industry-dialog .ind-name', '#industry-dialog .ind-node button', '#industry-close'], 'industry panel');
  const notes = await boxOf(page, ['.ind-row:nth-child(1) .ind-note', '.ind-row:nth-child(2) .ind-note', '.ind-row:nth-child(3) .ind-note']);
  for (const b of notes) expect(inside(b, vp), `${b.s} inside`).toBe(true);
  for (const node of await dlg.locator('.ind-node button').all()) expect(await node.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'node text fits its box').toBe(true);
  // 日用品 row, its processing link: the daily-goods supply layer.
  await dlg.locator('.ind-row[data-chain="daily"] .ind-node[data-stage="proc"] button').click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#layer-legend-name')).toHaveText('日用品供应');
  await page.click('#rail-food');
  await expect(dlg).toBeVisible();
  await dlg.locator('.ind-row[data-chain="appl"] .ind-name').click();
  await expect(page.locator('#layer-legend-name')).toHaveText('电器供应');
  await page.click('#rail-food');
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

test('产业面板：断了城外的路，日用品那一行标出短的一环（没有林场），点击跳到日用品供应图层', async ({ page, game }) => {
  await game.boot();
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
  // Let a day or two pass so the day's totals follow the cut.
  if (await game.speed() !== '3') await page.click('[data-speed="3"]');
  await expect.poll(() => game.dc(d => d.sim.daily.want > 0 && d.sim.daily.fed < .5), { timeout: 60_000 }).toBe(true);
  await page.click('#rail-food');
  const row = page.locator('#industry-dialog .ind-row[data-chain="daily"]');
  await expect(row).toHaveClass(/warn/);
  await expect(row.locator('.ind-node.short')).toHaveCount(1);
  await expect(row.locator('.ind-node.short[data-stage="raw"]')).toHaveCount(1);
  await expect(row.locator('.ind-note')).toContainText('木材不够：划一片林业区');
  await row.locator('.ind-note button').click();
  await expect(page.locator('#industry-dialog')).toBeHidden();
  await expect(page.locator('#layer-legend-name')).toHaveText('日用品供应');
});

test('财政抽屉：按商品列出今天的进出口，另列上月工资总额和按收入交的税', async ({ page, game }) => {
  await game.boot();
  await page.click('[data-speed="3"]');
  await expect.poll(() => game.dc(d => d.sim.day), { timeout: 90_000 }).toBeGreaterThanOrEqual(31);
  await page.click('#hud-money');
  const L = page.locator('#ledger');
  await expect(L).toContainText('进出口 · 今天');
  for (const name of ['食物 · 进', '日用品 · 进', '电器 · 进']) await expect(L).toContainText(name);
  await expect(L).toContainText('工资总额');
  await expect(L).toContainText('其中按收入交的税');
  await expect(L).toContainText('住宅税（按收入）');
});

test('建筑卡：商店写今天的营业额、利润和货从哪里来；住宅写想买和买到的', async ({ page, game }) => {
  await game.boot();
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0');
  await expect.poll(() => game.dc(d => !!d.sim.econ && d.sim.econ.turnover > 0)).toBe(true);
  await game.tool('select');
  const list = await game.dc(d => d.list());
  const read = async (kinds: string[], want: string) => {
    for (const b of list.filter((b: any) => kinds.includes(b.kind))) {
      const x = b.x+b.w-1, y = b.y+b.d-1;
      await game.look(x, y, 1.4); await game.clickTile(x, y);
      const card = await page.locator('#building-card').innerText().catch(() => '');
      if (card.includes(want)) return card;
    }
    return '';
  };
  const shop = await read(['shop'], '货从哪里来');
  expect(shop).toContain('今天营业额'); expect(shop).toContain('今天利润'); expect(shop).toMatch(/货从哪里来\s*\S+ (本地|城外)/);
  const home = await read(['home', 'highrise', 'house'], '想买');
  expect(home).toMatch(/想买 \d+ 份\/天 · 买到 \d+%/);
  expect(home).toContain('收入');
});

test('来信：产业的两种来信能在信箱里读到', async ({ page, game }) => {
  await game.boot();
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0');
  await game.dc(d => d.queueLetter('imports'));
  await game.dc(d => d.queueLetter('hiring'));
  await page.locator('[data-alert="mail"]').click();
  const dlg = page.locator('#mail-dialog');
  await expect(dlg).toBeVisible();
  const bodies = await game.dc(d => d.sim.letters.slice(-2).map((l: any) => [l.trigger, l.body]));
  expect(bodies.map((b: string[]) => b[0])).toEqual(['imports', 'hiring']);
  await dlg.locator('.mail-list button').first().click();
  await expect(page.locator('#mail-body')).not.toBeEmpty();
});
