import { test, expect } from './fixtures';
import { settleBuildingCards } from './monthstats';

// Landmarks (#78) through the 公共 tool on the demo district. The milestone is jumped with the e2e setter (the demo is far
// from 3000 residents); building, the one-per-city refusal, undo and the card go through the real tool bar and canvas.
const FIND = `d => { const free = (x, y) => { for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const t = d.tile(x+i, y+j); if (t.road || t.building || t.zone || t.water || !t.open) return false; } return true; };
 const road = (x, y) => { for (let i = 0; i < 3; i++) if (d.tile(x+i, y-1).road || d.tile(x+i, y+3).road || d.tile(x-1, y+i).road || d.tile(x+3, y+i).road) return true; return false; };
 const out = []; for (let y = 100; y < 160 && out.length < 2; y++) for (let x = 100; x < 175 && out.length < 2; x++) if (free(x, y) && road(x, y) && out.every(p => Math.abs(p.x-x) > 4 || Math.abs(p.y-y) > 4)) out.push({ x, y }); return out; }`;

test('地标：未解锁时锁定并写明条件；河港后建一座灯塔，第二座被拒，撤销退款，建筑卡写明地标', async ({ page, game }) => {
  test.setTimeout(240_000);
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  await game.tool('service');
  const lh = page.locator('[data-service="lighthouse"]');
  await expect(lh).toBeDisabled(); await expect(lh).toContainText('居民 3000 解锁');
  await expect(page.locator('[data-service="tvtower"]')).toContainText('居民 8000 解锁');

  await game.dc(d => d.setMilestone(6));
  await expect(lh).toBeEnabled(); await expect(lh).toContainText('¥12,000 · 3×3');
  await expect(page.locator('[data-service="gallery"]')).toBeDisabled();
  const spots = await page.evaluate(`(${FIND})(window.dreamcity)`) as { x: number; y: number }[];
  expect(spots.length).toBe(2);
  const [a, b] = spots;
  await lh.click();
  await expect(page.locator('#tool-hint')).toContainText('每城一座');
  await game.look(a.x+4, a.y+4, 1.6);
  const p = await game.screenOf(a.x, a.y); await page.mouse.move(p.x, p.y+6); await page.mouse.move(p.x, p.y);
  expect(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.tagName, p)).toBe('CANVAS');
  await expect(page.locator('#cost-tag')).toHaveText('河港灯塔 · ¥12,000');
  const money = (await game.state()).money;
  await game.clickTile(a.x, a.y); await game.settled();
  for (const [i, j] of [[0, 0], [2, 2], [1, 2]]) expect((await game.tile(a.x+i, a.y+j)).kind).toBe('lighthouse');
  expect(money - (await game.state()).money).toBe(12000);
  await expect(page.locator('#toast')).toContainText('河港灯塔落成了');
  await expect(lh).toContainText('已建成');

  // A second one is refused, with where the first stands.
  await game.look(b.x+4, b.y+4, 1.6);
  const q = await game.screenOf(b.x, b.y); await page.mouse.move(q.x, q.y+6); await page.mouse.move(q.x, q.y);
  expect(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.tagName, q)).toBe('CANVAS');
  await expect(page.locator('#cost-tag')).toHaveText('河港灯塔 · 每城一座，已建成');
  await game.clickTile(b.x, b.y); await game.settled();
  expect((await game.tile(b.x, b.y)).kind).toBeUndefined();
  await expect(page.locator('#toast')).toContainText(`河港灯塔每座城市只能有一座，已经建在 (${a.x}, ${a.y})`);

  // Undo the first: refunded; then it can go on the second lot.
  await page.keyboard.press('Control+z'); await game.settled();
  await expect(page.locator('#toast')).toContainText('已撤销建地标，退回 ¥12,000');
  expect((await game.tile(a.x+1, a.y+1)).kind).toBeUndefined();
  expect((await game.state()).money).toBe(money);
  await game.clickTile(b.x, b.y); await game.settled();
  expect((await game.tile(b.x+1, b.y+1)).kind).toBe('lighthouse');

  await settleBuildingCards(page);
  await game.tool('select');
  await game.clickTile(b.x+1, b.y);
  await expect(page.locator('#card-body')).toContainText('河港灯塔');
  await expect(page.locator('#card-body')).toContainText('地标');
  await expect(page.locator('#card-body')).toContainText('周边 8 格的地价与满意度');
});
