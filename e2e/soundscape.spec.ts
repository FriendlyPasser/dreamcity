import { test, expect } from './fixtures';

// #233 C.1: zoom-aware spatial soundscape activates at zoom >= 0.75, weights visible entities,
// triggers timed/environmental cues (e.g. 08:00 school bell), and fades out when zoomed out.
test('声景：拉近至街区激活空间声景、统计可见实体并触发学校钟声，缩远自动淡出', async ({ page, game }) => {
  await game.boot();
  // User gesture starts AudioContext so real Web Audio nodes (beds + cues) execute without errors.
  await page.mouse.click(200, 200);

  // Find a shop and a school (or fall back to the first building) in the demo city.
  const targets = await game.dc(d => {
    const list = d.list() as { kind: string; x: number; y: number; w: number; d: number }[];
    const shop = list.find(b => b.kind === 'shop' || b.kind === 'mixed');
    const school = list.find(b => b.kind === 'school' || b.kind === 'highschool' || b.kind === 'university');
    return { shop, school };
  });
  expect(targets.shop).toBeTruthy();

  const focus = targets.school ?? targets.shop!;
  const fx = focus.x + focus.w / 2, fy = focus.y + focus.d / 2;

  // Zoomed out (< 0.75): soundscape is inactive and beds are silent.
  await game.look(fx, fy, 0.5);
  await page.waitForFunction(() => {
    const s = (window as any).dreamcity.soundscape;
    return s && !s.active && s.zoomGain === 0 && s.beds.shop === 0 && s.beds.ginkgo === 0;
  }, null, { timeout: 10_000 });

  // Zoomed in (>= 0.75): soundscape activates and picks up visible entities.
  await game.look(fx, fy, 1.15);
  await page.waitForFunction(() => {
    const s = (window as any).dreamcity.soundscape;
    return s && s.active && s.zoomGain > 0.5 && (s.weights.school > 0 || s.weights.shop > 0);
  }, null, { timeout: 10_000 });

  if (targets.school) {
    // Set visual clock to 08:00: school bell fires once.
    await page.evaluate(() => (window as any).dreamcity.setTime(8 / 24 + 0.001));
    await page.waitForFunction(() => (window as any).dreamcity.soundscape.cues.school >= 1, null, { timeout: 10_000 });
  }

  // Zooming back out fades the soundscape cleanly back to 0.
  await game.look(fx, fy, 0.55);
  await page.waitForFunction(() => {
    const s = (window as any).dreamcity.soundscape;
    return !s.active && s.zoomGain === 0 && s.beds.shop === 0 && s.beds.ginkgo === 0;
  }, null, { timeout: 10_000 });
});
