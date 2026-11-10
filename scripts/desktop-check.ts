// Pre-release checks that run on any machine (no signed Mac build required).
// Usage: npm run desktop:check   （会先 npm run build，再核对 dist）
//        npx tsx scripts/desktop-check.ts [项目根目录]   （只核对，不构建）
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export interface CheckResult { ok: boolean; lines: string[] }

function readJson(path: string) { return JSON.parse(readFileSync(path, 'utf8')); }
function sha256(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** CSP 必须收紧：有 default-src 'self'，且不允许 'unsafe-eval'（'wasm-unsafe-eval' 可以）。 */
export function cspProblem(csp: unknown): string | null {
  if (csp == null || csp === '') return 'CSP 未设置（应为收紧后的字符串）';
  if (typeof csp !== 'string') return `CSP 格式异常：${JSON.stringify(csp)}`;
  if (!csp.includes("default-src 'self'")) return `CSP 过宽或格式异常：${csp}`;
  if (/(^|[\s;])'unsafe-eval'/.test(csp)) return `CSP 不应包含 'unsafe-eval'：${csp}`;
  return null;
}

/** 严格 CSP 下 Pixi 要靠 pixi.js/unsafe-eval 才能初始化，入口必须在 app.init() 之前加载它。推荐只在 eval 被禁时动态加载
 * （先用 new Function 检测；兼容路径渲染慢数倍）；也接受作为第一个静态导入。 */
export function unsafeEvalProblem(mainSrc: string): string | null {
  const dyn = mainSrc.search(/import\(\s*['"]pixi\.js\/unsafe-eval['"]\s*\)/);
  if (dyn >= 0) {
    const init = mainSrc.indexOf('.init(');
    if (init >= 0 && init < dyn) return 'pixi.js/unsafe-eval 必须在 app.init() 之前加载';
    if (!mainSrc.slice(0, dyn).includes('new Function')) return '动态加载 pixi.js/unsafe-eval 前应先用 new Function 检测 eval 是否被禁';
    return null;
  }
  const imports = [...mainSrc.matchAll(/^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm)].map(m => m[1]);
  const compat = imports.indexOf('pixi.js/unsafe-eval');
  if (compat < 0) return 'src/main.ts 未加载 pixi.js/unsafe-eval（严格 CSP 下 Pixi 无法初始化）';
  const firstPixi = imports.findIndex(s => s === 'pixi.js' || s.startsWith('./'));
  if (firstPixi >= 0 && firstPixi < compat) return 'pixi.js/unsafe-eval 必须是 src/main.ts 的第一个导入，先于 pixi.js 与本地模块';
  const init = mainSrc.indexOf('.init(');
  const at = mainSrc.indexOf('pixi.js/unsafe-eval');
  if (init >= 0 && init < at) return 'pixi.js/unsafe-eval 必须在 app.init() 之前加载';
  return null;
}

/** Characters a Windows code page can hold, from Node's own decoders (936 = GBK, a double-byte page). */
const pageCache = new Map<number, Set<string>>();
export function codePageChars(page: number): Set<string> | null {
  const hit = pageCache.get(page); if (hit) return hit;
  const label = page === 936 ? 'gbk' : page >= 1250 && page <= 1258 ? `windows-${page}` : null;
  if (!label) return null;
  const dec = new TextDecoder(label, { fatal: true }), set = new Set<string>();
  const add = (b: number[]) => { try { const c = dec.decode(new Uint8Array(b)); if ([...c].length === 1) set.add(c); } catch { /* unmapped byte */ } };
  for (let a = 0; a < 0x100; a++) add([a]);
  if (page === 936) for (let a = 0x81; a < 0xff; a++) for (let b = 0x40; b < 0xff; b++) add([a, b]);
  pageCache.set(page, set);
  return set;
}

/** WiX 3 (light.exe) writes the product name and every localized string into the MSI database under one code page; a character
 * outside it fails the Windows build with LGHT0311 (#76: 「梦城」 under the default 1252). Each configured MSI language must
 * therefore name a .wxl whose Codepage holds the product name, the publisher and every string in it. Without a .wxl the database
 * page falls back to 1252, so a Chinese name then needs one. readText reads a path relative to src-tauri. */
export function wixCodepageProblem(tauri: any, readText: (rel: string) => string | null): string | null {
  const lang = tauri.bundle?.windows?.wix?.language ?? 'en-US';
  const langs: [string, string | null][] = typeof lang === 'string' ? [[lang, null]] : Array.isArray(lang) ? lang.map((l: string) => [l, null])
    : Object.entries(lang as Record<string, { localePath?: string | null }>).map(([l, c]) => [l, c?.localePath ?? null]);
  const fixed = [tauri.productName, tauri.bundle?.publisher].filter((x): x is string => typeof x === 'string');
  for (const [l, path] of langs) {
    let page = 1252, strings = fixed;
    if (path) {
      const wxl = readText(path);
      if (wxl == null) return `WiX 语言 ${l} 的 localePath 找不到：src-tauri/${path}`;
      const cp = wxl.match(/<WixLocalization\b[^>]*\bCodepage="(\d+)"/)?.[1];
      if (cp) page = Number(cp);
      strings = [...fixed, ...[...wxl.matchAll(/<String\b[^>]*>([^<]*)<\/String>/g)].map(m => m[1])];
    }
    const chars = codePageChars(page);
    if (!chars) return `WiX 语言 ${l}：不认识的代码页 ${page}`;
    for (const t of strings) {
      const bad = [...t].find(c => !chars.has(c));
      if (bad) return `Windows 安装包（MSI，WiX 语言 ${l}，代码页 ${page}）放不下「${bad}」（来自「${t}」），会报 LGHT0311：给 bundle.windows.wix.language 配一个 Codepage 合适的 .wxl，或把产品名改成该代码页里有的字符`;
    }
  }
  return null;
}

export function runDesktopCheck(root: string): CheckResult {
  const lines: string[] = [];
  let ok = true;
  const fail = (m: string) => { ok = false; lines.push(`✗ ${m}`); };
  const pass = (m: string) => lines.push(`✓ ${m}`);

  const pkg = readJson(join(root, 'package.json'));
  const tauri = readJson(join(root, 'src-tauri/tauri.conf.json'));
  const cargo = readFileSync(join(root, 'src-tauri/Cargo.toml'), 'utf8');
  const cargoVer = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1];

  if (pkg.version !== tauri.version) fail(`package.json (${pkg.version}) ≠ tauri.conf.json (${tauri.version})`);
  else pass(`版本一致：${pkg.version}`);
  if (cargoVer !== pkg.version) fail(`Cargo.toml (${cargoVer}) ≠ package.json (${pkg.version})`);
  else pass(`Cargo.toml 版本一致：${cargoVer}`);

  const cspIssue = cspProblem(tauri.app?.security?.csp);
  if (cspIssue) fail(cspIssue);
  else pass("CSP 已收紧（含 default-src 'self'，无 'unsafe-eval'）");

  const mainPath = join(root, 'src/main.ts');
  const evalIssue = existsSync(mainPath) ? unsafeEvalProblem(readFileSync(mainPath, 'utf8')) : '缺少 src/main.ts';
  if (evalIssue) fail(evalIssue);
  else pass('入口在 app.init() 前按需加载 pixi.js/unsafe-eval，严格 CSP 下可初始化渲染器');

  const caps = readJson(join(root, 'src-tauri/capabilities/default.json'));
  if (!Array.isArray(caps.permissions) || caps.permissions.some((p: string) => p !== 'core:default')) {
    fail(`桌面权限应仅 core:default，实际：${JSON.stringify(caps.permissions)}`);
  } else pass('capabilities 仅 core:default（无原生存档 API）');

  const wixIssue = wixCodepageProblem(tauri, rel => { const p = join(root, 'src-tauri', rel); return existsSync(p) ? readFileSync(p, 'utf8') : null; });
  if (wixIssue) fail(wixIssue);
  else pass(`Windows 安装包的产品名「${tauri.productName}」在 WiX 代码页内（MSI 不会报 LGHT0311）`);

  const win = tauri.app?.windows?.[0];
  if (!win || win.minWidth < 960 || win.minHeight < 600) fail('最小窗口应 ≥ 960×600');
  else pass(`最小窗口 ${win.minWidth}×${win.minHeight}`);

  const index = readFileSync(join(root, 'index.html'), 'utf8');
  if (/<script[^>]+src=["']https?:/i.test(index) || /<link[^>]+href=["']https?:/i.test(index)) {
    fail('index.html 引用了远程 script/link，桌面离线会失败');
  } else pass('index.html 无远程 script/link');

  const dist = join(root, 'dist');
  if (!existsSync(join(dist, 'assets'))) fail('缺少 dist/：请用 npm run desktop:check（会先构建）');
  else {
    const assets = readdirSync(join(dist, 'assets'));
    const worker = assets.find(f => f.startsWith('sim.worker') && f.endsWith('.js'));
    if (!worker) fail('dist 中缺少 sim.worker-*.js');
    else pass(`产物含 Worker：assets/${worker}`);
    const js = assets.filter(f => f.endsWith('.js')).map(f => join(dist, 'assets', f));
    let remoteHit = '';
    for (const f of js) {
      const text = readFileSync(f, 'utf8');
      const hit = text.match(/https?:\/\/(?!ipc\.localhost)[a-z0-9.-]+\.(com|net|org|io)\//i);
      if (hit && !/github|tauri|w3\.org|schema|pixijs/i.test(hit[0])) { remoteHit = `${f}: ${hit[0]}`; break; }
    }
    if (remoteHit) fail(`构建产物疑似含远程 URL：${remoteHit}`);
    else pass('构建 JS 未发现明显远程资源 URL');

    const files = ['index.html', ...assets.map(a => `assets/${a}`)].filter(rel => existsSync(join(dist, rel)));
    const sums = files.map(rel => {
      const p = join(dist, rel);
      return `${sha256(p)}  ${rel}  (${statSync(p).size} B)`;
    });
    lines.push('', '— dist 校验（sha256）—', ...sums.slice(0, 8));
    if (sums.length > 8) lines.push(`…共 ${sums.length} 个文件`);
  }

  const saveSrc = readFileSync(join(root, 'src/save.ts'), 'utf8');
  if (!/indexedDB|IDB/i.test(saveSrc)) fail('save.ts 似乎不再使用 IndexedDB');
  else pass('存档仍走 IndexedDB（Web / 桌面 webview 共用路径）');

  lines.push('', ok ? 'desktop-check 通过（不含签名 / 实机窗口验收）' : 'desktop-check 未通过');
  return { ok, lines };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? resolve(fileURLToPath(new URL('.', import.meta.url)), '..'));
  const { ok, lines } = runDesktopCheck(root);
  for (const line of lines) (line.startsWith('✗') ? console.error : console.log)(line);
  process.exit(ok ? 0 : 1);
}
