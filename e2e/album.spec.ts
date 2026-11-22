import { test, expect, expectClickable, inside, viewport, boxOf } from './fixtures';
import { readFile } from 'node:fs/promises';

// #83 part 2: growth album. Pictures are taken at milestones, kept per city in IndexedDB (not in the save), travel in a city
// file only when asked, and go with the city when it is deleted.

const keys = (page: any, prefix: string) => page.evaluate((prefix: string) => new Promise<string[]>(ok => { const r = indexedDB.open('dreamcity', 1); r.onsuccess = () => { const q = r.result.transaction('saves').objectStore('saves').getAllKeys(); q.onsuccess = () => { ok((q.result as string[]).filter(k => k.startsWith(prefix))); r.result.close(); }; }; }), prefix);
const albumKeys = (page: any) => keys(page, 'album:');
async function openCurrentAlbum(page: any, game: any) {
  await game.openSettings(); await page.click('#cities');
  await page.click('#city-list li.current [data-album]');
  await expect(page.locator('#album-dialog')).toBeVisible();
}
async function closeAll(page: any) {
  await page.click('#album-done'); await expect(page.locator('#album-dialog')).toBeHidden();
  await page.click('#welcome-close'); await expect(page.locator('#welcome')).toBeHidden();
}

test('成长相册：里程碑自动拍照，刷新后还在，可导出拼图；导出可带相册，导入后跟着新城市；删除城市时一起删掉', async ({ page, game }) => {
  test.setTimeout(420_000);
  await game.boot();
  // The demo becomes a city of 我的城市 a moment after boot (its first auto-save).
  await expect.poll(async () => (await keys(page, 'city:')).length).toBe(1);
  // The demo is already past 小村 and 小镇: put its milestone back so the next day reaches them again through the sim.
  const pop = await game.dc(d => d.sim.pop);
  expect(pop).toBeGreaterThanOrEqual(150);
  await game.dc(d => d.setMilestone(0));
  await game.page.click('[data-speed="3"]');
  await expect.poll(() => game.dc(d => d.album.shots), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await page.keyboard.press('p');
  const ms = await game.dc(d => d.album.ms);
  await test.info().attach('album-shot-ms', { body: String(ms), contentType: 'text/plain' });
  await expect.poll(async () => (await albumKeys(page)).length).toBe(1);

  await openCurrentAlbum(page, game);
  const items = page.locator('#album-list li');
  const n = await items.count();
  expect(n).toBeGreaterThanOrEqual(3);
  await expect(items.nth(0).locator('b')).toHaveText('小村');
  await expect(items.nth(1).locator('b')).toHaveText('小镇');
  await expect(items.nth(n-1)).toHaveClass(/now/);
  await expect(items.nth(n-1).locator('b')).toHaveText('现在');
  expect(await items.nth(0).locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(360);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#album-export')]);
  expect(dl.suggestedFilename()).toBe(`${await game.dc(d => d.sim.cityName)}-成长相册.png`);
  const png = await readFile(await dl.path());
  const cols = Math.min(4, n), rows = Math.ceil(n/cols);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([28+cols*(360+28), 64+28+rows*(225+46+28)]);
  await test.info().attach('collage.png', { body: png, contentType: 'image/png' });
  await closeAll(page);

  // Reload: the city comes back with its album.
  await page.reload();
  await page.waitForFunction(() => (window as any).dreamcity?.worker?.snapshots > 0);
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await expect(page.locator('#toast')).toContainText('欢迎回到');
  if (await page.locator('#event-dialog').isVisible()) await page.keyboard.press('Escape');
  // The city resumes on load; pause so a festival notice does not cover the export notes below.
  if (await game.speed() !== '0') await page.keyboard.press('p');
  await game.settled();
  await openCurrentAlbum(page, game);
  await expect(page.locator('#album-list li')).toHaveCount(n);
  const firstId = await page.getAttribute('#city-list li.current', 'data-city');
  await closeAll(page);

  // Export without the album: no album in the file. With it: the album rides along.
  await game.openSettings();
  const [plain] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  expect('album' in JSON.parse(await readFile(await plain.path(), 'utf8'))).toBe(false);
  await page.check('#export-album');
  const [full] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const file = JSON.parse(await readFile(await full.path(), 'utf8'));
  expect(file.album.map((p: any) => p.name).slice(0, 2)).toEqual(['小村', '小镇']);
  await expect(page.locator('#toast')).toContainText(`带上了 ${n-1} 张相册照片`);

  // Import it: a new city, with the album.
  await page.locator('#import-file').setInputFiles({ name: 'city.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.locator('#toast')).toContainText(`相册 ${n-1} 张也一起导入了`);
  if (await page.locator('#event-dialog').isVisible()) await page.keyboard.press('Escape');
  await openCurrentAlbum(page, game);
  await expect(page.locator('#album-list li:not(.now)')).toHaveCount(n-1);
  const secondId = await page.getAttribute('#city-list li.current', 'data-city');
  expect(secondId).not.toBe(firstId);
  await page.click('#album-done');

  // Delete the first city: its pictures go too; the imported copy keeps its own.
  await page.click(`#city-list li[data-city="${firstId}"] button:has-text("删除")`);
  await page.click('#confirm-choices button:has-text("删除")');
  await expect(page.locator(`#city-list li[data-city="${firstId}"]`)).toHaveCount(0);
  await expect.poll(() => albumKeys(page)).toEqual([`album:${secondId}`]);
  await page.click('#welcome-close');

  // A new city starts with an empty album (just 现在).
  await game.newCity();
  await openCurrentAlbum(page, game);
  await expect(page.locator('#album-list li')).toHaveCount(1);
  await expect(page.locator('#album-note')).toContainText('还没有里程碑照片');
  await closeAll(page);
});

test('成长相册对话框：四种视口内完整可点 @layout', async ({ page, game }) => {
  await game.boot();
  await openCurrentAlbum(page, game);
  const vp = viewport(page);
  const [box] = await boxOf(page, ['#album-dialog']);
  expect(inside(box, vp), JSON.stringify(box)).toBe(true);
  await expectClickable(page, ['#album-export', '#album-done', '#album-close'], 'album');
  await closeAll(page);
});
