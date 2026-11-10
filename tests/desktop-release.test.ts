import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { runDesktopCheck, cspProblem, unsafeEvalProblem, wixCodepageProblem } from '../scripts/desktop-check';

const root = resolve(import.meta.dirname, '..');

test('desktop versions align and CSP is tightened', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  const tauri = JSON.parse(readFileSync(resolve(root, 'src-tauri/tauri.conf.json'), 'utf8'));
  const cargo = readFileSync(resolve(root, 'src-tauri/Cargo.toml'), 'utf8');
  assert.equal(pkg.version, tauri.version);
  assert.match(cargo, new RegExp(`^version\\s*=\\s*"${pkg.version}"`, 'm'));
  assert.equal(typeof tauri.app.security.csp, 'string');
  assert.match(tauri.app.security.csp, /default-src 'self'/);
  assert.match(tauri.app.security.csp, /worker-src/);
  assert.match(tauri.app.security.csp, /wasm-unsafe-eval/);
  assert.doesNotMatch(tauri.app.security.csp, /(^|[\s;])'unsafe-eval'/, '严格 CSP 不应放开 unsafe-eval');
  assert.equal(cspProblem(tauri.app.security.csp), null);
  const caps = JSON.parse(readFileSync(resolve(root, 'src-tauri/capabilities/default.json'), 'utf8'));
  assert.deepEqual(caps.permissions, ['core:default']);
  assert.ok(tauri.app.windows[0].minWidth >= 960);
  assert.ok(tauri.app.windows[0].minHeight >= 600);
});

test('main loads pixi.js/unsafe-eval before app.init, only where eval is blocked (strict CSP)', () => {
  const main = readFileSync(resolve(root, 'src/main.ts'), 'utf8');
  assert.equal(unsafeEvalProblem(main), null);
  // Not a static import: the no-eval paths render several times slower, so browsers that allow eval must not pay for them.
  assert.doesNotMatch(main, /^import\s+'pixi\.js\/unsafe-eval';/m);
  assert.ok(main.indexOf("import('pixi.js/unsafe-eval')") < main.indexOf('app.init('));
});

test('cspProblem / unsafeEvalProblem catch regressions', () => {
  assert.match(cspProblem("default-src 'self'; script-src 'self' 'unsafe-eval'") ?? '', /unsafe-eval/);
  assert.equal(cspProblem("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'"), null);
  assert.ok(cspProblem(null));
  assert.ok(cspProblem("default-src *"));
  assert.ok(unsafeEvalProblem("import { Application } from 'pixi.js';\nawait app.init({});"));
  assert.ok(unsafeEvalProblem("import { Application } from 'pixi.js';\nimport 'pixi.js/unsafe-eval';\n"));
  assert.ok(unsafeEvalProblem("import { x } from './core';\nimport 'pixi.js/unsafe-eval';\n"));
  assert.equal(unsafeEvalProblem("import 'pixi.js/unsafe-eval';\nimport { Application } from 'pixi.js';\nawait app.init({});"), null);
  const guarded = "const ok=(()=>{try{return new Function('return true')()}catch{return false}})();\nif(!ok)await import('pixi.js/unsafe-eval');\n";
  assert.equal(unsafeEvalProblem(`import { Application } from 'pixi.js';\n${guarded}await app.init({});`), null);
  assert.ok(unsafeEvalProblem(`import { Application } from 'pixi.js';\nawait app.init({});\n${guarded}`), 'after init is too late');
  assert.ok(unsafeEvalProblem("await import('pixi.js/unsafe-eval');\nawait app.init({});"), 'dynamic without an eval check');
});

/** 用仓库里的配置 + 假 dist 搭临时目录，不依赖真实构建产物。 */
function fixture(withDist: boolean, workerJs = 'self.onmessage=()=>{};') {
  const dir = mkdtempSync(join(tmpdir(), 'dc-desktop-check-'));
  for (const rel of ['package.json', 'index.html', 'src-tauri/tauri.conf.json', 'src-tauri/Cargo.toml',
    'src-tauri/capabilities/default.json', 'src-tauri/wix/zh-CN.wxl', 'src/main.ts', 'src/save.ts']) {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    cpSync(join(root, rel), join(dir, rel));
  }
  if (withDist) {
    mkdirSync(join(dir, 'dist/assets'), { recursive: true });
    writeFileSync(join(dir, 'dist/index.html'), '<!doctype html><script type="module" src="/assets/index-x.js"></script>');
    writeFileSync(join(dir, 'dist/assets/index-x.js'), 'console.log("city")');
    writeFileSync(join(dir, 'dist/assets/sim.worker-x.js'), workerJs);
  }
  return dir;
}

test('desktop-check passes on a built fixture without touching real dist/', () => {
  const dir = fixture(true);
  try {
    const r = runDesktopCheck(dir);
    assert.ok(r.ok, r.lines.join('\n'));
    assert.match(r.lines.join('\n'), /desktop-check 通过/);
    assert.match(r.lines.join('\n'), /assets\/sim\.worker-x\.js/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('desktop-check fails clearly when dist/ is missing or has remote URLs', () => {
  const noDist = fixture(false);
  const remote = fixture(true, 'fetch("https://cdn.example.com/x.js")');
  try {
    const a = runDesktopCheck(noDist);
    assert.equal(a.ok, false);
    assert.match(a.lines.join('\n'), /缺少 dist/);
    const b = runDesktopCheck(remote);
    assert.equal(b.ok, false);
    assert.match(b.lines.join('\n'), /远程 URL/);
  } finally {
    rmSync(noDist, { recursive: true, force: true });
    rmSync(remote, { recursive: true, force: true });
  }
});

test('desktop:check builds before checking dist', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  assert.match(pkg.scripts['desktop:check'], /npm run build\s*&&\s*tsx scripts\/desktop-check\.ts/);
});

test('release checklist documents Mac hand-off', () => {
  const doc = readFileSync(resolve(root, 'docs/desktop-release.md'), 'utf8');
  assert.match(doc, /庆民/);
  assert.match(doc, /签名/);
  assert.match(doc, /IndexedDB/);
  assert.match(doc, /960×600/);
  assert.match(doc, /unsafe-eval/);
});

test('desktop CI builds unsigned bundles on macOS, Windows and Linux (#59)', () => {
  const wf = readFileSync(resolve(root, '.github/workflows/desktop.yml'), 'utf8');
  for (const os of ['macos-', 'windows-', 'ubuntu-']) assert.ok(wf.includes(`os: ${os}`), `matrix has ${os}`);
  assert.match(wf, /npm run desktop:check/);
  assert.match(wf, /tauri build --bundles/);
  assert.match(wf, /upload-artifact/);
  assert.doesNotMatch(wf, /secrets\./, 'no signing secrets until the owner provides certificates');
  assert.match(readFileSync(resolve(root, 'docs/desktop-release.md'), 'utf8'), /desktop\.yml/);
});

test('Windows MSI: the Chinese product name fits the WiX code page (#76, LGHT0311 in run 41260840320)', () => {
  const tauri = JSON.parse(readFileSync(resolve(root, 'src-tauri/tauri.conf.json'), 'utf8'));
  const read = (rel: string) => { try { return readFileSync(resolve(root, 'src-tauri', rel), 'utf8'); } catch { return null; } };
  assert.equal(wixCodepageProblem(tauri, read), null);
  // The window title stays Chinese; only the installer database needed a wider code page.
  assert.match(tauri.app.windows[0].title, /梦城/);
  const wxl = read(tauri.bundle.windows.wix.language['zh-CN'].localePath)!;
  assert.match(wxl, /<WixLocalization\b[^>]*Culture="zh-cn"[^>]*Codepage="936"/);
});

test('wixCodepageProblem catches the setups that fail light.exe', () => {
  const none = () => null;
  const wxl = (cp: string, body = '') => () => `<WixLocalization Culture="zh-cn"${cp} xmlns="x">${body}</WixLocalization>`;
  // What broke run 41260840320: a Chinese name with the default en-US (1252).
  assert.match(wixCodepageProblem({ productName: '梦城 Dreamcity' }, none) ?? '', /梦.*LGHT0311/);
  // zh-CN named but no .wxl: nothing in the config pins the database to 936, so the check does not trust it.
  assert.match(wixCodepageProblem({ productName: '梦城', bundle: { windows: { wix: { language: 'zh-CN' } } } }, none) ?? '', /LGHT0311/);
  const zh = (p = 'wix/zh-CN.wxl') => ({ productName: '梦城 Dreamcity', bundle: { windows: { wix: { language: { 'zh-CN': { localePath: p } } } } } });
  assert.equal(wixCodepageProblem(zh(), wxl(' Codepage="936"')), null);
  assert.match(wixCodepageProblem(zh(), wxl('')) ?? '', /代码页 1252/);
  assert.match(wixCodepageProblem(zh(), none) ?? '', /找不到/);
  // A string in the .wxl outside GBK (an emoji) fails too; a publisher with Chinese under en-US fails.
  assert.match(wixCodepageProblem(zh(), wxl(' Codepage="936"', '<String Id="LaunchApp">启动 🏙</String>')) ?? '', /🏙/);
  assert.match(wixCodepageProblem({ productName: 'Dreamcity', bundle: { publisher: '庆民' } }, none) ?? '', /庆/);
  // ASCII product names, and Latin accents under 1252, are fine with no configuration.
  assert.equal(wixCodepageProblem({ productName: 'Dreamcity' }, none), null);
  assert.equal(wixCodepageProblem({ productName: 'Café Dreamcity' }, none), null);
  assert.equal(wixCodepageProblem({ productName: 'Dreamcity', bundle: { windows: { wix: { language: ['en-US', 'de-DE'] } } } }, none), null);
});
