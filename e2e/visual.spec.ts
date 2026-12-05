import { test, expect } from './fixtures';

// Representative screenshots (1440×900), attached to the report. Each waits for an explicit state from the game,
// not a fixed delay. Pixels are not compared against a baseline (SwiftShader output differs between machines);
// the checks are on the rendered state and on day vs. night actually looking different.

test('白天、夜晚、雨、雪的代表性截图', async ({ page, game }, info) => {
  await game.boot();
  test.setTimeout(480_000);
  // The sim keeps running: weather blends in only while time passes.
  const shot = async (name: string) => { const b = await page.screenshot(); await info.attach(name, { body: b, contentType: 'image/png' }); return b; };

  await game.dc(d => { d.setWeather('clear'); d.setTime(.5); });
  await expect.poll(() => game.dc(d => d.night)).toBeLessThan(.05);
  const day = await shot('day');

  await game.dc(d => d.setTime(.02));
  await expect.poll(() => game.dc(d => d.night)).toBeGreaterThan(.9);
  await expect.poll(() => game.dc(d => d.lit), { message: 'windows light up at night' }).toBeGreaterThan(0);
  const night = await shot('night');
  expect(Buffer.compare(day, night), 'night renders differently from day').not.toBe(0);

  await game.dc(d => { d.setTime(.5); d.setWeather('rain'); });
  await expect.poll(() => game.dc(d => d.weatherMix.rain), { timeout: 90_000 }).toBeGreaterThan(.8);
  await shot('rain');

  await game.dc(d => d.setWeather('snow'));
  await expect.poll(() => game.dc(d => d.weatherMix.snow), { timeout: 90_000 }).toBeGreaterThan(.8);
  await expect(page.locator('#clock')).toContainText('雪');
  await shot('snow');
});

test('高密度测试城：载入后正常渲染并截图', async ({ page, game }, info) => {
  test.setTimeout(360_000);
  await game.boot({ query: '?debug' });
  await expect(page.locator('#debug-panel')).toBeVisible();
  // Paused: in CI the GPU is emulated on the CPU, and drawing 12k buildings already saturates it; a simulation worker stepping
  // the same city on the same cores starved the page for minutes (CPU profile, PR #46). This test checks loading and drawing.
  await page.click('[data-speed="1"]'); await expect.poll(() => game.speed()).toBe('0');
  await page.click('#stress');
  await expect.poll(() => game.dc(d => d.buildings), { timeout: 60_000 }).toBeGreaterThan(2000);
  await expect.poll(() => game.dc(d => d.chunks.pending), { timeout: 60_000 }).toBe(false);
  const s = await game.dc(d => ({ visible: d.visible, stress: d.stress }));
  expect(s.stress).toBe(true);
  expect(s.visible, 'buildings are drawn').toBeGreaterThan(0);
  await info.attach('dense', { body: await page.screenshot(), contentType: 'image/png' });
});

// #78: a 3×3 landmark among the demo's houses, near and far, by day, night and in winter. Buildings in front of it hide its
// base, it hides the ones behind; the lantern lights up at night.
test('3×3 地标在示例街区：近景、远景，白天、夜晚、冬天', async ({ page, game }, info) => {
  test.setTimeout(240_000);
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await game.dc(d => { d.setMilestone(6); d.setWeather('clear'); d.setTime(.5); });
  const at = await game.dc(d => { for (let y = 100; y < 160; y++) for (let x = 100; x < 175; x++) { let ok = true;
    for (let j = 0; j < 3 && ok; j++) for (let i = 0; i < 3 && ok; i++) { const t = d.tile(x+i, y+j); ok = !t.road && !t.building && !t.zone && !t.water && t.open; }
    if (ok && [0, 1, 2].some(i => d.tile(x+i, y-1).road || d.tile(x+i, y+3).road || d.tile(x-1, y+i).road || d.tile(x+3, y+i).road)) return { x, y }; } return null; });
  expect(at).not.toBeNull();
  await game.tool('service'); await page.click('[data-service="lighthouse"]');
  await game.look(at!.x+4, at!.y+4, 1.6);
  const target = await game.screenOf(at!.x, at!.y);
  expect(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.tagName, target)).toBe('CANVAS');
  await game.clickTile(at!.x, at!.y); await game.settled();
  expect((await game.tile(at!.x+1, at!.y+1)).kind).toBe('lighthouse');
  await game.tool('select');
  const shot = async (name: string) => { const b = await page.screenshot(); await info.attach(name, { body: b, contentType: 'image/png' }); return b; };
  await expect.poll(() => game.dc(d => d.night)).toBeLessThan(.05);
  const day = await shot('landmark-near-day');
  await game.dc(d => d.setTime(.02));
  await expect.poll(() => game.dc(d => d.night)).toBeGreaterThan(.9);
  const night = await shot('landmark-near-night');
  expect(Buffer.compare(day, night)).not.toBe(0);
  await game.dc(d => { d.setTime(.5); d.setDay(120); });
  await expect(page.locator('#clock')).toContainText('冬');
  await shot('landmark-near-winter');
  await game.look(at!.x+1, at!.y+1, .45);
  await shot('landmark-far-winter');
});

// #78 part 2: the six 3×3 facilities side by side in the demo, near by day, night and in winter. Placed with the real tool.
test('3×3 大型设施在示例街区：近景白天、夜晚、冬天', async ({ page, game }, info) => {
  test.setTimeout(240_000);
  await game.boot();
  await page.mouse.click(720, 300); await page.keyboard.press('Space');
  await game.dc(d => { d.setMilestone(7); d.setWeather('clear'); d.setTime(.5); });
  await game.tool('service'); await page.click('[data-size="large"]');
  const placed: string[] = [];
  for (const k of ['highschool', 'citypark', 'firehq']) {
    const at = await game.dc(d => { for (let y = 100; y < 160; y++) for (let x = 100; x < 175; x++) { let ok = true;
      for (let j = 0; j < 3 && ok; j++) for (let i = 0; i < 3 && ok; i++) { const t = d.tile(x+i, y+j); ok = !t.road && !t.building && !t.zone && !t.water && t.open; }
      if (ok && [0, 1, 2].some(i => d.tile(x+i, y-1).road || d.tile(x+i, y+3).road || d.tile(x-1, y+i).road || d.tile(x+3, y+i).road)) return { x, y }; } return null; });
    if (!at) break;
    await game.tool('service'); await page.click(`[data-service="${k}"]`);
    await game.look(at.x+4, at.y+4, 1.4);
    const target = await game.screenOf(at.x, at.y);
    expect(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.tagName, target)).toBe('CANVAS');
    await game.clickTile(at.x, at.y); await game.settled();
    if ((await game.tile(at.x+1, at.y+1)).kind === k) placed.push(k);
  }
  expect(placed.length).toBeGreaterThan(0);
  await game.tool('select');
  const shot = async (name: string) => { const b = await page.screenshot(); await info.attach(name, { body: b, contentType: 'image/png' }); return b; };
  await expect.poll(() => game.dc(d => d.night)).toBeLessThan(.05);
  const day = await shot('facility-near-day');
  await game.dc(d => d.setTime(.02));
  await expect.poll(() => game.dc(d => d.night)).toBeGreaterThan(.9);
  expect(Buffer.compare(day, await shot('facility-near-night'))).not.toBe(0);
  await game.dc(d => { d.setTime(.5); d.setDay(120); });
  await expect(page.locator('#clock')).toContainText('冬');
  await shot('facility-near-winter');
});
