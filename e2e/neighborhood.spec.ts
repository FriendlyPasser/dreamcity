import { test, expect, expectClickable } from './fixtures';
import { City, WATER } from '../src/core';
import { FESTIVALS, YEAR, type FestivalId } from '../src/festivals';
import { encodeSaveFile } from '../src/savefile';
import { CAL_START } from '../src/seasons';
import { newState } from '../src/sim';
import { settleBuildingCards } from './monthstats';

const group = (name: string) => `[data-facility-group="${name}"]`;
const tile = (kind: string) => `[data-service="${kind}"]`;
const festivalDay = (id: FestivalId) => (YEAR+FESTIVALS.find(f => f.id === id)!.start-CAL_START)%YEAR;

test('公共工具的服务、文化、清洁能源分组在各视口可用 @layout', async ({ page, game }) => {
 await game.boot();
 await game.tool('service');
 await expectClickable(page, ['[data-facility-group]', '[data-service]:not([hidden])'], '公共服务');
 await page.click(group('culture'));
 await expect(page.locator(group('culture'))).toHaveAttribute('aria-pressed', 'true');
 await expectClickable(page, ['[data-facility-group]', tile('shrine'), tile('bathhouse'), tile('community')], '文化');
 await page.click(group('energy'));
 await expect(page.locator(group('energy'))).toHaveAttribute('aria-pressed', 'true');
 await expectClickable(page, ['[data-facility-group]', tile('solar'), tile('windmill')], '清洁能源');
 await expect(page.locator(tile('utility'))).toBeHidden();
 await page.click(group('services'));
 await expect(page.locator(tile('utility'))).toBeVisible();
});

test('在实际地图上建造五种小设施，节日会场与迎风供给可见，撤销正常', async ({ page, game }, info) => {
 test.slow();
 const city = new City(), sim = newState(62), n = city.size;
 const summer = festivalDay('natsu'), winter = festivalDay('yuki');
 sim.cityName = '风铃海岸'; sim.milestone = 3; sim.money = 36000; sim.day = summer-1;
 for (let y = 0; y < n; y++) for (let x = 136; x < n; x++) city.terrain[y*n+x] = WATER;
 for (let x = 0; x < 136; x++) city.roads[130*n+x] = 1;
 for (const x of [118, 122, 125, 128, 131, 134]) city.place(x === 118 ? 'utility' : 'home', x, 131, 2);
 for (const [x, y] of [[120,129],[123,127],[126,127],[129,127],[132,135],[135,135]]) city.place('tree', x, y, 1);
 const save = encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
 await game.boot();
 const speed = await game.speed(); if (speed !== '0') await page.click(`[data-speed="${speed}"]`);
 await page.locator('#import-file').setInputFiles({ name: 'coast.json', mimeType: 'application/json', buffer: Buffer.from(save) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('风铃海岸');
 await game.settled();
 for (let i = 0; i < 8 && await page.locator('#guide:not([hidden]) #guide-skip').isVisible(); i++) await page.click('#guide-skip');
 await game.dc(d => { d.setWeather('clear'); d.setTime(.5); });
 await game.look(128.5, 130, 1.8);
 await game.tool('service');
 await page.click(group('culture'));
 for (const [kind, x] of [['shrine', 121], ['bathhouse', 124], ['community', 127]] as const) {
  await game.tool('service'); await page.click(tile(kind)); await game.clickTile(x, 128); await game.settled();
  expect((await game.tile(x+1,129)).kind).toBe(kind);
 }
 await game.tool('service'); await page.click(group('energy'));
 await page.click(tile('solar'));
 for (const [x, y] of [[130, 128], [131, 128], [130, 129], [131, 129]]) {
  await game.clickTile(x,y); await game.settled(); expect((await game.tile(x,y)).kind).toBe('solar');
 }
 await game.tool('service'); await page.click(tile('windmill'));
 const p = await game.screenOf(134,128);
 await page.mouse.move(p.x, p.y);
 await expect(page.locator('#cost-tag')).toContainText('供给 630');
 await game.clickTile(134,128); await game.settled();
 expect((await game.tile(135,129)).kind).toBe('windmill');
 await page.keyboard.press('Control+z'); await game.settled();
 expect((await game.tile(135,129)).kind).toBeUndefined();
 await game.clickTile(134,128); await game.settled();
 await settleBuildingCards(page);
 await game.tool('select');
 await game.look(128.5, 130, 1.65);
 await page.screenshot({ path: info.outputPath('day-all-five.png') });
 await game.look(133, 128.5, 2.8);
 await game.clickTile(135,129);
 await expect(page.locator('#card-body')).toContainText('水电供给');
 await expect(page.locator('#card-body')).toContainText('水边或地图边缘 · 迎风');
 await expect(page.locator('#card-body')).toContainText(/\d+ \/ 3110/);
 await page.screenshot({ path: info.outputPath('clean-energy-card.png') });
 await page.keyboard.press('Escape');
 await page.evaluate(day => (window as typeof window & { dreamcity: { setDay(day: number): void } }).dreamcity.setDay(day), summer);
 await game.dc(d => d.setTime(.04));
 await game.look(123.5, 128.5, 2.55);
 await expect.poll(() => game.dc(d => d.festive.pieces)).toBeGreaterThan(0);
 await expect.poll(() => game.dc(d => d.festival)).toBe('natsu');
 await expect(page.locator('#fest')).toHaveAttribute('title', /神社覆盖/);
 await game.clickTile(122,129);
 await expect(page.locator('#card-body')).toContainText('节日会场');
 await expect(page.locator('#card-body')).toContainText('等下一场节日');
 await page.screenshot({ path: info.outputPath('shrine-festival-night.png') });
 await page.keyboard.press('Escape');
 await page.evaluate(day => (window as typeof window & { dreamcity: { setDay(day: number): void } }).dreamcity.setDay(day), winter);
 await game.dc(d => d.setTime(.55));
 await expect.poll(() => game.dc(d => d.festival)).toBe('yuki');
 await game.look(128.5, 130, 1.8);
 await page.screenshot({ path: info.outputPath('winter-festival.png') });
});
