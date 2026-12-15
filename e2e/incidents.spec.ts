import { test, expect } from './fixtures';
import { incidentCity } from './incident-city';

test('a fire engine responds on the road and can be followed; the home records the call', async ({ page, game }, info) => {
 await game.boot();
 if (await game.speed() !== '0') await page.locator(`[data-speed="${await game.speed()}"]`).click();
 const { save, time } = incidentCity();
 await game.dc(d => d.setDayMs([Infinity, 3600, 1800, 900]));
 await page.locator('#import-file').setInputFiles({ name: 'incident-city.json', mimeType: 'application/json', buffer: Buffer.from(save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('消防演练');
 await game.settled();
 await game.tool('select');
 await page.evaluate(time => (window as any).dreamcity.setTime(time), time);
 await game.look(125, 128, 1.3);
 await page.locator('[data-speed="1"]').click();
 const screen = await page.waitForFunction(() => {
  const d = (window as any).dreamcity;
  const v = d.vehicleSpots.find((v: any) => v.kind === 'emergency');
  if (!v || v.x < 121 || v.x > 125) return null;
  document.querySelector<HTMLElement>('[data-speed="1"]')!.click();
  const p = d.screenOf(v.x-.5,v.y-.5);
  return { x: p.x, y: p.y-11*d.camera.zoom };
 });
 const { x, y } = (await screen.jsonValue())!;
 await page.mouse.click(x,y);
 await expect(page.locator('#follow-card')).toContainText('消防车');
 await page.screenshot({ path: info.outputPath('engine-follow.png') });
 await page.keyboard.press('Escape');
 await game.clickTile(126, 126);
 await expect(page.locator('[data-incident-rows]')).toContainText(/火情.*分钟/);
 await page.screenshot({ path: info.outputPath('incident-card.png') });
});
