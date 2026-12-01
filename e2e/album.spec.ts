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
  if (await page.locator('#event-dialog[open]').isVisible()) await page.keyboard.press('Escape');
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
  if (await page.locator('#event-dialog[open]').isVisible()) await page.keyboard.press('Escape');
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
  await page.click('#album-timelapse');
  await expect(page.locator('#timelapse-empty')).toContainText('每年 3 月 1 日');
  await expect(page.locator('#album-export')).toBeDisabled();
  await expect(page.locator('#album-list')).toBeHidden();
  await expectClickable(page, ['#album-timelapse', '#album-done', '#album-close'], 'empty timelapse');
  await closeAll(page);
});

test('年度延时回放：自动采集、刷新后回放并导出成长对比长图', async ({ page, game }, info) => {
  test.setTimeout(300_000);
  await game.boot();
  await expect.poll(async () => (await keys(page, 'city:')).length).toBe(1);
  if (await game.speed() !== '0') await page.keyboard.press('p');
  await expect.poll(() => game.speed()).toBe('0');
  const years = async () => page.evaluate(() => new Promise<number[]>((resolve, reject) => {
    const open = indexedDB.open('dreamcity', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const cursor = open.result.transaction('saves').objectStore('saves').openCursor(IDBKeyRange.bound('timelapse:', 'timelapse:\uffff'));
      cursor.onsuccess = () => resolve(cursor.result?.value.map((f: { day: number; image: Blob }) => f.image.type === 'image/webp' ? f.day : -1) ?? []);
      cursor.onerror = () => reject(cursor.error);
      open.result.close();
    };
  }));
  const camera = await game.dc(d => d.camera);
  for (const [i, day] of [180, 540].entries()) {
    await page.evaluate(day => (window as any).dreamcity.setDay(day-1), day);
    await game.settled();
    await game.dc(d => d.setDayMs([Infinity, 500, Infinity, Infinity]));
    await page.click('[data-speed="1"]');
    await page.waitForFunction(day => {
      const d = (window as any).dreamcity;
      if (d.sim.day < day) return false;
      d.setDayMs([Infinity, Infinity, Infinity, Infinity]);
      return true;
    }, day);
    await expect.poll(years).toEqual([180, 540].slice(0, i+1));
    await page.keyboard.press('p');
    await expect.poll(() => game.speed()).toBe('0');
  }
  expect(await game.dc(d => d.camera)).toEqual(camera);

  await page.reload();
  await expect.poll(years).toEqual([180, 540]);
  await page.waitForFunction(() => (window as any).dreamcity?.ready);
  if (await page.locator('#event-dialog[open]').isVisible()) await page.keyboard.press('Escape');
  await openCurrentAlbum(page, game);
  await page.click('#album-timelapse');
  const frame = page.locator('#timelapse-frame img'), caption = page.locator('#timelapse-caption');
  await expect(caption).toHaveText(/第 1 年.*3 月 1 日.*1 \/ 2/);
  await expect.poll(() => frame.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([480, 300]);
  const seek = page.getByRole('slider', { name: '回放进度' });
  await seek.press('End');
  await expect(caption).toHaveText(/第 2 年.*3 月 1 日.*2 \/ 2/);
  await seek.press('Home');
  await expect(page.locator('#timelapse-speed option')).toHaveCount(7);
  await page.selectOption('#timelapse-speed', '2');
  await page.click('#timelapse-play');
  await expect(page.locator('#timelapse-play')).toContainText('暂停');
  await expect(caption).toHaveText(/第 2 年.*3 月 1 日.*2 \/ 2/);
  await page.screenshot({ path: info.outputPath('album-timelapse-playing.png') });
  await page.click('#timelapse-play');
  await page.selectOption('#timelapse-speed', '8');
  await page.click('#timelapse-play');
  await expect(page.locator('#timelapse-play')).toContainText('暂停');
  await page.click('#timelapse-play');
  await expect(page.locator('#album-export')).toHaveText('导出成长对比长图');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#album-export')]);
  expect(download.suggestedFilename()).toMatch(/-成长对比\.png$/);
  const png = await readFile((await download.path())!);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1044, 466]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectClickable(page, ['#timelapse-play', '#timelapse-speed', '#album-timelapse', '#album-export', '#album-done'], 'mobile timelapse');
  await page.keyboard.press('Escape');
  await expect(page.locator('#album-dialog')).toBeHidden();
});
