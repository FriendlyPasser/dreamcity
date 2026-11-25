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

test('月结自动备份：主存档损坏后自动恢复并告知玩家', async ({ page, game }, info) => {
 await game.boot();
 await expect.poll(async () => (await saveState(page)).primaryDay).toBeDefined();
 if (await game.speed() !== '0') await page.keyboard.press('p');
 await game.dc(d => { d.setDay(29); d.setDayMs([Infinity, 500, Infinity, Infinity]); });
 await expect.poll(async () => (await saveState(page)).primaryDay).toBe(29);
 await page.click('[data-speed="1"]');
 await expect.poll(async () => (await saveState(page)).backups).toEqual([30]);
 await page.click('[data-speed="1"]');
 await saveState(page, true);
 await page.reload();
 const notice = page.locator('#toast');
 await expect(notice).toBeVisible();
 await expect(notice).toContainText('无法读取主存档，已从月末备份恢复');
 expect((await game.state()).day).toBeGreaterThanOrEqual(30);
 await page.screenshot({ path: info.outputPath('month-end-recovery.png') });
});
