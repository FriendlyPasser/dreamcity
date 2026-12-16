# Population, happiness, and age

Clicking the left-rail **岗位** button (`#rail-jobs`; tooltip `居民 N · 劳动力 N · 岗位供给 N · 实际就业 N · 待业 N`, or `居民 N · 岗位供给统计中` before analysis), or the resident count in the bottom-left city box, opens `#pop-dialog` (eyebrow 人口与民生). Before the first month closes, `#pop-title` is 居民生活得怎么样 and `#pop-summary` reads 首月结算后可查看 (the flow, age and need rows stay hidden). After that, `#pop-title` is `居民生活得怎么样 · 建城第 N 年 · M 月` (the closed 统计月), with a one-line summary (居民 / 岗位 / 在岗 / 幸福, and 平均通勤 when it exists), the **年度小结** block `#pop-yearbook` (今年 / 去年 comparison bar charts) when a 3 月 1 日 report exists, `#pop-flow` starting with `统计月迁移：搬入 +X 人 · 搬出 −Y 人 · 市内搬家 Z 人` (市内搬家, #355: residents who moved to another home in the city, counted neither as 搬入 nor 搬出; older saves start at 0), a `.pop-wealth-line` (`富裕程度：拮据 X% · 小康 Y% · 宽裕 Z%（均蓄 ¥N.N）`, or `富裕程度：暂无住宅人口` when nobody lives there), the city-wide age mix (儿童 / 成年 / 老人) plus the 3 月 1 日 natural-growth note, and five need rows: 住, 食与物, 工作, 安心, 乐. When 工作 is among the 统计月 move-out reasons, `#pop-work-map` (`… · 看当前地图`, title 在地图查看当前就业可达性) can open the 当前就业可达性 layer; if current homes have issues, `#pop-work-help` (summary 统计月 ≠ 当前地图) explains that the 统计月 counts leavers and the map shows current homes. **看图层** closes the dialog and, for 工作 / 安心 / 乐, opens that need's layer (交通拥堵 / 治安到场时间 / 公园覆盖; 安心's `police` layer was renamed from 派出所覆盖 in #389, legend 较慢 / 较快); **最差** pans to the weakest residential block. 住 and 食与物 also close the dialog, but they currently call layer ids that are not in `LAYERS`, so `#layer-legend-name` shows the raw id `landValue` / `food` instead of a Chinese layer name (a product gap, not expected UI; 食与物 should be `supply` / 食物供应, and no 地价 layer exists). 当前就业可达性 is not on the rail — use the legend picker or `#pop-work-map`. The rail also has **年龄结构** (legend 老人多 / 儿童多) and **富裕程度** (legend 拮据 / 宽裕, note 人均积蓄); see [layers and HUD](./layers-hud.md). A home's building card has a five-cell `.needs-bar` on the open face; 富裕程度 is inside 详情 (`details.card-more`). See [lot and building card](./lot-card.md).

## Sub-features

- `yearbook` after a 3 月 1 日 settlement shows the alert chip `[data-alert="yearbook"]` (✧ 年度小结，写好了); clicking it opens `#pop-dialog` with `#pop-yearbook` (heading 年度小结; `.yearbook-legend` and `.yearbook-charts` with groups 人口 · 同一刻度 / 迁移 · 搬入搬出同一刻度 / 财政 · 收入支出同一刻度; `.yearbook-population` and `.yearbook-debt`; a paragraph; and the note that the report is written on 3 月 1 日). A first-year report's legend includes 去年 · 暂无记录 and the paragraph says 还没有去年的记录可以比较 (`[data-metric="income"] .yearbook-bar-row` counts 1). From the second year the same metrics show two bar rows, `.yearbook-net` counts 2, `.yearbook-population` contains `→`, and the paragraph uses 比去年 / 和去年一样. There is no 今年 / 去年 table. `[data-alert="yearDismiss"]` hides the chip without opening the dialog. The section is hidden when `sim.yearReport` is missing (a city that has not yet reached 3 月 1 日).
- `moved-within` (#355): after the first settlement, `#pop-flow` includes `· 市内搬家 N 人` after the 搬出 count (demo 银杏街区 on day ~100: `统计月迁移：搬入 +67 人 · 搬出 −13 人 · 市内搬家 22 人`).
- `open-rail` opens `#pop-dialog` from `#rail-jobs`. After the first settlement, `#pop-title` contains 居民生活得怎么样 and a `.stat-month` suffix; `#pop-summary` contains 居民; `#pop-flow` contains 统计月迁移 and `.pop-wealth-line`; `#pop-age` contains 全城年龄 and 3 月 1 日; `.pop-need` has five rows (`living` / `goods` / `work` / `safety` / `joy`). If a report exists, `#pop-yearbook` is visible and not `hidden`. Before the first settlement, `#pop-summary` is 首月结算后可查看 and `#pop-flow`, `#pop-age` and `#pop-needs` are hidden.
- `open-pop` opens the same dialog from `#pop` inside `.city-pop`.
- `work-access` when 工作 is a 统计月 move-out reason: if current homes have job-access issues, `#pop-work-map` is enabled and `#pop-work-help` summary is 统计月 ≠ 当前地图 (title and body 统计月只记录搬出人数和原因；地图显示当前住宅，不是搬出地点。). Clicking `#pop-work-map` closes the dialog, `#layer-legend-name` is 当前就业可达性, `.layer-scale` is hidden, and `#work-access-legend` is visible (keys 道路到不了岗位 / 平均通勤超过 25 分钟 / 可达岗位已满或无合适空缺). If analysis is still arriving the note is 正在获取当前就业数据。; if none of those issues exist the note is 当前未发现就业可达性问题。 This is separate from the 工作 row's 看图层, which still opens 交通拥堵.
- `need-layer` clicks `.pop-need[data-need="safety"] .pop-layer` (看图层): the dialog closes and `#layer-legend-name` is 治安到场时间.
- `need-worst` clicks an enabled `.pop-worst`: the dialog closes, `#toast` contains 偏低的街区, and a home card may show `.needs-bar` with five `.need-cell`.
- `age-layer` clicks `.layer-btn[data-info="layer:age"]`: `#layer-legend-name` is 年龄结构; `#layer-legend-low` is 老人多; `#layer-legend-high` is 儿童多.
- `wealth-line` shows `#pop-flow .pop-wealth-line` as `富裕程度：拮据 …% · 小康 …% · 宽裕 …%（均蓄 ¥…）` when `sim.pop > 0`.
- `wealth-layer` clicks `.layer-btn[data-info="layer:wealth"]`: `#layer-legend-name` is 富裕程度; `#layer-legend-low` is 拮据; `#layer-legend-high` is 宽裕; `#layer-legend-note` is 人均积蓄.

## How to get to it (user POV)

- Click **岗位** (`#rail-jobs`) on the left rail, or the **居民** number in the bottom-left box. `#jobs` shows the job-supply count only (not `人口/岗位`). After 3 月 1 日, click **✧ 年度小结，写好了** in the alert strip to open the same dialog at 年度小结.
- In the dialog, click **看图层** or **最差：…**.
- Click **年龄结构** or **富裕程度** on the two-column layer strip on the left rail.
- Click a home with the 浏览 tool to see the five-need bar; open 详情 for the 富裕程度 row (see [lot and building card](./lot-card.md)).

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo district (or any city with `sim.pop > 0`). Pause the sim so the numbers stay still.

- **Open from the rail.** `click --selector '#rail-jobs'`. `#pop-dialog` is open; `#pop-title` starts with 居民生活得怎么样 (and, after the first settlement, a `.stat-month` like 建城第 1 年 · 1 月); there are five `.pop-need`; `#pop-flow` contains 统计月迁移; `#pop-flow .pop-wealth-line` matches `富裕程度：拮据 …% · 小康 …% · 宽裕 …%（均蓄 ¥…）`; `#pop-age` contains 全城年龄 and 3 月 1 日. If `[data-alert="yearbook"]` is visible, close the dialog, click that chip, and prove `#pop-yearbook` contains 年度小结, `.yearbook-charts`, and a `.yearbook-legend` that includes 今年 (and 去年 or 去年 · 暂无记录); screenshot `people/yearbook.png` and, once a second report exists, `people/yearbook-compare.png`. To reach the first report on a mid-year city, `eval --expr 'd => d.setDay(180)'` is a date hook (same idea as the festival recipes), then resume until the chip appears and pause; do not treat setDay as proof that March 1 ran in ordinary play. On a city with no report yet, `#pop-yearbook` is `hidden` or absent of that heading. If `#pop-work-map` is present, click it and confirm `#layer-legend-name` is 当前就业可达性; screenshot `people/work-access.png`.
- **Layer shortcut.** `click --selector '.pop-need[data-need="safety"] .pop-layer'`. Dialog hidden; `#layer-legend-name` is 治安到场时间.
- **Open from the city box.** `click --selector '#pop'`. Dialog open again.
- **Worst block (if enabled).** `click --selector '.pop-worst:not([disabled])'` when such a button exists. Dialog hidden; `#toast` contains 偏低的街区. Optional: `#building-card .needs-bar .need-cell` counts 5.
- **Age layer.** `click --selector '.layer-btn[data-info="layer:age"]'`. `#layer-legend` visible; name 年龄结构; low 老人多; high 儿童多.
- **Wealth layer.** `click --selector '.layer-btn[data-info="layer:wealth"]'`. `#layer-legend-name` is 富裕程度; low 拮据; high 宽裕; note 人均积蓄. The layer buttons live in a two-column `.rail-layers` grid.
- **Proof.** `screenshot --path people/dialog.png` with the dialog open (wealth line visible); `snapshot --path people/dialog.json` recording `#pop-summary` text, `.pop-wealth-line`, and `sim.pop`.

## Gotchas

- There is no 心愿 tab. Open this dialog from `#rail-jobs` or `#pop`.
- 当前就业可达性 is not a rail button; `#layer-picker` option `workAccess` also opens it (see [layers and HUD](./layers-hud.md)).
- An empty new city has disabled 最差 buttons, and `.pop-wealth-line` reads `富裕程度：暂无住宅人口`. Use the demo, or grow at least one home, before asserting the bars or the percentage wealth line.
- Need rows that have a real layer: 工作 → 交通拥堵 (`traffic`), 安心 → 治安到场时间 (`police`), 乐 → 公园覆盖 (`park`). 住 and 食与物 are wired in `src/peopleui.ts` to `landValue` and `food`, which are not `Layer` values, so 看图层 leaves `#layer-legend-name` as the raw id `landValue` / `food` (食与物 should be `supply` / 食物供应; there is no 地价 layer). Treat that as a product gap, not as a pass.
- Natural growth (children becoming adults, births, seniors leaving) runs once a year on 3 月 1 日. The dialog explains that; do not expect the mix to change on a random day.
- Adding a residential floor keeps the current headcount; the new rooms fill later through 搬入, and are not invented on the spot. Demolishing or abandoning a home counts those residents as 搬出 in the next 统计月 (demolition has no need-reason; abandonment uses the worst need).
