import { test, expect, expectClickable, boxOf, inside, viewport } from './fixtures';
import { emptyBusChallenge } from './bus-challenge-city';

test('公交之城：客流进度和空驶线路在地图旁可见', async ({ page, game }) => {
 await game.boot(); await game.settled();
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await page.locator('#import-file').setInputFiles({ name: 'bus-challenge.json', mimeType: 'application/json', buffer: Buffer.from(emptyBusChallenge()) });
 await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('公交客流观察');
 await game.settled();
 for (let i = 0; i < 8 && await page.locator('#guide:not([hidden]) #guide-skip').isVisible(); i++) await page.click('#guide-skip');
 await game.openSettings();
 await expect(page.locator('#challenge-note')).toContainText('有客流的线路 0/2');
 await page.screenshot({ path: test.info().outputPath('bus-city-ridership-progress.png') });
 await page.click('#btn-settings');
 await game.look(132, 127, 1.5);
 await page.click('#rail-bus');
 await expect(page.locator('#transit-legend')).toContainText('灰线：空驶');
 await page.screenshot({ path: test.info().outputPath('bus-city-empty-lines.png') });
});
// The first town of the 小本经营 balance run (PLAYS.shoestring in scripts/challengeplay.ts; that file pulls in the sim, which
// the test runner's loader cannot read, so its first steps are repeated here): a plant, 小路 grids, homes, shops, a workshop.
type E = Record<string, unknown>;
function grid(x0: number, y0: number, cols: number, rows: number, zones: number[][]): E[] {
  const p = 9, out: E[] = [], x1 = x0+cols*p, y1 = y0+rows*p, pt = (x: number, y: number) => ({ x, y });
  for (let j = 0; j <= rows; j++) out.push({ t: 'road', a: pt(x0, y0+j*p), b: pt(x1, y0+j*p), level: 2 });
  for (let i = 0; i <= cols; i++) out.push({ t: 'road', a: pt(x0+i*p, y0), b: pt(x0+i*p, y1), level: 2 });
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) out.push({ t: 'zone', a: pt(x0+i*p+1, y0+j*p+1), b: pt(x0+(i+1)*p-1, y0+(j+1)*p-1), z: zones[j][i] });
  return out;
}
const SHOESTRING: E[] = [{ t: 'service', kind: 'utility', p: { x: 96, y: 125 } }, ...grid(99, 109, 3, 2, [[1, 1, 1], [1, 1, 1]]), ...grid(99, 128, 3, 1, [[2, 2, 3]])];

// Challenge maps (#84): the welcome dialog's third mode and map picker, the tool bar's locks, and a stamp in the city list.
const pick = async (page: import('@playwright/test').Page, mode: string) => page.locator('label.preset', { has: page.locator(`input[name="new-mode"][value="${mode}"]`) }).click();
const pickMap = async (page: import('@playwright/test').Page, id: string) => page.locator('label.preset', { has: page.locator(`input[name="new-challenge"][value="${id}"]`) }).click();

test('挑战：欢迎框选「挑战」后换成地图选择，整个对话框一屏放得下 @layout', async ({ page, game }) => {
  await game.boot({ welcome: true });
  const dlg = page.locator('#welcome');
  await expect(dlg).toBeVisible();
  await expect(page.locator('#challenge-row')).toBeHidden();
  await pick(page, 'challenge');
  await expect(page.locator('#challenge-row')).toBeVisible();
  await expect(page.locator('#preset-row')).toBeHidden();
  await expect(page.locator('#start-guided')).toContainText('开始挑战');
  await expect(page.locator('#challenge-line')).toContainText('目标：做到 2,000 人');
  await expect(page.locator('#challenge-line')).toContainText('同一个开局，可以和朋友比谁用的月份少');
  await pickMap(page, 'coast');
  await expect(page.locator('#challenge-line')).toContainText('平均通勤不超过 12 分钟');
  const vp = viewport(page), [box] = await boxOf(page, ['#welcome']);
  expect(inside(box, vp), `dialog inside ${vp.width}×${vp.height}`).toBe(true);
  // One screen: nothing to scroll inside the dialog either.
  expect(await page.$eval('#welcome', d => d.scrollHeight <= d.clientHeight+1)).toBe(true);
  await expectClickable(page, ['label.preset:has(input[name="new-mode"])', 'label.preset:has(input[name="new-challenge"])', '#start-guided', '#start-demo', '#new-name', '#challenge-code', '#use-challenge-code']);
  await page.screenshot({ path: test.info().outputPath(`welcome-challenge-${vp.width}x${vp.height}.png`) });
  // Switching to 自由建造 keeps the terrain row while arming free build; back to 经营 keeps the starter button copy.
  await expect(page.locator('[aria-label="新城市玩法"]')).toBeVisible();
  await pick(page, 'free');
  await expect(page.locator('input[name="new-mode"][value="free"]')).toBeChecked();
  await expect(page.locator('#preset-row')).toBeVisible(); await expect(page.locator('#challenge-row')).toBeHidden();
  await pick(page, 'build');
  await expect(page.locator('#preset-row')).toBeVisible(); await expect(page.locator('#challenge-row')).toBeHidden();
  await expect(page.locator('#start-guided')).toContainText('从一片空地开始');
});

test('挑战分享码：复制开局，拒绝无效码，再以相同地图与规则新建挑战', async ({ context, page, game }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await game.boot({ welcome: true });
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await pick(page, 'challenge'); await pickMap(page, 'shoestring');
  await page.locator('#new-name').fill('分享者');
  await page.locator('#start-guided').click();
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('分享者');
  const start = () => game.dc(d => ({ land: d.land(), challenge: d.sim.challenge, money: d.sim.money, months: d.sim.chMonths }));
  const first = await start();
  expect(first).toMatchObject({ challenge: 'shoestring', money: 8000, months: 0 });
  await game.openSettings();
  await page.locator('#copy-challenge-code').click();
  await expect(page.locator('#challenge-share-status')).toContainText('已复制');
  const code = await page.evaluate(() => navigator.clipboard.readText());
  expect(code).toBe('DC1-SHOESTRING-XJ');
  await page.screenshot({ path: test.info().outputPath('challenge-code-copied.png') });

  await page.locator('#cities').click();
  await pickMap(page, 'coast');
  const input = page.locator('#challenge-code');
  await input.fill('DC2-SHOESTRING-XJ');
  await input.press('Enter');
  await expect(page.locator('#challenge-code-status')).toContainText('无效或版本不受支持');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('input[name="new-challenge"][value="coast"]')).toBeChecked();
  await expect(page.locator('#welcome')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('challenge-code-invalid.png') });
  await input.fill(code);
  await page.locator('#use-challenge-code').click();
  await expect(page.locator('input[name="new-challenge"][value="shoestring"]')).toBeChecked();
  await expect(page.locator('#challenge-code-status')).toContainText('已选中分享的开局');
  await page.locator('#new-name').fill('接收者');
  await page.screenshot({ path: test.info().outputPath('challenge-code-redeemed.png') });
  await page.locator('#start-guided').click();
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('接收者');
  expect(await start()).toEqual(first);
  await game.openSettings(); await page.locator('#cities').click();
  await expect(page.locator('#city-list')).toContainText('分享者');
});

test('挑战：三种玩法都能开新城；挑战城的工具条锁定写明原因，设置里有进度 @smoke', async ({ page, game }) => {
  test.setTimeout(240_000);
  await game.boot();
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  const start = async (mode: string, map?: string) => {
    await game.openSettings(); await page.click('#cities');
    await expect(page.locator('#welcome')).toBeVisible();
    await pick(page, mode); if (map) await pickMap(page, map);
    await page.click('#start-guided');
    // Match the challenge id, not just "a challenge": going from one challenge city to the next, the old one already passes.
    await page.waitForFunction(([mode, map]) => {
      const d = (window as any).dreamcity;
      return d.sim.pop === 0 && Boolean(d.sim.free) === (mode === 'free') &&
        d.sim.challenge === (mode === 'challenge' ? map : '') && d.list().every((b: any) => b.wild);
    }, [mode, map ?? ''], { timeout: 30_000 });
    await game.settled();
  };
  // 经营
  await start('build');
  expect(await game.dc(d => [d.sim.free, d.sim.challenge, d.sim.money])).toEqual([0, '', 20000]);
  await game.tool('zoneI'); await expect(page.locator('[data-industry="3"]')).toBeEnabled();
  // 自由建造
  await start('free');
  expect(await game.dc(d => [d.sim.free, d.sim.challenge])).toEqual([1, '']);
  await expect(page.locator('#money')).toHaveText('不限');
  // 挑战 · 没有烟囱: the workshop tile is locked and says why; the tool falls back to the tech park.
  await start('challenge', 'nosmoke');
  expect(await game.dc(d => [d.sim.free, d.sim.challenge, d.sim.money, d.sim.chMonths])).toEqual([0, 'nosmoke', 20000, 0]);
  await expect(page.locator('#toast')).toContainText('挑战「没有烟囱」');
  await game.tool('zoneI');
  const ws = page.locator('[data-industry="3"]');
  await expect(ws).toBeDisabled(); await expect(ws).toContainText('挑战里不能用'); await expect(ws).toHaveAttribute('title', '「没有烟囱」不能划这种区。');
  await expect(page.locator('[data-industry="7"]')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('nosmoke-locked.png') });
  // A patched front end that sends the edit anyway: refused with the same reason, nothing painted.
  const r = await game.dc(d => d.act({ t: 'zone', a: { x: 100, y: 120 }, b: { x: 103, y: 123 }, z: 3 }));
  expect(r.ok).toBe(false); expect(r.msg).toBe('「没有烟囱」不能划这种区。');
  await game.settled();
  expect((await game.tile(101, 121)).zone).toBe(0);
  await game.openSettings();
  await expect(page.locator('#challenge-note')).toContainText('挑战「没有烟囱」 · 第 1 个月');
  await expect(page.locator('#go-free')).toBeHidden();
  // 挑战 · 公交之城: no 大道.
  await start('challenge', 'buses');
  await game.tool('road');
  await expect(page.locator('[data-road-level="3"]')).toBeDisabled();
  await expect(page.locator('[data-road-level="3"]')).toHaveAttribute('title', '「公交之城」不能修这种路。');
  await expect(page.locator('[data-road-level="2"]')).toBeEnabled();
  // 挑战 · 窄长海岸: no buying land, and the settings say so.
  await start('challenge', 'coast');
  await game.openSettings();
  await expect(page.locator('#expand-open')).toBeDisabled();
  await expect(page.locator('#expand-note')).toContainText('不能扩张'); await expect(page.locator('#expand-note')).toHaveAttribute('title', '「窄长海岸」不能扩张地图。');
  expect(await game.dc(d => d.land().open.filter((v: number) => v).length)).toBe(8);
  await page.screenshot({ path: test.info().outputPath('coast-settings.png') });
  // A usual city afterwards has every tile back.
  await start('build');
  await game.tool('road'); await expect(page.locator('[data-road-level="3"]')).toBeEnabled();
  await game.openSettings(); await expect(page.locator('#expand-open')).toBeEnabled(); await expect(page.locator('#challenge-note')).toBeHidden();
});

test('挑战：河心岛渡口外架桥，拖动时就写明不行，松手也不修；渡口里可以修', async ({ page, game }) => {
  test.setTimeout(120_000);
  await game.boot();
  await game.openSettings(); await page.click('#cities');
  await pick(page, 'challenge'); await pickMap(page, 'island');
  await page.click('#start-guided');
  await page.waitForFunction(() => (window as any).dreamcity.sim.challenge === 'island', null, { timeout: 30_000 });
  await game.settled();
  await game.tool('road');
  // Across the south of the ring, away from the fords.
  await game.look(150, 127, 1.5);
  let tag = '', bad = false;
  await game.drag([150, 128], [150, 140], async () => {
    await expect(page.locator('#cost-tag')).toBeVisible();
    tag = await page.locator('#cost-tag').innerText(); bad = await page.locator('#cost-tag').evaluate(e => e.classList.contains('bad'));
    await page.screenshot({ path: test.info().outputPath('island-bridge-refused.png') });
  });
  expect(tag).toBe('「河心岛」只能在渡口架桥。'); expect(bad).toBe(true);
  await game.settled();
  expect((await game.tile(150, 132)).road).toBeFalsy();
  await expect(page.locator('#toast')).toContainText('只能在渡口架桥');
  // At the north ford the same drag is a priced bridge and is built.
  await game.look(150, 122, 1.5);
  await game.drag([150, 127], [150, 114], async () => {
    tag = await page.locator('#cost-tag').innerText(); bad = await page.locator('#cost-tag').evaluate(e => e.classList.contains('bad'));
  });
  expect(tag).toMatch(/含 \d+ 格桥 · ¥/); expect(bad).toBe(false);
  await game.settled();
  expect((await game.tile(150, 121)).road).toBeTruthy();
  await page.screenshot({ path: test.info().outputPath('island-ford-bridge.png') });
});

test('挑战：小本经营真的做到后，月底盖章，城市列表显示章和用了几个月', async ({ page, game }) => {
  test.setTimeout(240_000);
  await game.boot();
  await game.openSettings(); await page.click('#cities');
  await page.fill('#new-name', '算盘町');
  await pick(page, 'challenge'); await pickMap(page, 'shoestring');
  await page.click('#start-guided');
  await page.waitForFunction(() => (window as any).dreamcity.sim.challenge === 'shoestring', null, { timeout: 30_000 });
  expect(await game.dc(d => d.sim.money)).toBe(8000);
  // The balance run's first town, sent as edits through the front end; then the city grows on its own until the map stamps it.
  const plan = SHOESTRING;
  const refused = await page.evaluate(es => es.map(e => (window as any).dreamcity.act(e)).filter((r: any) => !r.ok && !/已经是/.test(r.msg ?? '')).map((r: any) => r.msg), plan);
  expect(refused).toEqual([]);
  await game.settled();
  // Every status line, kept: at 三倍速 a festival notice can take the toast a moment after the stamp.
  await page.evaluate(() => { const w = window as any; w.__toasts = []; new MutationObserver(recs => { for (const r of recs) r.addedNodes.forEach(n => w.__toasts.push(n.textContent)); }).observe(document.querySelector('#toast')!, { childList: true, characterData: true, subtree: true }); });
  await page.click('[data-speed="3"]');
  await page.waitForFunction(() => {
    if ((window as any).dreamcity.sim.chDone !== 1) return false;
    document.querySelector<HTMLButtonElement>('[data-speed="3"]')!.click();
    return true;
  }, null, { timeout: 180_000 });
  await expect.poll(() => game.speed()).toBe('0');
  const months = await game.dc(d => d.sim.chMonths);
  expect(months).toBeGreaterThanOrEqual(3); expect(months).toBeLessThanOrEqual(12);
  await expect.poll(() => page.evaluate(() => [...new Set((window as any).__toasts.filter((t: string) => t.includes('挑战「小本经营」完成了')))])).toEqual([`挑战「小本经营」完成了，用了 ${months} 个月。城市列表里盖上了章。`]);
  await game.openSettings();
  await expect(page.locator('#challenge-note')).toContainText(`完成了：用了 ${months} 个月`);
  await page.click('#cities');
  const slot = page.locator('#city-list .slot.current');
  await expect(slot).toContainText(`挑战「小本经营」 · 已完成 · 用了 ${months} 个月`);
  await expect(slot.locator('.stamp')).toHaveText(`小本经营 · ${months} 个月`);
  await page.screenshot({ path: test.info().outputPath('city-list-stamp.png') });
});
