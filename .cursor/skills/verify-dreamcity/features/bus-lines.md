# Bus lines

From 小镇 (150 residents) the 公交 tool can place bus stops beside roads (¥300 each) and join two or more stops into a line. While the line runs, buses drive along it, and the line list shows riders per day. Deleting a line takes its buses off the street.

## Sub-features

- `stop` places a stop on a roadside lot with 公交 → 建站 (`[data-transit="stop"]`, pressed by default). The tile `kind` becomes `stop`, ¥300 is spent per stop, and the toast reads `公交站建好了。切到「线路」…`. Picking the tool opens the `公交覆盖` layer.
- `line` drafts a line with 公交 → 线路 (`[data-transit="line"]`): click stops in order. `#line-draft-text` reads `新线路：2 站 · … 辆车 · 约 … 分钟一班 · 每天可载 … 人`, and `#line-save` is enabled.
- `run` saves a line: `#line-list` shows `1 路 … 人 · 2 站 编辑 删除`, and `buses > 0` once the sim runs.
- `delete` removes the line with `[data-line-del="1"]`: `sim.lines` empties and `buses` returns to 0.
- `water` refuses a stop on water (see [terrain-water](./terrain-water.md)).

## How to get to it (user POV)

- Toolbar 公交 (key 7). Below 小镇, `[data-tool="transit"]` stays enabled; only the 建站 / 线路 tiles (`[data-transit]`) get class `locked` and stay clickable. The hint reads `公交在居民达到 150 人（小镇）时解锁`.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor and `browser open` on the demo city (it is at milestone 3, so transit is unlocked). Pause with `click --selector '[data-speed="1"]'`.

- **Clear the lots.** Run `look --x 128 --y 121 --zoom 1`. If `tile --x 117 --y 122` or `tile --x 139 --y 121` has a `kind`, use `tool --name erase`, `click-tile` on it, and `settled` until `kind` is empty.
- **Stops.** Run `tool --name transit`. `[data-transit="stop"]` is `aria-pressed="true"` and `#layer-legend-name` is `公交覆盖`. Note the money, then run `click-tile --x 117 --y 122`, `click-tile --x 139 --y 121`, and `settled`. Both tiles have `kind: "stop"` and the money dropped by 600.
- **Line.** Run `click --selector '[data-transit="line"]'`, `click-tile --x 117 --y 122`, and `click-tile --x 139 --y 121`. `#line-draft-text` contains `2 站` and `#line-save` is enabled. Then `click --selector '#line-save'` and `settled`: `sim.lines.length` is `1` and `#line-list` contains `1 路`.
- **Run.** Run `click --selector '[data-speed="1"]'` and `wait --fn '() => window.dreamcity.buses > 0' --timeout 30000`, then take a screenshot.
- **Delete.** Run `click --selector '[data-line-del="1"]'`, `settled`, and `wait --fn '() => window.dreamcity.sim.lines.length === 0 && window.dreamcity.buses === 0' --timeout 30000`, then pause again.
- **Proof.** Save `artifacts/bus-lines/running.png` with buses visible, plus the money delta and the `#line-list` text.

## Gotchas

- The demo keeps growing while it runs, so a building can take a roadside lot; clear it first (above).
- Clicking a stop that is already in the draft removes it from the draft.
- In a new city, transit stays locked until 小镇; report it as unreachable with the pop reached rather than calling the test hook `setMilestone`.
