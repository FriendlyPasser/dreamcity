import { test, expect } from './fixtures';

/** 2×2 empty lot plus a new road along its south edge, so the park is guaranteed frontage. */
async function freeLot(game: any, page: any) {
  const site = await game.dc((d: any) => {
    for (let y = 80; y < 180; y++) for (let x = 80; x < 180; x++) {
      let clear = true;
      const base = d.tile(x, y).terrain;
      for (let j = 0; j < 3 && clear; j++) for (let i = 0; i < 2; i++) {
        const t = d.tile(x + i, y + j);
        if (t.road || t.building || t.zone || t.water || !t.open || t.terrain !== base) clear = false;
      }
      if (clear) return { x, y };
    }
    return null;
  });
  if (!site) throw new Error('no free 2×2 lot by a road');
  const paved = await page.evaluate((s: { x: number; y: number }) =>
    (window as any).dreamcity.act({ t: 'road', a: { x: s.x, y: s.y + 2 }, b: { x: s.x + 1, y: s.y + 2 } }), site);
  if (!paved.ok) throw new Error(`road along the lot failed: ${paved.msg}`);
  return { x: site.x, y: site.y };
}

test('暂停时放置设施会播放长出和落地，拆除会下沉淡出并扬尘', async ({ page, game }, info) => {
  await page.clock.install();
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  const at = await freeLot(game, page);
  await game.look(at.x, at.y, 1.6);
  await game.settled();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 30_000);
  const visibleBefore = await game.dc(d => d.visible);
  const placed = await page.evaluate(p => (window as any).dreamcity.act({ t: 'service', kind: 'park', p }), at);
  expect(placed, placed.msg ?? 'park placement').toMatchObject({ ok: true });
  await page.clock.fastForward(100);
  expect(await game.dc(d => d.growth.rising)).toBeGreaterThan(0);
  await page.clock.fastForward(1200);
  const landed = await game.dc(d => d.growth);
  expect(landed.puffs).toBeGreaterThan(0);
  expect(landed.rising).toBe(0);
  await page.screenshot({ path: info.outputPath('placed-park.png') });

  const id = await page.evaluate(p => (window as any).dreamcity.tile(p.x, p.y).building, at);
  expect(id).toBeTruthy();
  const erase = await page.evaluate((bid: number) => {
    const d = (window as any).dreamcity;
    return { ok: d.act({ t: 'erase', id: bid }).ok, pose: d.departingPose(bid) };
  }, id);
  expect(erase.ok).toBe(true);
  expect(erase.pose).not.toBeNull();
  await page.clock.fastForward(150);
  const mid = await page.evaluate((bid: number) => {
    const d = (window as any).dreamcity;
    return { pose: d.departingPose(bid), landings: d.growth.landings };
  }, id);
  expect(mid.pose, 'a mid-sink frame exists').not.toBeNull();
  expect(mid.pose.alpha, 'the building fades while sinking').toBeLessThan(erase.pose.alpha);
  expect(mid.pose.y, 'the building sinks').toBeGreaterThan(erase.pose.y);
  expect(mid.landings).toBeGreaterThan(landed.landings);
  await page.clock.fastForward(150);
  expect(await game.dc(d => d.cityMotion.departing)).toBe(0);
  expect(await game.dc(d => d.visible), 'no demolished sprite remains').toBe(visibleBefore);
  expect((await game.tile(at.x, at.y)).building).toBeFalsy();
});

test('拖出的道路沿路径一格一格出现，整段在 300ms 内铺完', async ({ page, game }) => {
  await page.clock.install();
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  const stretch = await game.dc((d: any) => {
    for (let y = 100; y < 160; y++) for (let x = 100; x < 150; x++) {
      const tiles = [0, 1, 2, 3].map(i => d.tile(x + i, y));
      if (tiles.every((t: any) => !t.road && !t.building && !t.zone && !t.water && t.open)) return { x, y };
    }
    return null;
  });
  expect(stretch, 'a 4-tile clear stretch').not.toBeNull();
  const roadAt = stretch!;
  await game.look(roadAt.x + 1.5, roadAt.y, 1.6);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 30_000);
  const laid = await page.evaluate(({ x, y }) => (window as any).dreamcity.act({ t: 'road', a: { x, y }, b: { x: x + 3, y } }), roadAt);
  expect(laid, laid.msg).toMatchObject({ ok: true });
  const shown = () => page.evaluate(({ x, y }) => [0, 1, 2, 3].map(i => (window as any).dreamcity.roadShown(x + i, y) > 0), roadAt);
  await page.clock.fastForward(100);
  expect(await shown()).toEqual([true, true, false, false]);
  await page.clock.fastForward(200);
  expect(await shown()).toEqual([true, true, true, true]);
  for (let i = 0; i < 4; i++) expect((await game.tile(roadAt.x + i, roadAt.y)).road).toBeTruthy();
});

test('换季中途树上能同时看到两季；暂停会立刻切到新季节', async ({ page, game }, info) => {
  await game.boot();
  await game.dc((d: any) => { d.setDayMs([Infinity, Infinity, Infinity, Infinity]); d.setWeather('clear'); d.setTime(.5); d.setDay(0); });
  await game.look(125, 130, 1.2);
  if (await game.speed() !== '1') await page.click('[data-speed="1"]');
  await expect.poll(() => game.speed()).toBe('1');
  await game.dc((d: any) => d.setDay(270));
  await expect.poll(() => game.dc((d: any) => d.cityMotion.season != null)).toBe(true);
  await game.dc((d: any) => d.seekSeason(0.5));
  const mix = await game.dc((d: any) => {
    const trees = d.list().filter((b: any) => b.kind === 'tree').slice(0, 120).map((b: any) => d.treeSeason(b.x, b.y));
    const tiles: string[] = [];
    for (let y = 120; y < 140; y++) for (let x = 120; x < 140; x++) tiles.push(d.tileSeason(x, y));
    return { season: d.cityMotion.season, trees: [...new Set(trees)], tiles: [...new Set(tiles)] };
  });
  expect(mix.season.progress).toBeGreaterThan(0.4);
  expect(mix.season.progress).toBeLessThan(0.6);
  expect(mix.trees.length, 'trees in both seasons').toBe(2);
  expect(mix.tiles.length, 'ground snow front shows both seasons').toBe(2);
  await page.screenshot({ path: info.outputPath('season-mid-mix.png') });
  const before = await game.dc((d: any) => d.camera.x);
  await page.keyboard.down('ArrowRight');
  await expect.poll(() => game.dc((d: any) => d.camera.x)).not.toBe(before);
  await page.keyboard.up('ArrowRight');
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  await expect.poll(() => game.dc((d: any) => d.cityMotion.season)).toBe(null);
  expect(await game.dc((d: any) => d.season)).toBe('summer');
  const after = await game.dc((d: any) => {
    const trees = d.list().filter((b: any) => b.kind === 'tree').slice(0, 80).map((b: any) => d.treeSeason(b.x, b.y));
    return [...new Set(trees)];
  });
  expect(after).toEqual(['summer']);
});

test('减少动态效果：放置、拆除、铺路和换季都是瞬切', async ({ page, game }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  const at = await freeLot(game, page);
  await game.look(at.x, at.y, 1.6);
  const placed = await page.evaluate(p => (window as any).dreamcity.act({ t: 'service', kind: 'park', p }), at);
  expect(placed, placed.msg ?? 'park placement').toMatchObject({ ok: true });
  expect(await game.dc((d: any) => d.growth.rising)).toBe(0);
  const id = await page.evaluate(p => (window as any).dreamcity.tile(p.x, p.y).building, at);
  await game.tool('erase');
  await game.clickTile(at.x + 0.5, at.y + 0.5);
  await game.settled();
  expect(await page.evaluate(bid => (window as any).dreamcity.departingPose(bid), id)).toBe(null);
  expect(await game.dc((d: any) => d.cityMotion.departing)).toBe(0);
  await page.click('[data-speed="1"]');
  await game.dc((d: any) => d.setDay(270));
  expect(await game.dc((d: any) => d.cityMotion.season)).toBe(null);
  expect(await game.dc((d: any) => d.season)).toBe('summer');
});
