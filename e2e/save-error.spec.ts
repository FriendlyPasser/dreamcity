import { expect, inside, test, viewport } from './fixtures';

test('城市列表：所有存档损坏时，在窗口内显示读取错误 @layout @smoke', async ({ page, game }, info) => {
 await page.route('**/save-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
 await page.goto('/save-fixture');
 await page.evaluate(() => new Promise<void>((resolve, reject) => {
  const request = indexedDB.open('dreamcity', 1);
  request.onupgradeneeded = () => {
   const store = request.result.createObjectStore('saves');
   store.put([{ id: 'a', name: '测试城', day: 60, pop: 500, savedAt: 1 }], 'cities');
   store.put(null, 'city:a');
   store.put(null, 'backup:"a":0000000030');
  };
  request.onerror = () => reject(request.error);
  request.onsuccess = () => { request.result.close(); resolve(); };
 }));
 await game.boot({ welcome: true });
 const dialog = page.locator('#welcome');
 await dialog.locator('[data-open="a"]').click();
 const error = dialog.getByRole('alert');
 await expect(error).toBeVisible();
 await expect(error).toContainText('读取「测试城」失败：存档内容已损坏');
 expect(inside((await error.boundingBox())!, viewport(page))).toBe(true);
 await dialog.screenshot({ path: info.outputPath('unreadable-save.png') });
});
