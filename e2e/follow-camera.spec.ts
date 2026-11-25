import { test, expect } from './fixtures';
import { City } from '../src/core';
import { newState, pinFree } from '../src/sim';
import { encodeSaveFile } from '../src/savefile';

function followCity() {
 const city = new City(256), sim = newState(31);
 sim.free = 1; pinFree(sim); sim.cityName = '河畔漫游'; sim.tutorial = -1;
 for (let x = 111; x <= 151; x++) city.roads[128*city.size+x] = 2;
 const stops = [113, 149].map(x => city.place('stop', x, 127)!.id);
 for (const x of [120, 124, 128, 132, 136]) {
  city.place('home', x, 125, 1, 0, { w: 2, d: 2, floors: 2 });
  city.place('tree', x-1, 127, 3);
  city.place('tree', x+1, 131, 1);
 }
 city.place('tree', 122, 130, 1);
 sim.lines = [{ id: 1, name: '银杏环线', color: 0x76b094, stops, vehicles: 1 }];
 sim.nextLine = 2;
 return encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
}

test('click a visible bus to track it and exit with Escape, drag, or wheel', async ({ page, game }, info) => {
 await game.boot();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await page.locator('#import-file').setInputFiles({ name: 'follow-city.json', mimeType: 'application/json', buffer: Buffer.from(followCity()) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('河畔漫游');
 await game.settled();
 await game.tool('select');
 await game.dc(d => { d.setTime(.5); d.setWeather('clear'); });
 await game.look(123,128,.9);
 const card = page.locator('#follow-card'), hint = page.locator('#tool-hint');
 await page.waitForFunction(() => {
  const d = (window as any).dreamcity;
  const v = d.vehicleSpots.find((v: any) => v.kind==='bus');
  if (!v || v.x < 120.95 || v.x > 121.22 || v.y < 128.5) return false;
  document.querySelector<HTMLElement>('[data-speed="1"]')!.click();
  return true;
 });
 expect(await game.speed()).toBe('0');
 const besideTree = await game.dc(d => {
  const v = d.vehicleSpots.find((v: any) => v.kind==='bus'), p = d.screenOf(v.x-.5,v.y-.5);
  return { x:p.x, y:p.y-12.5*d.camera.zoom };
 });
 await page.mouse.click(besideTree.x,besideTree.y);
 await expect(card).toBeVisible();
 await page.keyboard.press('Escape');
 const clickBus = async (height = 8) => {
  const p = await page.evaluate(height => {
   const d = (window as any).dreamcity;
   const v = d.vehicleSpots.find((v: any) => v.kind==='bus'), p = d.screenOf(v.x-.5,v.y-.5);
   return { x:p.x, y:p.y-height*d.camera.zoom };
  }, height);
  await page.mouse.click(p.x,p.y);
  await expect(card).toContainText('公交 · 银杏环线');
  await expect(card).toBeVisible();
  await expect(hint).toBeHidden();
 };
 const sim = await game.dc(d => ({ day:d.sim.day, rng:d.sim.rng, edits:d.undoDepth() }));
 await clickBus(12.5);
 await page.locator('[data-speed="1"]').click();
 await expect.poll(() => game.dc(d => d.camera.zoom)).toBeCloseTo(1.35, 3);
 const x = await game.dc(d => d.camera.x);
 await expect.poll(async () => Math.abs((await game.dc(d => d.camera.x))-x)).toBeGreaterThan(35);
 const offset = await game.dc(d => {
  const v = d.vehicleSpots.find((v: any) => v.kind==='bus'), p = d.screenOf(v.x-.5,v.y-.5);
  const rail = document.querySelector('.info-rail')!.getBoundingClientRect().right;
  document.querySelector<HTMLElement>('[data-speed="1"]')!.click();
  return p.x-(innerWidth+Math.min(rail,innerWidth/3))/2;
 });
 expect(Math.abs(offset)).toBeLessThan(30);
 await page.screenshot({ path:info.outputPath('follow-camera.png') });
 await page.keyboard.press('Escape');
 await expect(card).toBeHidden();
 await expect(hint).toBeVisible();
 await clickBus();
 await page.mouse.move(900, 250); await page.mouse.down();
 await page.mouse.move(965, 275, { steps: 4 }); await page.mouse.up();
 await expect(card).toBeHidden();
 await clickBus();
 await page.mouse.move(900, 250); await page.mouse.wheel(0, 100);
 await expect(card).toBeHidden();
 expect(await game.dc(d => ({ day:d.sim.day, rng:d.sim.rng, edits:d.undoDepth() }))).toEqual(sim);
});
