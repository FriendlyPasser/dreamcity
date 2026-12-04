import { test, expect, expectClickable } from './fixtures';
import { readFile } from 'node:fs/promises';
import { City, createEmpty, housesPeople, ZONE_OF, PRESET_LABEL, type Land } from '../src/core';
import { newState, analyze, POLLUTED_LOT, type SimState } from '../src/sim';
import { encodeSaveFile, decodeSaveFile } from '../src/savefile';
import { autoBuildCity } from './autobuild-city';
import type { Game } from './fixtures';
import { createChallenge, startChallenge } from '../src/challenges';

const mapCounts=(game:Game)=>game.dc(d=>{let roads=0,zones=0;for(let y=0;y<d.mapSize;y++)for(let x=0;x<d.mapSize;x++){const t=d.tile(x,y);if(t.road)roads++;if(t.zone)zones++;}return {roads,zones,day:d.sim.day,homes:d.list().filter((b:any)=>b.kind==='home').length};});
async function importCity(game:Game,city:City,sim:SimState){
 await game.boot();await game.dc(d=>d.setDayMs([Infinity,Infinity,Infinity,Infinity]));await game.openSettings();
 await game.page.locator('#import-file').setInputFiles({name:'auto190.json',mimeType:'application/json',buffer:Buffer.from(encodeSaveFile({city:city.serialize(),sim,savedAt:1}))});
 await expect.poll(()=>game.dc(d=>d.sim.cityName)).toBe(sim.cityName);await game.page.keyboard.press('Escape');await game.look(128,123,1);
 await game.dc(d=>d.setDayMs([Infinity,500,500,500]));
}
async function importAutoCity(game:Game,developed=false,blocked?:'money'|'terrain',land?:Land){
 const {city,sim}=autoBuildCity(developed,land);if(blocked==='money')sim.money=2999;if(blocked==='terrain')city.open.fill(0);
 await importCity(game,city,sim);
}

for(const preset of ['plain','valley','bay'] as const)test(`${PRESET_LABEL[preset]}新城：60 天内自动水电、划区并迎来首批居民`,async({page,game})=>{
 await importAutoCity(game,false,undefined,{preset,seed:17});
 expect((await mapCounts(game)).zones).toBe(0);expect(await game.dc(d=>d.list().length)).toBe(0);
 await page.click('#auto-build');if(await game.speed()==='0')await page.click('[data-speed="1"]');
 await page.waitForFunction(()=>{
  const d=(window as any).dreamcity;
  if(d.sim.pop>0 || d.sim.day>=60){d.setDayMs([Infinity,Infinity,Infinity,Infinity]);return true;}
  return false;
 },null,{timeout:90000});
 await game.settled();const state=await mapCounts(game);
 expect(state.day).toBeLessThanOrEqual(60);expect(await game.dc(d=>d.sim.pop)).toBeGreaterThan(0);expect(state.zones).toBeGreaterThan(0);
 expect(await game.dc(d=>d.list().filter((b:any)=>b.kind==='utility').length)).toBe(1);
 expect(await game.dc(d=>{for(let y=0;y<d.mapSize;y++)for(let x=0;x<d.mapSize;x++){const t=d.tile(x,y);if(t.zone&&!t.open)return false;}return true;})).toBe(true);
 if(preset==='valley'){
  await game.dc(d=>d.setDayMs([Infinity,500,500,500]));
  await page.waitForFunction(()=>{const d=(window as any).dreamcity;if(d.sim.day<20)return false;d.setDayMs([Infinity,Infinity,Infinity,Infinity]);return true;},null,{timeout:60000});
  await game.settled();await game.look(128,120,1.6);
  await page.screenshot({path:test.info().outputPath('valley-growth.png')});
 }
});

test('没有烟囱挑战：自动建设只划允许的区，并长出居民',async({page,game})=>{
 const city=createChallenge('nosmoke'),sim=newState(17);startChallenge(sim,'nosmoke');
 sim.cityName='没有烟囱 · 自动建设验收';sim.tutorial=99;sim.demand={r:1,c:.5,i:1.5};
 await importCity(game,city,sim);await page.click('#auto-build');if(await game.speed()==='0')await page.click('[data-speed="1"]');
 await page.waitForFunction(()=>{
  const d=(window as any).dreamcity;if(d.sim.day<20)return false;
  d.setDayMs([Infinity,Infinity,Infinity,Infinity]);return true;
 },null,{timeout:60000});
 await game.settled();expect(await game.dc(d=>d.sim.pop)).toBeGreaterThan(0);
 expect(await game.dc(d=>{for(let y=0;y<d.mapSize;y++)for(let x=0;x<d.mapSize;x++){const t=d.tile(x,y);if(t.zone===3 || t.zone&&!t.open)return false;}return true;})).toBe(true);
 expect(await game.dc(d=>d.list().some((b:any)=>b.kind==='factory'))).toBe(false);
 await game.look(128,120,1.6);await game.openSettings();await expect(page.locator('#challenge-note')).toContainText('没有烟囱');
 await page.screenshot({path:test.info().outputPath('challenge-nosmoke.png')});
});

test('新城自动起步：无需手动铺路或水电，自动铺路划区并长出住宅 @smoke',async({page,game})=>{
 await importAutoCity(game);const before=await mapCounts(game);await page.click('#auto-build');
 if(await game.speed()==='0')await page.click('[data-speed="1"]');
 await expect.poll(()=>mapCounts(game).then(s=>s.roads),{timeout:30000}).toBeGreaterThan(before.roads);
 await expect.poll(()=>mapCounts(game).then(s=>s.homes),{timeout:60000}).toBeGreaterThan(0);
 expect(await game.dc(d=>d.list().some((b:any)=>b.kind==='utility'))).toBe(true);
});

test('有野生树木的新城自动铺路并建水电站',async({page,game})=>{
 await page.addInitScript(()=>{Math.random=()=>1/2**31;});
 await game.boot();
 await game.dc(d=>d.setDayMs([Infinity,Infinity,Infinity,Infinity]));
 await game.newCity();await game.settled();
 const trees=await game.dc<{x:number;y:number}[]>(d=>d.list().filter((b:any)=>b.wild && d.tile(b.x,b.y).open).map(({x,y}:{x:number;y:number})=>({x,y})));
 expect(trees.length).toBeGreaterThan(0);
 await page.click('#auto-build');
 if(await game.speed()==='0')await page.click('[data-speed="1"]');
 await game.dc(d=>d.setDayMs([Infinity,500,500,500]));
 await expect.poll(()=>game.dc(d=>d.list().some((b:any)=>b.kind==='utility'))).toBe(true);
 await expect.poll(()=>page.evaluate(lots=>lots.some(({x,y})=>{const t=(window as any).dreamcity.tile(x,y);return t.road && !t.building;}),trees)).toBe(true);
});

test('沿街用地耗尽后开支路、开发，再次扩路；停止后不再铺路划区',async({page,game})=>{
 await importAutoCity(game,true);const before=await mapCounts(game);await page.click('#auto-build');
 if(await game.speed()==='0')await page.click('[data-speed="1"]');
 await expect.poll(()=>mapCounts(game).then(s=>s.roads),{timeout:30000}).toBeGreaterThan(before.roads);
 const first=await mapCounts(game);
 await expect.poll(()=>mapCounts(game).then(s=>s.zones),{timeout:60000}).toBeGreaterThan(before.zones+8);
 await expect.poll(()=>mapCounts(game).then(s=>s.roads),{timeout:60000}).toBeGreaterThan(first.roads);
 const second=await mapCounts(game);
 await expect.poll(()=>mapCounts(game).then(s=>s.zones),{timeout:60000}).toBeGreaterThan(second.zones);
 await page.waitForFunction(day=>(window as any).dreamcity.sim.day>=day+65,before.day,{timeout:90000});
 const late=await mapCounts(game);
 await page.waitForFunction(day=>(window as any).dreamcity.sim.day>=day+10,late.day,{timeout:30000});
 expect((await mapCounts(game)).zones).toBeGreaterThan(late.zones);
 await page.click('#auto-build');await game.settled();const stopped=await mapCounts(game);
 await page.waitForFunction(day=>(window as any).dreamcity.sim.day>=day+5,stopped.day,{timeout:30000});
 const after=await mapCounts(game);expect(after.roads).toBe(stopped.roads);expect(after.zones).toBe(stopped.zones);
 await game.tool('road');
});

for(const blocked of ['money','terrain'] as const)test(`自动建设受阻显示具体原因：${blocked} @layout`,async({page,game})=>{
 await importAutoCity(game,false,blocked);const before=await mapCounts(game);await page.click('#auto-build');
 if(await game.speed()==='0')await page.click('[data-speed="1"]');
 await expect(page.locator('#auto-build-note')).toHaveText(blocked==='money'?'资金不足':'地块已用完，需要扩张地图');
 await expect(page.locator('#auto-build-note')).toHaveAttribute('title',blocked==='money'?/需 ¥3,200.*水电站/:/未开放.*扩张/);
 await game.dc(d=>d.setDayMs([Infinity,Infinity,Infinity,Infinity]));await game.settled();
 const note=page.locator('#auto-build-note'),detail=(await note.getAttribute('title'))!,label=await note.textContent(),speed=await game.speed();
 await expect(note).toHaveAttribute('aria-label',`${label}：${detail}`);expect(await note.evaluate(el=>el.tabIndex)).toBe(0);
 await note.focus();await page.keyboard.press('Enter');await expect(note).toHaveText(detail);await expect(note).toHaveAttribute('aria-expanded','true');
 await expectClickable(page,['#auto-build','#auto-build-note']);
 await note.press('Space');await expect(note).toHaveText(label!);expect(await game.speed()).toBe(speed);
 await note.click();await expect(note).toHaveText(detail);await expect(note).toHaveAttribute('aria-expanded','true');
 await expectClickable(page,['#auto-build','#auto-build-note']);
 expect(await page.locator('#auto-build-note').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 if(page.viewportSize()?.width===390)await page.screenshot({path:test.info().outputPath(`pause-${blocked}-expanded.png`)});
 const after=await mapCounts(game);expect(after.roads).toBe(before.roads);expect(after.zones).toBe(before.zones);
 await page.click('#auto-build');await expect(page.locator('#auto-build-note')).toBeEmpty();await expect(page.locator('#auto-build-note')).toHaveAttribute('title','');
});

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

test('自动建设策略可在各窗口切换，刷新后保留 @layout',async({page,game})=>{
 await game.boot();
 const strategy=page.getByRole('combobox',{name:'自动建设策略'});
 await expectClickable(page,['#auto-build','#auto-build-strategy']);
 await expect(strategy).toHaveValue('standard');
 await expect(strategy.locator('option')).toHaveText(['标准混建','留绿建园','优先中低密']);
 await strategy.selectOption('green');
 await page.reload();
 await expect(strategy).toHaveValue('green');
 await strategy.selectOption('low-medium');
 await expect(strategy).toHaveValue('low-medium');
});

test('水电站被既有建筑堵死时自动拆除腾地并建成水电站',async({page,game})=>{
 const city=createEmpty(),sim=newState(17);
 sim.money=10000;sim.demand={r:1,c:0,i:0};sim.cityName='自动拆建验收';sim.tutorial=99;
 const n=city.size;
 for(let x=94;x<n;x++)for(const y of [125,126,129,130])city.place('shop',x,y,1,0,{w:1,d:1,floors:1})!.occ=0.1;
 for(const [x,y] of [[93,127],[93,128],[92,127],[92,128]])city.place('shop',x,y,1,0,{w:1,d:1,floors:1})!.occ=0.1;
 await importCity(game,city,sim);
 const beforeShops=await game.dc(d=>d.list().filter((b:any)=>b.kind==='shop').length);
 await page.click('#auto-build');
 if(await game.speed()==='0')await page.click('[data-speed="1"]');
 await page.waitForFunction(()=>{
  const d=(window as any).dreamcity;
  if(!d.list().some((b:any)=>b.kind==='utility'))return false;
  d.setDayMs([Infinity,Infinity,Infinity,Infinity]);return true;
 },null,{timeout:60000});
 await game.settled();
 expect(await game.dc(d=>d.list().filter((b:any)=>b.kind==='shop').length)).toBeLessThan(beforeShops);
});
