import { test, expect } from './fixtures';

// Seasonal festivals and city-event traces (#82, part two). The demo opens on 1 September; 银杏祭 runs days 62–68.
test('节庆：日期旁倒计时，节日当天挂灯笼摆屋台，夜里放烟花，结束时有一句小结', async ({ page, game }) => {
  await game.boot();
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0');
  const chip = page.locator('#fest');
  await expect(chip).toHaveText(/^银杏祭 · 还有 \d+ 天$/);
  await game.dc(d => d.setDay(56));
  await expect(chip).toHaveText('银杏祭 · 还有 6 天');
  await expect(chip).toHaveClass(/soon/);
  await expect.poll(() => game.dc(d => d.festive.pieces)).toBe(0);
  await game.dc(d => { d.setDay(63); d.look(132, 128, 1.6); });
  await expect(chip).toHaveText('银杏祭 · 第 2 天');
  await expect(chip).toHaveClass(/on/);
  await expect.poll(() => game.dc(d => d.festival)).toBe('ginkgo');
  await expect.poll(() => game.dc(d => d.festive.pieces)).toBeGreaterThan(5);
  expect(await chip.getAttribute('title')).toContain('银杏树');
  // Hold the worker calendar while the independent, frame-driven visual clock runs.
  // In e2e a sim day is only 500 ms; the festival can end before a firework's first .5 s of animation.
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  // Night: fireworks go up while the game runs.
  await game.dc(d => { d.setWeather('clear'); d.setTime(.03); });
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.dc(d => d.festive.bursts), { timeout: 10_000 }).toBeGreaterThan(0);
  await expect.poll(() => game.dc(d => d.festive.crowd)).toBeGreaterThan(.3);
  expect(await game.dc(d => d.sim.day)).toBe(63);
  // The last day ends with the summary; then the decorations come down.
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0');
  await game.dc(d => { d.setDay(68); d.setDayMs([Infinity, 500, 80, 20]); });
  await game.settled();
  await page.click('[data-speed="1"]');
  await expect(page.locator('#toast')).toContainText('今年的银杏祭来了', { timeout: 20_000 });
  await expect(page.locator('#toast')).toContainText('这是城里第一次办');
  await expect.poll(() => game.dc(d => d.festival), { timeout: 10_000 }).toBe(null);
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.dc(d => d.festive.pieces)).toBe(0);
  await expect.poll(() => game.dc(d => d.festive.crowd)).toBe(0);
  expect(await game.dc(d => d.sim.festLast[3])).toBeGreaterThan(0);
});

test('节庆：系统设置「减少动态效果」时不放烟花', async ({ page, game }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await game.boot();
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0');
  await game.dc(d => { d.setWeather('clear'); d.setDay(62); d.setTime(.03); d.look(132, 128, 1.6); });
  await expect.poll(() => game.dc(d => d.festival)).toBe('ginkgo');
  // Decorations still go up; only the fireworks stay away.
  await expect.poll(() => game.dc(d => d.festive.pieces)).toBeGreaterThan(0);
  await page.click('[data-speed="1"]');
  await page.waitForTimeout(2000);
  expect(await game.dc(d => ({ reduced: d.festive.reduced, bursts: d.festive.bursts, sparks: d.festive.sparks }))).toEqual({ reduced: true, bursts: 0, sparks: 0 });
});

test('城市小事：选择在那条街上留下痕迹，可以撤销', async ({ page, game }) => {
  await game.boot();
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0');
  await game.dc(d => d.queueEvent('market'));
  const chip = page.locator('[data-alert="event"]');
  await expect(chip).toBeVisible();
  await expect(page.locator('#event-dialog')).toBeHidden();
  await expect(page.locator('#toast')).toContainText('城市小事');
  // The map and shortcuts keep working while it waits.
  await page.keyboard.press('2');
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  await chip.click();
  await expect(page.locator('#event-title')).toHaveText('周末市集');
  // The dialog names the street the market would be on.
  await expect(page.locator('#event-place')).toHaveText(/^地点：.+/);
  const money = await game.dc(d => d.sim.money);
  await page.click('#event-choices [data-choice="host"]');
  await game.settled();
  const trace = await game.dc(d => d.sim.traces[0]);
  expect(trace.kind).toBe('stalls');
  expect(await game.dc(d => d.sim.money)).toBe(money+500);
  const n = await game.dc(d => d.mapSize);
  await game.look(trace.at % n, Math.floor(trace.at / n), 2);
  await expect.poll(() => game.dc(d => d.festive.marks)).toBe(1);
  await page.screenshot({ path: test.info().outputPath('event-trace.png') });
  expect(await game.dc(d => d.sim.traces.length)).toBe(1);
  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.pendingEvent)).toBe('market');
  expect(await game.dc(d => ({ traces: d.sim.traces.length, money: d.sim.money }))).toEqual({ traces: 0, money });
  await expect.poll(() => game.dc(d => d.festive.marks)).toBe(0);
  await expect(chip).toBeVisible();
  await chip.click();
  await page.click('#event-choices [data-choice="skip"]');
  await expect(chip).toHaveCount(0);
});
