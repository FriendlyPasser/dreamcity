import { test, expect, expectClickable } from './fixtures';
import { City } from '../src/core';
import { newState, census, computeDemand, step } from '../src/sim';
import { encodeSaveFile } from '../src/savefile';
import { GARBAGE } from '../src/garbage';

function wasteTown(full=false){
 const city=new City(64),sim=newState(7);sim.cityName='清晨收运町';sim.milestone=4;sim.free=1;sim.money=100000;
 city.roads.fill(1,20*64,21*64);
 for(const x of [8,12,16]){const b=city.place('home',x,18)!;b.trash=60;}
 city.place('shop',20,18);city.place('factory',24,18);city.place('utility',28,18);
 const station=city.place('garbage',12,21)!;station.store=600;
 city.place('recycler',16,21);city.place('incinerator',20,21);
 const landfill=city.place('landfill',24,21)!;landfill.fill=full?GARBAGE.landfillCap:GARBAGE.landfillCap*.5;
 const counts=census(city);sim.pop=counts.pop;sim.jobs=counts.cJobs+counts.iJobs;sim.demand=computeDemand(counts,sim.taxes,sim.happiness);
 for(let day=0;day<30;day++)step(city,sim);
 return encodeSaveFile({city:city.serialize(),sim,savedAt:1});
}
test('垃圾：分类、预算、图层、四种设施与卡片 @layout',async({page,game},info)=>{
 await game.boot();
 await game.dc(d=>d.setDayMs([Infinity,Infinity,Infinity,Infinity]));
 await game.dc(d=>d.setMilestone(1));await game.tool('service');await page.click('[data-facility-group="garbage"]');
 await expect(page.locator('[data-service="garbage"]')).toBeDisabled();await expect(page.locator('[data-service="garbage"]')).toContainText('居民 150 解锁');
 await expect(page.locator('[data-service="recycler"]')).toContainText('居民 400 解锁');await expect(page.locator('[data-service="incinerator"]')).toContainText('居民 1000 解锁');
 await page.locator('#import-file').setInputFiles({name:'waste-town.json',mimeType:'application/json',buffer:Buffer.from(wasteTown())});
 await expect.poll(()=>game.dc(d=>d.sim.cityName)).toBe('清晨收运町');await game.settled();
 await page.waitForFunction(()=>{const d=(window as any).dreamcity;if(document.querySelector('[data-speed][aria-pressed="true"]'))document.querySelector<HTMLButtonElement>('[data-speed][aria-pressed="true"]')!.click();return d.worker.inFlight===0;});
 await game.tool('service');await page.click('[data-facility-group="garbage"]');
 for(const kind of ['garbage','landfill','incinerator','recycler']){await game.tool('service');const b=page.locator(`[data-service="${kind}"]`);await expect(b).toBeVisible();await expect(b).toBeEnabled();await expect(b).toContainText('免费');await b.click();await expect(b).toHaveAttribute('aria-pressed','true');}
 await game.tool('service');await expectClickable(page,['[data-facility-group]','#services [data-service]:not([hidden])'],'waste picker');
 await page.screenshot({path:info.outputPath('garbage-picker.png')});
 await page.click('#rail-power');const row=page.locator('[data-svc="garbage"]');await row.scrollIntoViewIfNeeded();
 for(const label of ['产生','收运','处理','站内暂存','填埋剩余','再生木材','再生零件','余热水电'])await expect(row).toContainText(label);
 const toggle=page.locator('#garbage-sorting');await toggle.check();await expect.poll(()=>game.dc(d=>d.sim.sorting)).toBe(true);
 const budget=row.locator('input[type="range"]');await budget.fill('120');await budget.dispatchEvent('input');await expect.poll(()=>game.dc(d=>d.sim.budgets.garbage)).toBe(1.2);
 await expectClickable(page,['#garbage-sorting','[data-svc="garbage"] input[type="range"]'],'waste controls');
 await page.screenshot({path:info.outputPath('garbage-services.png')});
 await row.locator('.svc-layer').click();await expect(page.locator('#layer-legend-name')).toHaveText('垃圾');
 await expect(page.locator('#layer-legend-high')).toHaveText('积存');
 const layer=page.locator('[data-info="layer:garbage"]');await expect(layer).toHaveAttribute('aria-pressed','true');await layer.click();
 const landfill=await game.dc(d=>d.list().find((b:any)=>b.kind==='landfill'));
 await game.tool('select');
 if(await page.locator('#guide:not([hidden]) #guide-skip').isVisible())await page.locator('#guide-skip').click();
 const compact=(page.viewportSize()?.width??0)<1100;
 if(compact)await page.keyboard.press('h');
 await game.look(landfill.x+1.5,landfill.y+1.5,1.2);await game.clickTile(landfill.x+1,landfill.y+1);
 if(compact)await page.keyboard.press('h');
 await expect(page.locator('#card-body')).toContainText('累计填埋');await expect(page.locator('#card-body')).toContainText('今天处理');
 await page.screenshot({path:info.outputPath('garbage-card.png')});
 if(info.project.name==='1440x900'){
  await page.click('#card-close');await game.look(landfill.x-4,landfill.y,2);await page.keyboard.press('h');
  await game.dc(()=>document.querySelector<HTMLButtonElement>('[data-speed="1"]')!.click());
  await expect.poll(()=>game.dc(d=>d.garbageTrucks)).toBeGreaterThan(0);
  await page.screenshot({path:info.outputPath('stage2.png')});
 }
});
test('填埋场已满：从卡片改造成公园并撤销',async({page,game})=>{
 await page.addInitScript(()=>{
  let release!:()=>void,held=false;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  (window as any).releaseStartup=()=>release();
  const transaction=IDBDatabase.prototype.transaction;
  const complete=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,'oncomplete')!;
  IDBDatabase.prototype.transaction=function(...args:Parameters<IDBDatabase['transaction']>){
   const tx=transaction.apply(this,args);
   if(args[1]==='readonly'&&!held){
    held=true;
    Object.defineProperty(tx,'oncomplete',{set(handler){complete.set!.call(tx,(event:Event)=>{void gate.then(()=>handler.call(tx,event));});}});
   }
   return tx;
  };
 });
 await game.boot();await game.dc(d=>d.setDayMs([Infinity,Infinity,Infinity,Infinity]));
 await page.locator('#import-file').setInputFiles({name:'full-landfill.json',mimeType:'application/json',buffer:Buffer.from(wasteTown(true))});
 await expect.poll(()=>game.dc(d=>d.sim.cityName)).toBe('清晨收运町');await game.settled();
 const landfill=await game.dc(d=>d.list().find((b:any)=>b.kind==='landfill'));
 await game.tool('select');await game.look(landfill.x+1.5,landfill.y+1.5,1.2);await page.mouse.click(720,450);
 await expect(page.locator('#landfill-park')).toBeVisible();
 expect(await game.dc(d=>d.ready)).toBe(false);
 await page.evaluate(()=>(window as any).releaseStartup());
 await page.waitForFunction(()=>(window as any).dreamcity.ready);
 expect(await game.dc(d=>d.sim.day)).toBe(30);
 expect(await game.dc(d=>d.camera.zoom)).toBe(1.2);
 await expect(page.locator('#landfill-park')).toBeVisible();
 await page.click('#landfill-park');await game.settled();expect((await game.tile(landfill.x,landfill.y)).kind).toBe('citypark');
 await page.keyboard.press('Control+z');await game.settled();expect((await game.tile(landfill.x,landfill.y)).kind).toBe('landfill');
});
