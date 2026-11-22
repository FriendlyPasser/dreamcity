import { test, expect } from './fixtures';

// #83 part 5: growth touches. A planted tree sways and comes to rest; rising buildings land with dust and new shops flash
// their signs, within the caps; reduced motion turns all of it off.

const gr = (game: any) => game.dc((d: any) => d.growth);
async function freeTile(game: any) {
  return game.dc((d: any) => { for (let y = 100; y < 160; y++) for (let x = 100; x < 160; x++) {
    const t = d.tile(x, y); if (t.road || t.building || t.zone || t.water || !t.open) continue;
    if (d.tile(x, y-1).road || d.tile(x, y+1).road) return { x, y }; } return null; });
}

test('种树：种下的树晃一晃再停住；新楼落地扬起尘土、新店招牌亮一下，都在上限以内并散去', async ({ page, game }) => {
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  const at = await freeTile(game); expect(at, 'a free tile by a road').not.toBeNull();
  await game.look(at!.x, at!.y, 1.6);
  await game.tool('tree');
  await game.clickTile(at!.x, at!.y); await game.settled();
  expect(await game.tile(at!.x, at!.y)).toMatchObject({ kind: 'tree' });
  const g0 = await gr(game);
  expect(g0.swayed).toBe(1);
  const lean = await page.evaluate(({ x, y }) => (window as any).dreamcity.sampleTreeSway(x, y, [0, .12, .4, 1.4]), at!);
  expect(lean[0]).toBe(0);
  expect(lean[1], 'the tree sprite really leaned').toBeGreaterThan(.05);
  expect(lean[2], 'the tree sprite swung back').toBeLessThan(0);
  expect(lean[3], 'the tree sprite came to rest').toBe(0);
  expect((await gr(game)).sways).toBe(0);
  expect((await gr(game)).maxLean, 'the tree sprite really leaned').toBeGreaterThan(.05);

  await game.tool('select');
  await game.look(128, 128, 1);
  const n = await game.dc((d: any) => d.regrow(60, 0));
  expect(n).toBeGreaterThan(20);
  const seen = await page.evaluate(() => new Promise<any>(ok => { const d = () => (window as any).dreamcity, s = { rising: 0, puffs: 0, flashes: 0 }, t0 = performance.now();
    const f = () => { const g = d().growth; s.rising = Math.max(s.rising, g.rising); s.puffs = Math.max(s.puffs, g.puffs); s.flashes = Math.max(s.flashes, g.flashes); if (performance.now()-t0 < 2500) requestAnimationFrame(f); else ok(s); };
    requestAnimationFrame(f); }));
  expect(seen.rising).toBeGreaterThan(20);
  expect(seen.puffs).toBeGreaterThan(0); expect(seen.puffs).toBeLessThanOrEqual(90);
  expect(seen.flashes).toBeGreaterThan(0); expect(seen.flashes).toBeLessThanOrEqual(16);
  await expect.poll(() => gr(game).then((g: any) => [g.rising, g.puffs, g.flashes]), { timeout: 10_000 }).toEqual([0, 0, 0]);
});

test('减少动态效果：种树不晃，新楼直接出现，没有尘土和招牌闪光', async ({ page, game }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  const at = await freeTile(game); expect(at).not.toBeNull();
  await game.look(at!.x, at!.y, 1.6);
  await game.tool('tree');
  await game.clickTile(at!.x, at!.y); await game.settled();
  expect(await game.tile(at!.x, at!.y)).toMatchObject({ kind: 'tree' });
  await game.tool('select');
  expect(await game.dc((d: any) => d.regrow(60, 10))).toBe(0);
  // Let the city grow for a while: nothing rises, no dust, no flashes.
  await game.look(128, 128, 1);
  await page.click('[data-speed="3"]');
  const seen = await page.evaluate(() => new Promise<any>(ok => { const d = () => (window as any).dreamcity, s = { rising: 0, puffs: 0, flashes: 0, sways: 0 }, t0 = performance.now();
    const f = () => { const g = d().growth; for (const k of Object.keys(s)) (s as any)[k] = Math.max((s as any)[k], g[k]); if (performance.now()-t0 < 4000) requestAnimationFrame(f); else ok(s); };
    requestAnimationFrame(f); }));
  expect(seen).toEqual({ rising: 0, puffs: 0, flashes: 0, sways: 0 });
  expect((await gr(game)).swayed).toBe(0);
  expect((await gr(game)).maxLean).toBe(0);
});
