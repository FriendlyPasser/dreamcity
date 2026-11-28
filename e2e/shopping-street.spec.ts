import { type Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { City, type Kind } from '../src/core';
import { encodeSaveFile } from '../src/savefile';
import { THRIVING_DAYS, shoppingClusters } from '../src/shoppingstreet';
import { streetsOf } from '../src/names';
import { newState, step } from '../src/sim';

function streetSave(obstructed = false) {
 const city = new City(), sim = newState(), offset = (city.size-32)/2;
 sim.cityName = '商店街测试城';
 for (let x = 0; x < city.size; x++) city.roads[(16+offset)*city.size+x] = 1;
 const lots: [Kind, number, number, number?, number?][] = [
  ['shop', 11, 15, 2], ['mixed', 13, 14, 0, 1], ['shop', 15, 15, 1, 2], ['shop', 23, 15, 2, 1],
  ['utility', 8, 14], ['park', 17, 14], ['school', 6, 14], ['police', 19, 14], ['clinic', 21, 14],
  ...[9, 11, 13, 15, 17, 19, 21, 23].map((x): [Kind, number, number, number] => ['home', x, 19, x%5]),
  ['tree', 10, 15, 1], ['tree', 12, 13, 3], ['tree', 16, 14, 1], ['tree', 17, 13, 3], ['tree', 18, 13, 1],
 ];
 for (const [kind, x, y, color, variant] of lots) expect(city.place(kind, x+offset, y+offset, color, variant)).not.toBeNull();
 const streets = streetsOf(city).list;
 for (let i = 1; i < THRIVING_DAYS; i++) step(city, sim);
 expect(shoppingClusters(city, streets)).toEqual([]);
 const before = encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
 step(city, sim);
 const [cluster] = shoppingClusters(city, streets);
 expect(cluster?.shops).toHaveLength(3);
 if (obstructed) expect(city.place('highrise', 15+offset, 17+offset)).not.toBeNull();
 const save = obstructed ? encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 }) : before;
 return { save, x: cluster.tile%city.size, y: Math.floor(cluster.tile/city.size) };
}

async function signPixels(page: Page, png: Buffer, point: { x: number; y: number }, radius = 75) {
 return page.evaluate(async ({ url, x, y, radius }) => {
  const img = new Image(); img.src = url; await img.decode();
  const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
  const ctx = canvas.getContext('2d')!; ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(Math.round(x)-radius, Math.round(y)-Math.ceil(radius/2), radius*2, radius);
  let pixels = 0;
  for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]-0x31) <= 10 && Math.abs(data[i+1]-0x5d) <= 10 && Math.abs(data[i+2]-0x50) <= 10) pixels++; // within the paper grain's shift (#274)
  return pixels;
 }, { url: `data:image/png;base64,${png.toString('base64')}`, ...point, radius });
}

test('the same road gains its shopping sign as shops trade, with the HUD hidden', async ({ page, game }, info) => {
 const { save, x, y } = streetSave();
 await page.emulateMedia({ reducedMotion: 'reduce' });
 await game.boot();
 const speed = await game.speed();
 if (speed !== '0') await page.locator(`[data-speed="${speed}"]`).click();
 await page.locator('#import-file').setInputFiles({ name: 'shopping-street.json', mimeType: 'application/json', buffer: Buffer.from(save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('商店街测试城');
 await game.settled();
 const defaultZoom = await game.dc(d => d.camera.zoom);
 await game.look(x+.5, y+.5, defaultZoom);
 await game.dc(d => { d.setTime(.5); d.setWeather('clear'); });
 await page.keyboard.press('h');
 await expect(page.locator('body')).toHaveClass(/ui-hidden/);
 expect(await game.dc(d => d.sim.day)).toBe(THRIVING_DAYS-1);
 const beforeDefault = await page.screenshot({ path: info.outputPath('before-default.png') });
 expect(await signPixels(page, beforeDefault, await game.screenOf(x, y))).toBe(0);
 await game.look(x+.5, y+.5, 2.25);
 const point = await game.screenOf(x, y);
 const before = await page.screenshot({ path: info.outputPath('before.png') });
 expect(await signPixels(page, before, point)).toBe(0);
 await page.keyboard.press('Space');
 await expect.poll(() => game.dc(d => d.sim.day)).toBeGreaterThanOrEqual(THRIVING_DAYS);
 await page.keyboard.press('Space');
 await expect.poll(() => game.speed()).toBe('0');
 await game.dc(d => d.setTime(.5));
 const after = await page.screenshot({ path: info.outputPath('after.png') });
 expect(await signPixels(page, after, point)).toBeGreaterThan(200);
 await game.look(x+.5, y+.5, defaultZoom);
 const afterDefault = await page.screenshot({ path: info.outputPath('after-default.png') });
 expect(await signPixels(page, afterDefault, await game.screenOf(x, y))).toBeGreaterThan(100);
});

test('a foreground high-rise cannot hide the mature street name', async ({ page, game }, info) => {
 const { save, x, y } = streetSave(true);
 await page.emulateMedia({ reducedMotion: 'reduce' });
 await game.boot();
 const speed = await game.speed();
 if (speed !== '0') await page.locator(`[data-speed="${speed}"]`).click();
 await page.locator('#import-file').setInputFiles({ name: 'shopping-street.json', mimeType: 'application/json', buffer: Buffer.from(save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('商店街测试城');
 await game.settled();
 await game.look(x+.5, y+.5, await game.dc(d => d.camera.zoom));
 await game.dc(d => { d.setTime(.5); d.setWeather('clear'); });
 await page.keyboard.press('h');
 await expect(page.locator('body')).toHaveClass(/ui-hidden/);
 const image = await page.screenshot({ path: info.outputPath('foreground-highrise.png') });
 expect(await signPixels(page, image, await game.screenOf(x, y), 150)).toBeGreaterThan(250);
 for (const facing of [1, 2, 3]) {
  await page.keyboard.press('e');
  await expect.poll(() => game.dc(d => d.camera.facing)).toBe(facing);
  expect(await signPixels(page, await page.screenshot(), await game.screenOf(x, y), 300), `sign at facing ${facing}`).toBeGreaterThan(250);
 }
});
