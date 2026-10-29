// Pre-release checks that run on any machine (no signed Mac build required).
// Usage: npx tsx scripts/desktop-check.ts
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const fail = (m: string) => { console.error('✗', m); process.exitCode = 1; };
const ok = (m: string) => console.log('✓', m);

function readJson(path: string) { return JSON.parse(readFileSync(path, 'utf8')); }
function sha256(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

const pkg = readJson(join(root, 'package.json'));
const tauri = readJson(join(root, 'src-tauri/tauri.conf.json'));
const cargo = readFileSync(join(root, 'src-tauri/Cargo.toml'), 'utf8');
const cargoVer = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1];

if (pkg.version !== tauri.version) fail(`package.json (${pkg.version}) ≠ tauri.conf.json (${tauri.version})`);
else ok(`版本一致：${pkg.version}`);
if (cargoVer !== pkg.version) fail(`Cargo.toml (${cargoVer}) ≠ package.json (${pkg.version})`);
else ok(`Cargo.toml 版本一致：${cargoVer}`);

const csp = tauri.app?.security?.csp;
if (csp == null || csp === '') fail('CSP 未设置（应为收紧后的字符串）');
else if (typeof csp === 'string' && !csp.includes("default-src 'self'")) fail(`CSP 过宽或格式异常：${csp}`);
else ok(`CSP 已收紧（含 default-src 'self'）`);

const caps = readJson(join(root, 'src-tauri/capabilities/default.json'));
if (!Array.isArray(caps.permissions) || caps.permissions.some((p: string) => p !== 'core:default')) {
  fail(`桌面权限应仅 core:default，实际：${JSON.stringify(caps.permissions)}`);
} else ok('capabilities 仅 core:default（无原生存档 API）');

const win = tauri.app?.windows?.[0];
if (!win || win.minWidth < 960 || win.minHeight < 600) fail('最小窗口应 ≥ 960×600');
else ok(`最小窗口 ${win.minWidth}×${win.minHeight}`);

const index = readFileSync(join(root, 'index.html'), 'utf8');
if (/<script[^>]+src=["']https?:/i.test(index) || /<link[^>]+href=["']https?:/i.test(index)) {
  fail('index.html 引用了远程 script/link，桌面离线会失败');
} else ok('index.html 无远程 script/link');

const dist = join(root, 'dist');
if (!existsSync(dist)) fail('缺少 dist/：请先 npm run build');
else {
  const assets = readdirSync(join(dist, 'assets'));
  const worker = assets.find(f => f.startsWith('sim.worker') && f.endsWith('.js'));
  if (!worker) fail('dist 中缺少 sim.worker-*.js');
  else ok(`产物含 Worker：assets/${worker}`);
  const js = assets.filter(f => f.endsWith('.js')).map(f => join(dist, 'assets', f));
  let remoteHit = '';
  for (const f of js) {
    const text = readFileSync(f, 'utf8');
    const hit = text.match(/https?:\/\/(?!ipc\.localhost)[a-z0-9.-]+\.(com|net|org|io)\//i);
    if (hit && !/github|tauri|w3\.org|schema|pixijs/i.test(hit[0])) { remoteHit = `${f}: ${hit[0]}`; break; }
  }
  if (remoteHit) fail(`构建产物疑似含远程 URL：${remoteHit}`);
  else ok('构建 JS 未发现明显远程资源 URL');

  const files = ['index.html', ...assets.map(a => `assets/${a}`)].filter(rel => existsSync(join(dist, rel)));
  const lines = files.map(rel => {
    const p = join(dist, rel);
    return `${sha256(p)}  ${rel}  (${statSync(p).size} B)`;
  });
  console.log('\n— dist 校验（sha256）—');
  for (const line of lines.slice(0, 8)) console.log(line);
  if (lines.length > 8) console.log(`…共 ${lines.length} 个文件`);
}

const saveSrc = readFileSync(join(root, 'src/save.ts'), 'utf8');
if (!/indexedDB|IDB/i.test(saveSrc)) fail('save.ts 似乎不再使用 IndexedDB');
else ok('存档仍走 IndexedDB（Web / 桌面 webview 共用路径）');

if (process.exitCode) {
  console.error('\ndesktop-check 未通过');
  process.exit(process.exitCode);
}
console.log('\ndesktop-check 通过（不含签名 / 实机窗口验收）');
