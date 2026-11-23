import type { Page } from '@playwright/test';

export async function runToDay(page: Page, target: number) {
 await page.evaluate(() => (window as any).dreamcity.setDayMs([Infinity, Infinity, Infinity, 100]));
 const speed = page.locator('[data-speed="3"]');
 if (await speed.getAttribute('aria-pressed') !== 'true') await speed.evaluate(e => (e as HTMLButtonElement).click());
 await page.waitForFunction(day => {
  const d = (window as any).dreamcity;
  if (d.sim.day < day) return false;
  d.setDayMs([Infinity, Infinity, Infinity, Infinity]);
  return true;
 }, target, { timeout: 90_000 });
}
