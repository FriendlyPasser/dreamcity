import type { Page } from '@playwright/test';

export async function settleBuildingCards(page: Page) {
 const target = await page.evaluate(() => (Math.floor((window as any).dreamcity.sim.day / 30) + 1) * 30);
 await runToDay(page, target);
 await page.waitForFunction(day => (window as any).dreamcity.sim.buildingMonth?.day >= day, target);
 await page.locator('[data-speed="3"]').evaluate(e => (e as HTMLButtonElement).click());
}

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
