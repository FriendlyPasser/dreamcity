import { test, expect } from './fixtures';
import { City, WATER } from '../src/core';
import { encodeSaveFile } from '../src/savefile';
import { newState } from '../src/sim';

test('build a waterfront promenade and see stonework replace the old road', async ({ page, game }, info) => {
 const city = new City(), sim = newState(), x = city.size/2, y = x+1;
 sim.cityName = 'Promenade Test';
 for (let j = x-8; j <= x+8; j++) {
  city.roads[y*city.size+j] = 1;
  for (let k = y+1; k <= y+5; k++) city.terrain[k*city.size+j] = WATER;
 }
 city.place('shop', x-3, y-1, 0, 2);
 city.place('mixed', x-1, y-2, 1, 2);
 city.place('shop', x+2, y-1, 2);
 await page.emulateMedia({ reducedMotion: 'reduce' });
 await game.boot();
 const speed = await game.speed();
 if (speed !== '0') await page.locator(`[data-speed="${speed}"]`).click();
 const save = encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
 await page.locator('#import-file').setInputFiles({ name: 'promenade.json', mimeType: 'application/json', buffer: Buffer.from(save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe(sim.cityName);
 await game.settled();
 await game.look(x+.5, y+.5, 1.55);
 await game.dc(d => { d.setTime(.5); d.setWeather('clear'); });
 await game.tool('road');
 await page.locator('[data-road-level="4"]').click();
 await expect(page.locator('[data-road-level="4"]')).toHaveAttribute('aria-pressed', 'true');
 await game.drag([x-4, y], [x+4, y]);
 await game.settled();
 expect(await game.tile(x, y)).toMatchObject({ level: 4 });
 await page.mouse.move(4, 4);
 await page.keyboard.press('h');
 await expect(page.locator('body')).toHaveClass(/ui-hidden/);
 const png = await page.screenshot({ path: info.outputPath('waterfront-promenade.png') });
 const p = await game.screenOf(x, y);
 const stonePixels = await page.evaluate(async ({ src, p }) => {
  const img = new Image(); img.src = src; await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.width; canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(p.x-24, p.y-11, 48, 22);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]-221)<=10 && Math.abs(data[i+1]-192)<=10 && Math.abs(data[i+2]-155)<=10) count++; // the paper grain (#274) shifts colours a few levels
  return count;
 }, { src: `data:image/png;base64,${png.toString('base64')}`, p });
 expect(stonePixels).toBeGreaterThan(20);
});
