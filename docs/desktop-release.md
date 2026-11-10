# 桌面发布检查单（#32）

面向「可分发安装包」之前的收尾。本仓库 **不自动合并 / 不打 tag / 不发布**；签名与公证需在庆民的 Mac 上完成。

## 首发目标

| 平台 | 架构 | 本环境状态 | 对外声明 |
|---|---|---|---|
| macOS | aarch64（Apple Silicon） | M5 曾打出未签名 `.app` / `.dmg`（见 `docs/m5-validation.md`） | **目标首发**；需实机验收 + 可选签名 |
| macOS | x86_64 | 未构建 | 不声明支持 |
| Windows | x64 | 未构建（CI 矩阵已加，见下节） | 不声明支持 |
| Linux | x86_64 | 代理机缺 `webkit2gtk-4.1`，无法在此打出 deb/AppImage（CI 矩阵已加，见下节） | 不声明支持 |

## CI 构建矩阵（#59）

`.github/workflows/desktop.yml` 在三个平台上打**未签名**的包，产物作为 Actions artifact 保存 14 天（附 `SHA256SUMS.txt`，步骤摘要里也列出 sha256）。工作流不发布、不打 tag，也不配置任何签名密钥。

| 平台 | runner | 包 | 构建记录 | 实机运行记录 |
|---|---|---|---|---|
| macOS（Apple Silicon） | `macos-14` | `.app`、`.dmg` | **还没有**：工作流加入时（2026-10-31），仓库的 GitHub Actions 因账单问题停止派发任务（"recent account payments have failed or your spending limit needs to be increased"） | M5 时在 Mac 上打过一次未签名 `.app` / `.dmg`（`docs/m5-validation.md`），之后没有新的记录 |
| Windows x64 | `windows-latest` | `.msi`、NSIS `-setup.exe` | **还没有成功过**：2026-11-01 的 [run 41260840320](https://github.com/FriendlyPasser/dreamcity/actions/runs/41260840320) 在 MSI 一步失败（WiX LGHT0311：产品名「梦城」不在默认的 1252 代码页里）。#76 把安装包语言改成 zh-CN，用 `src-tauri/wix/zh-CN.wxl` 指定 936 代码页，窗口标题不变；`npm run desktop:check` 会核对产品名在代码页内。修好与否以下一次「桌面构建」为准 | 没有 |
| Linux x64 | `ubuntu-22.04` | `.deb`、`.AppImage` | **还没有**，原因同上。代理机本地也打不出来：缺 `webkit2gtk-4.1`，而这台机器访问不了 Debian 软件源（HTTP 500，HTTPS 握手失败），装不上依赖 | 没有 |

触发方式：手动运行（Actions → 桌面构建 → Run workflow）；PR 或 main 上改了 `src-tauri/**`、`scripts/desktop-check.ts`、`package.json`、`package-lock.json` 或这个工作流本身时也会自动跑。Actions 恢复后，请手动跑一次，把三个平台的运行链接和 sha256 填进上表；每个平台装上后实际玩一次（照下面的清单），把结果记进「实机运行记录」。

签名与公证：macOS 要 Developer ID 证书和 notarytool 凭据，Windows 要代码签名证书。是否提供由仓库所有者决定。提供之后，再在工作流里加 `APPLE_CERTIFICATE` 等 secrets 和 `tauri build` 的签名配置；在那之前，产物都是未签名的，macOS 需要右键打开，Windows 会弹 SmartScreen 提示。

版本号以三处一致为准：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`（`npm run desktop:check` 会核对）。

## 可重复构建（干净目录）

```bash
git checkout <提交>
npm ci
npm test                       # 单测不依赖 dist/，干净检出即可跑
npm run desktop:check          # 先 npm run build，再核对版本 / CSP / 离线产物 / 权限
CI=true npm run desktop:build  # macOS 上打 .app；dmg 用 CI=true 跳过 Finder 排版
```

产物目录：`src-tauri/target/release/bundle/`。记录：**版本、完整 commit、平台、sha256、已知限制**。

## 离线与存档

- 前端构建无 CDN；字体 / 图 / 音效均打包进 `dist`。Worker 为独立 `sim.worker-*.js`。
- **Web 与桌面存档同一路径**：webview IndexedDB（`src/save.ts`）。无原生文件系统 API（`capabilities` 仅 `core:default`）。
- 验收：新建并命名 → 建造 → 退出 → 重开，应直接回到这座城市；再试导入 / 导出（#25）。失败或损坏文件不得覆盖当前城市（由存档管理栈保证）。
- 断网：关掉网络后启动桌面包，确认引导、建造、图层、撤销、昼夜、天气、音效能用。

## CSP 与权限

`tauri.conf.json` 已设收紧 CSP（`default-src 'self'` + `wasm-unsafe-eval` + `blob:` worker），**不放开 `'unsafe-eval'`**。

PixiJS 8 初始化渲染器时会检测能否 `new Function`，严格 CSP 下会直接抛错、城市画面起不来。因此 `src/main.ts` 在 `app.init()` 之前先用 `new Function` 检测，eval 被禁时才动态加载 `pixi.js/unsafe-eval` 兼容模块（兼容路径渲染慢数倍，网页版不应承担）；`desktop:check` 与单测都会核对这一点，并核对 CSP 里没有 `'unsafe-eval'`。

变更 Pixi / 音频加载方式后请重跑 `desktop:check`，并用带同一 CSP 响应头的静态服务器打开 `dist/`（或在桌面窗口点开一次）确认画布出现、控制台无 CSP 报错。

## 庆民 · macOS 实机验收清单

在最新已合入提交上构建后，于目标 Mac 勾选：

- [ ] 引导 / 欢迎对话框
- [ ] 建造道路、各密度住宅、公共设施
- [ ] 覆盖图层开闭与图例
- [ ] 撤销（Ctrl/⌘+Z）与成功提示
- [ ] 昼夜与天气、音效开关
- [ ] 最小窗口 960×600 仍可操作
- [ ] 隐藏界面（H）后截图干净（若已合 #31）
- [ ] 断网启动与游玩
- [ ] 新建并命名 → 退出 → 重开直接回到该城；导入导出不破坏当前城
- [ ] 保存窗口内真实截图到本机（日 / 夜各一张）
- [ ] （可选）Developer ID 签名 + 公证；安装 / 卸载；升级后旧档可读
- [ ] `npm run check`（含 #11 Playwright）在同提交绿
- [ ] 对照 #29 性能基线（若已合）记录一步耗时

**未勾选项不得写入「已支持 / 已发布」。** 签名缺失时对外说明「未签名，需右键打开」。

## 本代理机已完成 / 未完成

| 项 | 状态 |
|---|---|
| 版本对齐检查脚本 | ✅ `npm run desktop:check`（先构建再核对） |
| 严格 CSP 下 Pixi 可启动 | ✅ 浏览器带同一 CSP 头打开 `dist/` 验证 |
| 收紧 CSP + 权限核对 | ✅ |
| Web 构建离线扫描 | ✅（在 check 内） |
| IndexedDB 存档单测 | ✅（既有 `tests/save*.test.ts`） |
| Linux / Windows 安装包 | ❌ 缺系统依赖 / 非目标 |
| macOS 签名公证与窗口内人工截图 | ❌ 需庆民本机 |

