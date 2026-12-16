# Service budget and coverage

**水电与服务** on the left rail, or **服务详情与覆盖 →** in the finance drawer, opens `#service-dialog` (title 设施预算与覆盖). One row per service (水电, 治安, 消防, 教育, 医疗, 公园, 垃圾) shows how many buildings, who is covered, capacity or load, monthly upkeep, and a budget slider (50%–150% in a usual city). Each slider only changes that service's coverage and upkeep, except 治安 / 消防 / 医疗: since #389 the dialog subtitle reads `消防、治安和医疗预算影响车辆数，不改变覆盖范围；点「最缺」定位到最需要的街区。`, and after the first settlement those three rows show the closed 统计月 instead of coverage: `警情 · N` / `火情 · N` / `急病 · N` and `平均到场 · N.N 分钟` (or `平均到场 · —` when none was answered). Their 看图层 opens the 治安到场时间 / 消防到场时间 / 医疗到场时间 layer. See [incidents and emergency response](./incidents.md). **看图层** closes the dialog and opens that service's coverage layer; **最缺** pans to the district that needs it most. The finance drawer also has the same seven `[data-budget]` sliders.

## 垃圾（#109）

- 公共 → `[data-facility-group="garbage"]`：`[data-service="garbage|landfill|incinerator|recycler"]` 四种设施。垃圾站 / 填埋场小镇解锁，回收中心街区解锁，焚烧厂城区解锁；自由建造全部免费可用。
- 面板 `.svc-row[data-svc="garbage"]`：产生 / 收运 / 处理每日报表、站内暂存、填埋剩余、`#garbage-facilities` 逐设施实际产出。紧凑视口可上下滚动，不可横向溢出。
- `#garbage-sorting` 是城市级分类开关，worker 确认后 `sim.sorting` 改变；Ctrl+Z 撤销。垃圾预算滑块只改 `sim.budgets.garbage`。
- 冻结日历 `dreamcity.setDayMs([Infinity,Infinity,Infinity,Infinity])` 后再导入测试存档；四视口检查选择器、分类、预算、图层按钮可点。证据见 `e2e/garbage.spec.ts` 的 `garbage-picker/services/card.png`。

## Sub-features

- `nursery`: 公共 → 公共服务 → 保育园 (`[data-service="nursery"]`，紧邻小学)。小镇解锁，2×2、临街、¥1,200 / 月 ¥45；周边 4 格托育提高成人劳动参与率，最高 99%，不代替小学。自由建造免费。用 `tool --name service` 或 `#services-toggle`（换设施 ▾）展开网格后，在 1440×900、1280×800、960×600、390×844 检查提示与选择面板可见；点中保育园后网格收起成标题行（#347）。建造后卡片显示覆盖、托育、月维护。截图 `education-nursery/nursery-picker-<视口>.png`。
- `two-level-school`: 小学 800、中学独立 2400，不合并容量。只有小学时教育逐渐趋近 50%，两级齐备趋近 100%；只有中学不产生基础教育，但保留满意度 / 地价便利。

- `open-rail` opens `#service-dialog` from `#rail-power`. There are seven `.svc-row[data-svc]` (utility / police / fire / school / clinic / park / garbage).
- `open-drawer` opens the same dialog from `#open-services` in `#drawer-finance`. The drawer itself has seven `input[data-budget]`.
- `budget-slider` drags `.svc-row[data-svc="police"] input[type="range"]` to 140. `sim.budgets.police` becomes 1.4; `sim.budgets.fire` stays 1.0.
- `service-layer` clicks `.svc-row[data-svc="police"] .svc-layer` (看图层): the dialog closes and `#layer-legend-name` is 治安到场时间 (legend 较慢 / 较快).
- `service-worst` clicks an enabled `.svc-worst`: the dialog closes and `#toast` contains 服务缺口.

## How to get to it (user POV)

- Click **水电与服务** on the left rail.
- Click the **资金** chip, then **服务详情与覆盖 →**, or move a 预算 slider in the drawer.
- In the dialog, move a budget slider, or click **看图层** / **最缺：…**.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo district (or any city with residents). A brand-new empty city still opens the dialog (rows say 暂无居民) but has no 最缺 target.

- **Open from the rail.** `click --selector '#rail-power'`. `#service-dialog` is open; `#service-title` starts with 设施预算与覆盖 (and, after the first settlement, a `.stat-month` suffix). Before the first settlement a `#service-wait` line reads 首月结算后可查看; `.svc-row` counts 7.
- **Independent budget.** In the police row, set the range input to 140 (fill / input). `eval --expr 'd => d.sim.budgets.police'` is about 1.4; `d.sim.budgets.fire` stays about 1.0. The row's percent label reads 140%.
- **Layer shortcut.** `click --selector '.svc-row[data-svc="police"] .svc-layer'`. Dialog hidden; `#layer-legend-name` is 治安到场时间 (legend 较慢 / 较快). After the first settlement, the 治安 / 消防 / 医疗 rows show `警情 · N` / `火情 · N` / `急病 · N` and `平均到场 · …` instead of coverage counts.
- **Worst (if enabled).** Reopen with `#rail-power`. If `.svc-worst:not([disabled])` exists, click it; `#toast` contains 服务缺口. Otherwise close with `#service-close`.
- **Drawer.** `click --selector '#hud-money'`. `#drawer-finance` shows seven `input[data-budget]`. `click --selector '#open-services'` opens the dialog again.
- **Proof.** `screenshot --path services/dialog.png` with the service rows visible (scroll on compact viewports); `snapshot --path services/dialog.json` recording `sim.budgets`.

## Gotchas

- **图书馆（#109）**：小镇（150 人，同保育园）解锁，公共 → 公共服务 → 保育园旁的图书馆；2×2、临街、¥1,500 / 月 ¥50，计入教育设施数量和教育经费。悬停显示独立「图书馆覆盖」预览，不覆盖小学或中学数据；降低教育经费会缩小 / 减弱助学覆盖。自由建造免费。四视口检查选择器完整可点，证据 `artifacts/library/library-picker-*.png`。
- 挑选时展开的设施网格在紧凑视口仍可能挡住画布中心；点中设施后网格收起成标题行（#347），开局大道两侧紧挨格不必先按 H。若收起后的底栏仍挡住大型设施，再按 H 临时隐藏界面来落位，然后按 H 恢复并浏览建筑卡。

- During austerity the sliders' `max` is `100` in both the dialog and the finance drawer; 140% cannot be set until austerity lifts. See [ledger, loans, and austerity](./ledger.md).
- The 公共 tool's 公共服务 / 文化 / 清洁能源 groups, and the 标准 / 大型 · 客运 switch under 公共服务, are [neighborhood culture and clean energy](./neighborhood.md) and [large facilities](./large-facilities.md), not this panel. This panel only budgets and explains coverage of facilities already in the city.
- Coverage radius on a facility card also follows that service's budget, so a card that used to say a fixed 26 格 will change if you move the slider.
