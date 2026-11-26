# Map expansion

A new city opens only its middle 2×2 blocks (32×32 tiles each, x/y 96–159 on the 256 map); the rest of the map sits under a pale fog. Building, zoning, paving, or planting on a closed block is refused with `这块地还没开放：在「扩张」里买下它。`. Each population milestone grants expansion claims (小村 1, 小镇 1, 街区 2, …, and later 港湾都市 at 15,000 people with 12 claims and 梦之都 at 28,000 with 30, which together open the remaining blocks). Reaching those last two by play is a long run; name them rather than calling `setMilestone`. In the expansion view (设置 → `⊞ 扩张地图`) the blocks next to the open area are outlined in green; hovering one shows its price, water share, and existing roads, and clicking it asks to confirm and then buys it. The first block costs ¥4,000 and each later one ¥2,000 more. Old saves and the demo city are fully open.

## Sub-features

- `closed-refuse` refuses edits on closed land. The tree hover tag reads `种树 · 这块地还没开放`, the road drag tag `未开放的地块：先在「扩张」里买下`, and the zone tag `N 格未开放`. The toast reads `这块地还没开放：在「扩张」里买下它。` (zones: `没有可以划区的空地（N 格未开放）。`), and the error sound plays.
- `note` shows `已开放 4 / 64 块 · 扩张名额 0 · 下一块 ¥4,000` in the settings drawer (`#expand-note`); it is hidden once the whole map is open (`#expand-open` title 整张地图都已开放), and on a map that cannot expand it reads `⊘ 不能扩张` with the rule as its `title`.
- `view` opens `#expand-bar` with `⊞ 扩张地图`, `扩张 · 已开放 … · 扩张名额 N · 下一块 ¥…`, and the toast `扩张：点击绿色框里的地块买下它。Esc 或「完成」退出。`. It switches to 浏览. Esc or `完成` closes it.
- `no-claims` blocks buying with no claims: the hover tag reads `水面 0% · 已有道路 2 格 · 没有扩张名额（下个里程碑发放）`, and a click shows `扩张名额用完了：下一个人口里程碑会发新的名额。` without opening a dialog.
- `buy` works after a milestone. The hover tag reads `买下 ¥4,000 · 水面 0% · 已有道路 2 格 · 名额 1`, and a click opens `#confirm-dialog` titled `买下这块地？` with 取消 / 买下. 买下 opens the block, spends ¥4,000, and the bar moves to `扩张 · 已开放 5 / 64 块 · 扩张名额 0 · 下一块 ¥6,000`.
- `persist` keeps the bought blocks after switching to another city and back.

## How to get to it (user POV)

- Any edit tool on a fogged tile outside the start area.
- 设置 → `⊞ 扩张地图`; hover and click green-outlined blocks; Esc or 完成 to leave.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor and `browser open`, then `new-city --preset valley` (any preset works; valley also exercises water). `new-city` / `replaceCity` keep the prior speed — pause explicitly before money reads (see Gotchas).
- Tile `(92, 118)` is in the closed block west of the start area. It holds 2 avenue tiles (x 94–95, row 127).

- **Closed refuse.** Run `look --x 96 --y 118 --zoom 1.2`, `tool --name tree`, and `hover --x 92 --y 118`. The `peek` is `种树 · 这块地还没开放`. `click-tile --x 92 --y 118 --audio` gives `Oscillator: 2`, and `tile` has `open: false` with no `kind`. With `tool --name road`, run `drag --from 94,120 --to 90,120 --peek '#cost-tag' --audio`; the `peek` is `未开放的地块：先在「扩张」里买下`. With `tool --name zoneR`, run `drag --from 90,110 --to 93,113 --peek '#cost-tag'`; the `peek` is `16 格未开放`.
- **No claims.** Run `tool --name select`, `click --selector '#btn-settings'`, and read `#expand-note` (`扩张名额 0`). Run `click --selector '#expand-open'`: `#expand-bar` is visible and `land().expandView` is `true`. `hover --x 92 --y 118` gives a `peek` ending in `没有扩张名额（下个里程碑发放）`. `click-tile --x 92 --y 118` leaves `#confirm-dialog` closed and the toast says `扩张名额用完了…`. Run `press --key Escape`; the bar is hidden.
- **Reach 小村 by playing.** Run `look --x 106 --y 121`. Build the utility at `100,125`, a road `106,126 → 106,110`, `zoneR` over `107,110 → 113,126`, and `zoneC` over `103,112 → 105,122`, with `settled` after each step. Then run `click --selector '[data-speed="3"]'` and `wait --fn '() => window.dreamcity.sim.milestone >= 1' --timeout 400000` (it reached pop 63 in about 1 min on the box), and pause again by clicking `[data-speed="3"]`.
- **Buy.** Reopen settings; `#expand-note` shows `扩张名额 1`. Run `click --selector '#expand-open'`, `look --x 96 --y 118`, and `hover --x 92 --y 118`; the `peek` is `买下 ¥4,000 · … · 名额 1`. Note the money, then run `click-tile --x 92 --y 118`. `#confirm-dialog` is open with title `买下这块地？`. Run `click --selector '#confirm-choices button:has-text("买下")'`, `settled`, and `wait --fn '() => window.dreamcity.tile(92,118).open'`. The toast reads `买下了一块 32×32 的新地，花费 ¥4,000。已开放 5 块。`, the money dropped by 4000, and `#expand-text` reads `扩张 · 已开放 5 / 64 块 · 扩张名额 0 · 下一块 ¥6,000`. After `press --key Escape`, `tool --name tree` and `click-tile --x 92 --y 118` plant a tree (`kind: "tree"`).
- **Persist.** Fingerprint `land().open.join("")`, then `new-city`. Reopen the valley city from `#city-list` with `click --selector '#city-list li:not(.current) [data-open]'` on the row that still shows that city's name (do not key off a previous-run population). Clicking the row itself opens nothing. Wait for `land().preset === "valley"` and compare the fingerprint.
- **Proof.** Save under `artifacts/map-expansion/`: `closed-block.png`, `view-no-claims.png`, `view-hover.png`, `confirm.png`, `bought.png`, and `restored.png`, plus the money readings.

## Gotchas

- During fiscal austerity, construction hover and toast become `... · 紧缩中暂停新建` / `紧缩状态下暂停新建...` and hide the usual refuse strings. See [ledger, loans, and austerity](./ledger.md).
- A non-adjacent closed block hovers `只能买和已开放区域相邻的地块`.

- `window.dreamcity.setMilestone(n)` is an e2e test hook that skips the population requirement. Don't use it for a verification proof; reach the milestone by playing (or report `buy` as unreached with the pop you got to).
- The city must be paused before you read money for the ¥4,000 delta, or a month end can land in between.
- A reopened city can open `#event-dialog` (城市小事) at once, and it blocks every click. Only click `#event-dialog [data-choice]` when `document.querySelector("#event-dialog").open` is true — a click on a closed dialog waits ~30s and times out.
- Hover only works on tiles that are on screen; `peek: null` usually means the tile is off the viewport.
