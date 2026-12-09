import { City } from '../src/core';
import { encodeSaveFile } from '../src/savefile';
import { newState, serializeSimulationCity, step } from '../src/sim';
import { test, expect } from './fixtures';

test('污染与噪音图层、住宅详情显示沿街车流', async ({ page, game }, info) => {
 const city = new City(256), sim = newState(7), n = city.size, y = 125;
 city.roads.fill(3, y*n+90, y*n+163);
 for (let x = 103; x < 124; x += 2) city.place('home', x, y-2, 0, 0, { w: 2, d: 2, floors: 4 });
 for (let x = 146; x < 161; x += 2) city.place('factory', x, y+1);
 sim.cityName = '车流测试';
 sim.day = 28;
 while (sim.day < 31) step(city, sim, true, 'dense');
 expect(sim.buildingMonth?.reports[city.at(123, y-1)!.id]?.trafficEnvironment).toBeTruthy();
 const saved = serializeSimulationCity(city, sim);
 expect(saved.commute?.length).toBeGreaterThan(0);
 const save = encodeSaveFile({ city: saved, sim, savedAt: 1 });
 await page.emulateMedia({ reducedMotion: 'reduce' });
 await game.boot();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await page.locator('#import-file').setInputFiles({ name: 'traffic-environment.json', mimeType: 'application/json', buffer: Buffer.from(save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe(sim.cityName);
 await game.settled();
 await page.keyboard.press('Escape');
 for (let i = 0; i < 8 && await page.locator('#guide:not([hidden]) #guide-skip').isVisible(); i++) await page.click('#guide-skip');
 await game.look(124, y-1, 1);
 for (const [layer, label] of [['pollution', '污染'], ['noise', '噪音']]) {
  const button = page.locator(`[data-info="layer:${layer}"]`);
  await button.click();
  await expect(page.locator('#layer-legend-name')).toHaveText(label);
  await expect.poll(() => game.dc(d => d.layerTransition.displayed)).toBe(layer);
  await page.screenshot({ path: info.outputPath(`${layer}.png`) });
 }
 await page.locator('[data-info="layer:noise"]').click();
 await game.tool('select');
 await game.look(123, y-1, 1.2);
 await game.clickTile(123, y-1);
 await page.locator('#card-body details.card-more > summary').click();
 const source = page.locator('#card-body [data-traffic-source]');
 await expect(source).toHaveText('车流');
 await expect(source.locator('svg')).toBeVisible();
 await page.screenshot({ path: info.outputPath('traffic-source.png') });
});
