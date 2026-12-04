import { test, expect } from './fixtures';

const idle = (game: { dc: (fn: (d: any) => unknown) => Promise<unknown> }) =>
  game.dc(d => !d.cameraMotion.flying && !d.cameraMotion.zooming && !d.cameraMotion.coasting && !d.cameraMotion.turning);

async function aHome(game: { dc: (fn: (d: any) => any) => Promise<any> }) {
  const home = await game.dc(d => d.list().find((b: any) => b.kind === 'home'));
  expect(home).toBeTruthy();
  return home as { id: number; x: number; y: number; w: number; d: number };
}

test('定位飞行连续到达，飞完再打开建筑卡；中途滚轮或拖动立刻接管', async ({ page, game }) => {
  await game.boot();
  const home = await aHome(game);
  await game.look(20, 20, 1);
  await expect(page.locator('#building-card')).toBeHidden();

  const { target, samples } = await page.evaluate(async ([h]) => {
    const d = (window as any).dreamcity;
    const target = d.locate({ x: h.x, y: h.y, w: h.w, d: h.d, tx: h.x, ty: h.y, tiles: 1, id: h.id }, '空置');
    const samples: number[][] = [];
    await new Promise<void>(resolve => {
      const rec = () => {
        samples.push([d.camera.x, d.camera.y, d.camera.zoom, d.cameraMotion.flying ? 1 : 0]);
        if (samples.length > 4 && !d.cameraMotion.flying) resolve();
        else if (samples.length > 90) resolve();
        else requestAnimationFrame(rec);
      };
      requestAnimationFrame(rec);
    });
    return { target, samples };
  }, [home]);
  const flying = samples.filter(s => s[3]);
  expect(flying.length).toBeGreaterThan(2);
  for (let i = 1; i < samples.length; i++) {
    const jump = Math.hypot(samples[i][0]-samples[i-1][0], samples[i][1]-samples[i-1][1]);
    expect(jump, `frame ${i} jumped ${jump}`).toBeLessThan(400);
  }
  const arrived = await game.dc(d => d.camera);
  expect(arrived.x).toBeCloseTo(target.x, 1);
  expect(arrived.y).toBeCloseTo(target.y, 1);
  expect(arrived.zoom).toBeCloseTo(target.zoom, 3);
  await expect(page.locator('#building-card')).toBeVisible();

  await game.look(20, 20, 1);
  await page.evaluate(([h]) => {
    const d = (window as any).dreamcity;
    d.locate({ x: h.x, y: h.y, w: h.w, d: h.d, tx: h.x, ty: h.y, tiles: 1, id: h.id }, '空置');
  }, [home]);
  await expect.poll(() => game.dc(d => d.cameraMotion.flying)).toBe(true);
  await page.mouse.move(800, 400);
  await page.evaluate(() => {
    const canvas = document.querySelector('#scene canvas')!;
    canvas.dispatchEvent(new WheelEvent('wheel', { clientX: 800, clientY: 400, deltaY: 120, deltaMode: 0, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => game.dc(d => d.cameraMotion.flying)).toBe(false);
  const mid = await game.dc(d => d.camera);
  expect(Math.hypot(mid.x-target.x, mid.y-target.y)).toBeGreaterThan(40);

  await game.look(20, 20, 1);
  await page.evaluate(([h]) => {
    const d = (window as any).dreamcity;
    d.locate({ x: h.x, y: h.y, w: h.w, d: h.d, tx: h.x, ty: h.y, tiles: 1, id: h.id }, '空置');
  }, [home]);
  await expect.poll(() => game.dc(d => d.cameraMotion.flying)).toBe(true);
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(820, 430, { steps: 4 });
  await expect.poll(() => game.dc(d => d.cameraMotion.flying)).toBe(false);
  await page.mouse.up();
  await expect.poll(() => idle(game)).toBe(true);
  const afterDrag = await game.dc(d => d.camera);
  expect(Math.hypot(afterDrag.x-target.x, afterDrag.y-target.y)).toBeGreaterThan(40);
});

test('鼠标滚一格约 150ms 内平滑缩放，指针下的格子不动；触控板增量立即生效', async ({ page, game }) => {
  await game.boot();
  await game.look(125.5, 130.5, 1);
  const at = await game.screenOf(125, 130);
  await page.mouse.move(at.x, at.y);
  const before = await game.dc(d => d.camera.zoom);
  await page.evaluate(({ x, y }) => {
    document.querySelector('#scene canvas')!.dispatchEvent(new WheelEvent('wheel', {
      clientX: x, clientY: y, deltaY: 100, deltaMode: 0, bubbles: true, cancelable: true,
    }));
  }, at);
  await expect.poll(() => game.dc(d => d.cameraMotion.zooming)).toBe(true);
  const midZoom = await game.dc(d => d.camera.zoom);
  expect(midZoom).not.toBeCloseTo(before * Math.exp(-100 * 0.0012), 5);
  const midScreen = await game.screenOf(125, 130);
  expect(midScreen.x).toBeCloseTo(at.x, 0);
  expect(midScreen.y).toBeCloseTo(at.y, 0);
  await expect.poll(() => game.dc(d => d.cameraMotion.zooming), { timeout: 2000 }).toBe(false);
  const after = await game.dc(d => ({ zoom: d.camera.zoom, screen: null as any }));
  expect(after.zoom).toBeCloseTo(before * Math.exp(-100 * 0.0012), 3);
  const endScreen = await game.screenOf(125, 130);
  expect(endScreen.x).toBeCloseTo(at.x, 0);
  expect(endScreen.y).toBeCloseTo(at.y, 0);

  const zoomed = after.zoom;
  await page.evaluate(({ x, y }) => {
    document.querySelector('#scene canvas')!.dispatchEvent(new WheelEvent('wheel', {
      clientX: x, clientY: y, deltaY: 8, deltaMode: 0, bubbles: true, cancelable: true,
    }));
  }, at);
  await expect.poll(() => game.dc(d => d.camera.zoom)).not.toBe(zoomed);
  expect(await game.dc(d => d.cameraMotion.zooming)).toBe(false);
  expect(await game.dc(d => d.camera.zoom)).toBeCloseTo(zoomed * Math.exp(-8 * 0.0012), 5);
});

test('旋转视角不改画布透明度，减少动态效果时定位和滚轮都是瞬切', async ({ page, game }) => {
  await game.boot();
  await game.look(125, 130, 1);
  const opacity = () => page.locator('#scene canvas:not(.camera-turn)').evaluate(el => getComputedStyle(el).opacity);
  expect(await opacity()).toBe('1');
  const turn = await page.locator('#scene').evaluateHandle(scene => {
    const state: { sample?: { facing: number; turning: boolean; opacity: string } } = {};
    const observer = new MutationObserver(records => {
      if (!records.some(record => Array.from(record.addedNodes).some(node => node instanceof HTMLCanvasElement && node.matches('.camera-turn')))) return;
      const d = (window as any).dreamcity;
      state.sample = {
        facing: d.camera.facing,
        turning: d.cameraMotion.turning,
        opacity: getComputedStyle(scene.querySelector('canvas:not(.camera-turn)')!).opacity,
      };
      observer.disconnect();
    });
    observer.observe(scene, { childList: true });
    return state;
  });
  await page.keyboard.press('e');
  expect(await turn.evaluate(state => state.sample)).toEqual({ facing: 1, turning: true, opacity: '1' });
  await turn.dispose();
  await expect.poll(() => idle(game)).toBe(true);
  expect(await page.locator('#scene .camera-turn').count()).toBe(0);
  expect(await opacity()).toBe('1');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const home = await aHome(game);
  await game.look(20, 20, 1);
  await page.evaluate(([h]) => {
    const d = (window as any).dreamcity;
    d.locate({ x: h.x, y: h.y, w: h.w, d: h.d, tx: h.x, ty: h.y, tiles: 1, id: h.id }, '空置');
  }, [home]);
  expect(await game.dc(d => d.cameraMotion.flying)).toBe(false);
  await expect(page.locator('#building-card')).toBeVisible();
  const z = await game.dc(d => d.camera.zoom);
  const at = await game.screenOf(home.x, home.y);
  await page.evaluate(({ x, y }) => {
    document.querySelector('#scene canvas')!.dispatchEvent(new WheelEvent('wheel', {
      clientX: x, clientY: y, deltaY: 100, deltaMode: 0, bubbles: true, cancelable: true,
    }));
  }, at);
  expect(await game.dc(d => d.cameraMotion.zooming)).toBe(false);
  expect(await game.dc(d => d.camera.zoom)).toBeCloseTo(z * Math.exp(-100 * 0.0012), 5);
});

test('快拖有惯性并在约 300ms 内停下，点按和慢拖不滑行', async ({ page, game }) => {
  await game.boot();
  await game.look(125, 130, 1);
  await game.tool('select');
  const start = await game.dc(d => d.camera);

  await page.mouse.move(700, 400);
  await page.mouse.click(700, 400);
  await page.waitForTimeout(80);
  expect(await game.dc(d => d.cameraMotion.coasting)).toBe(false);
  const clicked = await game.dc(d => d.camera);
  expect(clicked.x).toBeCloseTo(start.x, 0);
  expect(clicked.y).toBeCloseTo(start.y, 0);

  await page.mouse.move(600, 400);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(600 + i * 6, 400);
    await page.waitForTimeout(40);
  }
  await page.mouse.up();
  expect(await game.dc(d => d.cameraMotion.coasting)).toBe(false);
  const slow = await game.dc(d => d.camera);
  expect(Math.round(slow.x - start.x)).toBe(60);

  const beforeFlick = await game.dc(d => d.camera);
  // Synthetic timestamps: Playwright mouse events are stamped when the (slow) handler runs, so wall-clock
  // velocity looks like a crawl even when the pointer itself flicked.
  const flicked = await page.evaluate(() => {
    const canvas = document.querySelector('#scene canvas:not(.camera-turn)') as HTMLElement;
    const fire = (type: string, x: number, y: number, time: number, buttons: number) => {
      const ev = new PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'timeStamp', { value: time });
      canvas.dispatchEvent(ev);
    };
    const t0 = performance.now();
    fire('pointerdown', 500, 400, t0, 1);
    for (let i = 1; i <= 5; i++) fire('pointermove', 500 + i * 80, 420, t0 + i * 16, 1);
    fire('pointerup', 900, 420, t0 + 80, 0);
    const d = (window as any).dreamcity;
    return { x: d.camera.x, coasting: d.cameraMotion.coasting };
  });
  expect(flicked.x - beforeFlick.x).toBeGreaterThan(300);
  await expect.poll(() => idle(game), { timeout: 2000 }).toBe(true);
  const ended = await game.dc(d => d.camera.x);
  expect(ended - beforeFlick.x).toBeGreaterThan(400);
  if (flicked.coasting) expect(ended).toBeGreaterThan(flicked.x);
  const stopped = ended;
  await page.waitForTimeout(120);
  expect(await game.dc(d => d.camera.x)).toBeCloseTo(stopped, 2);
});
