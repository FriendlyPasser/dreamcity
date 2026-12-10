import {test,expect} from './fixtures';
import {tourismCity} from './tourism-city';
import {settleBuildingCards} from './monthstats';

test('地方小机场：真实公共工具建造、6×6、撤销、唯一拒绝、卡片和飞机',async({page,game})=>{
 await game.boot();
 await page.locator('#import-file').setInputFiles({name:'airport-town.json',mimeType:'application/json',buffer:Buffer.from(tourismCity())});
 await expect.poll(()=>game.dc(d=>d.sim.cityName)).toBe('河风小城');await game.settled();
 const speed=await game.speed();if(speed!=='0')await page.click(`[data-speed="${speed}"]`);
 await page.keyboard.press('Escape');for(let i=0;i<8&&await page.locator('#guide:not([hidden]) #guide-skip').isVisible();i++)await page.click('#guide-skip');
 await game.look(29,109,1.5);await game.tool('service');await page.click('[data-size="large"]');await page.click('[data-service="airport"]');
 await expect(page.locator('#tool-hint')).toContainText('1500');await page.keyboard.press('h');
 await game.clickTile(26,106);await game.settled();expect((await game.tile(31,111)).kind).toBe('airport');
 await page.keyboard.press('Control+z');await game.settled();expect((await game.tile(31,111)).kind).not.toBe('airport');
 await game.clickTile(26,106);await game.settled();await game.clickTile(35,106);await game.settled();
 expect(await game.dc(d=>d.list().filter((b:any)=>b.kind==='airport').length)).toBe(1);
 await page.keyboard.press('h');await expect(page.locator('#toast')).toContainText('已经建在 (26, 106)');
 await settleBuildingCards(page);
 await game.tool('select');await game.look(29,109,1.5);await game.clickTile(28,106);
 for(const text of ['地方小机场','6×6','上限 750','12 台','0.48','12 格'])await expect(page.locator('#card-body')).toContainText(text);
 await page.keyboard.press('Escape');await game.dc(d=>d.setDayMs([Infinity,Infinity,Infinity,Infinity]));await page.click('[data-speed="1"]');
 await expect.poll(()=>game.dc(d=>d.planes),{timeout:90_000}).toBeGreaterThan(0);
 await page.click('[data-speed="1"]');await game.settled();const day=await game.dc(d=>d.sim.day);
 expect(await game.dc(d=>d.planes)).toBe(1);expect(await game.dc(d=>d.sim.day)).toBe(day);
});
