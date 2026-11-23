import { test, expect } from './fixtures';

test.beforeEach(async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
});

test('four views preserve center, building picking, road elbows and zoning',async({page,game})=>{
 await game.boot();
 await game.dc(d=>d.occlusionFixture(4));
 await game.look(121.5,121.5,1);
 const screen=await game.screenOf(121,121);
 for(const facing of [1,2,3,0]){
  const before=await game.dc(d=>JSON.stringify(d.sim));
  if(facing===1)await page.locator('.top-actions [data-turn="right"]').click();
  else await page.keyboard.press('e');
  expect(await game.dc(d=>d.camera.facing)).toBe(facing);
  const p=await game.screenOf(121,121);
  expect(p.x).toBeCloseTo(screen.x);
  expect(p.y).toBeCloseTo(screen.y);
  expect(await game.dc(d=>JSON.stringify(d.sim))).toBe(before);
  const roof=await game.screenOf(122,122);
  await page.mouse.click(roof.x,roof.y-45);
  await expect(page.locator('#building-card')).toBeVisible();
  await expect(page.locator('#building-card .panel-title')).toContainText('住宅');
  await page.keyboard.press('Escape');

  await game.look(115,115,1);
  await game.tool('road');
  await game.drag([113,113],[116,116]);
  const elbow=facing%2?113:116,other=facing%2?116:113;
  expect((await game.tile(elbow,other)).road).toBe(true);
  expect((await game.tile(other,elbow)).road).toBe(false);
  await game.tool('zoneR');
  await game.drag([114,114],[115,115]);
  expect((await game.tile(114,115)).zone).toBe(1);
  await game.tool('erase');
  await game.clickTile(113,113);
  expect((await game.tile(113,113)).road).toBe(false);
  for(let i=0;i<3;i++)await page.keyboard.press('Control+z');
  await game.settled();
  await game.tool('select');
  await game.look(121.5,121.5,1);
 }
});

test('photographs turn in both directions, and the album restores the active view',async({page,game})=>{
 await game.boot();
 await page.keyboard.press('e');
 await game.openSettings();
 await page.click('#shot');
 await page.locator('#photo [data-turn="left"]').click();
 expect(await game.dc(d=>d.camera.facing)).toBe(0);
 await page.keyboard.press('q');
 expect(await game.dc(d=>d.camera.facing)).toBe(3);
 const [postcard]=await Promise.all([page.waitForEvent('download'),page.click('#photo-save')]);
 expect(postcard.suggestedFilename()).toMatch(/\.png$/);
 await page.keyboard.press('Escape');
 const view=await game.dc(d=>d.camera);
 expect((await game.dc(d=>d.albumNow())).bytes).toBeGreaterThan(0);
 expect(await game.dc(d=>d.camera)).toEqual(view);
});
