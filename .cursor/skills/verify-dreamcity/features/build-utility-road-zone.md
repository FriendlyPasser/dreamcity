# Build utility, road, and zones

On a new empty city the player places a 水电站, drags an L-shaped road from the starter avenue, paints residential and commercial zones beside it, and can speed up time until zoned lots grow buildings. An empty zoned tile (no building yet) is drawn as a weedy, zone-tinted plot behind a low fence; the zone grid shows only while a zone tool is selected.

## Sub-features

- `place-utility` builds a 2×2 水电站 on a roadside empty lot.
- `pave-road` drags an L-shaped road with a live cost tag.
- `paint-zones` paints residential and commercial zones adjacent to road.
- `grow-buildings` advances sim speed until non-utility buildings appear.
- `cost-preview` shows `#cost-tag` with tile count and ¥ while dragging.

## How to get to it (user POV)

- Toolbar **公共** (key `6`) → pick **水电站** → click a valid lot.
- Toolbar **道路** (key `2`) → drag on the canvas.
- Toolbar **住宅区** / **商业区** → drag a rectangle.
- Top-bar speed ▶▶▶ to advance days; click again to pause.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; session from `browser open` (welcomed).
- `control-dreamcity browser new-city` so the map is empty except the starter avenue on rows 127–128 from x≈94.
- Camera aimed near the avenue: `look --x 106 --y 121 --zoom 1.2`.

- **Place utility.** Run `control-dreamcity browser tool --name service`, `control-dreamcity browser click --selector '[data-service="utility"]'`, `control-dreamcity browser click-tile --x 100 --y 125`, then `settled`. `browser eval --expr 'd => d.list().filter(b => b.kind === "utility").length'` is `1`.
- **Pave road.** Run `tool --name road`, then `drag --from 106,126 --to 106,115`, then `settled`. `browser tile --x 106 --y 118` has `"road": true`. While dragging, `#cost-tag` is visible (assert via snapshot mid-drag only if you script a custom pause; otherwise post-condition road is enough).
- **Paint zones.** Run `tool --name zoneR` and `drag --from 107,115 --to 109,126`; then `tool --name zoneC` and `drag --from 103,116 --to 105,122`; `settled`. `tile --x 108 --y 120` has `zone > 0`. Money is lower than before the builds.
- **Grow.** Run `click --selector '[data-speed="3"]'`, then `wait --fn '() => window.dreamcity.list().filter(b => b.kind !== "utility").length >= 2' --timeout 90000`. Pause with another click on `[data-speed="3"]`.
- **Proof.** `screenshot --path build-utility-road-zone/grown.png`, `snapshot --path build-utility-road-zone/grown.json`, and write `state` plus utility/road/zone tile reads into the same folder.

## Gotchas

- A new city starts with 公共 → 水电站 already selected and the facility grid folded (`#services-toggle` reads 换设施 ▾). `browser tool --name service` reopens the grid so the next `click --selector '[data-service="utility"]'` can see the tile; the click then folds it again before `click-tile`. To place the preselected 水电站 without opening the grid, just `click-tile` (see [welcome-new-city](./welcome-new-city.md)).
- During fiscal austerity, construction hover and toast become `... · 紧缩中暂停新建` / `紧缩状态下暂停新建...` and hide the usual refuse strings. See [ledger, loans, and austerity](./ledger.md).
- Tiles are chosen next to the **starter two-lane avenue**; random far tiles often fail placement (not adjacent to road / no edge access).
- Growth needs power: without 水电站, zones do not grow — a zero-building wait is a failed journey, not a flaky timeout.
- Always `settled` after edits before reading `tile` / money; the worker ack lags the optimistic mirror.
- A new city opens only its middle 2×2 blocks (x/y 96–159). Edits west of x 96 or north of y 96 are refused as `未开放` (see [map-expansion](./map-expansion.md)); the recipe tiles are all inside.
- `wait --fn` really polls since the harness fix in this PR. Before that, a `'() => …'` string returned at once, so older `state-after-grow` evidence may not show growth.
- Software WebGL is slow; keep the grow timeout ≥ 60s (90s safer on this box).
