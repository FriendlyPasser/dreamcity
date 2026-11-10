import { test, expect } from './fixtures';

// #83 part 3: milestone celebration. Skippable, the camera always comes home, reduced motion keeps only the banner.

const cel = (game: any) => game.dc((d: any) => d.celebration);
const cam = (game: any) => game.dc((d: any) => d.camera);
async function reachMilestone(page: any, game: any) {
  // The demo is past 街区: put its milestone back one step so the next day passes it again through the sim.
  await game.dc((d: any) => d.setMilestone(d.sim.milestone-1));
  if (await game.speed() === '0') await page.click('[data-speed="1"]');
}
async function cityReady(page: any) {
  await page.waitForFunction(() => new Promise(ok => { const r = indexedDB.open('dreamcity', 1); r.onsuccess = () => { const q = r.result.transaction('saves').objectStore('saves').getAllKeys(); q.onsuccess = () => { ok((q.result as string[]).some(k => k.startsWith('city:'))); r.result.close(); }; }; }));
}

test('里程碑庆祝：拉远看全城再回来，窗灯和彩旗闪一下，有烟花彩纸；相册照片在镜头停住时拍；结束后镜头分毫不差', async ({ page, game }) => {
  await game.boot({ query: '?celebrate' });
  await cityReady(page);
  await page.keyboard.press('p');
  const home = await cam(game), shots = await game.dc((d: any) => d.album.shots);
  await reachMilestone(page, game);
  await expect.poll(() => game.dc((d: any) => d.celebration.moving), { timeout: 30_000 }).toBe(true);
  // Any key skips (here Esc, which does nothing else while the celebration runs).
  await page.keyboard.press('Escape');
  await expect.poll(() => cel(game).then((c: any) => c.active)).toBe(false);
  expect(await cam(game)).toEqual(home);
  expect((await cel(game)).skipped).toBe(1);
  await expect.poll(() => game.dc((d: any) => d.album.shots)).toBe(shots+1);

  await reachMilestone(page, game);
  await expect.poll(() => game.dc((d: any) => d.celebration.moving), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#banner-skip')).toBeVisible();
  const start = await cam(game);
  // Sample the run without touching anything.
  const run = await page.evaluate(() => new Promise<any>(ok => {
    const d = () => (window as any).dreamcity, seen = { phases: [] as string[], minZoom: 9, maxGlow: 0, maxLit: 0, maxSparks: 0, maxConfetti: 0, maxFlags: 0, shotsAtHoldEnd: -1 };
    const f = () => { const c = d().celebration; if (c.phase && seen.phases.at(-1) !== c.phase) { if (seen.phases.at(-1) === 'hold') seen.shotsAtHoldEnd = d().album.shots; seen.phases.push(c.phase); }
      seen.minZoom = Math.min(seen.minZoom, d().camera.zoom); seen.maxGlow = Math.max(seen.maxGlow, c.glow); seen.maxLit = Math.max(seen.maxLit, d().lit); seen.maxSparks = Math.max(seen.maxSparks, c.sparks); seen.maxConfetti = Math.max(seen.maxConfetti, c.confetti); seen.maxFlags = Math.max(seen.maxFlags, c.flags);
      if (c.active) requestAnimationFrame(f); else ok(seen); };
    requestAnimationFrame(f);
  }));
  expect(run.phases).toEqual(['out', 'hold', 'back', 'party']);
  expect(run.minZoom).toBeLessThan(start.zoom);
  expect(run.maxGlow).toBeGreaterThan(.3);
  expect(run.maxLit).toBeGreaterThan(0);
  expect(run.maxSparks).toBeGreaterThan(0);
  expect(run.maxConfetti).toBeGreaterThan(0);
  expect(run.maxFlags, 'bunting brightens and waves during the flash').toBeGreaterThan(0);
  expect(run.shotsAtHoldEnd, 'album picture taken by the end of the hold').toBe(shots+2);
  expect(await cam(game)).toEqual(home);
  await expect(page.locator('#banner-skip')).toBeHidden();
});

test('里程碑庆祝：镜头移动时点地图只跳过、不误点建筑', async ({ page, game }) => {
  await game.boot({ query: '?celebrate' });
  await cityReady(page);
  await page.keyboard.press('p');
  const home = await cam(game);
  await reachMilestone(page, game);
  await expect.poll(() => game.dc((d: any) => d.celebration.moving), { timeout: 30_000 }).toBe(true);
  await page.mouse.click(720, 450);
  expect((await cel(game)).active).toBe(false);
  expect(await cam(game)).toEqual(home);
  await expect(page.locator('#building-card')).toBeHidden();
  expect((await cel(game)).sparks + (await cel(game)).confetti).toBe(0);
});

test('减少动态效果：只有横幅，没有镜头运动和粒子；相册照片照拍', async ({ page, game }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await game.boot({ query: '?celebrate' });
  await cityReady(page);
  await page.keyboard.press('p');
  const home = await cam(game), shots = await game.dc((d: any) => d.album.shots);
  await reachMilestone(page, game);
  await expect(page.locator('#banner')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('p');
  await expect.poll(() => game.dc((d: any) => d.album.shots)).toBe(shots+1);
  const c = await cel(game);
  expect([c.count, c.sparks, c.confetti, c.glow, c.moving]).toEqual([0, 0, 0, 0, false]);
  expect(await cam(game)).toEqual(home);
});

test('节日开幕：小庆祝，只有彩纸和一朵烟花，镜头不动', async ({ page, game }) => {
  await game.boot({ query: '?celebrate' });
  await page.keyboard.press('p');
  const home = await cam(game);
  await game.dc((d: any) => d.setDay(61)); // 银杏祭 opens on day 62
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.dc((d: any) => d.celebration.count), { timeout: 30_000 }).toBeGreaterThan(0);
  const c = await cel(game);
  expect(c.size).toBe('small'); expect(c.moving).toBe(false);
  expect(await cam(game)).toEqual(home);
});
