import { test, expect } from './fixtures';

// Terrain and map expansion (#58), through the real welcome dialog, canvas and settings (1440×900 only).
const S = 256, C = S/2, BLOCK = 32;

test('河谷新城：水面不能建造，开局只开放中间 2×2 块；拿到名额后买下相邻地块就能建造', async ({ page, game }) => {
  test.setTimeout(300_000);
  await game.boot();
  await game.openSettings(); await page.click('#cities');
  await page.locator('input[name="new-preset"][value="valley"]').check();
  await page.click('#start-guided');
  await expect.poll(() => game.dc(d => d.land().preset)).toBe('valley');
  // #84: the mode left at its default is the usual 经营 city: real money, nothing unlocked early.
  expect(await game.dc(d => d.sim.free)).toBe(0);
  await expect(page.locator('#money')).toHaveText('¥20,000');
  expect(await game.dc(d => d.land().water)).toBeGreaterThan(S*3);
  // Paused, so money readings are not crossed by a month end.
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');

  // The avenue crosses the river on a bridge east of the start area.
  const bridge = await game.dc(d => { for (let x = 160; x < 256; x++) { const t = d.tile(x, 127); if (t.water && t.road) return x; } return -1; });
  expect(bridge, 'a bridge on the avenue').toBeGreaterThan(0);

  // A tile just outside the start area is closed: no tree, and the cost tag says why.
  const out = await game.dc(d => {
    for (let y = 116; y <= 124; y++) for (let x = 86; x <= 94; x++) {
      const t = d.tile(x, y);
      if (!t.water && !t.road && !t.kind && !t.open) return { x, y };
    }
    throw new Error('No empty dry plot west of the start blocks');
  });
  expect((await game.tile(out.x, out.y)).open).toBe(false);
  await game.look(out.x+4, out.y, 1.2);
  await game.tool('tree');
  const p = await game.screenOf(out.x, out.y); await page.mouse.move(p.x, p.y);
  await expect(page.locator('#cost-tag')).toContainText('还没开放');
  await game.clickTile(out.x, out.y); await game.settled();
  expect((await game.tile(out.x, out.y)).kind).toBeUndefined();

  // Expansion view: no claims yet at 空地; a milestone grants one.
  await game.tool('select');
  await game.openSettings();
  await expect(page.locator('#expand-note')).toContainText('扩张名额 0');
  await game.dc(d => d.setMilestone(1));
  await expect(page.locator('#expand-note')).toContainText('扩张名额 1');
  await page.click('#expand-open');
  await expect(page.locator('#expand-bar')).toBeVisible();
  await expect.poll(() => game.dc(d => d.land().expandView)).toBe(true);
  const money = (await game.state()).money;
  await page.mouse.move(p.x+3, p.y); await page.mouse.move(p.x, p.y);
  await expect(page.locator('#cost-tag')).toContainText('买下 ¥4,000');
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await expect.poll(() => game.dc(d => d.chunks.pending)).toBe(false);
  const builds = await game.dc(d => d.chunks.builds);
  await page.locator('#confirm-choices button', { hasText: '买下' }).click();
  await game.settled();
  await expect.poll(() => game.tile(out.x, out.y).then(t => t.open)).toBe(true);
  await expect(page.locator('#toast')).toHaveText('买下了一块 32×32 的新地，花费 ¥4,000。已开放 5 块。');
  // Only the bought block and the chunks next to it repaint (detail + far versions at most), never the whole map.
  await expect.poll(() => game.dc(d => d.chunks.pending)).toBe(false);
  expect((await game.dc(d => d.chunks.builds)) - builds).toBeLessThanOrEqual(18);
  expect(money - (await game.state()).money).toBe(4000);
  await expect(page.locator('#expand-text')).toContainText('扩张名额 0');
  await page.keyboard.press('Escape');
  await expect(page.locator('#expand-bar')).toBeHidden();

  // Now the tree can go there.
  await game.tool('tree');
  await game.clickTile(out.x, out.y); await game.settled();
  expect((await game.tile(out.x, out.y)).kind).toBe('tree');

  // The HUD and expansion drawer use the new milestones and their cumulative claims.
  await game.openSettings();
  await game.dc(d => d.setMilestone(8));
  await expect(page.locator('#ms-next')).toContainText('港湾都市');
  await expect(page.locator('#ms-count')).toContainText('/ 15000');
  await game.dc(d => d.setMilestone(9));
  await expect(page.locator('#ms-next')).toContainText('梦之都');
  await expect(page.locator('#ms-count')).toContainText('/ 28000');
  await expect(page.locator('#expand-note')).toContainText('扩张名额 29');
  await game.dc(d => d.setMilestone(10));
  await expect(page.locator('#ms-next')).toHaveText('所有里程碑都达成了');
  await expect(page.locator('#expand-note')).toContainText('扩张名额 59');
});

test('示例街区：小河上的桥；在水面上种树被拒绝，跨河铺路算桥的价钱', async ({ page, game }) => {
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  // The demo river near x ≈ 200: the first wet tile on a row clear of roads, and the river's width there.
  const spot = await game.dc(d => { const y = 110; for (let x = 180; x < 230; x++) if (d.tile(x, y).water) { let w = 0; while (d.tile(x+w, y).water) w++; return { x, y, w }; } return null; });
  expect(spot).not.toBeNull();
  const { x, y, w } = spot!;
  await game.look(x, y, 1.4);
  await game.tool('tree');
  const p = await game.screenOf(x+1, y); await page.mouse.move(p.x, p.y);
  await expect(page.locator('#cost-tag')).toContainText('水面');
  await game.clickTile(x+1, y); await game.settled();
  expect((await game.tile(x+1, y)).kind).toBeUndefined();
  await game.tool('road');
  let tag = '';
  await game.drag([x-2, y], [x+w+1, y], async () => { tag = await page.locator('#cost-tag').innerText(); });
  expect(tag).toContain(`含 ${w} 格桥`);
  await game.settled();
  const t = await game.tile(x+1, y); expect(t.road && t.water, 'a bridge').toBe(true);
});

test('台地新城：可跨一阶铺设坡道，混合高差拒绝建园，台地上可直接点击种树', async ({ page, game }) => {
  test.setTimeout(180_000);
  await game.boot();
  await game.openSettings(); await page.click('#cities');
  await page.locator('input[name="new-preset"][value="terrace"]').check();
  await page.click('#start-guided');
  await expect.poll(() => game.dc(d => d.land().preset)).toBe('terrace');
  expect(await game.dc(d => d.land().terrace)).toBeGreaterThan(1000);
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');

  // The seed is random, so search the start area: an empty 2×2 straddling a 1-step terrace edge for the park and the ramp,
  // and, apart from it, the nearest empty elevated tile in the middle of a flat plateau for the tree.
  const spot = await game.dc(d => {
    const free = (t: ReturnType<typeof d.tile>) => t.open && !t.water && !t.road && !t.kind;
    let edge: { x: number; y: number } | null = null;
    for (let y = 96; y < 159 && !edge; y++) for (let x = 96; x < 159 && !edge; x++) {
      const sq = [d.tile(x, y), d.tile(x + 1, y), d.tile(x, y + 1), d.tile(x + 1, y + 1)];
      if (sq.every(free) && Math.abs(sq[0].step - sq[1].step) === 1) edge = { x, y };
    }
    if (!edge) return null;
    let tree: { x: number; y: number } | null = null, best = Infinity;
    for (let y = 97; y < 159; y++) for (let x = 97; x < 159; x++) {
      const t = d.tile(x, y);
      if (!free(t) || t.step < 1 || (x >= edge.x - 1 && x <= edge.x + 2 && y >= edge.y - 1 && y <= edge.y + 2)) continue;
      let flat = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const n = d.tile(x + dx, y + dy); if (n.step !== t.step || n.water) flat = false; }
      const dist = Math.hypot(x - edge.x, y - edge.y);
      if (flat && dist < best) { best = dist; tree = { x, y }; }
    }
    return tree && { ...edge, tree };
  });
  expect(spot, 'open 1-step terrace edge and a flat elevated tile').not.toBeNull();
  const { x, y, tree } = spot!;
  await game.look(x + 0.5, y + 0.5, 1.4);

  // Building a 2×2 park straddling mixed terrace elevations is refused.
  await game.tool('service');
  await page.click('[data-service="park"]');
  await game.clickTile(x, y); await game.settled();
  expect((await game.tile(x, y)).kind).toBeUndefined();
  await expect(page.locator('#toast')).toContainText('高差');

  // Dragging a road across the 1-step terrace edge succeeds as a ramp.
  await game.tool('road');
  await game.drag([x, y], [x + 1, y]);
  await game.settled();
  expect((await game.tile(x, y)).road).toBe(true);
  expect((await game.tile(x + 1, y)).road).toBe(true);

  // Clicking on an elevated terrace tile plants a tree at the elevated tile.
  await game.tool('tree');
  await game.look(tree.x + 0.5, tree.y + 0.5, 1.4);
  await game.clickTile(tree.x, tree.y);
  await game.settled();
  expect((await game.tile(tree.x, tree.y)).kind).toBe('tree');
});
