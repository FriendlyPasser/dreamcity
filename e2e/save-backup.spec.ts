import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

function saveState(page: Page, corrupt = false) {
 return page.evaluate(corrupt => new Promise<{ primaryDay?: number; backups: number[] }>((resolve, reject) => {
  const open = indexedDB.open('dreamcity', 1);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
   const db = open.result, tx = db.transaction('saves', corrupt ? 'readwrite' : 'readonly');
   const store = tx.objectStore('saves'), keys = store.getAllKeys();
   let primaryDay: number | undefined;
   keys.onsuccess = () => {
    const primary = keys.result.find(key => typeof key === 'string' && key.startsWith('city:'));
    if (primary === undefined) return;
    if (corrupt) store.put({ corrupt: true }, primary);
    else {
     const read = store.get(primary);
     read.onsuccess = () => { primaryDay = read.result?.sim?.day; };
    }
   };
   tx.oncomplete = () => {
    db.close();
    resolve({ primaryDay, backups: keys.result.flatMap(key => typeof key === 'string' && key.startsWith('backup:') ? [Number(key.slice(-10))] : []) });
   };
   tx.onabort = () => { db.close(); reject(tx.error); };
  };
 }), corrupt);
}

test('月结自动备份：主存档损坏后自动恢复并告知玩家 @smoke', async ({ page, game }, info) => {
 await game.boot({ welcome: true });
 await expect(page.locator('#welcome')).toBeVisible();
 await page.click('#start-demo');
 await expect.poll(async () => (await saveState(page)).primaryDay).toBeDefined();
 const monthEnd = await game.dc(d => {
  d.setDayMs([Infinity, Infinity, Infinity, Infinity]);
  const target = Math.floor(d.sim.day / 30) * 30 + 60;
  d.setDay(target - 1);
  return target;
 });
 await expect.poll(async () => (await saveState(page)).primaryDay).toBe(monthEnd - 1);
 await game.dc(d => d.setDayMs([Infinity, 500, Infinity, Infinity]));
 await expect.poll(async () => (await saveState(page)).backups).toContain(monthEnd);
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await saveState(page, true);
 await page.reload();
 const notice = page.locator('#toast');
 await expect(notice).toBeVisible();
 await expect(notice).toContainText('无法读取主存档，已从月末备份恢复');
 expect((await game.state()).day).toBeGreaterThanOrEqual(monthEnd);
 await page.screenshot({ path: info.outputPath('month-end-recovery.png') });
});
