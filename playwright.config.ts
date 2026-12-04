import { defineConfig } from '@playwright/test';

// Browser regression suite (#11). Runs against the production build served by `vite preview`;
// `npm run test:e2e` builds first. Layout checks (@layout) run at every viewport, flows only at 1440×900.
const PORT = 4173;
// Pixi needs WebGL, so force SwiftShader only on headless environments and let local GPUs use hardware rendering.
const useSwiftShader = Boolean(
  process.env.CI ||
    process.env.PW_SWIFTSHADER ||
    (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY),
);
export default defineConfig({
  testDir: 'e2e',
  // Generous: CI runners differ up to 2× in speed and render WebGL in software.
  timeout: 180_000,
  expect: { timeout: 30_000 },
  // Every test boots its own page, so parallel workers split by test, not by file.
  fullyParallel: true,
  // Multiple SwiftShader WebGL instances contend on the CPU and slow down teardown. On a 10-core Mac with GPU Chromium,
  // 4 workers ran the suite in 8.4 min; 5 or more contended on the GPU and WindowServer and took longer.
  workers: useSwiftShader ? 1 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // The game follows the browser language on first launch (#201); the suite plays in Chinese unless a test picks English.
    locale: 'zh-CN',
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
    // The default headless shell renders WebGL in software even on a GPU machine (~90 ms a frame); full Chromium uses the GPU.
    channel: useSwiftShader ? undefined : 'chromium',
    launchOptions: useSwiftShader
      ? { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }
      : undefined,
  },
  projects: [
    { name: '1440x900', use: { viewport: { width: 1440, height: 900 } } },
    { name: '1280x800', use: { viewport: { width: 1280, height: 800 } }, grep: /@layout/ },
    { name: '960x600', use: { viewport: { width: 960, height: 600 } }, grep: /@layout/ },
    { name: '390x844', use: { viewport: { width: 390, height: 844 }, hasTouch: false }, grep: /@layout/ },
  ],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
