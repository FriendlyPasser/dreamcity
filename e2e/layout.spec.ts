import { test, expect, expectClickable, inside, overlaps, viewport, boxOf, type Game } from './fixtures';
import type { Page } from '@playwright/test';
import { settleBuildingCards } from './monthstats';

// @layout: runs at 1440×900, 1280×800, the 960×600 minimum desktop window and a 390px web viewport.

async function pause(game: Game) {
  const speed = await game.speed();
  if (speed !== '0') await game.page.click(`[data-speed="${speed}"]`);
  await game.settled();
}

async function expectReadable(page: Page, roots: string[]) {
  const problems = await page.evaluate(selectors => {
    const issues: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) issues.push('document overflows horizontally');
    for (const root of Array.from(document.querySelectorAll(selectors.join(',')))) {
      for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
        if (!(el instanceof HTMLElement) || !el.checkVisibility() || el.closest('[aria-hidden="true"]')) continue;
        const text = Array.from(el.childNodes).filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('').trim();
        const css = getComputedStyle(el);
        const id = el.id || el.className || el.tagName;
        if (text && parseFloat(css.fontSize) < 11) issues.push(`small text in ${id}: ${text}`);
        if (text && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && css.overflowX !== 'auto' && css.overflowX !== 'scroll')
          issues.push(`horizontal overflow in ${id}: ${text}`);
        if (text && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1 && ['hidden', 'clip'].includes(css.overflowY))
          issues.push(`clipped text in ${id}: ${text}`);
      }
    }
    return issues;
  }, roots);
  expect(problems).toEqual([]);
}

for (const [locale, label] of [['zh-CN', '语言'], ['ja-JP', '言語'], ['en-US', 'Language']]) {
  test.describe(`${locale} layouts`, () => {
    test.use({ locale });

    test('welcome, toolbar, settings and finance stay readable @layout', async ({ page, game }) => {
      await game.boot({ welcome: true });
      await expect(page.locator('html')).toHaveAttribute('lang', locale === 'zh-CN' ? locale : locale.slice(0, 2));
      await expect(page.locator('#welcome')).toBeVisible();
      expect(inside((await boxOf(page, ['#welcome']))[0], viewport(page))).toBe(true);
      await expectReadable(page, ['#welcome']);
      await page.click('#start-guided');
      await pause(game);
      await expect(page.locator('#guide')).toBeVisible();
      await expectReadable(page, ['.topbar', '.info-rail', '.toolbar', '.tool-context', '.city-box', '.demand-box', '#guide']);
      if (locale === 'ja-JP') {
        const rail = page.locator('#rail-bus');
        const tip = rail.locator('.info-tip');
        await page.locator('#rail-food').press('Tab');
        await expect(rail).toBeFocused();
        await expect(tip).toContainText('まだ路線がありません');
        await expect(tip).toHaveCSS('opacity', '1');
        expect(inside((await boxOf(page, ['#rail-bus .info-tip']))[0], viewport(page))).toBe(true);
      }
      for (const [button, panel] of [['#btn-settings', '#drawer-settings'], ['#hud-money', '#drawer-finance']]) {
        await page.click(button);
        await expect(page.locator(panel)).toBeVisible();
        expect(inside((await boxOf(page, [panel]))[0], viewport(page)), panel).toBe(true);
        if (button === '#btn-settings') await expect(page.locator('.lang-row')).toContainText(label);
        await expectReadable(page, [panel]);
        await page.keyboard.press('Escape');
        await expect(page.locator(panel)).toBeHidden();
      }
    });
  });
}

test('主界面：关键控件都在视口内、可点击且互不重叠 @layout @smoke', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  await expect(page.locator('[data-alert="mail"], #mail-dialog')).toHaveCount(0);
  await expectClickable(page, ['[data-speed]', '.top-actions [data-turn]', '#btn-settings', '#hide-ui', '.info-rail .info-btn', '[data-tool]', '#hud-money', '.demand-box', '.city-box']);
  const boxes = await boxOf(page, ['.topbar', '.info-rail', '.toolbar', '.tool-context', '#hud-money', '.demand-box', '.city-box']);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++)
    expect(overlaps(boxes[i], boxes[j]), `${boxes[i].s} × ${boxes[j].s}`).toBe(false);
});

test('抽屉：财政与设置在视口内、不挡底部工具，Esc 与点外部可关闭 @layout @smoke', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  const vp = viewport(page);
  for (const [btn, drawer] of [['#hud-money', '#drawer-finance'], ['#btn-settings', '#drawer-settings']]) {
    await page.click(btn);
    const d = page.locator(drawer);
    await expect(d).toBeVisible();
    const [box] = await boxOf(page, [drawer]);
    expect(inside(box, vp), `${drawer} inside ${JSON.stringify(box)}`).toBe(true);
    expect(await d.locator('.panel-body').evaluate(e => e.scrollWidth <= e.clientWidth + 1), `${drawer} has no sideways overflow`).toBe(true);
    if (drawer === '#drawer-settings') await page.locator('#volume').scrollIntoViewIfNeeded();
    await expectClickable(page, ['[data-tool]', `${drawer} [data-close-drawer]`, ...(drawer === '#drawer-settings' ? ['#volume'] : [])], `${drawer} open`);
    await page.keyboard.press('Escape');
    await expect(d).toBeHidden();
  }
  await page.click('#btn-settings'); await expect(page.locator('#drawer-settings')).toBeVisible();
  // The map: the first candidate point where the canvas is on top (on a phone the taller settings drawer covers the middle).
  const spot = await page.evaluate(({ w, h }) => {
    const ys = [Math.min(h / 2, 300)]; const d = document.querySelector('#drawer-settings')!.getBoundingClientRect();
    for (let y = d.bottom + 12; y < h; y += 12) ys.push(y);
    for (const y of ys) for (const x of [w / 2, w * .75, w * .25]) if (document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y };
    return null;
  }, { w: vp.width, h: vp.height });
  expect(spot, 'some map is visible next to the drawer').not.toBeNull();
  await page.mouse.click(spot!.x, spot!.y);
  await expect(page.locator('#drawer-settings')).toBeHidden();
});

test('财政抽屉：内容滚动时裁切在雨棚下方 @layout', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  await page.click('#hud-money');
  await page.click('#funding-policies summary');
  const result = await page.locator('#drawer-finance').evaluate(panel => {
    const body = panel.querySelector('.panel-body')!;
    const title = panel.querySelector('.panel-title')!;
    const left = title.getBoundingClientRect().left + 5;
    const stripeY = panel.getBoundingClientRect().top + 6;
    const bodyTop = body.getBoundingClientRect().top;
    // Relative: the body may already have scrolled a little to keep the clicked summary in view.
    body.scrollTop += title.getBoundingClientRect().top - stripeY + 3;
    return {
      scrolled: body.scrollTop > 0 && title.getBoundingClientRect().top < stripeY,
      awningExposed: document.elementFromPoint(left, stripeY) === panel,
      contentBelowAwning: title.contains(document.elementFromPoint(left, bodyTop + 1)),
    };
  });
  expect(result).toEqual({ scrolled: true, awningExposed: true, contentBelowAwning: true });
});

test('工具选项：住宅密度与公共设施选项完整可见，工具仍可点 @layout', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  await game.tool('zoneR');
  await expect(page.locator('#densities')).toBeVisible();
  await expectClickable(page, ['[data-density]', '[data-tool]'], 'density options');
  await page.locator('[data-density]').nth(2).click();
  await expect(page.locator('[data-density]').nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tool-hint')).not.toBeEmpty();
  await game.tool('service');
  await expect(page.locator('#densities')).toBeHidden();
  await expect(page.locator('#services')).toBeVisible();
  await expectClickable(page, ['[data-service]:not([hidden])', '[data-tool]'], 'service options');
  // #78: from 城区 the 大型 switch swaps in the six 3×3 facilities.
  await game.dc(d => d.setMilestone(4));
  await page.click('[data-size="large"]');
  // Compact pickers intentionally scroll; each facility must be reachable, not visible all at once.
  const largeServices = page.locator('[data-service]:not([hidden])');
  for (let i = 0; i < await largeServices.count(); i++) {
    const service = largeServices.nth(i);
    await service.scrollIntoViewIfNeeded();
    await expectClickable(page, [`[data-service="${await service.getAttribute('data-service')}"]`, '[data-tool]'], 'large service options');
  }
  await page.locator('[data-size="large"]').scrollIntoViewIfNeeded();
  await expectClickable(page, ['[data-size]', '[data-tool]'], 'service size options');
});

test('工具选项：道路等级（小路 / 街道 / 大道）完整可见、可点 @layout', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  await game.tool('road');
  await expect(page.locator('#roadlevels')).toBeVisible();
  await expect(page.locator('[data-road-level]')).toHaveCount(4);
  await expectClickable(page, ['[data-road-level]', '[data-tool]'], 'road level options');
  await expect(page.locator('[data-road-level="1"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-road-level="3"]');
  await expect(page.locator('[data-road-level="3"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tool-hint')).toContainText('大道');
  await game.tool('zoneR');
  await expect(page.locator('#roadlevels')).toBeHidden();
});

test('工具选项：公交（建站 / 线路 / 专用道 / 电车站 / 铺轨 / 渡轮）完整可见、可点，切换时打开公共交通图层 @layout', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  await game.tool('transit');
  await expect(page.locator('#transit')).toBeVisible();
  await expect(page.locator('[data-transit]')).toHaveCount(8);
  await expectClickable(page, ['[data-transit]', '#underground', '[data-tool]'], 'transit options');
  await expect(page.locator('[data-transit="stop"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#layer-legend-name')).toHaveText('公共交通');
  await page.click('[data-transit="line"]');
  await expect(page.locator('[data-transit="line"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tool-hint')).toContainText('公交站');
  await page.click('[data-transit="lane"]');
  await expect(page.locator('#tool-hint')).toContainText('大道');
  await page.click('[data-transit="track"]');
  await expect(page.locator('[data-transit="track"]')).toContainText('步行商店街');
  await expect(page.locator('#tool-hint')).toContainText('轨道');
  await page.click('[data-transit="tunnel"]');
  await expect(page.locator('#underground')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-transit="metrostation"]');
  await expect(page.locator('#underground')).toHaveAttribute('aria-pressed', 'true');
  await expectClickable(page, ['#underground', '[data-transit="tunnel"]', '[data-transit="metrostation"]', '[data-tool]'], 'underground tools');
  const controls = await boxOf(page, ['#underground', '[data-transit="tunnel"]', '[data-transit="metrostation"]']);
  for (const b of controls) expect(inside(b, viewport(page)), b.s).toBe(true);
  for (let i = 0; i < controls.length; i++) for (let j = i+1; j < controls.length; j++) expect(overlaps(controls[i], controls[j])).toBe(false);
  expect(await page.locator('#underground').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(11);
  await page.click('[data-transit="line"]');
  await expect(page.locator('#underground')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('u');
  await expect(page.locator('#underground')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#underground');
  await expect(page.locator('#underground')).toHaveAttribute('aria-pressed', 'false');
  await game.tool('zoneR');
  await expect(page.locator('#transit')).toBeHidden();
  await expect(page.locator('#layer-legend')).toBeHidden();
});

test('需求浮层：悬停每一项需求都在视口内显示说明 @layout', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  const vp = viewport(page);
  for (const z of [1, 2, 3]) {
    await page.locator(`.bar[data-z="${z}"]`).hover();
    const tip = page.locator('#demand-tip');
    await expect(tip).toBeVisible();
    await expect(tip).not.toBeEmpty();
    const [box] = await boxOf(page, ['#demand-tip']);
    expect(inside(box, vp), `demand tip ${z} inside the viewport ${JSON.stringify(box)}`).toBe(true);
  }
});

test('建筑卡：点击建筑弹出，不挡工具栏，Esc 关闭 @layout @smoke', async ({ page, game }) => {
  await game.boot();
  await pause(game);
  await settleBuildingCards(page);
  const b = await game.dc(d => d.list().find((b: any) => b.kind === 'home' || b.kind === 'cottage'));
  expect(b, 'the demo district has a home').toBeTruthy();
  await game.look(b.x + b.w / 2, b.y + b.d / 2, 1.2);
  const vp = viewport(page);
  await page.mouse.click(vp.width / 2, vp.height / 2);
  const card = page.locator('#building-card');
  await expect(card).toBeVisible();
  await page.locator('#card-body details.card-more > summary').click();
  await expect(page.locator('#card-body')).toContainText(/入住|居民|满意/);
  const [box] = await boxOf(page, ['#building-card']);
  expect(inside(box, vp), 'card inside the viewport').toBe(true);
  await expectClickable(page, ['[data-tool]', '#hud-money', '[data-speed]', '#card-close'], 'with the building card open');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
});

test('新手引导：引导卡不挡工具栏和信息栏，打开设施选项后仍可见 @layout', async ({ page, game }) => {
  await game.boot({ welcome: true });
  await expect(page.locator('#welcome')).toBeVisible();
  await page.click('#start-guided');
  await pause(game);
  const guide = page.locator('#guide');
  await expect(guide).toBeVisible();
  await expect(page.locator('#guide-title')).not.toBeEmpty();
  const vp = viewport(page);
  for (const step of ['initial', 'service options open']) {
    if (step !== 'initial') { await game.tool('service'); await expect(page.locator('#services')).toBeVisible(); }
    const [g, ...others] = await boxOf(page, ['#guide', '.toolbar', '.info-rail', '#hud-money', '.tool-context']);
    expect(inside(g, vp), `guide inside the viewport (${step})`).toBe(true);
    for (const o of others) expect(overlaps(g, o), `guide × ${o.s} (${step})`).toBe(false);
    await expectClickable(page, ['[data-tool]', '#guide-skip'], step);
  }
  await page.click('#guide-skip');
  await game.tool('select');
  await game.dc(d => {
    d.act({ t: 'road', a: { x: 102, y: 102 }, b: { x: 108, y: 102 }, level: 1 });
    d.act({ t: 'service', kind: 'utility', p: { x: 102, y: 103 } });
    d.act({ t: 'zone', z: 1, a: { x: 103, y: 100 }, b: { x: 107, y: 101 } });
  });
  await expect(page.locator('#guide-go')).toBeVisible({ timeout: 15_000 });
  const [g, ...others] = await boxOf(page, ['#guide', '.toolbar', '.info-rail', '#hud-money', '.tool-context']);
  expect(inside(g, vp), 'guide inside the viewport (contextual hint)').toBe(true);
  for (const o of others) expect(overlaps(g, o), `guide × ${o.s} (contextual hint)`).toBe(false);
  await expectClickable(page, ['[data-tool]', '#guide-skip', '#guide-go'], 'contextual hint');
});

test('设施选项：长引导与大型客货运设施不重叠，滚动可达末项 @layout', async ({ page, game }) => {
  test.skip(viewport(page).width > 760 && viewport(page).height > 720, 'compact picker viewports');
  await game.boot({ welcome: true });
  await page.click('#start-guided');
  await pause(game);
  await game.dc(d => d.setMilestone(8));
  await page.click('[data-size="large"]');
  await page.locator('#guide-body').evaluate(e => { e.textContent = '先沿着大道规划城市，让居民能走到公共设施。'.repeat(5); });
  const context = page.locator('.tool-context');
  await expect.poll(async () => {
    const [g, c] = await boxOf(page, ['#guide', '.tool-context']);
    return c.y - g.y - g.height;
  }).toBeGreaterThanOrEqual(11);
  for (const selector of ['.toolbar', '#hud-money', '.city-box', '.demand-box']) {
    const [c, b] = await boxOf(page, ['.tool-context', selector]);
    expect(overlaps(c, b), `picker × ${selector}`).toBe(false);
  }
  await expect.poll(() => context.evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true);
  const tiles = page.locator('#services [data-service]:not([hidden])');
  await expect(page.locator('[data-service="station"]')).not.toHaveAttribute('hidden');
  await expect(page.locator('[data-service="depot"]')).not.toHaveAttribute('hidden');
  for (const kind of ['university', 'airport']) {
    await expect(page.locator(`[data-service="${kind}"]`)).not.toHaveAttribute('hidden');
    await expect(page.locator(`[data-service="${kind}"]`)).toBeEnabled();
  }
  await tiles.last().scrollIntoViewIfNeeded();
  await expectClickable(page, [`[data-service="${await tiles.last().getAttribute('data-service')}"]`, '[data-tool]', '#guide-skip']);
  await expect(context).toBeInViewport();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect.poll(async () => {
    const [row] = await boxOf(page, ['.dock-row']);
    return inside(row, viewport(page));
  }).toBe(true);
  await expectClickable(page, ['[data-tool]', '#hud-money'], 'landscape phone');
  await page.click('#hud-money');
  await expect(page.locator('#drawer-finance')).toBeVisible();
});

test('底栏保留人口与城市进度，不再显示居民任务 @layout', async ({ page, game }) => {
 await game.boot();
 await expect(page.locator('#pop')).toBeVisible();
 await expect(page.locator('.milestone')).toBeVisible();
 await expect(page.locator('#wish-btn, #wish-count, #wish-list, [data-wish]')).toHaveCount(0);
 await expect(page.locator('.dock')).not.toContainText('心愿');
 expect(await game.dc(d => Object.keys(d.sim).filter(k => /wish/i.test(k)))).toEqual([]);
});
