import { test, expect } from './fixtures';

test('大正方形占地：四侧道路行人与车辆、白天和夜晚', async ({ page, game }, info) => {
 await game.boot();
 await expect.poll(()=>game.dc(d=>d.cars)).toBeGreaterThanOrEqual(0);
 await expect(game.dc(d=>d.occlusionFixture(5))).rejects.toThrow('Expected a 4×4');
 for (const size of [4,6,8]) {
  await page.evaluate(s=>(window as any).dreamcity.occlusionFixture(s),size);
  expect(await game.dc(d=>d.list().map((b:any)=>b.w))).toEqual([size,2,3,1,2]);
  const sides = new Set<string>();
  await expect.poll(async()=>{
   for(const p of await game.dc(d=>d.occlusionWalkers()) as {x:number;y:number}[]) {
    if(p.x<120)sides.add('back-x'); if(p.y<120)sides.add('back-y');
    if(p.x>=120+size)sides.add('front-x'); if(p.y>=120+size)sides.add('front-y');
   }
   return sides.size;
  },{timeout:60000}).toBe(4);
  expect(await game.dc(d=>d.cars)).toBeGreaterThan(4);
  for(const night of [false,true]) {
   await page.evaluate(n=>(window as any).dreamcity.occlusionNight(n),night);
   await expect.poll(()=>game.dc(d=>d.night)).toBe(night?1:0);
   await info.attach(`${size}x${size}-${night?'night':'day'}`,{body:await page.screenshot(),contentType:'image/png'});
  }
 }
});

test('a large rectangular facade sits behind the nearer house while the tram and bus run on opposite sides', async ({ page, game }, info) => {
 await game.boot();
 await game.dc(d=>d.occlusionFixture(6,2));
 expect(await game.dc(d=>d.list().map((b:any)=>[b.w,b.d]))).toContainEqual([6,2]);
 await expect.poll(()=>game.dc(d=>[d.buses,d.trams])).toEqual([1,1]);
 for(const night of [false,true]){
  await page.evaluate(n=>(window as any).dreamcity.occlusionNight(n),night);
  await expect.poll(()=>game.dc(d=>d.night)).toBe(night?1:0);
  await info.attach(`6x2-${night?'night':'day'}`,{body:await page.screenshot(),contentType:'image/png'});
 }
 await game.tool('erase');
 const overlap=await game.screenOf(120.75,122.45);
 await page.mouse.click(overlap.x,overlap.y-45);
 await game.settled();
 expect(await game.dc(d=>d.list().filter((b:any)=>b.x===120&&b.kind==='home').map((b:any)=>b.y))).toEqual([120,115,124]);
});
