import { test, expect, expectClickable } from './fixtures';
import { readFile } from 'node:fs/promises';
import { City, createEmpty, housesPeople, ZONE_OF } from '../src/core';
import { newState, analyze, POLLUTED_LOT } from '../src/sim';
import { encodeSaveFile, decodeSaveFile } from '../src/savefile';

test('自动建设接入住宅并长出房屋，停止后不再划区铺路', async ({page,game})=>{
 await game.boot();
 const city=createEmpty(),sim=newState(17);
 city.place('utility',250,125,1);sim.money=100000;sim.demand={r:1,c:.2,i:.5};sim.cityName='自动建设验收';sim.tutorial=99;
 await game.openSettings();
 await page.locator('#import-file').setInputFiles({name:'auto.json',mimeType:'application/json',buffer:Buffer.from(encodeSaveFile({city:city.serialize(),sim,savedAt:1}))});
 await expect.poll(()=>game.dc(d=>d.sim.cityName)).toBe('自动建设验收');
 await page.keyboard.press('Escape');
 await game.dc(d=>d.setDayMs([Infinity,500,500,500]));
 await game.look(250,126,1.3);
 const layout=()=>game.dc(d=>{let roads=0,zones=0;for(let y=0;y<d.mapSize;y++)for(let x=0;x<d.mapSize;x++){const t=d.tile(x,y);if(t.road)roads++;if(t.zone)zones++;}return {roads,zones};});
 const before=await layout();
 await page.click('#auto-build');
 if(await game.speed()==='0')await page.click('[data-speed="1"]');
 await expect.poll(()=>layout().then(v=>v.zones),{timeout:60000}).toBeGreaterThan(before.zones);
 expect(await game.dc(d=>{for(let y=0;y<d.mapSize;y++)for(let x=0;x<d.mapSize;x++)if(d.tile(x,y).zone===1){let near=false;for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++)if(Math.abs(dx)+Math.abs(dy)<=3&&x+dx>=0&&y+dy>=0&&x+dx<d.mapSize&&y+dy<d.mapSize&&d.tile(x+dx,y+dy).road)near=true;if(!near)return false;}return true;})).toBe(true);
 await expect.poll(()=>game.dc(d=>d.list().filter((b:any)=>b.kind==='home').length),{timeout:90000}).toBeGreaterThan(0);
 await expect.poll(()=>game.dc(d=>d.list().filter((b:any)=>b.kind==='factory').length),{timeout:90000}).toBeGreaterThan(0);
 const grownDay=await game.dc(d=>d.sim.day);
 await page.waitForFunction(day=>(window as any).dreamcity.sim.day>=day+8,grownDay,{timeout:60000});
 await game.dc(d=>d.setDayMs([Infinity,Infinity,Infinity,Infinity]));await game.settled();
 await expect(page.locator('#guide')).not.toContainText('工坊烟尘吹到住宅了');
 await game.openSettings();
 const [download]=await Promise.all([page.waitForEvent('download'),page.click('#export')]);
 const saved=decodeSaveFile(await readFile((await download.path())!,'utf8')),grown=City.from(saved.city),a=analyze(grown,saved.sim);
 const homes=[...grown.buildings.values()].filter(b=>housesPeople(ZONE_OF[b.kind]));expect(homes.length).toBeGreaterThan(0);
 for(const b of homes)for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++)expect(a.pollution[y*grown.size+x]).toBeLessThan(POLLUTED_LOT);
 await page.keyboard.press('Escape');
 await game.dc(d=>d.setDayMs([Infinity,500,500,500]));
 await page.click('#auto-build');await game.settled();
 await expect(page.locator('#auto-build')).toHaveAttribute('aria-pressed','false');
 const stopped=await layout(),day=await game.dc(d=>d.sim.day);
 await page.waitForFunction(day=>(window as any).dreamcity.sim.day>=day+5,day,{timeout:60000});
 expect(await layout()).toEqual(stopped);
 expect(await game.dc(d=>d.undoDepth())).toBe(0);
 await page.screenshot({path:'test-results/autobuild-houses-stopped.png'});
});

test('自动建设按钮在各窗口可点击 @layout',async({page,game},info)=>{
 await game.boot();await expectClickable(page,['#auto-build']);
 await page.click('#auto-build');await expectClickable(page,['#auto-build']);
 await page.screenshot({path:`test-results/autobuild-${info.project.name}.png`});
});
