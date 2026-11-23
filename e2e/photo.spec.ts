import { test, expect, expectClickable, inside, overlaps, viewport, boxOf } from './fixtures';
import { readFile } from 'node:fs/promises';

// #83 part 1: photo mode and postcards. A look only: the date and the save are the same after leaving.

const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });
async function exportSave(page: any, game: any) {
  await game.openSettings();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const g = JSON.parse(await readFile(await dl.path(), 'utf8')); delete g.savedAt;
  await page.keyboard.press('Escape');
  return JSON.stringify(g);
}

test('拍照模式：改时刻、季节、天气后退出，日期与存档完全不变；四种画幅各存一张明信片', async ({ page, game }) => {
  test.setTimeout(300_000);
  await game.boot();
  // A city name with Chinese and characters a file name cannot hold.
  await game.openSettings();
  await page.fill('#city-name', '梦城/北口"港"');
  await page.keyboard.press('Enter');
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('梦城/北口"港"');
  await page.keyboard.press('p');
  expect(await game.speed()).toBe('0');
  await game.settled();
  const before = await exportSave(page, game);
  const look = await game.dc(d => ({ day: d.sim.day, season: d.season, weather: d.weather, time: d.time, sim: JSON.stringify(d.sim) }));

  await game.openSettings();
  await page.click('#shot');
  await expect(page.locator('#photo')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/photo-mode/);
  await expect(page.locator('.toolbar')).toBeHidden();
  await page.click('[data-photo-time="night"]');
  await page.click('[data-photo-season="winter"]');
  await page.click('[data-photo-weather="snow"]');
  await expect.poll(() => game.dc(d => ({ s: d.season, w: d.weather, n: d.night > .9 }))).toEqual({ s: 'winter', w: 'snow', n: true });
  // Game keys are off in photo mode: no resume, no hide-UI toggle, no tool switch, no undo.
  for (const k of ['p', 'h', '3', 'Control+z']) await page.keyboard.press(k);
  await page.waitForTimeout(600);
  expect(await game.speed()).toBe('0');
  expect(await game.dc(d => ({ day: d.sim.day, tool: d.tool }))).toEqual({ day: look.day, tool: 'select' });
  await page.fill('#photo-note', '冬天的北口，灯都亮了');

  const sizes: Record<string, { w: number; h: number; f: { w: number; h: number } }> = {};
  for (const a of ['16:9', '4:3', '1:1', '9:16']) {
    await page.click(`[data-photo-aspect="${a}"]`);
    const f = await game.dc(d => d.photo.frame);
    const fb = (await boxOf(page, ['#photo-frame']))[0], pb = (await boxOf(page, ['#photo']))[0];
    expect(overlaps(fb, pb), `${a} frame clears the panel`).toBe(false);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#photo-save')]);
    expect(dl.suggestedFilename()).toBe('梦城_北口_港_-明信片-' + (await game.dc(d => d.photo.saved.file)).split('-明信片-')[1]);
    const png = await readFile(await dl.path());
    sizes[a] = { ...pngSize(png), f };
    await test.info().attach(`postcard-${a.replace(':', 'x')}.png`, { body: png, contentType: 'image/png' });
  }
  for (const [a, { w, h, f }] of Object.entries(sizes)) {
    expect(w, `${a} twice the frame plus border`).toBeGreaterThan(f.w*2);
    expect(h, `${a} caption band below`).toBeGreaterThan(f.h*2+40);
    const [rw, rh] = a.split(':').map(Number);
    expect(Math.abs(f.w/f.h-rw/rh)).toBeLessThan(.01);
  }

  await page.keyboard.press('Escape');
  await expect(page.locator('#photo')).toBeHidden();
  await expect(page.locator('body')).not.toHaveClass(/photo-mode/);
  await expect(page.locator('.toolbar')).toBeVisible();
  await expect.poll(() => game.dc(d => ({ season: d.season, weather: d.weather, time: d.time }))).toEqual({ season: look.season, weather: look.weather, time: look.time });
  expect(await game.speed()).toBe('0');
  expect(await game.dc(d => JSON.stringify(d.sim))).toBe(look.sim);
  expect(await exportSave(page, game)).toBe(before);
});

test('拍照模式会暂停城市，退出后按原速度继续；H 隐藏界面不变', async ({ page, game }) => {
  await game.boot();
  expect(await game.speed()).toBe('1');
  await game.openSettings();
  await page.click('#shot');
  await expect(page.locator('#photo')).toBeVisible();
  expect(await game.speed()).toBe('0');
  await game.settled();
  const day = await game.dc(d => d.sim.day);
  await page.waitForTimeout(1500);
  expect(await game.dc(d => d.sim.day)).toBe(day);
  await page.click('#photo-exit');
  expect(await game.speed()).toBe('1');
  await expect.poll(() => game.dc(d => d.sim.day)).toBeGreaterThan(day);
  await page.keyboard.press('h');
  await expect(page.locator('body')).toHaveClass(/ui-hidden/);
  await page.keyboard.press('h');
  await expect(page.locator('body')).not.toHaveClass(/ui-hidden/);
});

test('saving a postcard finishes season fades and visible ground rebuilds before capture',async({page,game})=>{
 await game.boot();
 await game.dc(d=>{d.setDayMs([Infinity,Infinity,Infinity,Infinity]);d.setTransitionMs(60000);});
 await game.openSettings();await page.click('#shot');
 await page.click('[data-photo-season="winter"]');
 await expect.poll(()=>game.dc(d=>d.transitions.buildings)).toBeGreaterThan(0);
 const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#photo-save')]);
 expect((await readFile(await dl.path())).length).toBeGreaterThan(1000);
 expect(await game.dc(d=>({season:d.season,...d.transitions,pending:d.chunks.pending}))).toEqual({season:'winter',buildings:0,ground:0,pending:false});
});

test('拍照面板：四种视口内完整可点，取景框不压面板 @layout', async ({ page, game }) => {
  await game.boot();
  await game.openSettings();
  await page.click('#shot');
  const vp = viewport(page);
  const [panel] = await boxOf(page, ['#photo']);
  expect(inside(panel, vp), `panel inside ${JSON.stringify(panel)}`).toBe(true);
  expect(await page.locator('#photo').evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await expectClickable(page, ['[data-photo-time]', '[data-photo-season]', '[data-photo-weather]', '[data-photo-aspect]', '#photo-note', '#photo-save', '#photo-exit'], 'photo panel');
  for (const a of ['16:9', '9:16']) {
    await page.click(`[data-photo-aspect="${a}"]`);
    const [f] = await boxOf(page, ['#photo-frame']);
    expect(inside(f, vp) && !overlaps(f, panel), `${a} frame ${JSON.stringify(f)}`).toBe(true);
  }
  await page.click('#photo-exit');
  await expect(page.locator('#photo')).toBeHidden();
});
