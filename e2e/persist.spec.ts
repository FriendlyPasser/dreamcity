import { test, expect } from './fixtures';

// #76: after the first save that committed, the game asks navigator.storage.persist() once. A refusal says nothing in the
// status line; 我的城市 carries one line suggesting an export. Granted, or no API at all (some desktop webviews): no line.
type Mode = 'granted' | 'denied' | 'unsupported';
async function stubStorage(page: import('@playwright/test').Page, mode: Mode) {
  await page.addInitScript(m => {
    const w = window as any; w.__persistCalls = 0;
    const s = navigator.storage as any;
    if (m === 'unsupported') { Object.defineProperty(s, 'persist', { value: undefined, configurable: true }); return; }
    Object.defineProperty(s, 'persisted', { value: async () => false, configurable: true });
    Object.defineProperty(s, 'persist', { value: async () => { w.__persistCalls++; return m === 'granted'; }, configurable: true });
  }, mode);
}

for (const mode of ['denied', 'granted', 'unsupported'] as const) {
  test(`存档防清理：${mode}`, async ({ page, game }) => {
    await stubStorage(page, mode);
    await game.boot();
    // The first visit saves the demo city right away; a rename saves again, which must not ask a second time.
    await page.waitForFunction(() => (window as any).dreamcity.persist !== null, null, { timeout: 30_000 });
    expect(await game.dc(d => d.persist)).toBe(mode);
    await game.openSettings();
    await page.fill('#city-name', '再存一次');
    await page.locator('#city-name').press('Enter');
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as any).__persistCalls)).toBe(mode === 'unsupported' ? 0 : 1);
    await page.click('#cities');
    await expect(page.locator('#city-list-box')).toBeVisible();
    const note = page.locator('#persist-note');
    if (mode === 'denied') await expect(note).toHaveText('浏览器可能清除存档，建议导出备份');
    else await expect(note).toBeHidden();
    if (mode === 'denied') await page.screenshot({ path: test.info().outputPath('persist-denied.png') });
  });
}
