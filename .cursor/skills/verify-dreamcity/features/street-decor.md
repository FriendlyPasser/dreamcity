# Street decorations

The **树木** tool has four options in the tool context bar: 银杏树 (the street tree, as before) and three 1×1 street decorations, **花坛** (¥40), **小广场** (¥80) and **喷泉** (¥200). A decoration needs no street frontage, cannot go on water, a road, a closed block or a taken tile, lifts the land value of the lots around it a little and serves nobody. It follows the seasons (flowers change, snow in winter, the fountain is drained for winter) and the plaza's lamp and the fountain's basin light come on at night. Placing one is undoable with Ctrl+Z (refunded); the building card names it and says one line about it. Decorations are saved with the city.

## Sub-features

- `decor-picker` shows `#greens` with `[data-green="-1|0|1|2"]` (银杏树 / 花坛 / 小广场 / 喷泉) while the 树木 tool is active; the pressed option sets `#tool-hint`.
- `decor-place` places the chosen decoration on a free tile: money drops by its price; `#toast` reads `花坛摆好了。…` (etc.).
- `decor-refuse` shows `这里放不下喷泉` on a taken tile, the water / closed-block reason elsewhere, and `资金不够` without the money; nothing is placed.
- `decor-undo` takes the last decoration back: `#toast` `已撤销摆装饰，退回 ¥200。`
- `decor-card` opens a short card with the browse tool: the name, `地景`, its line, and 地价 (no service meters).
- `decor-look` draws each decoration by day, night (lit lamp) and in all four seasons.
- `decor-persist` keeps decorations through switching cities and back.

## How to get to it (user POV)

- Press **树木** (key 8) in the tool bar; the four options appear above it.
- Click 花坛, 小广场 or 喷泉; hover a tile to see the price tag; click to place.
- Ctrl+Z to undo; switch to **浏览** and click a decoration to read its card.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo district; pause with `click --selector '[data-speed="1"]'`. Find a free row whose front (larger x + y) is clear of buildings, e.g. `eval` for five tiles with no road / building / zone (the demo usually gives `140,117`). `look --x X+2 --y Y --zoom 2.4`.

- **Picker.** `tool --name tree`; `#greens [data-green]` texts are `银杏树 ¥30 · 净化空气`, `花坛 ¥40 · 1×1`, `小广场 ¥80 · 1×1`, `喷泉 ¥200 · 1×1`, with 银杏树 pressed. Screenshot `street-decor/picker.png`.
- **Place.** For each option v (0, 1, 2): `click --selector '[data-green="v"]'`, `hover --x X+k --y Y --peek '#cost-tag'` reads `花坛 · ¥40` (etc.), `click-tile`, `settled`; `tile` shows `kind: "decor"`, `variant: v`; money fell by the price; `#toast` reads `…摆好了。…`.
- **Refuse.** With 喷泉 chosen, `hover` the bed's tile: `这里放不下喷泉`.
- **Undo.** Place one more fountain, `press --key Control+z`, `settled`: the tile is empty, money is back, `#toast` `已撤销摆装饰，退回 ¥200。`
- **Card.** After the fountain has lived through a month end, `tool --name select`, `click-tile` it: `#card-body` starts `喷泉 地景`, then `街角的小喷泉…`, then 地价. A fountain placed this month (or before the first settlement) is only `街景装饰` / `暂无上月记录`. Screenshot `street-decor/card.png`.
- **Looks.** `eval 'd => d.setTime(.5)'` / `.02` for day and night; `d.setDay(120|210|300)` for winter / spring / summer (this writes `sim.day`, not a camera-only pose; `setTime` / `setWeather` stay presentation-only). Screenshots `street-decor/day-*.png`, `night.png`.
- **Persist.** Note decorations via `tile` reads; `new-city`; reopen the parked city from `#cities` → `#city-list li:not(.current) [data-open]`; the same tiles read `kind: "decor"` with the same variants.

## Gotchas

- During fiscal austerity, construction hover and toast become `... · 紧缩中暂停新建` / `紧缩状态下暂停新建...` and hide the usual refuse strings. See [ledger, loans, and austerity](./ledger.md).
- A decoration behind a taller building is hidden and its click opens that building's card instead; pick a spot with nothing in front.
- `list()` does not carry `variant`; read it from `tile`.
- `setDay` is a test hook that changes the sim date (and therefore the calendar season). Do not treat it as a camera-only pose, and do not use it to stand in for play elsewhere.
- Unlike a street tree, a decoration blocks a road plan across it and is skipped by zoning drags; the 拆除 tool (click or drag) removes it like any building.
- Building cards use the closed 统计月 (see [lot and building card](./lot-card.md)). Inspect a decoration that already existed at last month end, or wait for the next close, before asserting 地景 / 地价.
