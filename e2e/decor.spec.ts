import { test, expect } from './fixtures';
import { settleBuildingCards } from './monthstats';

// Street decorations (#78 part one) through the real tool bar and canvas: the 树木 tool's options place a 花坛, a 小广场 and a
// 喷泉; each costs its price, undo takes the last back, and the card names it. Screenshots: day, night and winter, close up.
test('街景装饰：树木工具里选花坛、小广场、喷泉，扣钱、可撤销、建筑卡写明名字；白天、夜晚、冬天截图', async ({ page, game }, info) => {
  test.setTimeout(300_000);
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  // A free row of five tiles, clear in front, in the demo district (no road, building or zone), with a road nearby so it is in town.
  const at = await game.dc(d => { for (let y = 100; y < 160; y++) for (let x = 100; x < 160; x++) {
    let ok = true; for (let k = 0; k < 5 && ok; k++) { const t = d.tile(x+k, y); ok = !t.road && !t.building && !t.zone && !t.water && t.open; }
    // Nothing standing in front (larger x + y) to hide it from the camera.
    for (let j = 0; j < 4 && ok; j++) for (let i = 0; i < 8 && ok; i++) if (i+j > 0 && (j > 0 || i >= 5)) ok = !d.tile(x+i, y+j).building;
    if (ok && (d.tile(x, y-1).road || d.tile(x, y+1).road)) return { x, y }; } return null; });
  expect(at, 'a free row').not.toBeNull();
  const { x, y } = at!;
  await game.look(x+2, y, 2.2);
  await game.tool('tree');
  await expect(page.locator('#greens')).toBeVisible();
  await expect(page.locator('#greens [data-green]')).toHaveText([/银杏树/, /花坛/, /小广场/, /喷泉/]);
  await expect(page.locator('[data-green="-1"]')).toHaveAttribute('aria-pressed', 'true');

  const placeAt = async (v: number, k: number, label: string, cost: number) => {
    await page.click(`[data-green="${v}"]`);
    await expect(page.locator(`[data-green="${v}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#tool-hint')).toContainText(label);
    const p = await game.screenOf(x+k, y); await page.mouse.move(p.x, p.y+8); await page.mouse.move(p.x, p.y);
    await expect(page.locator('#cost-tag')).toHaveText(`${label} · ¥${cost}`);
    const before = (await game.state()).money;
    await game.clickTile(x+k, y); await game.settled();
    expect(await game.tile(x+k, y)).toMatchObject({ kind: 'decor', variant: v });
    expect(before - (await game.state()).money).toBe(cost);
    await expect(page.locator('#toast')).toContainText(`${label}摆好了`);
  };
  await placeAt(0, 0, '花坛', 40);
  await placeAt(1, 2, '小广场', 80);
  await placeAt(2, 4, '喷泉', 200);
  // One more fountain, then undo it: the tile is free and the money back.
  const money = (await game.state()).money;
  await game.clickTile(x+3, y); await game.settled();
  expect((await game.tile(x+3, y)).kind).toBe('decor');
  await page.keyboard.press('Control+z'); await game.settled();
  await expect(page.locator('#toast')).toContainText('已撤销摆装饰');
  expect((await game.tile(x+3, y)).kind).toBeUndefined();
  expect((await game.state()).money).toBe(money);
  // The tree option still plants a tree.
  await page.click('[data-green="-1"]');
  await game.clickTile(x+1, y); await game.settled();
  expect((await game.tile(x+1, y)).kind).toBe('tree');

  // The card names the decoration and says its line.
  await settleBuildingCards(page);
  await game.tool('select');
  await game.clickTile(x+4, y);
  await expect(page.locator('#card-body')).toContainText('喷泉');
  await expect(page.locator('#card-body')).toContainText('小喷泉');
  await page.click('#card-close');

  const shot = async (name: string) => { const b = await page.screenshot(); await info.attach(name, { body: b, contentType: 'image/png' }); return b; };
  await game.dc(d => { d.setWeather('clear'); d.setTime(.5); });
  await expect.poll(() => game.dc(d => d.night)).toBeLessThan(.05);
  const day = await shot('decor-day');
  await game.dc(d => d.setTime(.02));
  await expect.poll(() => game.dc(d => d.night)).toBeGreaterThan(.9);
  const night = await shot('decor-night');
  expect(Buffer.compare(day, night)).not.toBe(0);
  await game.dc(d => { d.setTime(.5); d.setDay(120); });
  await expect(page.locator('#clock')).toContainText('冬');
  await shot('decor-winter');
});
