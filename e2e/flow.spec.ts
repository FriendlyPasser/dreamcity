import { test, expect, expectClickable } from './fixtures';

// Whole play loops through the real canvas and controls (1440×900 only). The new city has a two-lane avenue on
// rows 127–128 from x = 94; tiles below are chosen next to it.

test('新城市：建水电站 → 铺路 → 划区 → 生长 → 存档 → 换城 → 读档恢复 @smoke', async ({ page, game }) => {
  test.setTimeout(480_000);
  await game.boot();
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await game.newCity();
  await game.look(106, 121, 1.2);
  const money0 = (await game.state()).money;

  await game.tool('service');
  await page.click('[data-service="utility"]');
  await game.clickTile(100, 125);
  await expect.poll(() => game.dc(d => d.list().filter((b: any) => b.kind === 'utility').length)).toBe(1);

  await game.tool('road');
  let tag = '';
  await game.drag([106, 126], [106, 115], async () => { await expect(page.locator('#cost-tag')).toBeVisible(); tag = await page.locator('#cost-tag').innerText(); });
  expect(tag, 'cost preview while dragging a road').toMatch(/格.*¥|¥.*格/s);
  await game.settled();
  expect((await game.tile(106, 118)).road).toBe(true);

  await game.tool('zoneR');
  await game.drag([107, 115], [109, 126]);
  await game.tool('zoneC');
  await game.drag([103, 116], [105, 122]);
  await game.settled();
  expect((await game.tile(108, 120)).zone, 'residential zone painted').toBeGreaterThan(0);
  expect((await game.state()).money).toBeLessThan(money0);

  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, 500]));
  await page.click('[data-speed="3"]');
  await page.waitForFunction(() => {
    if ((window as any).dreamcity.list().filter((b: any) => !b.wild && b.kind !== 'utility').length < 2) return false;
    (window as any).dreamcity.setDayMs([Infinity, Infinity, Infinity, Infinity]);
    document.querySelector<HTMLButtonElement>('[data-speed="3"]')!.click();
    return true;
  }, null, { timeout: 60_000 });
  await expect.poll(() => game.speed()).toBe('0');
  await game.settled();
  const saved = await game.dc(d => ({ list: d.list().map((b: any) => `${b.kind}@${b.x},${b.y}`).sort(), day: d.sim.day, money: d.sim.money }));

  // No save button: starting another city saves this one, and it waits in 我的城市.
  await game.newCity();
  expect(await game.dc(d => d.list().filter((b: any) => !b.wild))).toHaveLength(0);

  await game.openSettings();
  await page.click('#cities');
  await expect(page.locator('#city-list li.current')).toContainText('未命名街区');
  await page.locator('#city-list li:not(.current)', { hasText: '未命名街区' }).locator('[data-open]').click();
  await expect.poll(() => game.dc(d => d.list().map((b: any) => `${b.kind}@${b.x},${b.y}`).sort())).toEqual(saved.list);
  const back = await game.state();
  expect(back.day).toBe(saved.day);
  expect(back.money).toBe(saved.money);
});

test('道路：费用预览、拆除、撤销；连按撤销逐步还原，资金一致（#10 回归） @smoke', async ({ page, game }) => {
  test.setTimeout(360_000);
  await game.boot();
  await game.newCity();
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity])); // freeze clock so money only moves with edits
  await expect.poll(() => game.speed()).toBe('0');
  await game.look(120, 122, 1.2);
  await game.settled();
  const m0 = (await game.state()).money;

  await game.tool('road');
  await game.drag([120, 126], [120, 119]);
  await game.settled();
  expect((await game.tile(120, 122)).road).toBe(true);
  const m1 = (await game.state()).money;
  expect(m1).toBeLessThan(m0);

  await game.tool('erase');
  let tag = '';
  await game.drag([120, 120], [120, 124], async () => { tag = await page.locator('#cost-tag').innerText(); });
  expect(tag, 'erase preview counts the road tiles').toMatch(/格路/);
  await game.settled();
  expect((await game.tile(120, 122)).road).toBe(false);

  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(async () => (await game.tile(120, 122)).road, { message: 'undo brings the erased road back' }).toBe(true);
  expect((await game.state()).money).toBe(m1);
  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(async () => (await game.tile(120, 122)).road).toBe(false);
  expect((await game.state()).money).toBe(m0);

  // #10: undo pressed before the worker has acknowledged the edit still lands exactly once.
  await game.tool('road');
  await game.drag([124, 126], [124, 120]);
  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(async () => (await game.tile(124, 123)).road).toBe(false);
  expect((await game.state()).money).toBe(m0);
  expect((await game.state()).depth).toBe(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#toast')).toContainText(/没有|撤销/);
});

test('覆盖图层：侧栏按钮打开 / 关闭图层与图例 @smoke', async ({ page, game }) => {
  await game.boot();
  const btn = page.locator('.layer-btn[data-info="layer:police"]');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#layer-legend')).toBeVisible();
  await expect(page.locator('#layer-legend-name')).not.toBeEmpty();
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#layer-legend')).toBeHidden();
  await page.locator('#rail-commute').click();
  await expect(page.locator('#layer-legend')).toBeVisible();
});

test('覆盖图层：从派出所图例按名称切换，再一键返回普通地图且不移动相机 @layout', async ({ page, game }) => {
  await game.boot();
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('银杏街区');
  await game.settled();
  await game.look(125, 130, 1.2);
  const camera = await game.dc(d => d.camera);
  const police = page.locator('[data-info="layer:police"]');
  const picker = page.getByRole('combobox', { name: '切换图层' });
  const back = page.getByRole('button', { name: '返回普通地图' });
  const legend = page.locator('#layer-legend');
  await police.click();
  await expect(page.locator('#layer-legend-name')).toHaveText('派出所覆盖');
  await expect(picker.locator('option:checked')).toHaveText('派出所覆盖');
  await expectClickable(page, ['#layer-picker', '#layer-return']);

  await picker.selectOption({ label: '电器供应' });
  await expect(page.locator('#layer-legend-name')).toHaveText('电器供应');
  await expect(police).toHaveAttribute('aria-pressed', 'false');
  await expect(picker.locator('option:checked')).toHaveText('电器供应');
  expect(await game.dc(d => d.camera)).toEqual(camera);

  await picker.selectOption({ label: '公共交通' });
  await expect(page.locator('#transit-legend')).toBeVisible();
  await expect(page.locator('#rail-bus')).toHaveClass(/\bactive\b/);
  await expectClickable(page, ['#layer-picker', '#layer-return']);
  await back.click();
  await expect(legend).toBeHidden();
  await expect(page.locator('#rail-bus')).not.toHaveClass(/\bactive\b/);
  expect(await game.dc(d => d.camera)).toEqual(camera);

  await police.click();
  const speed = await game.speed();
  await back.press('Space');
  await expect(legend).toBeHidden();
  await expect(police).toBeFocused();
  expect(await game.speed()).toBe(speed);
});

test('隐藏界面：H 与按钮都能隐藏并恢复，恢复后控件可用', async ({ page, game }) => {
  await game.boot();
  await page.click('#hud-money');
  await expect(page.locator('#drawer-finance')).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.locator('body')).toHaveClass(/ui-hidden/);
  await expect(page.locator('.toolbar')).toBeHidden();
  await expect(page.locator('#drawer-finance')).toBeHidden();
  await expect(page.locator('#hide-ui')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('h');
  await expect(page.locator('body')).not.toHaveClass(/ui-hidden/);
  await expectClickable(page, ['[data-tool]', '#hud-money', '.info-rail .info-btn']);
  await page.click('#hide-ui');
  await expect(page.locator('.toolbar')).toBeHidden();
  await page.click('#hide-ui');
  await expect(page.locator('.toolbar')).toBeVisible();
});

test('第一次进入起名；离开页面自动保存，刷新后直接回到这座城市 @smoke', async ({ page, game }) => {
  await game.boot({ welcome: true });
  await expect(page.locator('#welcome')).toBeVisible();
  await expect(page.locator('#welcome-close'), 'no city yet: the dialog cannot be dismissed').toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#welcome')).toBeVisible();
  await page.fill('#new-name', '晨光镇');
  await page.press('#new-name', 'Enter');
  await expect(page.locator('#welcome')).toBeHidden();
  await expect.poll(() => game.dc(d => d.sim.cityName)).toBe('晨光镇');
  await game.look(120, 122, 1.2);
  await game.tool('road');
  await game.drag([120, 126], [120, 119]);
  await game.settled();
  expect((await game.tile(120, 122)).road).toBe(true);

  // Leaving the page (tab hidden) saves; wait until the city list says it has.
  const t0 = Date.now();
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => page.evaluate(() => new Promise<number>(res => { const o = indexedDB.open('dreamcity', 1); o.onsuccess = () => { const r = o.result.transaction('saves').objectStore('saves').get('cities'); r.onsuccess = () => { o.result.close(); res(r.result?.[0]?.savedAt ?? 0); }; }; }))).toBeGreaterThan(t0);

  await page.reload();
  await page.waitForFunction(() => (window as any).dreamcity?.sim?.cityName === '晨光镇', null, { timeout: 60_000 });
  await expect(page.locator('#welcome')).toBeHidden();
  await expect(page.locator('#toast')).toContainText('欢迎回到「晨光镇」');
  expect((await game.tile(120, 122)).road).toBe(true);
});

test('道路等级：铺一条小路，再拖成大道只收差价，撤销回到小路 @smoke', async ({ page, game }) => {
  await game.boot();
  await game.newCity();
  await game.look(106, 121, 1.2);
  // Frozen, so a month's upkeep cannot land between the two money readings on a slow CI runner.
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await expect.poll(() => game.speed()).toBe('0');
  await game.tool('road');
  await page.click('[data-road-level="2"]');
  await game.drag([106, 126], [106, 118]);
  await game.settled();
  expect((await game.tile(106, 120)).level, 'a 小路').toBe(2);
  const before = (await game.state()).money;
  await page.click('[data-road-level="3"]');
  let tag = '';
  await game.drag([106, 126], [106, 118], async () => { tag = await page.locator('#cost-tag').innerText(); });
  expect(tag, 'the preview says it rebuilds the road').toContain('改建');
  await game.settled();
  expect((await game.tile(106, 120)).level, 'now a 大道').toBe(3);
  const after = (await game.state()).money;
  expect(before - after, 'only the difference, 9 tiles × (¥50 − ¥12)').toBe(9 * 38);
  await page.keyboard.press('Control+z');
  await game.settled();
  expect((await game.tile(106, 120)).level, 'undo restores the 小路').toBe(2);
});

test('公交（#108）：大道上画专用道，再拖一次撤掉；线路面板加车，撤销回到原来的车数', async ({ page, game }) => {
  await game.boot();
  await game.newCity();
  await game.look(106, 122, 1.2);
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await expect.poll(() => game.speed()).toBe('0');
  await game.dc(d => { d.act({ t: 'milestone', level: 2 }); d.act({ t: 'road', a: { x: 106, y: 126 }, b: { x: 106, y: 108 }, level: 3 }); });
  await game.settled();
  await game.tool('transit');
  await page.click('[data-transit="lane"]');
  await expect(page.locator('#tool-hint')).toContainText('专用道');
  const before = (await game.state()).money;
  let tag = '';
  await game.drag([106, 124], [106, 114], async () => { tag = await page.locator('#cost-tag').innerText(); });
  expect(tag, 'the preview names the lane and its price').toContain('专用道 11 格');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.lanes.length)).toBe(11);
  expect(before - (await game.state()).money, '11 tiles × ¥15').toBe(11 * 15);
  // A drag over lanes that are all there takes them off.
  await game.drag([106, 120], [106, 118]);
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.lanes.length)).toBe(8);
  // Two stops and a line, then one more bus from the line panel.
  await game.dc(d => { d.act({ t: 'stop', p: { x: 105, y: 110 } }); d.act({ t: 'stop', p: { x: 105, y: 125 } });
    d.act({ t: 'line', line: { id: 0, name: '', color: 0, stops: [d.tile(105, 110).building, d.tile(105, 125).building] } }); });
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.lines.length)).toBe(1);
  await expect(page.locator('#line-list li')).toHaveCount(1);
  await expect(page.locator('#line-list')).toContainText('2 辆');
  await page.click('[data-line-veh="1"][data-n="3"]');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.lines[0].vehicles)).toBe(3);
  await expect(page.locator('#line-list')).toContainText('3 辆');
  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.lines[0].vehicles ?? 2)).toBe(2);
});
test('路面电车（#108）：小路铺不了轨道，街道上拖动铺轨、建电车站、连成电车线路，电车开起来；拆路连轨道一起撤销', async ({ page, game }) => {
  await game.boot();
  await game.newCity();
  await game.look(106, 122, 1.2);
  await expect.poll(() => game.speed()).toBe('0');
  await game.dc(d => { d.act({ t: 'milestone', level: 3 }); d.act({ t: 'road', a: { x: 106, y: 126 }, b: { x: 106, y: 108 }, level: 1 });
    d.act({ t: 'road', a: { x: 100, y: 126 }, b: { x: 100, y: 116 }, level: 2 }); });
  await game.settled();
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.speed()).toBe('0');
  await game.tool('transit');
  expect(await page.locator('[data-transit]').evaluateAll(es => es.map(e => (e as HTMLElement).dataset.transit))).toEqual(['stop', 'line', 'ferry', 'lane', 'tramstop', 'track', 'metrostation', 'tunnel']);
  await page.click('[data-transit="track"]');
  await expect(page.locator('#tool-hint')).toContainText('小路太窄');
  let tag = '';
  await game.drag([100, 124], [100, 118], async () => { tag = await page.locator('#cost-tag').innerText(); });
  expect(tag, 'a 小路 is refused, and the tag says why').toContain('小路太窄');
  await game.settled();
  await expect(page.locator('#toast')).toContainText('小路太窄');
  expect(await game.dc(d => d.sim.tracks.length)).toBe(0);
  const before = (await game.state()).money;
  await game.drag([106, 124], [106, 110], async () => { tag = await page.locator('#cost-tag').innerText(); });
  expect(tag).toContain('电车轨道 15 格');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.tracks.length)).toBe(15);
  expect(before - (await game.state()).money, '15 tiles × ¥40').toBe(15 * 40);
  await page.click('[data-transit="tramstop"]');
  await game.clickTile(105, 111);
  await game.clickTile(105, 123);
  await game.settled();
  expect((await game.tile(105, 111)).kind).toBe('tramstop');
  expect((await game.tile(105, 123)).kind).toBe('tramstop');
  await page.click('[data-transit="line"]');
  await game.clickTile(105, 111);
  await game.clickTile(105, 123);
  await expect(page.locator('#line-draft-text')).toContainText('新电车线路');
  await expect(page.locator('#line-save')).toBeEnabled();
  await page.click('#line-save');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.lines.length)).toBe(1);
  expect(await game.dc(d => d.sim.lines[0].mode)).toBe('tram');
  await expect(page.locator('#line-list')).toContainText('电车 1 号线');
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.dc(d => d.trams), { timeout: 30_000 }).toBeGreaterThan(0);
  expect(await game.dc(d => d.buses), 'a tram is not counted as a bus').toBe(0);
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.speed()).toBe('0');
  // Tearing up a stretch of the street takes its track; undo puts both back.
  await game.dc(d => d.act({ t: 'clear', a: { x: 106, y: 116 }, b: { x: 106, y: 117 } }));
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.tracks.length)).toBe(13);
  await page.keyboard.press('Control+z');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.tracks.length)).toBe(15);
  expect((await game.tile(106, 116)).road).toBe(true);
});
test('公交：路边建两个站，连成线路开通，街上跑起公交车，账本记车费与运营 @smoke', async ({ page, game }) => {
  await game.boot();
  await expect.poll(() => game.dc(d => d.sim.milestone)).toBeGreaterThanOrEqual(2);
  // Keep the calendar frozen when the speed button later resumes vehicle animation.
  await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
  await game.look(128, 121, 1);
  // Paused, so a month's upkeep cannot land between the two money readings on a slow CI runner.
  await page.mouse.click(720, 300);
  await page.keyboard.press('Space');
  await expect.poll(() => game.speed()).toBe('0');
  await page.keyboard.press('Escape');
  // On a slow runner the demo keeps growing while we wait for 小镇: clear the two roadside lots if a building took them.
  for (const [x, y] of [[117, 122], [139, 121]]) if ((await game.tile(x, y)).kind) {
    await game.tool('erase'); await game.clickTile(x, y); await game.settled();
    expect((await game.tile(x, y)).kind).toBeFalsy();
  }
  await game.tool('transit');
  const money = (await game.state()).money;
  await game.clickTile(117, 122);
  await game.clickTile(139, 121);
  await game.settled();
  expect((await game.tile(117, 122)).kind).toBe('stop');
  expect((await game.tile(139, 121)).kind).toBe('stop');
  expect(money - (await game.state()).money).toBe(600);
  await page.click('[data-transit="line"]');
  await game.clickTile(117, 122);
  await game.clickTile(139, 121);
  await expect(page.locator('#line-draft-text')).toContainText('2 站');
  await expect(page.locator('#line-save')).toBeEnabled();
  await page.click('#line-save');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.lines.length)).toBe(1);
  await expect(page.locator('#line-list li')).toHaveCount(1);
  await expect(page.locator('#line-list')).toContainText('1 路');
  await page.click('[data-speed="1"]');
  await expect.poll(() => game.speed()).toBe('1');
  await expect.poll(() => game.dc(d => d.buses), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(page.locator('[data-alert="mail"], #mail-dialog')).toHaveCount(0);
  // Stopping the line takes the buses off the street.
  await page.click('[data-line-del="1"]');
  await game.settled();
  await expect.poll(() => game.dc(d => d.sim.lines.length)).toBe(0);
  await expect.poll(() => game.dc(d => d.buses), { timeout: 30_000 }).toBe(0);
});
test('情景提示：上一条关闭后，下一条不会立刻接手', async ({ page, game }) => {
 await game.boot({ welcome: true });
 await game.dc(d => d.setDayMs([Infinity, Infinity, Infinity, Infinity]));
 await page.click('#start-new');
 await expect.poll(() => game.dc(d => d.hints().inDemo)).toBe(false);
 const edits = await game.dc(d => [
  d.act({ t: 'road', a: { x: 102, y: 102 }, b: { x: 108, y: 102 }, level: 1 }),
  d.act({ t: 'service', kind: 'utility', p: { x: 102, y: 103 } }),
  d.act({ t: 'zone', z: 1, a: { x: 103, y: 100 }, b: { x: 107, y: 101 } }),
 ]);
 for (const edit of edits) expect(edit.ok, edit.msg).toBe(true);
 await game.settled();
 await expect.poll(() => game.dc(d => d.hints().active), { timeout: 15_000 }).toBe('outside');
 await expect(page.locator('#guide-title')).toHaveText('道路要连着城外');
 await game.dc(d => {
  const n = d.mapSize, open = d.land().open, size = 32, blocks = Math.ceil(n/size);
  let minX = n, minY = n, maxX = 0, maxY = 0;
  for (let by = 0; by < blocks; by++) for (let bx = 0; bx < blocks; bx++) if (open[by*blocks+bx]) {
   minX = Math.min(minX, bx*size); maxX = Math.max(maxX, Math.min(n-1, bx*size+size-1));
   minY = Math.min(minY, by*size); maxY = Math.max(maxY, Math.min(n-1, by*size+size-1));
  }
  d.setMilestone(2);
  const zoned = d.act({ t: 'zone', z: 1, a: { x: minX, y: minY }, b: { x: maxX, y: minY+Math.floor((maxY-minY+1)*.85)-1 } });
  if (!zoned.ok) throw new Error(zoned.msg ?? 'zone failed');
 });
 expect(await game.dc(d => d.hints().due)).toContain('expand');
 expect(await game.dc(d => d.hints().active)).toBe('outside');
 await page.click('#guide-skip');
 await expect.poll(() => game.dc(d => d.hints().active)).toBe(null);
 await expect(page.locator('#guide')).toBeHidden();
 expect(await game.dc(d => d.hints().due)).toContain('expand');
 await page.waitForTimeout(800);
 expect(await game.dc(d => d.hints().active)).toBe(null);
 const pace = await game.dc(d => d.hints().pace);
 expect(pace.closedDay).toBe(await game.dc(d => d.sim.day));
 expect(pace.closedAt).not.toBe(null);
});

test('情景提示：孤立街区触发「道路要连着城外」，点「带我去」定位切工具且设置可重置', async ({ page, game }) => {
  await game.boot({ welcome: true });
  await page.click('#start-new');
  await expect(page.locator('#guide')).toBeHidden();
  await game.dc(d => {
    d.act({ t: 'road', a: { x: 102, y: 102 }, b: { x: 108, y: 102 }, level: 1 });
    d.act({ t: 'service', kind: 'utility', p: { x: 102, y: 103 } });
    d.act({ t: 'zone', z: 1, a: { x: 103, y: 100 }, b: { x: 107, y: 101 } });
  });
  await expect.poll(() => game.dc(d => d.hints().active), { timeout: 15_000 }).toBe('outside');
  await expect(page.locator('#guide')).toBeVisible();
  await expect(page.locator('#guide-step')).toHaveText('城市提示');
  await expect(page.locator('#guide-title')).toHaveText('道路要连着城外');
  await expect(page.locator('#guide-go')).toBeVisible();
  await page.click('#guide-go');
  await expect(page.locator('#guide')).toBeHidden();
  await expect(page.locator('[data-tool="road"]')).toHaveAttribute('aria-pressed', 'true');
  const seenAfterGo = await page.evaluate(() => JSON.parse(localStorage.getItem('dreamcity.hints') || '[]'));
  expect(seenAfterGo).toContain('outside');
  await page.click('#btn-settings');
  await page.click('#hints-again');
  await page.click('#btn-settings');
  await expect.poll(() => game.dc(d => d.hints().active), { timeout: 15_000 }).toBe('outside');
  await expect(page.locator('#guide')).toBeVisible();
});

test('新城开局暂停，首次建设自动切一倍速；手动切速与挑战开局不变（#348） @smoke', async ({ page, game }) => {
  test.setTimeout(180_000);
  await game.boot({ welcome: true });
  await page.click('#start-new');
  await page.waitForFunction(() => (window as any).dreamcity.sim.pop === 0 && (window as any).dreamcity.list().every((b: any) => b.wild), null, { timeout: 30_000 });
  await expect.poll(() => game.speed()).toBe('0');
  await expect(page.locator('[data-speed="1"]')).toHaveClass(/\bpaused\b/);

  // Waiting without building keeps the calendar at day 0 (at 1x = 500 ms/day, 1.5 s would advance 2+ days).
  await page.waitForTimeout(1500);
  expect(await game.dc(d => d.sim.day)).toBe(0);
  expect(await game.speed()).toBe('0');

  // Laying the first road resumes at 1x and starts advancing the calendar.
  await game.look(120, 122, 1.2);
  await game.tool('road');
  await game.drag([120, 126], [120, 120]);
  await game.settled();
  await expect.poll(() => game.speed()).toBe('1');
  await expect.poll(() => game.dc(d => d.sim.day), { timeout: 10_000 }).toBeGreaterThan(0);

  // Starting a challenge (even from an auto-paused new city) runs from day 0 without pausing.
  await game.openSettings(); await page.click('#cities');
  await page.click('#start-new');
  await page.waitForFunction(() => (window as any).dreamcity.sim.day === 0 && (window as any).dreamcity.sim.pop === 0, null, { timeout: 30_000 });
  await expect.poll(() => game.speed()).toBe('0');

  await game.openSettings(); await page.click('#cities');
  await page.locator('input[name="new-mode"][value="challenge"]').check();
  await page.click('#start-new');
  await page.waitForFunction(() => Boolean((window as any).dreamcity.sim.challenge), null, { timeout: 30_000 });
  await expect.poll(() => game.speed()).toBe('1');
  await expect.poll(() => game.dc(d => d.sim.day), { timeout: 10_000 }).toBeGreaterThan(0);

  // Free-build new city also starts paused; manual 2x before building is kept after building.
  await game.openSettings(); await page.click('#cities');
  await page.locator('label.preset', { hasText: '自由建造' }).click();
  await page.click('#start-new');
  await page.waitForFunction(() => (window as any).dreamcity.sim.free === 1 && (window as any).dreamcity.sim.pop === 0, null, { timeout: 30_000 });
  await expect.poll(() => game.speed()).toBe('0');
  await page.click('[data-speed="2"]');
  await expect.poll(() => game.speed()).toBe('2');
  await game.look(120, 122, 1.2);
  await game.tool('road');
  await game.drag([120, 126], [120, 122]);
  await game.settled();
  expect(await game.speed()).toBe('2');
});
