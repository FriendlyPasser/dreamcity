import { test, expect } from './fixtures';
import { readFile } from 'node:fs/promises';

// #59: the food chain's gap shows on the lot card. The demo with every shop taken out: residents cannot buy food, and an
// empty commercial lot says it is the fix.
test('空地卡：这片路网缺商店时，商业区空地写明「长出商店正好补上」', async ({ page, game }) => {
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  await game.openSettings();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const g = JSON.parse(await readFile(await dl.path(), 'utf8'));
  type B = { kind: string; x: number; y: number; w: number; d: number };
  const shops: B[] = g.city.buildings.filter((b: B) => b.kind === 'shop' || b.kind === 'mixed');
  expect(shops.length).toBeGreaterThan(0);
  g.city.buildings = g.city.buildings.filter((b: B) => b.kind !== 'shop' && b.kind !== 'mixed');
  await page.locator('#import-file').setInputFiles({ name: 'no-shops.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(g)) });
  await expect.poll(() => game.dc(d => d.buildings)).toBe(g.city.buildings.length);
  await page.keyboard.press('Escape');
  if (await game.speed() !== '0') { await page.mouse.click(720, 300); await page.keyboard.press('Space'); }
  await expect.poll(() => game.speed()).toBe('0');
  // Former shop lots that are still empty and commercial: click each (its front tile) until one is not hidden behind a
  // taller building in front, and read its card.
  await game.tool('select');
  let card = '';
  for (const b of shops) {
    const x = b.x+b.w-1, y = b.y+b.d-1, t = await game.tile(x, y);
    if (t.zone !== 2 || t.building || t.road) continue;
    await game.look(x, y, 1.2); await game.clickTile(x, y);
    card = await page.locator('#building-card').innerText().catch(() => '');
    if (card.includes('商业区 · 空地')) break;
  }
  expect(card).toContain('商业区 · 空地');
  expect(card).toContain('长出商店正好补上');
});
