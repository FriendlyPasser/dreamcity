import { test, expect } from './fixtures';

test('rapid layer clicks keep the last target and allow pan, zoom and selection while fading',async({page,game},info)=>{
 await game.boot();
 await game.dc(d=>{d.setDayMs([Infinity,Infinity,Infinity,Infinity]);d.setTransitionMs(60000);});
 const building=await game.dc(d=>d.list().find((b:any)=>b.kind==='home'&&b.x>=120&&b.x<=130&&b.y>=125&&b.y<=135));
 await game.look(building.x,building.y,1.2);
 await page.click('[data-info="layer:police"]');
 await expect.poll(()=>game.dc(d=>d.layerTransition.alpha)).toBe(1);
 await page.click('[data-info="layer:age"]');
 await page.click('[data-info="layer:health"]');
 await page.click('[data-info="layer:wealth"]');
 await expect(page.locator('[data-info="layer:wealth"]')).toHaveAttribute('aria-pressed','true');
 await expect.poll(()=>game.dc(d=>d.layerTransition.alpha>0&&d.layerTransition.alpha<1)).toBe(true);
 await page.screenshot({path:info.outputPath('mid-layer-fade.png')});
 const before=await game.dc(d=>d.camera);
 await page.keyboard.down('ArrowRight');await expect.poll(()=>game.dc(d=>d.camera.x)).not.toBe(before.x);await page.keyboard.up('ArrowRight');
 await page.mouse.move(800,400);await page.mouse.wheel(0,-80);
 await expect.poll(()=>game.dc(d=>d.camera.zoom)).not.toBe(before.zoom);
 await game.clickTile(building.x+.5,building.y+.5);await expect(page.locator('#building-card')).toBeVisible();
 await expect.poll(()=>game.dc(d=>d.layerTransition)).toEqual({displayed:'wealth',target:'wealth',alpha:1,dim:.45}); // buildings stay readable over a data layer (#276)
 await page.click('#layer-return');
 await expect.poll(()=>game.dc(d=>d.layerTransition)).toEqual({displayed:'none',target:'none',alpha:0,dim:1});
});

test('season fades release textures and allow panning and building selection',async({page,game},info)=>{
 test.setTimeout(240_000);
 await game.boot();
 await game.dc(d=>{d.setDayMs([Infinity,Infinity,Infinity,Infinity]);d.setWeather('clear');d.setTime(.5);d.setDay(0);});
 await game.settled();
 if((await game.speed())!=='1')await page.click('[data-speed="1"]');
 await expect.poll(()=>game.speed()).toBe('1');
 await game.look(125,130,1.2);
 await expect.poll(()=>game.dc(d=>d.chunks.pending)).toBe(false);
 const baseline=await game.dc(d=>d.textures);
 await game.dc(d=>d.setDay(270));
 await expect.poll(()=>game.dc(d=>d.cityMotion.season!=null)).toBe(true);
 await game.dc(d=>d.seekSeason(.5));
 const mixed=await game.dc(d=>{
  const trees=d.list().filter((b:any)=>b.kind==='tree').slice(0,120).map((b:any)=>d.treeSeason(b.x,b.y));
  return [...new Set(trees)].length;
 });
 expect(mixed).toBe(2);
 await page.screenshot({path:info.outputPath('season-mid-fade.png')});
 const before=await game.dc(d=>d.camera.x);
 await page.keyboard.down('ArrowRight');
 await expect.poll(()=>game.dc(d=>d.camera.x)).not.toBe(before);
 await page.keyboard.up('ArrowRight');
 await game.look(125,130,1.2);
 const building=await game.dc(d=>d.list().find((b:any)=>b.kind==='home'&&b.x>=120&&b.x<=130&&b.y>=125&&b.y<=135));
 expect(building).toBeTruthy();
 await game.tool('select');await game.clickTile(building.x+.5,building.y+.5);
 await expect(page.locator('#building-card')).toBeVisible();
 await game.dc(d=>d.seekSeason(1));
 await expect.poll(()=>game.dc(d=>d.cityMotion.season)).toBe(null);
 await page.mouse.click(720, 300);await page.keyboard.press('Space');
 await expect.poll(()=>game.speed()).toBe('0');
 await game.dc(d=>d.setDay(0));
 await expect.poll(()=>game.dc(d=>d.season)).toBe('autumn');
 await expect.poll(()=>game.dc(d=>d.chunks.pending),{timeout:90_000}).toBe(false);
 // Mid-mix builds a second season's art, then releases it; the count may drop below the pre-mix baseline as the cache drops unused variants.
 expect(await game.dc(d=>d.textures)).toBeLessThanOrEqual(baseline);
});
