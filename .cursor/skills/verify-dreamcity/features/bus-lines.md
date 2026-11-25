# Bus lines

From 小镇 (150 residents) the 公交 tool can place bus stops beside roads (¥300 each) and join two or more stops into a line. The line list shows riders against capacity and a − / + to add or remove vehicles. 专用道 paints a bus lane on a 大道. While the line runs, buses drive along it. If two lines share a stop (or have stops within 4 road steps), some riders transfer once; the 公交 rail tip then adds 其中 N 人换乘一次. Deleting a line takes its buses off the street. A running line with 0 riders today adds ` · 空驶（调整站点）` to the row and a 查覆盖 button (`[data-line-inspect]`) that opens `#line-inspection` (heading 空驶 · 0 人, catchment keys, per-stop 住宅 / 岗位 counts, and a reason line — or 原因不明 / 现有通勤数据不足以解释为什么没有乘客。). Close with `#line-inspection-close`.

## Sub-features

- `stop` places a stop on a roadside lot with 公交 → 建站 (`[data-transit="stop"]`, pressed by default). The tile `kind` becomes `stop`, ¥300 is spent per stop, and the toast reads `公交站建好了。切到「线路」…`. Picking the tool opens the `公共交通` layer.
- `line` drafts a line with 公交 → 线路 (`[data-transit="line"]`): click stops in order. `#line-draft-text` reads `新线路：2 站 · … 辆车 · 约 … 分钟一班 · 每天可载 … 人`, and `#line-save` is enabled.
- `run` saves a line: `#line-save` reads 开通 on a new line (保存 when editing). `#line-list` shows `1 路` then `0 / 320 人 · 2 站 · 月票 +¥0/段` (or just `2 站` plus the fare suffix before analysis; bus fare is 0), `− 2 辆 +`, 编辑 and 删除, and `buses > 0` once the sim runs.
- `delete` removes the line with `[data-line-del="1"]`: the toast is `1 路停运了。站点还在，可以连成新的线路。`; `sim.lines` empties and `buses` returns to 0.
- `water` refuses a stop on water (see [terrain-water](./terrain-water.md)).
- `vehicles` (#108) adds or removes a bus on one line from `#line-list`: `[data-line-veh="1"][data-n="3"]` (+) / `data-n="1"` (−). The row reads `… 3 辆 …`, `sim.lines[0].vehicles` becomes 3, capacity in the row rises, and the toast reads `1 路加了一辆车，现在 3 辆。…`. Ctrl+Z puts the count back.
- `lane` (#108) paints a bus lane with 公交 → 专用道 (`[data-transit="lane"]`): drag along a 大道. The cost tag reads `专用道 N 格 · ¥…` (¥15 a tile; optional ` · 跳过 K 格非大道`), `sim.lanes` grows by N, and the toast is `画好 N 格公交专用道。公交在这里不再堵车，这段大道留给小汽车的容量少了一半。`. The curb lane turns brick red with white dashes. A drag over a stretch that already has lanes reads `撤掉 N 格专用道` and takes them off; a drag over 街道 / 小路 reads `公交专用道只能开在大道上`.
- `empty-inspect` when a saved line is running and today's riders on that line are 0: the row includes `空驶（调整站点）` and `[data-line-inspect="1"]` (查覆盖). Clicking it shows `#line-inspection` with `#line-inspection-detail` containing 空驶 · 0 人, keys 步行可达道路 / 住宅 / 岗位 / 住宅和岗位, and `#line-diagnosis` (诊断详情). `#line-inspection-close` (关闭线路覆盖) hides the panel.
- `transfer` (#108) has no tool. When two running lines share a stop or have stops within 4 road steps, some riders change once. The only user-facing count is `#rail-bus .info-tip`: `公共交通 · 今日 R 人乘公共交通上班，占通勤 P%，其中 X 人换乘一次，N 条线路。点击看公共交通` when transfers > 0 (a tram line appends `（电车 N 条）`). With no transfers the 其中 … 换乘一次 clause is omitted. With no lines the tip is `公共交通 · 还没有线路（小镇解锁，用「公交」工具建站连线）。点击看公共交通`. `window.dreamcity` exposes `sim.lines`, `sim.lanes` and `buses`, but not the transfer count.

## How to get to it (user POV)

- Toolbar 公交 (key 7). Below 小镇, `[data-tool="transit"]` stays enabled; only the 建站 / 线路 / 专用道 tiles (`[data-transit]`) get class `locked` and stay clickable. The hint reads `公交在居民达到 150 人（小镇）时解锁`.
- The 公交 metric on the left rail (`#rail-bus`) opens the 公共交通 layer; its tip includes 其中 N 人换乘一次 when someone transferred today.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor and `browser open` on the demo city (it is at milestone 3, so transit is unlocked). Pause with `click --selector '[data-speed="1"]'`.

- **Clear the lots.** Run `look --x 128 --y 121 --zoom 1`. If `tile --x 117 --y 122` or `tile --x 139 --y 121` has a `kind`, use `tool --name erase`, `click-tile` on it, and `settled` until `kind` is empty.
- **Stops.** Run `tool --name transit`. `[data-transit="stop"]` is `aria-pressed="true"` and `#layer-legend-name` is `公共交通`. Note the money, then run `click-tile --x 117 --y 122`, `click-tile --x 139 --y 121`, and `settled`. Both tiles have `kind: "stop"` and the money dropped by 600.
- **Line.** Run `click --selector '[data-transit="line"]'`, `click-tile --x 117 --y 122`, and `click-tile --x 139 --y 121`. `#line-draft-text` contains `2 站` and `2 辆车`; `#line-save` is enabled and reads 开通. Then `click --selector '#line-save'` and `settled`: `sim.lines.length` is `1`, the toast is `1 路开通了：2 个站。`, and `#line-list` contains `1 路` and `2 辆`.
- **Run.** Run `click --selector '[data-speed="1"]'` and `wait --fn '() => window.dreamcity.buses > 0' --timeout 30000`, then take a screenshot. `#rail-bus .info-tip` reads `公共交通 · 今日 … 人乘公共交通上班，占通勤 …%，1 条线路。点击看公共交通` (no 换乘一次 on a single line).
- **Vehicles.** Pause. Run `click --selector '[data-line-veh="1"][data-n="3"]'` and `settled`: `sim.lines[0].vehicles` is 3, the row reads `3 辆`, capacity rises, and the toast is `1 路加了一辆车，现在 3 辆。每辆月维护 ¥40，随服务预算增减。`. Ctrl+Z restores 2 and toasts `已撤销调整车辆。`.
- **Lane.** Upgrade or pave a 大道 first (in the demo, a fresh 大道 on the empty 工业区 at x 146, y 119–134 works; check `tile().level` after the drag). Run `tool --name transit`, `click --selector '[data-transit="lane"]'`, `look` at the avenue, `hover` then `drag --from A --to B --peek '#cost-tag'`. The peek is `专用道 N 格 · ¥15N`. After `settled`, `sim.lanes.length` grows by N and the toast starts `画好 N 格公交专用道`. Hover a 街道: the tag is `公交专用道只能开在大道上`.
- **Transfers.** Add a second line that shares a stop or has a stop within 4 road steps of the first. Resume 1× for a day or more, then read `#rail-bus .info-tip`. The 其中 X 人换乘一次 clause appears only if someone transferred; if the tip has no 换乘一次, report the tip text and `sim.lines.length` rather than inventing a count.
- **Delete.** Run `click --selector '[data-line-del="1"]'`, `settled`, and `wait --fn '() => window.dreamcity.sim.lines.length === 0 && window.dreamcity.buses === 0' --timeout 30000`, then pause again.
- **Proof.** Save `artifacts/bus-lines/running.png` with buses visible, plus the money delta, the `#line-list` text (including `N 辆`), `sim.lanes.length`, and the rail tip.

## Gotchas

- If any saved line is a tram, the `#rail-bus` tip still reads `乘公共交通上班` and may append `（电车 N 条）`. It does not switch to a 坐公交或电车上班 sentence.
- During fiscal austerity, construction hover and toast become `... · 紧缩中暂停新建` / `紧缩状态下暂停新建...` and hide the usual refuse strings. See [ledger, loans, and austerity](./ledger.md).
- The demo keeps growing while it runs, so a building can take a roadside lot; clear it first (above).
- Clicking a stop that is already in the draft removes it from the draft.
- The first drag right after `look` plus a tool switch sometimes lands as a click on one tile; check `tile().level` / `sim.lanes.length` after every drag and repeat it if needed.
- In the demo, upgrade the 2-tile street at y 122–123 (x 120–139) to 大道 with the road tool first, or lay a fresh 大道 on the empty 工业区 at x 146, y 119–134; buildings hide most of the lane in the centre of town.
- In a new city, transit stays locked until 小镇; report it as unreachable with the pop reached rather than calling the test hook `setMilestone`.
