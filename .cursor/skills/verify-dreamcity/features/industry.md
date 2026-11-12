# Industry panel

The **产业** entry on the left info rail (the factory icon; its number is food bought / wanted) opens the industry panel: one row per commodity (食物, 日用品, 电器), five links left to right — 进口, 原料, 加工, 商店卖出, 出口 — with the day's numbers. When a chain falls short, the link that holds it back turns warm and a line under the row says why and what to do. Clicking a link or a commodity's name closes the panel and opens that commodity's supply layer (食物供应 / 日用品供应 / 电器供应); a short freight link opens 交通拥堵 instead. Building cards say where a business's goods come from and go to, homes say what they want and get, the finance drawer lists trade by commodity and last month's wages, and residents write two kinds of industry letters and make one industry wish.

## Sub-features

- `panel-open` opens `#industry-dialog` from `#rail-food`; three `.ind-row[data-chain]` (food, daily, appl), each with five `.ind-node[data-stage]` (import, raw, proc, sell, export) and a `.ind-note`.
- `panel-fit` keeps the whole panel on screen without scrolling at 1440×900, 1280×800, 960×600 and 390×844.
- `panel-short` marks one `.ind-node.short` and gives the row `.warn` when a chain is short; the note is a `.btn-text` that jumps to the right layer.
- `layers` adds the 日用品供应 and 电器供应 layers (reached from the panel; the legend shows their names).
- `card-source` adds 货从哪里来 (shops), 原料从哪里来 (workshops, tech parks) and 货卖到哪里 (workshops, tech parks, farms, forestry) to building cards; home rows read 想买 N 份/天 · 买到 X%.
- `finance-trade` adds 居民的钱 · 上月 (工资总额, 其中按收入交的税) and 进出口 · 今天 (one row per commodity) to `#ledger`.
- `letters` adds the `imports` letter (shops selling daily goods mostly from outside) and the `hiring` letter (a workshop or tech park still hiring within a walk of homes with jobless workers or long commutes).
- `wish-wood` adds the 想买本地做的家具 wish (¥800), fulfilled when the home's road network makes most of its daily goods in town.

## How to get to it (user POV)

- Open any city with residents; click the factory icon on the left rail. Press **Esc** or ✕ to close.
- Click a link or a commodity name to see its supply layer; click the warm note under a short row to jump to its fix.
- Click a shop, a workshop or a home with the 浏览 tool to read its card.
- Click 资金 (bottom right) for the finance drawer.
- Play the demo at 3× for a month or so: its shops get daily goods from outside, so an `imports` letter arrives and the 想买本地做的家具 wish may come.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo district. `wait --fn '() => window.dreamcity.sim.food.want > 0'`.

- **Panel.** `click --selector '#rail-food'`; `wait --fn '() => document.querySelector("#industry-dialog").open'`. Three rows; on the demo the 日用品 row's 进口 shows 家具杂货 and 原料 0 件 (no forestry). Screenshot `industry/panel-1440x900.png`, `press --key Escape`.
- **Four viewports.** For each of `1280 800`, `960 600`, `390 844`: `viewport --width W --height H`, open the panel again, and read `eval --expr 'd => { const e = document.querySelector("#industry-dialog"), r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, innerWidth, innerHeight, e.scrollHeight <= e.clientHeight] }'`: the box is inside the viewport and the last value is true. Screenshot each, then `viewport --width 1440 --height 900`.
- **Layers.** Open the panel, `click --selector '.ind-row[data-chain="daily"] .ind-name'`: the panel closes and `#layer-legend-name` reads 日用品供应. Same for `appl` (电器供应) and `food` (食物供应).
- **Short link.** Export the demo (settings → `#export`), zero the roads on the map edge in the file, import it with `#import-file`, and resume: the 日用品 row turns `.warn`, its 原料 link is `.short`, the note reads 木材不够：划一片林业区…, and clicking the note opens 日用品供应 (this is what `e2e/industry.spec.ts` does).
- **Cards.** `tool --name select`; `look` + `click-tile` on a shop's front tile: `#building-card` has 今天营业额, 今天利润 and 货从哪里来 (食品 本地；家具杂货 城外 on the demo). A home's card has 想买 … 份/天 · 买到 ….
- **Finance.** After day 30, `click --selector '#hud-money'`: `#ledger` has 工资总额, 其中按收入交的税 and 进出口 · 今天 with 食物 / 日用品 / 电器 rows.
- **Letter.** Play at 3× (`click --selector '[data-speed="3"]'`) and `wait --fn '() => window.dreamcity.sim.letters.some(l => l.trigger === "imports")' --timeout 180000`. `click --selector '[data-alert="mail"]'`, open the letter: one of the three `imports` lines (家具店的木头，今天是从城外运来的。价钱贵了一点。…).
- **Proof.** `snapshot --path industry/industry.json` plus the reads above.

## Gotchas

- The rail entry still shows food's numbers; the three chains are on the panel and in its tip.
- The panel stays open while the city runs and repaints in place; clicking a link while it runs is fine.
- The demo has no high-density homes, so its 电器 row reads 还没有人家要电器 and has nothing to mark.
- A city opened from the menu or a file already knows its workshops: the `hiring` letter only comes for workshops or tech parks that appear (or start hiring) later.
- Do not use `queueLetter` to stand in for the `imports` / `hiring` letters arriving in play.
