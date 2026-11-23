# Layers and HUD

The left info rail toggles coverage / traffic / happiness / age / wealth / health layers with a legend. Layer icons sit in a two-column `.rail-layers` grid (污染, 噪音, 年龄结构, 富裕程度, 健康, then the service-coverage layers). 中学覆盖 and 图书馆覆盖 exist as layers but are not in the rail; open them from a facility hover or card, or from the legend's **切换图层** picker (`#layer-picker`) once any layer is open. The same legend has **返回普通地图** (`#layer-return`). The money chip opens the finance drawer (and from there the ledger, service, and treasury dialogs); H or the eye button hides all chrome and restores it.

## 垃圾图层（#109）

- `.layer-btn[data-info="layer:garbage"]` 切换「垃圾」，图例「干净 / 积存」。按楼前垃圾 / 上限着色，只着色垃圾源建筑，不是垃圾站的覆盖图。
- 从服务面板垃圾行「看图层」也能打开；四视口确认按钮完整可点，点击后 `aria-pressed="true"`，再次点击关闭。
- 收运小车为薄荷绿色车厢、浅色驾驶室与圆形标记；只沿站点当天收运覆盖路径行驶。`dreamcity.garbageTrucks` 是只读展示数量，不是额外模拟车流。

## Sub-features

- `health-layer`: 信息栏 `.layer-btn[data-info="layer:health"]` 打开「健康」；图例「欠佳 / 健康」，只给住宅着色。检查四视口整个两列图层网格可点击；导入带诊所、工坊的对照街区，比较环境良好和污染侧住宅。证据 `health/health-layer.png`。

- `layer-toggle` opens and closes a layer via `.layer-btn` and shows `#layer-legend`.
- `layer-picker` (visible only while a layer is open) changes the layer from `#layer-picker` without returning to the rail; the `<select>` lists every layer except `none`, including 中学覆盖 and 图书馆覆盖. `#layer-return` (返回普通地图) sets the layer to none and hides the legend.
- `rail-shortcut` opens a layer from a rail metric button (`#rail-mood` → 满意度, `#rail-commute` → 交通拥堵, `#rail-bus` → 公共交通). `#rail-food` opens `#industry-dialog`; `#rail-jobs` opens `#pop-dialog` (see [population](./people.md)); `#rail-power` opens `#service-dialog` (see [services](./services.md)).
- `age-layer` opens the 年龄结构 layer via `.layer-btn[data-info="layer:age"]`; the legend low/high labels are 老人多 / 儿童多.
- `wealth-layer` opens the 富裕程度 layer via `.layer-btn[data-info="layer:wealth"]`; the legend is name 富裕程度, low 拮据, high 宽裕, note 人均积蓄.
- `finance-drawer` opens `#drawer-finance` from `#hud-money`. From the drawer, `#open-ledger` (账本明细与预测 →) and `#open-treasury` (信用金库 ›) open `#ledger-dialog` (see [ledger](./ledger.md)); `#open-services` (服务详情与覆盖 →) opens `#service-dialog`.
- `hide-ui` hides toolbars/drawers via `#hide-ui` or key `h`, then restores.

## How to get to it (user POV)

- Click a layer icon on the two-column strip on the left rail (派出所图层, 富裕程度图层, etc.). While the legend is open, use **切换图层** to jump to a layer that is not on the rail, or **返回普通地图** to close it.
- Click 满意度 / 平均通勤 / 公交 rail buttons to open those layers (公交 opens 公共交通, not a label that says 公交覆盖). The 产业 rail button opens the industry panel; 居民与岗位 opens the population dialog; 水电与服务 opens the service dialog.
- Click the **资金** chip, then optionally 账本明细与预测 / 服务详情与覆盖 / 信用金库.
- Press **H** or click the eye chip in the top-right.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo or any loaded city (empty city is fine).
- UI not already hidden.

- **Open layer.** Run `click --selector '.layer-btn[data-info="layer:police"]'`. Button `aria-pressed` is `true`; `#layer-legend` visible; `#layer-legend-name` non-empty. `.layer-actions` shows 切换图层 (`#layer-picker`) and 返回普通地图 (`#layer-return`).
- **Picker.** With the legend open, set `#layer-picker` to `library` (or `highschool`): `#layer-legend-name` becomes 图书馆覆盖 (or 中学覆盖).
- **Return.** `click --selector '#layer-return'`. Legend hidden; layer is none.
- **Close layer.** Open a rail layer again, then click the same `.layer-btn`. `aria-pressed` is `false`; legend hidden.
- **Rail shortcut.** Run `click --selector '#rail-commute'`. Legend name is 交通拥堵. Optional: `#rail-mood`; `#rail-bus` should show 公共交通 (not 公交覆盖). Do not use `#rail-food`, `#rail-jobs`, or `#rail-power` as layer shortcuts — they open the 产业 / 人口 / 服务 dialogs.
- **Age layer.** Run `click --selector '.layer-btn[data-info="layer:age"]'`. `#layer-legend-name` is 年龄结构; `#layer-legend-low` is 老人多; `#layer-legend-high` is 儿童多.
- **Wealth layer.** Run `click --selector '.layer-btn[data-info="layer:wealth"]'`. `#layer-legend-name` is 富裕程度; `#layer-legend-low` is 拮据; `#layer-legend-high` is 宽裕; `#layer-legend-note` is 人均积蓄.
- **Finance.** Run `click --selector '#hud-money'`. `#drawer-finance` visible. `#open-ledger`, `#open-services`, and `#open-treasury` are in the drawer (prove the dialogs in their own feature files). Close with `click --selector '#drawer-finance [data-close-drawer]'`.
- **Hide UI.** Run `press --key h` (or click `#hide-ui`). `body` has class `ui-hidden`; `.toolbar` hidden. Press `h` again to restore; toolbar visible and tools clickable.
- **Proof.** `screenshot --path layers-hud/legend.png` while a layer is open and the picker is visible; `snapshot --path layers-hud/legend.json` recording `layersPressed` and `drawers`.

## Gotchas

- Layer buttons use `data-info="layer:…"`, not `data-layer`.
- When UI is hidden, drawer open state is forced closed — restore UI before asserting drawers.
- Do not prove hide-UI while focus is inside `#city-name` or other text fields (keys type literally).
