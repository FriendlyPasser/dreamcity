# M6 验收记录（第一批：布局与可读性）

日期：2026-10-29（Asia/Hong_Kong）。对应 Issue #3 第一批。不改模拟规则。

## 已实现

- **右侧面板只留城市概况**：里程碑、关键指标（居民/岗位、满意度、通勤、收支、建筑数）、城市需求。去掉「M5」字样。
- **顶栏抽屉**：财政、信息图层、存档与设置（含网格 / 回到中心 / 昼夜 / 新手引导）由顶栏按钮打开；同时只开一个，点外部或 Esc 关闭。
- **调试入口**：性能观测与「密集测试城」移到 `#debug-panel`，`?debug` 打开或 F3 切换；默认玩家界面不可见。
- **字号与面板宽度**：CSS 变量 `--fs-min:11px`、`--fs-body:13px`、`--fs-num:15px`；`.inspector` 宽约 260px。测试断言玩家可见 `font-size:Npx` 均 ≥ 11。
- **工具上下文条**：底栏上方显示当前工具名称与提示；选「公共」时在此列出设施（价格、月维护、解锁状态）。
- **底栏 / toast / footer 底色**：半透明实底 + 描边 + 模糊，白天与夜间截图均可读。
- **字体本地化**：去掉 `fonts.googleapis.com` 的 `@import`；标题用系统宋体栈（Songti SC / STSong / SimSun 等）。
- **日期措辞**：`dateLabel` 改为「建城第 N 年 · M 月 D 日」，日历仍从 9 月起算（不改模拟）。
- **窄屏**：`≤760px` 压缩顶栏、面板、工具条与引导卡位置。

## 自动检查

`npm test`：40 项通过（M6 用例在 `tests/m6-ui.test.ts`；`tests/demo.test.ts` 为 main 上原有的示例街区平衡测试，保持不变；`tests/m4.test.ts` 同步日期措辞）。`npm run build` 通过。

## 浏览器截图（Xvfb / Playwright Chromium，无人工点击以外的交互）

| 场景 | 文件 |
|---|---|
| 1440×900 白天 · 示例街区 | ![白天](m6-day-1440.png) |
| 1440×900 公共设施上下文条 | ![公共](m6-service-1440.png) |
| 1440×900 财政抽屉 | ![财政](m6-drawer-1440.png) |
| 1440×900 夜间 HUD | ![夜间](m6-night-1440.png) |
| 1280×800 白天 | ![1280](m6-day-1280.png) |

复现：`npm run build && npm run preview`，浏览器打开后用 `localStorage.setItem('dreamcity.welcomed','1')` 跳过欢迎框；`?debug` 或 F3 看调试面板；`window.dreamcity.setTime(0.05)` 切夜间。

## 本批未做（留给后续 PR）

第二批：光标旁成本标签、建筑信息卡、放置设施时自动覆盖图层、图层图标按钮组、危险操作确认、Ctrl+Z 撤销。  
第三批：问题图标、小地图、需求条悬停说明。

## 评审修复（PR #5）

- 恢复 main 上的示例街区平衡测试（`tests/demo.test.ts`，内容与 main 的 `tests/m6.test.ts` 一致），M6 用例改名为 `tests/m6-ui.test.ts`。
- 底部改为一个 `.dock` 纵向 flex 容器，依次放 toast / 工具上下文条 / 工具条，各自不再写死 `bottom`；公共设施面板展开时 toast 自动上移，不再互相遮挡（1440×900 实测：toast 底 580px < 上下文条顶 588px，上下文条底 751px < 工具条顶 759px）。截图 `m6-service-1440.png` 已重拍。
- `.inspector` 恢复 `overflow-y:auto`，小屏或内容变多时可滚动。
- 图层说明、设置提示的内联样式改为 `.drawer-note` 类。

## 已知遗漏

- 本机截图未单独覆盖雨雪天；夜间已截。雨雪与白天同用 HUD 底色，预期同样可读。
- 窄屏 ≤760px 未单独截图；布局规则已写入 CSS media query，可用开发者工具验证。
- 桌面版 Tauri 包未在本批重打。
