# Tourism and ferries

都会 8000 人还可建 [地方小机场](airport.md)，游客运力 1500 人/天，高于火车站的 600；每城一座，另有噪音与精选电器空运。

公共 → 大型 · 客运 builds an edge-side 火车站 (城区 / 1000 residents) or a waterside 客运码头 (河港 / 3000), both roadside; free build unlocks both without charging. Tourists visit landmarks and shops, contribute commercial tax, and appear beside the population rail. 公交 → 渡轮线路 joins passenger piers over connected water, including commuting between banks with no road bridge.

## Sub-features

- `station` refuses an off-edge footprint, builds a 3×3 station at the edge, and undoes with Ctrl+Z.
- `tourists` shows `#tourists` under the 岗位 rail button: `岗位` when there are no tourists, or two lines `岗位` / `游客 N` when `sim.tourists > 0` (no `/天`; that meaning is in the element's `title`, e.g. 每天来城里逛逛的旅客 or the airport cap). Station inspection still shows `游客 / 天` and `新增迁入容量`.
- `pier` builds 2×2 terminals with both a road side and a water side that reaches the map edge; hover/click on inland water (a 平原 pond) toasts `码头要挨着通往地图边缘的水域。`. Inspection lists ferry lines. Old inland piers may remain but give no off-map capacity.
- `ferry` saves a two-pier water route; `#line-list` appends ` · 月票 +¥0/段` (ferry fare is 0). Actual `sim.riders > 0` and a moving `ferries > 0` prove service, not just a drawn line.
- `spending` opens finance and shows the separately labelled `游客消费` tax without double-counting commercial tax.
- `art` shows trains on the station rails, wooden passenger piers, boats on water, and lit terminal windows at night.

## How to get to it (user POV)

- 公共 → 大型 · 客运 → 火车站 / 客运码头, then click a suitable roadside lot.
- 公交 → 渡轮线路 → click two piers → 开通; the 公共交通 layer colors its water route.
- 浏览 → click the station or pier for its card; click 资金 for 游客消费.
- 设置 → 拍照 → 夜晚 gives a night-art view without changing the simulation.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor and an owned `browser open` session. Use a grown city with the stated unlocks, or free build; do not set milestones to stand in for progress.
- For a repeatable water-only commute, `e2e/tourism-city.ts` exports `tourismCity()`: a 256×256 free-build save with homes on the west bank, all jobs on the east, a river at x=10…16 along the entire map, and no bridges, stations, piers or lines. Generate its JSON from the repo root with `node --import tsx --input-type=module -e 'import {writeFileSync} from "node:fs"; import {tourismCity} from "./e2e/tourism-city.ts"; writeFileSync(process.argv[1],tourismCity())' "$HOME/dreamcity-tourism.json"`. Use Playwright `page.locator('#import-file').setInputFiles(path)` on the harness CDP page to import through the actual save UI. Require city name 河风小城 and a settled worker before continuing. `e2e/tourism.spec.ts` is the executable recipe.

- **Pause and dismiss.** Click the currently pressed `[data-speed]` to pause. Click `#guide-skip` while `#guide` is visible, including any next hint. Recheck before every screenshot; one dismissal can reveal another 城市提示.
- **Refuse.** `look --x 3 --y 111 --zoom 1.5`, `tool --name service`, `click --selector '[data-size="large"]'`, `click --selector '[data-service="station"]'`, `click-tile --x 4 --y 103`, `settled`: `#toast` contains `地图边缘`, no station exists.
- **Station and undo.** `click-tile --x 0 --y 110`, `settled`: `tile --x 1 --y 111` has `kind: "station"`. `press --key Control+z`, `settled`: it is gone. Build again at 0,110 and settle. Money stays 不限.
- **Piers.** `click --selector '[data-service="pier"]'`, `look --x 12 --y 114 --zoom 1.7`, `click-tile --x 8 --y 110`, `settled`; then `look --x 21 --y 114 --zoom 1.7`, `click-tile --x 17 --y 110`, `settled`: both kinds are `pier`. These camera offsets keep each lot above the expanded facility picker; then frame both with `look --x 13 --y 111 --zoom 1.7` before drafting.
- **Line.** `look --x 13 --y 115 --zoom 1.7`, `tool --name transit`, `click --selector '[data-transit="ferry"]'`, click the two pier origins, then `click --selector '#line-save'`, `settled`: the list names 渡轮 1 号线; `sim.lines[0].mode` is `ferry`. Keep both clicks above the panel even after the first stop adds the draft row. The 公共交通 water route has the line's color.
- **Commuters.** Return to 浏览, resume `[data-speed="1"]`, `wait --fn '() => window.dreamcity.sim.riders > 0 && window.dreamcity.sim.tourists > 50 && window.dreamcity.ferries > 0' --timeout 90000`. Pause, frame both piers with `look --x 13 --y 111 --zoom 2.3`, and hover `#rail-bus`. Its tooltip must show a positive number of actual commuters. With no overlay, both wooden decks stay fully visible. Capture the boat in the water and both banks, not a close-up of water alone.
- **Station evidence.** Wait for `trains > 0` while running, then pause; `look --x 2.5 --y 111.5 --zoom 2.1`. Both cars must sit on rails inside the edge station, never float in the off-map paper. Click 0.5,110.2 in 浏览 to inspect; verify the tourist and migration rows.
- **Finance.** While paused, `click --selector '#hud-money'`: 游客消费 and its amount align as one label/value row, even in the first month. Escape closes it.
- **Night.** Frame station and piers with `look --x 9 --y 111 --zoom 1.45`; use 设置 → 拍照 → `[data-photo-time="night"]`, or the visual-only `setTime(.03)` hook for a screenshot with normal chrome. Wait for `night > .9`; capture the lit station and pier windows. Do not use simulation setters to manufacture arrivals or ridership.

## Gotchas

- The ferry catches homes/jobs within walking distance along each bank's roads. Nearby same-bank shop jobs can absorb every worker: a ferry line and a boat alone do **not** prove commuters used it.
- A pier uses its first adjacent road tile as its walking entrance. Two different road sides can put that entrance beyond walking range even when another road looks close; the fixture keeps the station approach away from the west side of the western pier so both piers enter through the bank roads at y=112.
- Let at least one simulation day pass after saving the line; fresh edit snapshots need not contain the next day's ridership yet. Do not overwrite `sim.riders` or `sim.tourists` for screenshots.
- Stations need the actual map edge, not the edge of an opened block. Passenger piers are not freight docks, but both piers and freight docks need water that reaches the map edge.
- Public-transport overlays dim buildings; use normal view to inspect pier art and the colored overlay separately to prove route coloring.
- Normal UI labels remain at least 11px. The full layout suite covers 1440×900, 1280×800, 960×600 and 390×844.
- Building cards use the closed 统计月 (see [lot and building card](./lot-card.md)): a building placed this month, or any building before the first month ends, shows only its kind label and `暂无上月记录` until the next close.
