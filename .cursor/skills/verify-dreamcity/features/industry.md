# Industry panel

The **产业** entry on the left info rail opens **产业**, a live flow diagram with one card per commodity (食物, 日用品, 电器). Its five main stations are 城外运进 → raw origin → processing → 商店卖出 → 居民想要. Ribbon thickness represents the day's exact amount on a per-card scale (52px maximum; 36px in short windows; positive slivers have a 3px visibility floor). Solid means 城里产, striped means 城外, pink striped means 没买到. Finished imports bypass raw/processing below the row; raw and finished exports branch into a small 运出城 station above residents. Bottleneck reasons only appear in a highlighted station's title / aria-label, with a small cause icon: no subtitle or `.ind-note`. Building cards, trade, forestry, freight and wishes are otherwise unchanged.

## Sub-features

- `panel-open` opens `#industry-dialog` from `#rail-food`; three `.ind-row[data-chain]`, five main `.ind-node[data-stage]` (`import`, `raw`, `proc`, `sell`, `want`) plus optional `export`, and eight stable `.ind-band[data-flow]` paths per card (zero flows are not painted).
- `panel-fit` keeps the whole panel on screen without scrolling at 1440×900, 1280×800, 960×600 and 390×844. Narrow stations show icons/numbers only; full station names and values remain in title / aria-label; fonts never drop below 11px.
- `panel-short` highlights one `.ind-node.short`, with `.ind-short[data-reason]` and a cause-specific icon. Clicking that station uses the cause's layer (traffic for freight), not a removed note button.
- `panel-live` updates the same station and path elements in place, including after resizing. Hover a ribbon to read its `<title>` amount. Processing and residents have distinct numeric progress bars.
- `layers` adds the 日用品供应 and 电器供应 layers (reached from the panel; the legend shows their names).
- `card-source` adds 货从哪里来 (shops), 原料从哪里来 (workshops, tech parks) and 货卖到哪里 (workshops, tech parks, farms, forestry) to building cards; shop cards also have 今天营业额 and 今天利润. Home rows read 想买 N 份/天 (食物; 日用品 uses 件, 电器 uses 台) · 买到 X% (plus 买不到 / 买不起 when those apply), 收入 `每天 ¥…（工资 ¥…）· 交税 ¥…`, and the 富裕程度 row described in [lot and building card](./lot-card.md).
- `finance-trade` adds 住宅税（按收入）, 商业和工业税, 居民的钱 · 上月 (工资总额, 其中按收入交的税) and 进出口 · 今天（店铺和工坊自己付） (one row per commodity: 食物 / 日用品 / 电器) to `#ledger` in the finance drawer (the detailed book is `#ledger-dialog`; see [ledger](./ledger.md)).
- `forestry` paints 林场 with the 工业区 tool's `[data-industry="9"]` (label 林场 · 1 层). Zoned tiles have `zone: 9` and grow `kind: "forest"`. The card title is 林场, with 木材产出 and 货卖到哪里 (e.g. 木材 运到城外).
- `freight` (#103) adds 货运站 (`[data-service="depot"]`, 城区 / 1000, ¥6,000, 月 ¥200) and 码头 (`[data-service="dock"]`, 河港 / 3000, ¥8,000, 月 ¥240) under 公共 → 大型 · 3×3 (hidden under 标准, so the early panel stays as it was). 货运站 must front a 大道; hover refusal `货运站 · 要挨着大道`, toast `货运站要挨着大道：货车大，要走四车道。先把门前的路改成大道。`. 码头 must front water and a road; on a 平原 the hint still says 要挨着水边，也要临街, and a click toasts `这张地图没有河，也没有海，建不了码头。`. A placed 货运站 toasts `货运站建好了。…月维护 ¥200。`; the card subtitle is 货运 · 3×3, with 货运量 `路网每天 +4,000 件`, 运费 `进口便宜 8%，出口多卖 8%`, and 今天进城 / 上限, 今天出城 / 上限. Selecting one opens the 交通拥堵 layer.
- `wish-wood` adds the 想买本地做的家具 wish (¥800; hint mentions 林场 and 工坊), fulfilled when the home's road network makes most of its daily goods in town.

## How to get to it (user POV)

- Open any city with residents; click the factory icon on the left rail (the tip is 点击看产业面板; the dialog title is 产业). Press **Esc** or ✕ to close.
- Click a station or a commodity name to see its supply layer; the highlighted bottleneck station jumps to its fix layer.
- 工业区 tool → 林场, then drag a rectangle beside a road.
- 公共 → 大型 · 3×3 → 货运站 or 码头 (unlocked at 城区 / 河港, or immediately in 自由建造).
- Click a shop, a workshop, a 林场 or a home with the 浏览 tool to read its card.
- Click 资金 (bottom right) for the finance drawer.
- Play the demo at 3× for a month or so: its shops get daily goods from outside, the 想买本地做的家具 wish may come.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo district. `wait --fn '() => window.dreamcity.sim.food.want > 0'`.

- **Panel.** `click --selector '#rail-food'`; `wait --fn '() => document.querySelector("#industry-dialog").open'`. Title is 产业, followed by three legend keys. Inspect five main stations, an optional export station, `.ind-fed` pills and the quantity-labelled SVG ribbons. The raw labels are 作物 · 农田, 木材 · 林场 and 零件; appliance raw says 全靠进口. Processing is 产出 / 产能, sales is sold only, residents is sold / want. Screenshot `industry/flow-1440x900.png`.
- **Four viewports.** For each of `1440 900`, `1280 800`, `960 600`, `390 844`: `viewport --width W --height H`; read the dialog's bounding box, scrollWidth/clientWidth and scrollHeight/clientHeight. All must fit. Check `.ind-node:not([hidden]) button` for number overflow and font size >= 11px. At 390, `.ind-label` is hidden and full labels are in title / aria-label. Screenshot each, especially `industry/flow-390x844.png`, then restore 1440×900.
- **Live.** Keep the panel open across two sim snapshots. The same station and `.ind-band` DOM objects must remain connected, while numeric text, widths and `d` update.
- **Layers.** Open the panel, `click --selector '.ind-row[data-chain="daily"] .ind-name'`: the panel closes and `#layer-legend-name` reads 日用品供应. Same for `appl` (电器供应) and `food` (食物供应).
- **Short link.** Export the demo (settings → `#export`), zero the roads on the map edge in the file, import it with `#import-file`, and resume: the 日用品 row turns `.warn`, its 原料 station is `.short`, the badge aria-label is 原料不够 and the station button aria-label contains 木材不够：划一片林业区. Click the station to open 日用品供应. No explanatory sentence appears in the card.
- **Cards.** `tool --name select`; `look` + `click-tile` on a shop's front tile: `#building-card` has 今天营业额, 今天利润 and 货从哪里来 (食品 本地；家具杂货 城外 on the demo). A home's card has 想买 … (份/件/台)/天 · 买到 …, 收入 `每天 ¥…（工资 ¥…）· 交税 ¥…`, and 富裕程度.
- **Finance.** After day 30, `click --selector '#hud-money'`: `#ledger` has 住宅税（按收入）, 商业和工业税, 工资总额, 其中按收入交的税, and 进出口 · 今天（店铺和工坊自己付） with 食物 / 日用品 / 电器 rows.
- **林场.** On a new or free city, `tool --name zoneI`, `click --selector '[data-industry="9"]'`: the hint starts `林场 · 林场：种树产木材…`, the tile is pressed. `drag` a patch beside a road; `tile` has `zone: 9`. After growth (or on a city that already grew one), `tool --name select`, `click-tile` the `kind: "forest"` building: the card starts 林场 and has 木材产出 / 货卖到哪里.
- **货运站.** Easiest in 自由建造 (`new-city --mode free`): `tool --name service`, `click --selector '[data-size="large"]'` — `[data-service="depot"]` and `[data-service="dock"]` become visible, the six small facilities hide. Upgrade a stretch of the starter avenue to 大道, `click --selector '[data-service="depot"]'`; `#tool-hint` starts `大道边的货场` and includes `要挨着大道` and `运费 −8%`. Hover a lot not on an avenue: `货运站 · 要挨着大道`. Hover a valid lot: `货运站 · ¥6,000 · 月 ¥200`. `click-tile`, `settled`: `kind: "depot"`, `#money` still 不限, toast starts `货运站建好了。`. Browse any of its tiles: subtitle 货运 · 3×3, rows 货运量 / 运费 / 今天进城 / 上限.
- **码头.** Still on a 平原, `click --selector '[data-service="dock"]'`; the hint starts `临水的码头` and includes `要挨着水边，也要临街`. A click on dry land toasts `这张地图没有河，也没有海，建不了码头。` (use a 河谷 / 海湾 city, or 自由建造 with `--preset valley`, to place one).
- **Proof.** `snapshot --path industry/industry.json` plus the reads above. Screenshots `industry/flow-1440x900.png` and `industry/depot-card.png`.

## Gotchas

- The rail entry still shows food's numbers; the three chains are on the panel and in its tip. Node `data-stage` values stay import/raw/proc/sell/export; the visible labels are not 原料 / 加工.
- 货运站 / 码头 only appear after pressing 大型 · 3×3. The 运费 line on the card and the −8% / −15% in the hint are `ship ×` the freight share, not the raw 30% / 60% site parameter.
- The panel stays open while the city runs and repaints in place; clicking a link while it runs is fine.
- The demo has no high-density homes: appliances show zero flows and 0 / 0 residents, without a prose empty-state sentence or a false ribbon.
