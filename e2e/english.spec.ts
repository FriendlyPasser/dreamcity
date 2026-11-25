import { test, expect, inside, viewport, boxOf, type Game } from './fixtures';
import { runToDay, settleBuildingCards } from './monthstats';
import type { Page } from '@playwright/test';

// English version (#201): the interface carries no Chinese text except player-entered names (and the language picker's
// own 中文 option), and English copy fits at every viewport.

async function english(page: Page) { await page.addInitScript(() => localStorage.setItem('dreamcity.lang', 'en')); }
async function pause(game: Game) {
  const speed = await game.speed();
  if (speed !== '0') await game.page.click(`[data-speed="${speed}"]`);
  await game.settled();
}
// Visible text, titles, labels and placeholders that contain CJK characters or full-width punctuation.
async function cjk(page: Page, allow: string[] = []) {
  return page.evaluate(allowed => {
    const re = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/, out: string[] = [];
    const shown = (e: Element) => (e as HTMLElement).checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? true;
    const skip = (e: Element | null) => !!e?.closest('[lang="zh-CN"], #lang');
    const clean = (t: string) => allowed.reduce((s, a) => s.split(a).join(''), t);
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const p = n.parentElement; if (!p || skip(p) || !shown(p) || p.closest('script,style')) continue;
      const t = clean(n.textContent ?? ''); if (re.test(t)) out.push(`${p.tagName.toLowerCase()}#${p.id || p.className}: ${t.trim().slice(0, 80)}`);
    }
    for (const e of Array.from(document.querySelectorAll('[title],[aria-label],[placeholder]'))) {
      if (skip(e) || !shown(e)) continue;
      for (const a of ['title', 'aria-label', 'placeholder']) { const v = clean(e.getAttribute(a) ?? ''); if (re.test(v)) out.push(`${a} on ${e.tagName.toLowerCase()}#${e.id}: ${v.slice(0, 80)}`); }
    }
    for (const e of Array.from(document.querySelectorAll('input'))) { if (!skip(e) && shown(e) && re.test(clean(e.value))) out.push(`value of input#${e.id}: ${e.value}`); }
    if (re.test(document.title)) out.push(`title: ${document.title}`);
    return out;
  }, allow);
}
// Text cut off by its own box (clipped or ellipsised), in the panels that are open.
async function clipped(page: Page, roots: string[]) {
  return page.evaluate(sel => {
    const out: string[] = [];
    for (const r of Array.from(document.querySelectorAll(sel.join(',')))) for (const e of [r, ...Array.from(r.querySelectorAll('*'))]) {
      const h = e as HTMLElement; if (!h.checkVisibility?.() || !h.textContent?.trim()) continue;
      const cs = getComputedStyle(h);
      if (cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis' || cs.overflowX === 'clip')
        if (h.scrollWidth > h.clientWidth + 1 && h.children.length === 0) out.push(`${h.tagName.toLowerCase()}.${h.className}: ${h.textContent.trim().slice(0, 60)}`);
    }
    return out;
  }, roots);
}

test('English: welcome dialog and tutorial show no Chinese and fit the viewport @layout', async ({ page, game }) => {
  await english(page);
  await game.boot({ welcome: true });
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  const welcome = page.locator('#welcome');
  await expect(welcome).toBeVisible();
  await expect(welcome).toContainText('Start from an empty plot');
  expect(await cjk(page)).toEqual([]);
  const vp = viewport(page);
  expect(inside((await boxOf(page, ['#welcome']))[0], vp), 'welcome inside the viewport').toBe(true);
  if (vp.width === 1440) await page.screenshot({ path: 'test-results/en-welcome.png' });
  await page.click('#start-guided');
  await pause(game);
  await expect(page.locator('#guide')).toBeVisible();
  expect(await cjk(page)).toEqual([]);
  expect(await clipped(page, ['#guide', '.info-rail', '.toolbar', '.tool-context'])).toEqual([]);
});

test('English: job access and transit legends clear the rail and show the selected layer @layout', async ({ page, game }) => {
  await english(page);
  await game.boot();
  await pause(game);
  await page.click('#rail-bus');
  const picker = page.getByRole('combobox', { name: 'Switch layer' });
  for (const [value, label] of [['transit', 'Public transport'], ['workAccess', 'Current job access']]) {
    await picker.selectOption(value);
    await expect(picker.locator('option:checked')).toHaveText(label);
    await expect.poll(async () => {
      const [legend, rail] = await boxOf(page, ['#layer-legend', '.info-rail']);
      return legend.x > rail.x + rail.width && inside(legend, viewport(page));
    }).toBe(true);
    const spareWidth = await picker.evaluate((select: HTMLSelectElement) => {
      const probe = select.cloneNode(false) as HTMLSelectElement;
      probe.removeAttribute('id');
      probe.append(select.selectedOptions[0].cloneNode(true));
      probe.style.cssText = 'position:absolute;width:max-content;visibility:hidden';
      select.after(probe);
      const spare = select.offsetWidth - probe.offsetWidth;
      probe.remove();
      return spare;
    });
    expect(spareWidth, `picker fits ${label}`).toBeGreaterThanOrEqual(0);
  }
});

test('English: a month in the sample district — rail, building card, finance, industry, people — has no Chinese @layout', async ({ page, game }) => {
  await english(page);
  await game.boot();
  await pause(game);
  await settleBuildingCards(page);
  await pause(game);
  const vp = viewport(page), big = vp.width === 1440;
  expect(await game.dc(d => d.sim.pop)).toBeGreaterThan(500);
  await expect(page.locator('.city-box')).not.toContainText(/[\u4e00-\u9fff]/);
  expect(await cjk(page)).toEqual([]);
  expect(await clipped(page, ['.info-rail', '.toolbar', '.topbar'])).toEqual([]);
  if (big) await page.screenshot({ path: 'test-results/en-rail.png' });

  const b = await game.dc(d => d.list().find((b: any) => b.kind === 'mixed') ?? d.list().find((b: any) => b.kind === 'home'));
  await game.look(b.x + b.w / 2, b.y + b.d / 2, 1.2);
  await page.mouse.click(vp.width / 2, vp.height / 2);
  const card = page.locator('#building-card');
  await expect(card).toBeVisible();
  expect(await cjk(page)).toEqual([]);
  expect(inside((await boxOf(page, ['#building-card']))[0], vp)).toBe(true);
  if (big) await page.screenshot({ path: 'test-results/en-building-card.png' });
  await page.keyboard.press('Escape');

  for (const [open, panel, shot] of [['#hud-money', '#drawer-finance', 'finance'], ['#rail-food', '#industry-dialog', 'industry'], ['#btn-settings', '#drawer-settings', 'settings']]) {
    await page.click(open);
    await expect(page.locator(panel)).toBeVisible();
    expect(await cjk(page), panel).toEqual([]);
    expect(await clipped(page, [panel]), panel).toEqual([]);
    expect(inside((await boxOf(page, [panel]))[0], vp), `${panel} inside the viewport`).toBe(true);
    if (big) await page.screenshot({ path: `test-results/en-${shot}.png` });
    await page.keyboard.press('Escape');
    await expect(page.locator(panel)).toBeHidden();
  }
});

test('settings: switching to English keeps the city and stays English after a reload', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  await page.click('#btn-settings');
  await page.locator('#city-name').fill('小王的城');
  await page.locator('#city-name').press('Enter');
  await game.settled();
  const day = await game.dc(d => d.sim.day);
  await Promise.all([page.waitForEvent('load'), page.selectOption('#lang', 'en')]);
  await page.waitForFunction(() => (window as any).dreamcity?.worker?.snapshots > 0, null, { timeout: 60_000 });
  expect(await page.evaluate(() => [document.documentElement.lang, localStorage.getItem('dreamcity.lang')])).toEqual(['en', 'en']);
  await expect(page.locator('#hud-money')).toContainText(/Money|Taxes/);
  expect(await game.dc(d => d.sim.cityName)).toBe('小王的城');
  expect(await game.dc(d => d.sim.day)).toBeGreaterThanOrEqual(day);
  expect(await cjk(page, ['小王的城'])).toEqual([]);
  await page.reload();
  await page.waitForFunction(() => (window as any).dreamcity?.worker?.snapshots > 0, null, { timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  const saves = await page.evaluate(() => Object.keys(localStorage).filter(k => k !== 'dreamcity.lang').map(k => localStorage.getItem(k) ?? '').join(''));
 expect(saves).not.toContain('"lang"');
});

test('settings: switching through Japanese preserves the city and the local preference', async ({ page, game }) => {
  const dismissEvent = async () => {
    if (await page.locator('#event-dialog').isVisible()) await page.keyboard.press('Escape');
  };
  await game.boot();
  await dismissEvent();
  await pause(game);
  await game.openSettings();
  await page.locator('#city-name').fill('小王的城');
  await page.locator('#city-name').press('Enter');
  await game.settled();
  const day = await game.dc(d => d.sim.day);
  for (const [locale, tag, label] of [['ja', 'ja', '言語'], ['en', 'en', 'Language'], ['zh', 'zh-CN', '语言']]) {
    await game.openSettings();
    await Promise.all([page.waitForEvent('load'), page.selectOption('#lang', locale)]);
    await page.waitForFunction(() => (window as any).dreamcity?.worker?.snapshots > 0, null, { timeout: 60_000 });
    await dismissEvent();
    await expect(page.locator('html')).toHaveAttribute('lang', tag);
    expect(await page.evaluate(() => localStorage.getItem('dreamcity.lang'))).toBe(locale);
    expect(await game.dc(d => d.sim.cityName)).toBe('小王的城');
    expect(await game.dc(d => d.sim.day)).toBeGreaterThanOrEqual(day);
    await game.openSettings();
    await expect(page.locator('.lang-row')).toContainText(label);
    await expect(page.locator('#lang')).toHaveValue(locale);
  }
});
