import { test, expect, expectClickable, inside, viewport } from './fixtures';
import { settleBuildingCards } from './monthstats';

test('保育园：公共服务组紧邻小学，选中后网格收起、换设施可再展开 @layout', async ({ page, game }, info) => {
  await game.boot();
  await page.locator('[data-speed="1"]').click();
  await expect.poll(() => game.speed()).toBe('0');
  await game.tool('service');
  const nursery = page.locator('[data-service="nursery"]');
  await expect(nursery).toBeVisible();
  await expect(page.locator('[data-service="school"] + [data-service="nursery"]')).toHaveCount(1);
  await game.dc(d => d.setMilestone(2));
  await expect(nursery).toBeEnabled();
  await nursery.click();
  await expect(page.locator('[data-facility-group="services"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tool-hint')).toContainText('2×2');
  await expect(page.locator('#tool-hint')).toContainText('99%');
  await expect(page.locator('#services')).toBeHidden();
  await expectClickable(page, ['#services-toggle', '[data-tool]'], 'folded nursery picker');
  await game.tool('service');
  await expect(nursery).toHaveAttribute('aria-pressed', 'true');
  const panel = await page.locator('.tool-context').boundingBox();
  expect(panel && inside(panel, viewport(page)), 'whole nursery picker and hint fit').toBeTruthy();
  await expectClickable(page, ['#services [data-service]:not([hidden])', '[data-facility-group]', '[data-tool]', '#services-toggle'], 'nursery picker');
  await page.screenshot({ path: info.outputPath('nursery-picker.png') });
});

// Large facilities (#78) through the 公共 tool on the demo district. The milestone is jumped with the e2e setter (the demo is
// far from 1000 residents); the 标准 / 大型 switch, building, undo and the card go through the real tool bar and canvas.
const FIND = `d => { for (let y = 100; y < 160; y++) for (let x = 100; x < 175; x++) { let ok = true;
 for (let j = 0; j < 3 && ok; j++) for (let i = 0; i < 3 && ok; i++) { const t = d.tile(x+i, y+j); ok = !t.road && !t.building && !t.zone && !t.water && t.open; }
 if (ok && [0, 1, 2].some(i => d.tile(x+i, y-1).road || d.tile(x+i, y+3).road || d.tile(x-1, y+i).road || d.tile(x+3, y+i).road)) return { x, y }; } return null; }`;

test('保育园：临街建造、价格与托育详情，住宅显示教育与就业', async ({ page, game }, info) => {
  await game.boot();
  await page.locator('[data-speed="1"]').click();
  await expect.poll(() => game.speed()).toBe('0');
  await game.dc(d => d.setMilestone(2));
  await game.tool('service');
  await page.locator('[data-service="nursery"]').click();
  const at = await game.dc(d => {
    for (let y = 105; y < 155; y++) for (let x = 105; x < 165; x++) {
      let ok = true;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const t = d.tile(x+i, y+j); if (t.road || t.building || t.zone || t.water || !t.open) ok = false;
      }
      if (ok && [0, 1].some(i => d.tile(x+i, y-1).road || d.tile(x+i, y+2).road || d.tile(x-1, y+i).road || d.tile(x+2, y+i).road)) return { x, y };
    }
    return null;
  }) as { x: number; y: number } | null;
  expect(at).not.toBeNull();
  await game.look(at!.x+3, at!.y+3, 2);
  const p = await game.screenOf(at!.x, at!.y);
  await page.mouse.move(p.x, p.y+6); await page.mouse.move(p.x, p.y);
  await expect(page.locator('#cost-tag')).toHaveText('保育园 · ¥1,200 · 月 ¥45');
  const money = (await game.state()).money;
  await game.clickTile(at!.x, at!.y); await game.settled();
  expect((await game.tile(at!.x+1, at!.y+1)).kind).toBe('nursery');
  expect(money-(await game.state()).money).toBe(1200);
  await settleBuildingCards(page);
  await game.tool('select');
  await game.clickTile(at!.x, at!.y);
  await expect(page.locator('#card-body')).toContainText('保育园');
  await expect(page.locator('#card-body')).toContainText('最多 99%');
  await page.screenshot({ path: info.outputPath('nursery-built-card.png') });
  await page.keyboard.press('Escape');
  const home = await game.dc(d => d.list().find((b: any) => b.kind === 'home')) as { x: number; y: number };
  await game.look(home.x+3, home.y+3, 2);
  await game.clickTile(home.x, home.y);
  await page.locator('#card-body details.card-more > summary').click();
  await expect(page.locator('#card-body')).toContainText('受教育程度');
  await expect(page.locator('#card-body')).toContainText('教育与收入');
  await page.screenshot({ path: info.outputPath('education-home-card.png') });
});

test('大型设施：「大型」切换显示六种 3×3 设施，未解锁时写明条件；城区后建一所中学，撤销退款，建筑卡写明容量', async ({ page, game }) => {
  test.setTimeout(240_000);
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  await game.tool('service');
  const hs = page.locator('[data-service="highschool"]'), school = page.locator('[data-service="school"]');
  await expect(hs).toBeHidden(); await expect(school).toBeVisible();
  // Before 城区 nothing large is unlocked: no switch, the panel is as before.
  await expect(page.locator('.svc-size')).toBeHidden();
  await game.dc(d => d.setMilestone(4));
  await expect(page.locator('.svc-size')).toBeVisible();
  await page.click('[data-size="large"]');
  await expect(page.locator('[data-size="large"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(hs).toBeVisible(); await expect(school).toBeHidden();
  await expect(page.locator('[data-service="lighthouse"]')).toBeVisible();
  await expect(page.locator('[data-service="policehq"]')).toContainText('居民 2000 解锁');
  await expect(page.locator('[data-service="powerplant"]')).toContainText('居民 5000 解锁');
  await expectClickable(page, ['[data-service]:not([hidden])', '[data-size]', '[data-tool]'], 'large facility options');
  await expect(hs).toBeEnabled(); await expect(hs).toContainText('¥6,500 · 月 ¥260');
  await expect(page.locator('[data-service="policehq"]')).toBeDisabled();
  await hs.click();
  await expect(page.locator('#tool-hint')).toContainText('3×3');
  await expect(page.locator('#tool-hint')).toContainText('容量 2400 人');
  // 标准 carries the selection over to the 小学, 大型 back to the 中学.
  await game.tool('service');
  await page.click('[data-size="small"]');
  await expect(school).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-size="large"]');
  await expect(hs).toHaveAttribute('aria-pressed', 'true');

  const at = await page.evaluate(`(${FIND})(window.dreamcity)`) as { x: number; y: number } | null;
  expect(at).not.toBeNull();
  await game.look(at!.x+3, at!.y+3, 1.6);
  const p = await game.screenOf(at!.x, at!.y); await page.mouse.move(p.x, p.y+6); await page.mouse.move(p.x, p.y);
  await expect(page.locator('#cost-tag')).toHaveText('中学 · ¥6,500 · 月 ¥260');
  const money = (await game.state()).money;
  await game.clickTile(at!.x, at!.y); await game.settled();
  for (const [i, j] of [[0, 0], [2, 2], [1, 2]]) expect((await game.tile(at!.x+i, at!.y+j)).kind).toBe('highschool');
  expect(money - (await game.state()).money).toBe(6500);
  await expect(page.locator('#toast')).toContainText('中学建好了');

  await page.keyboard.press('Control+z'); await game.settled();
  await expect(page.locator('#toast')).toContainText('退回 ¥6,500');
  expect((await game.tile(at!.x+1, at!.y+1)).kind).toBeUndefined();
  expect((await game.state()).money).toBe(money);
  await game.clickTile(at!.x, at!.y); await game.settled();
  expect((await game.tile(at!.x+1, at!.y+1)).kind).toBe('highschool');

  await settleBuildingCards(page);
  await game.tool('select');
  await game.clickTile(at!.x+1, at!.y);
  await expect(page.locator('#card-body')).toContainText('中学');
  await expect(page.locator('#card-body')).toContainText('大型公共设施');
  await expect(page.locator('#card-body')).toContainText('本座容量');
  await expect(page.locator('#card-body')).toContainText('0 / 7');
  await expect(page.locator('#card-body')).toContainText('1200 人');
});
