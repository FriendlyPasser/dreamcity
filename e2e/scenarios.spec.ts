import { test, expect, expectClickable } from './fixtures';

const starts = [
 ['smoke','煤烟散去之后','factory'],
 ['islands','潮声群岛','pier'],
 ['academy','银杏学园都市','university'],
 ['spring','老街的春天','bathhouse'],
 ['harbor','坡道上的海港町','station'],
] as const;

test('故事剧本 tab works by keyboard and exposes five choices @layout', async ({ page, game }) => {
 await game.boot({ welcome:true });
 const regular = page.getByRole('tab',{ name:'常规开局' }), story = page.getByRole('tab',{ name:'故事剧本' });
 await expect(regular).toHaveAttribute('aria-selected','true');
 await regular.focus();
 await page.keyboard.press('ArrowRight');
 await expect(story).toBeFocused();
 await expect(story).toHaveAttribute('aria-selected','true');
 await expect(page.getByRole('radio')).toHaveCount(5);
 await expectClickable(page,['#regular-tab','#scenario-tab','[name="new-scenario"]','#start-scenario']);
 await page.getByRole('radio',{ name:'老街的春天' }).check();
 await expect(page.locator('#scenario-preview-goals')).toContainText('育儿补贴');
 await page.getByRole('radio',{ name:'坡道上的海港町' }).check();
 await expect(page.locator('#scenario-preview-goals')).toContainText('250 位游客');
 await story.focus();
 await page.keyboard.press('Home');
 await expect(regular).toBeFocused();
 await expect(page.locator('#start-guided')).toBeVisible();
});

for (const [id,title,kind] of starts) {
 test(`welcome starts ${title} with its map and staged goals`, async ({ page, game }) => {
  await game.boot({ welcome:true });
  await page.getByRole('tab',{ name:'故事剧本' }).click();
  await page.getByRole('radio',{ name:title }).check();
  await expect(page.locator('#scenario-preview-goals li')).toHaveCount(2);
  await page.getByRole('button',{ name:'开始剧本' }).click();
  await expect(page.locator('#welcome')).toBeHidden();
  await expect.poll(() => game.dc(d => ({ id:d.sim.scenario, kinds:d.list().map((b: { kind:string }) => b.kind) })))
   .toEqual({ id, kinds:expect.arrayContaining([kind]) });
  await page.locator('#open-scenario').click();
  const dialog = page.getByRole('dialog',{ name:title });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[aria-current="step"]')).not.toBeEmpty();
  if (id!=='harbor') return;
  await page.keyboard.press('Escape');
  await game.dc(d => d.setDayMs([Infinity,Infinity,Infinity,Infinity]));
  await game.tool('road');
  await game.drag([244,128],[244,131]);
  await game.settled();
  await expect.poll(async () => (await game.tile(244,130)).road).toBeTruthy();
  await game.dc(d => d.setDayMs([Infinity,500,250,166]));
  await expect(page.locator('#open-scenario')).toHaveText('剧本 2/2');
  await game.openSettings();
  await page.locator('#cities').click();
  await page.getByRole('tab',{ name:'常规开局' }).click();
  await page.locator('#start-guided').click();
  await expect(page.locator('#open-scenario')).toBeHidden();
  await game.openSettings();
  await page.locator('#cities').click();
  await page.getByRole('button',{ name:`继续「${title}」` }).click();
  await expect(page.locator('#open-scenario')).toHaveText('剧本 2/2');
 });
}
