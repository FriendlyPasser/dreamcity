import { test as base, expect, type Page } from '@playwright/test';

type Box = { x: number; y: number; width: number; height: number };
type Hook = any;

// Every test fails on an uncaught page error or console error, and gets a booted game.
export const test = base.extend<{ errors: string[]; game: Game }>({
  errors: async ({ page }, use, info) => {
    // Full Chromium (used on machines with a GPU) asks for /favicon.ico, which the game does not ship.
    await page.route('**/favicon.ico', r => r.fulfill({ status: 204 }));
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await use(errors);
    if (errors.length) await info.attach('console-errors', { body: errors.join('\n'), contentType: 'text/plain' });
    expect(errors, 'no page or console errors').toEqual([]);
  },
  game: async ({ page, errors }, use) => { void errors; await use(new Game(page)); },
});
export { expect };

export class Game {
  readonly page: Page;
  constructor(page: Page) { this.page = page; }
  /** Open the game. `welcome` keeps the first-visit dialog; otherwise it is marked as seen. */
  async boot(opts: { welcome?: boolean; query?: string } = {}) {
    if (!opts.welcome) await this.page.addInitScript(() => localStorage.setItem('dreamcity.welcomed', '1'));
    // ?e2e turns off canvas antialiasing (see src/main.ts): software WebGL in CI is several times faster without it.
    const q = opts.query ?? '';
    await this.page.goto('/' + (q ? `${q}&e2e` : '?e2e'));
    await this.page.waitForFunction(() => (window as Hook).dreamcity?.worker?.snapshots > 0, null, { timeout: 60_000 });
  }
  dc<T>(fn: (d: Hook) => T): Promise<T> { return this.page.evaluate(`(${fn.toString()})(window.dreamcity)`) as Promise<T>; }
  async state() { return this.dc(d => ({ buildings: d.buildings, money: d.sim.money, day: d.sim.day, pop: d.sim.pop, depth: d.undoDepth(), camera: d.camera, panKeys: d.panKeys, tool: d.tool, inFlight: d.worker.inFlight })); }
  tile(x: number, y: number) { return this.page.evaluate(([x, y]) => (window as Hook).dreamcity.tile(x, y), [x, y]); }
  async look(x: number, y: number, zoom = 1) { await this.page.evaluate(([x, y, z]) => (window as Hook).dreamcity.look(x, y, z), [x, y, zoom]); }
  screenOf(x: number, y: number): Promise<{ x: number; y: number }> { return this.page.evaluate(([x, y]) => (window as Hook).dreamcity.screenOf(x, y), [x, y]); }
  async speed() { return this.page.$eval('body', () => document.querySelector('[data-speed][aria-pressed="true"]')?.getAttribute('data-speed') ?? '0'); }
  /** Wait until the worker has acknowledged every edit sent so far. */
  async settled() { await this.page.waitForFunction(() => (window as Hook).dreamcity.worker.inFlight === 0); }
  /** Press, drag and release the left button from tile a to tile b through the real canvas. */
  async drag(a: [number, number], b: [number, number], during?: () => Promise<void>) {
    const p = await this.screenOf(...a), q = await this.screenOf(...b);
    await this.page.mouse.move(p.x, p.y); await this.page.mouse.down();
    await this.page.mouse.move(q.x, q.y, { steps: 8 });
    if (during) await during();
    await this.page.mouse.up();
  }
  async clickTile(x: number, y: number) { const p = await this.screenOf(x, y); await this.page.mouse.click(p.x, p.y); }
  // Toolbar buttons toggle (a second click goes back to browse), so only click when the tool is not already on.
  // For 公共 the facility grid is opened as well: it folds away once a facility is picked (#347).
  async tool(name: string) {
    const b = this.page.locator(`[data-tool="${name}"]`); if (await b.getAttribute('aria-pressed') !== 'true') await b.click(); await expect(b).toHaveAttribute('aria-pressed', 'true');
    if (name === 'service' && await this.page.locator('#services-toggle').getAttribute('aria-expanded') === 'false') await this.page.click('#services-toggle');
    if (name === 'service') await expect(this.page.locator('#services')).toBeVisible();
  }
  async newCity() {
    await this.openSettings(); await this.page.click('#cities');
    await this.page.click('#start-new');
    await this.page.waitForFunction(() => {
      const d = (window as Hook).dreamcity;
      return d.sim.pop === 0 && d.list().every((b: Hook) => b.wild);
    }, null, { timeout: 30_000 });
  }
  async openSettings() { if (await this.page.locator('#drawer-settings:not([hidden])').isHidden()) await this.page.click('#btn-settings'); await expect(this.page.locator('#drawer-settings')).toBeVisible(); }
}

export const viewport = (page: Page) => page.viewportSize()!;
export function inside(b: Box, vp: { width: number; height: number }) { return b.x >= -0.5 && b.y >= -0.5 && b.x + b.width <= vp.width + 0.5 && b.y + b.height <= vp.height + 0.5; }
export function overlaps(a: Box, b: Box) { return a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1; }

/**
 * Every element matching each selector is visible, fully inside the viewport, and is what a click at its centre
 * actually hits (nothing covers it). Checked in one round trip: the page renders continuously, so each call is costly.
 */
export async function expectClickable(page: Page, selectors: string[], what = '') {
  await settleMotion(page);
  const problems = await page.evaluate(sels => {
    const out: string[] = [], W = innerWidth, H = innerHeight;
    for (const sel of sels) {
      const els = Array.from(document.querySelectorAll<HTMLElement>(sel));
      if (!els.length) { out.push(`${sel}: not found`); continue; }
      els.forEach((el, i) => {
        const name = els.length > 1 ? `${sel}[${i}]` : sel, r = el.getBoundingClientRect();
        if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') { out.push(`${name}: not visible`); return; }
        if (r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || r.bottom > H + 0.5) out.push(`${name}: outside the ${W}×${H} viewport (${Math.round(r.left)},${Math.round(r.top)})–(${Math.round(r.right)},${Math.round(r.bottom)})`);
        const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!t || !(t === el || el.contains(t))) out.push(`${name}: covered by ${t ? `${t.tagName.toLowerCase()}${t.id ? '#' + t.id : ''}.${String((t as HTMLElement).className).split(' ').join('.')}` : 'nothing'}`);
      });
    }
    return out;
  }, selectors);
  expect(problems, what || 'controls are on screen and not covered').toEqual([]);
}

/** Waits out panel enter / exit transitions (#278) so geometry checks see where panels come to rest. Looping pulses are skipped. */
export const settleMotion = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => undefined))));

/** Bounding boxes of the first match of each selector, in one round trip, once panels have stopped moving. */
export const boxOf = async (page: Page, sels: string[]) => (await settleMotion(page), page.evaluate(sels => sels.map(s => {
  const r = document.querySelector(s)!.getBoundingClientRect(); return { s, x: r.x, y: r.y, width: r.width, height: r.height };
}), sels));
