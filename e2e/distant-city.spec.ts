import { test, expect } from './fixtures';
import { City, WATER } from '../src/core';
import { heightOf } from '../src/art';
import { clampZoom } from '../src/cameramotion';
import { encodeSaveFile } from '../src/savefile';
import { newState } from '../src/sim';

test('the city centre roof is selectable at minimum zoom without changing the shop’s real floors', async ({ page, game }) => {
 const city = new City(), sim = newState(2), n = city.size;
 sim.cityName = '水岸城区';
 for (let y = 103; y < 137; y++) for (let x = 135; x < 140; x++) city.terrain[y*n+x] = WATER;
 for (let y = 104; y < 136; y++) city.roads[y*n+132] = 3;
 for (let x = 103; x < 145; x++) if (x !== 132) city.roads[120*n+x] = 1;
 for (let y = 104; y < 136; y++) for (let x = 104; x < 135; x++)
  if (!city.road(x, y)) city.place('shop', x, y, 0, 0, { w: 1, d: 1, floors: 1 });

 await page.emulateMedia({ reducedMotion: 'reduce' });
 await game.boot();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 const buffer = Buffer.from(encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 }));
 await page.locator('#import-file').setInputFiles({ name: 'waterfront.json', mimeType: 'application/json', buffer });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe(sim.cityName);
 await game.look(120, 120, clampZoom(0));
 await expect.poll(() => game.dc(d => d.chunks.pending)).toBe(false);
 const centre = () => game.dc(d => {
  for (const { x, y, kind } of d.list()) {
   const levels = kind === 'shop' && d.skylineRoof(x, y);
   if (levels?.shown >= 4) return { ...d.screenOf(x, y), ...levels, zoom: d.camera.zoom };
  }
  return null;
 });
 await expect.poll(centre).not.toBeNull();
 const roof = (await centre())!;
 expect(roof.saved).toBe(1);
 await page.mouse.click(roof.x, roof.y-heightOf({ floors: roof.shown })*roof.zoom+1);
 await expect(page.locator('#building-card')).toBeVisible();
 await expect(page.locator('#card-body')).toContainText('1 层');
});
