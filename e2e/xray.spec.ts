import { test, expect } from './fixtures';

test('tall buildings in front of the cursor fade while building or holding X',async({page,game})=>{
 await game.boot();
 const tower=await game.dc(d=>d.tile(118,124));
 expect(tower.kind).toBe('tower');
 await game.look(118,124,1);
 const behind=await game.screenOf(116,122),front=await game.screenOf(121,127);
 await page.mouse.move(behind.x,behind.y);
 await page.waitForTimeout(300);
 expect(await game.dc(d=>d.xray.faded)).toEqual([]);
 await game.tool('road');
 await page.mouse.move(behind.x+1,behind.y+1);
 await expect.poll(()=>game.dc(d=>d.xray.faded)).toContain(tower.building);
 // Turning the camera and back with the mouse still keeps aiming at the cell under the pointer.
 await page.keyboard.press('e');await page.keyboard.press('q');
 await expect.poll(()=>game.dc(d=>d.camera.facing??0)).toBe(0);
 await expect.poll(()=>game.dc(d=>d.xray.faded)).toContain(tower.building);
 await page.mouse.move(front.x,front.y);
 await expect.poll(()=>game.dc(d=>d.xray.faded)).toEqual([]);
 await game.tool('select');
 await page.mouse.move(behind.x,behind.y);
 await page.keyboard.down('x');
 await expect.poll(()=>game.dc(d=>d.xray.held)).toBe(true);
 await expect.poll(()=>game.dc(d=>d.xray.faded)).toContain(tower.building);
 await page.keyboard.up('x');
 await expect.poll(()=>game.dc(d=>d.xray.faded)).toEqual([]);
});
