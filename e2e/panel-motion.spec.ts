import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

// #278: panels ease in and out on one set of duration variables, never get stuck half-faded or block clicks, and snap with reduced motion.
const motion = (page: Page, sel: string) => page.locator(sel).evaluate(e => { const s = getComputedStyle(e); return { opacity: Number(s.opacity), durations: s.transitionDuration, events: s.pointerEvents }; });
const hit = (page: Page, sel: string) => page.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && e.contains(t); });

test('drawers, the building card and dialogs fade on the shared duration variables', async ({ page, game }) => {
  await game.boot();
  const vars = await page.evaluate(() => ['--dur-fast', '--dur-mid', '--dur-slow', '--dur-exit'].map(v => { const t = getComputedStyle(document.documentElement).getPropertyValue(v).trim(); return Math.round(parseFloat(t) * (t.endsWith('ms') ? 1 : 1000)); }));
  expect(vars).toEqual([120, 220, 400, 150]);
  await page.click('#btn-settings');
  expect((await motion(page, '#drawer-settings')).durations).toContain('0.22s');
  await expect.poll(async () => (await motion(page, '#drawer-settings')).opacity).toBe(1);
  await page.keyboard.press('Escape');
  expect(await motion(page, '#drawer-settings')).toMatchObject({ events: 'none' });
  await expect(page.locator('#drawer-settings')).toBeHidden();

  await page.click('#help');
  expect((await motion(page, '#help-dialog')).durations).toContain('0.4s');
  await expect.poll(async () => (await motion(page, '#help-dialog')).opacity).toBe(1);
  await page.click('#close-help');
  expect(await hit(page, '#btn-settings'), 'a closing dialog does not swallow clicks').toBe(true);
  await expect(page.locator('#help-dialog')).toBeHidden();

  const home = await game.dc(d => d.list().find((b: any) => b.kind === 'home'));
  await game.look(home.x, home.y, 1.4);
  await game.clickTile(home.x + .5, home.y + .5);
  await expect(page.locator('#building-card')).toBeVisible();
  expect(await page.locator('#building-card').evaluate(e => e.style.getPropertyValue('--pop-origin'))).toMatch(/px .*px/);
  await expect.poll(async () => (await motion(page, '#building-card')).opacity).toBe(1);
});

test('rapid open-close of a drawer ends fully open or fully out of the way', async ({ page, game }) => {
  await game.boot();
  for (let i = 0; i < 5; i++) await page.click('#btn-settings', { delay: 0 });
  await expect.poll(async () => (await motion(page, '#drawer-settings')).opacity).toBe(1);
  expect(await hit(page, '#drawer-settings .panel-title')).toBe(true);
  await page.locator('#btn-settings').click();
  await expect(page.locator('#drawer-settings')).toBeHidden();
  await page.locator('#btn-settings').evaluate(b => { (b as HTMLElement).click(); (b as HTMLElement).click(); });
  expect(await motion(page, '#drawer-settings'), 'closed again at once: no clicks caught while it fades').toMatchObject({ events: 'none' });
  await expect(page.locator('#drawer-settings')).toBeHidden();
});

test('choosing a tool eases the tool panel to its new height', async ({ page, game }) => {
  await game.boot();
  await page.locator('.tool-context').evaluate(ctx => { const animate = ctx.animate.bind(ctx), ids: string[] = []; (window as any).morphs = ids; ctx.animate = (k, o) => { ids.push(String((o as KeyframeAnimationOptions)?.id)); return animate(k, o); }; });
  await page.click('[data-tool="zoneR"]');
  await expect(page.locator('#densities')).toBeVisible();
  expect(await page.evaluate(() => (window as any).morphs)).toContain('morph-height');
});

test('reduced motion opens and closes panels at once', async ({ page, game }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await game.boot();
  const open = await page.evaluate(() => { document.querySelector<HTMLElement>('#btn-settings')!.click(); const s = getComputedStyle(document.querySelector('#drawer-settings')!); return { opacity: s.opacity, durations: s.transitionDuration }; });
  expect(open.opacity).toBe('1');
  expect(open.durations.split(', ').every(d => d === '0s')).toBe(true);
  await page.click('[data-tool="zoneR"]');
  expect(await page.locator('.tool-context').evaluate(e => e.getAnimations().length)).toBe(0);
});

test('switching back to browse does not let the shrinking tool panel swallow map clicks', async ({ page, game }) => {
  await game.boot();
  await game.tool('service');
  const tall = (await page.locator('.tool-context').boundingBox())!;
  await game.tool('select');
  const x = tall.x + tall.width / 2, y = tall.y + Math.min(tall.height - 24, Math.max(120, tall.height * 0.45));
  const hit = await page.evaluate(({ x, y }) => {
    const t = document.elementFromPoint(x, y);
    return t?.closest('.tool-context') ? (t.id || (t as HTMLElement).className || t.tagName) : 'map';
  }, { x, y });
  expect(hit, 'the receding public panel must not cover the map').toBe('map');
});

