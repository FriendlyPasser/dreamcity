# Layers and HUD

The left info rail toggles coverage / traffic / happiness / age / wealth / health layers with a legend. Layer icons sit in a two-column `.rail-layers` grid (污染, 噪音, 年龄结构, 富裕程度, 健康, 垃圾, then the service layers: 治安到场时间, 消防到场时间 and 医疗到场时间 (#389, legend 较慢 / 较快), plus the 教育 / 公园 coverage layers). Pollution, noise, age, wealth and health use a light watercolour wash with a faint hatch and a darker rim at band edges; garbage, traffic and transit keep solid fills or route strokes. While a data layer is on, buildings dim to 0.45, except 当前就业可达性 (0.7) and 交通拥堵 (0.6). 中学覆盖, 图书馆覆盖 and 当前就业可达性 exist as layers but are not in the rail; open them from a facility hover or card, from the population dialog's `#pop-work-map`, or from the legend's **切换图层** picker (`#layer-picker`) once any layer is open. The same legend has **返回普通地图** (`#layer-return`). The top bar has ↶ / ↷ chips (`[data-turn]`, titles 向左旋转 · Q / 向右旋转 · E) and the Q / E keys rotate the isometric camera through four facings around the screen centre, with a 400 ms viewport-screenshot crossfade (not a canvas fade). 带我去, 服务「最缺」, and the 无水电 / 空置 HUD chips fly to the target in 300-800 ms and open the card only when the flight arrives. A mouse-wheel tick eases zoom in about 150 ms under the pointer; a fast pan coasts about 300 ms after release (a click or slow drag does not). prefers-reduced-motion snaps all of these. The harness `look` hook still snaps immediately (`finishCamera('takeover')`); `dreamcity.locate` flies. Read `dreamcity.cameraMotion` (`flying` / `zooming` / `coasting` / `turning`). `camera.facing` is omitted until the first turn (treat missing as 0). The money chip opens the finance drawer (and from there the ledger, service, and treasury dialogs); H or the eye button hides all chrome and restores it.

## 垃圾图层（#109）

- `.layer-btn[data-info="layer:garbage"]` 切换「垃圾」，图例「干净 / 积存」。按楼前垃圾 / 上限着色，只着色垃圾源建筑，不是垃圾站的覆盖图。
- 从服务面板垃圾行「看图层」也能打开；四视口确认按钮完整可点，点击后 `aria-pressed="true"`，再次点击关闭。
- 收运小车为薄荷绿色车厢、浅色驾驶室与圆形标记；只沿站点当天收运覆盖路径行驶。`dreamcity.garbageTrucks` 是只读展示数量，不是额外模拟车流。

## Sub-features

- `health-layer`: 信息栏 `.layer-btn[data-info="layer:health"]` 打开「健康」；图例「欠佳 / 健康」，只给住宅着色。检查四视口整个两列图层网格可点击；导入带诊所、工坊的对照街区，比较环境良好和污染侧住宅。证据 `health/health-layer.png`。

- `layer-toggle` opens and closes a layer via `.layer-btn` and shows `#layer-legend`.
- `layer-picker` (visible only while a layer is open) changes the layer from `#layer-picker` without returning to the rail; the `<select>` lists every layer except `none`, including 中学覆盖, 图书馆覆盖 and 当前就业可达性 (`workAccess`). `#layer-return` (返回普通地图) sets the layer to none and hides the legend.
- `work-access-layer` opens 当前就业可达性 from `#layer-picker` (value `workAccess`) or from `#pop-work-map` in the population dialog. `#layer-legend-name` is 当前就业可达性; `.layer-scale` is hidden; `#work-access-legend` is visible, with keys 道路到不了岗位 / 平均通勤超过 25 分钟 / 可达岗位已满或无合适空缺 and a status line (点击图例可逐栋定位。 / 当前未发现就业可达性问题。 / 正在获取当前就业数据。). It is not a `.layer-btn` on the rail.
- `camera-rotate` clicks `.top-actions [data-turn="right"]` or `press --key e`: `dreamcity.camera.facing` advances 0 → 1 → 2 → 3 → 0 (missing `facing` counts as 0). ↶ / `q` turns the other way. A fourth click/key returns to facing 0. The same buttons also appear in photo mode; use `.top-actions [data-turn]` when the 写真馆 is closed.
- `rail-shortcut` opens a layer from a rail metric button (`#rail-mood` → 满意度, `#rail-commute` → 交通拥堵, `#rail-bus` → 公共交通). `#rail-food` opens `#industry-dialog`; `#rail-jobs` (岗位) opens `#pop-dialog` (see [population](./people.md)); `#rail-power` opens `#service-dialog` (see [services](./services.md)).
- `jobs-rail` is the first rail button `#rail-jobs`: label/tooltip is `jobsTip` (居民 / 劳动力 / 岗位供给 / 实际就业 / 待业), `#jobs` is a locale number with no `/`, and `#tourists` is `岗位` or a wrapping `岗位\n游客 N` without `/天`.
- `age-layer` opens the 年龄结构 layer via `.layer-btn[data-info="layer:age"]`; the legend low/high labels are 老人多 / 儿童多.
- `wealth-layer` opens the 富裕程度 layer via `.layer-btn[data-info="layer:wealth"]`; the legend is name 富裕程度, low 拮据, high 宽裕, note 人均积蓄.
- `finance-drawer` opens `#drawer-finance` from `#hud-money`. From the drawer, `#open-ledger` (账本明细与预测 →) and `#open-treasury` (信用金库 ›) open `#ledger-dialog` (see [ledger](./ledger.md)); `#open-services` (服务详情与覆盖 →) opens `#service-dialog`.
- `hide-ui` hides toolbars/drawers via `#hide-ui` or key `h`, then restores.
- `camera-motion`: 定位 flights, wheel easing, rotation crossfade and pan inertia as above. Prove a flight by calling `dreamcity.locate` with a full Spot (x, y, w, d, tx, ty, tiles); `cameraMotion.flying` is true at once, then false within about 800 ms. `look` must not set `flying`. After Q / E, wait until `cameraMotion.turning` is false (about 400 ms) before asserting `camera.facing`.

## How to get to it (user POV)

- Click a layer icon on the two-column strip on the left rail (治安到场时间图层, 富裕程度图层, etc.). While the legend is open, use **切换图层** to jump to a layer that is not on the rail, or **返回普通地图** to close it.
- Click 满意度 / 平均通勤 / 公交 rail buttons to open those layers (公交 opens 公共交通, not a label that says 公交覆盖). The 产业 rail button opens the industry panel; the **岗位** button (`#rail-jobs`) opens the population dialog — its tooltip/aria is `居民 N · 劳动力 N · 岗位供给 N · 实际就业 N · 待业 N` (or `居民 N · 岗位供给统计中` before analysis), `#jobs` is the job-supply count only (not `人口/岗位`), and `#tourists` under that button reads `岗位`, or two lines `岗位` / `游客 N` when there are tourists (no `/天`; that meaning is in the title). 水电与服务 opens the service dialog. The milestone count `#ms-count` is `→ {next.pop}`, not `pop / next`.
- Click the **资金** chip, then optionally 账本明细与预测 / 服务详情与覆盖 / 信用金库.
- Press **H** or click the eye chip in the top-right.
- Press **Q** / **E**, or click the ↶ / ↷ chips next to 设置, to rotate the camera (wait for the crossfade). Click 带我去, a 无水电 / 空置 chip, or 最缺 to fly to a spot.
- In 浏览, click a vehicle or pedestrian to start 跟拍漫游; see [follow camera](./follow-camera.md). Press I or Alt+click to pick a tool; see [eyedropper](./eyedropper.md). Hold X (or use a build tool) to fade tall buildings in front of the cursor (`dreamcity.xray`).

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo or any loaded city (empty city is fine).
- UI not already hidden.

- **Open layer.** Run `click --selector '.layer-btn[data-info="layer:police"]'`. Button `aria-pressed` is `true`; `#layer-legend` visible; `#layer-legend-name` is 治安到场时间, low 较慢, high 较快. `.layer-actions` shows 切换图层 (`#layer-picker`) and 返回普通地图 (`#layer-return`).
- **Picker.** With the legend open, set `#layer-picker` to `library` (or `highschool`): `#layer-legend-name` becomes 图书馆覆盖 (or 中学覆盖). Set it to `workAccess`: `#layer-legend-name` is 当前就业可达性, `.layer-scale` is hidden, `#work-access-legend` is visible. Screenshot `layers-hud/work-access.png`.
- **Return.** `click --selector '#layer-return'`. Legend hidden; layer is none.
- **Close layer.** Open a rail layer again, then click the same `.layer-btn`. `aria-pressed` is `false`; legend hidden.
- **Rail shortcut.** Run `click --selector '#rail-commute'`. Legend name is 交通拥堵. Optional: `#rail-mood`; `#rail-bus` should show 公共交通 (not 公交覆盖). Do not use `#rail-food`, `#rail-jobs`, or `#rail-power` as layer shortcuts — they open the 产业 / 人口 / 服务 dialogs.
- **Age layer.** Run `click --selector '.layer-btn[data-info="layer:age"]'`. `#layer-legend-name` is 年龄结构; `#layer-legend-low` is 老人多; `#layer-legend-high` is 儿童多.
- **Wealth layer.** Run `click --selector '.layer-btn[data-info="layer:wealth"]'`. `#layer-legend-name` is 富裕程度; `#layer-legend-low` is 拮据; `#layer-legend-high` is 宽裕; `#layer-legend-note` is 人均积蓄.
- **Finance.** Run `click --selector '#hud-money'`. `#drawer-finance` visible. `#open-ledger`, `#open-services`, and `#open-treasury` are in the drawer (prove the dialogs in their own feature files). Close with `click --selector '#drawer-finance [data-close-drawer]'`.
- **Hide UI.** Run `press --key h` (or click `#hide-ui`). `body` has class `ui-hidden`; `.toolbar` hidden. Press `h` again to restore; toolbar visible and tools clickable.
- **Rotate camera.** Read `eval --expr 'd => d.camera.facing ?? 0'` (expect 0). `click --selector '.top-actions [data-turn="right"]'`. Wait until `cameraMotion.turning` is false (about 400 ms). Facing is 1. `press --key q`, wait again, and facing returns to 0. Screenshot `layers-hud/facing-1.png` at facing 1, then return to 0 before other recipes that click tiles.
- **Proof.** `screenshot --path layers-hud/legend.png` while a layer is open and the picker is visible; `snapshot --path layers-hud/legend.json` recording `layersPressed` and `drawers`.

## Gotchas

- Layer buttons use `data-info="layer:…"`, not `data-layer`.
- When UI is hidden, drawer open state is forced closed — restore UI before asserting drawers.
- Do not prove hide-UI or camera rotation while focus is inside `#city-name` or other text fields (keys type literally).
- Two-finger pinch zoom has no harness command; wheel / `look --zoom` is the live zoom path. Hold-X needs a keydown (not a tap `press`); if `xray.faded` stays empty on a low-rise demo, report that rather than inventing a fade.
- At width ≤1100px the date / festival / clock chips are hidden; see [festivals](./festivals.md).
- `click-tile` / `drag` follow the current facing. Put facing back to 0 before recipes that use map coordinates from this map.
