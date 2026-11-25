# Neighborhood culture and clean energy

The **公共** tool has four groups in `.svc-groups`, switched with `[data-facility-group]`: **公共服务**, **文化**, **清洁能源**, and **垃圾** (see [service budget and coverage](./services.md) for 垃圾). 标准 / 大型 · 客运 only applies to 公共服务 (see [large facilities](./large-facilities.md), [tourism](./tourism.md), [university](./university.md), [airport](./airport.md)).

**文化** (小镇 / 150 residents): **神社**, **澡堂**, and **社区中心** (`[data-service="shrine|bathhouse|community"]`). Each is 2×2 and needs a street along one side; without frontage the hover tag is `需要临街` and the card says `没有临街，暂未开放`. Upkeep follows the park budget. Cheer reaches 8 / 4 / 5 tiles. Several of each may be built; overlapping shrines keep the strongest coverage. A shrine also lifts festival liveliness and tourist attraction; during a festival the torii gets lanterns and stalls.

**清洁能源**: **太阳能板** (`solar`, 小镇, 1×1, supply 120, can be tiled side by side) and **风车** (`windmill`, 街区 / 400, 2×2, supply 420, or 630 when it touches water or a map edge). They do not need frontage, add no pollution or noise, and their supply and upkeep follow the utility budget. They use the existing power system; there is no extra water / power / sewer network.

Free build unlocks every tile and charges nothing (`自由建造 · 免费`).

## Sub-features

- `facility-group` presses `[data-facility-group="culture"]` or `"energy"`: the matching tiles show and the 公共服务 tiles hide. `[data-facility-group="services"]` returns to 水电站 and the rest. Check the whole group bar and tiles at 1440×900, 1280×800, 960×600 and 390×844.
- `culture-place` builds a 神社 / 澡堂 / 社区中心 on a street-fronting 2×2 lot through the real 公共 → 文化 path (not `edit`). Money drops by ¥1,600 / ¥1,300 / ¥1,800 in a usual city.
- `culture-refuse` on a lot with no street: `#cost-tag` is `神社 · 需要临街` (or the other culture label); a click toasts `神社需要临街，大家才走得到门口。` and places nothing.
- `culture-card` with the browse tool: 覆盖 `周边 N 格` (or 没有临街，暂未开放) and 月维护. A shrine also has 节日会场 (`等下一场节日，鸟居前再挂灯笼` when none is on) and 游客吸引力 `+45`.
- `energy-place` builds a 太阳能板 (1×1) or 风车 (2×2) without requiring a road. Hover is `太阳能板 · 供给 120 · ¥400 · 月 ¥28` or `风车 · 供给 420 · ¥1,500 · 月 ¥95` (edge / waterside: `供给 630`). The windmill card lists 水电供给, 环境 `无污染 · 无噪音`, and 风况 `内陆 · 普通` or `水边或地图边缘 · 迎风`.
- `persist` keeps the buildings through a city switch.

## How to get to it (user POV)

- Grow to 小镇 (150 residents) or start 自由建造. Press **公共** (key 6), then **文化** or **清洁能源**.
- Click a tile, hover a lot, click to build. Ctrl+Z undoes. 浏览 opens the card.

## Driving it with control-dreamcity

Preconditions: healthy doctor; `browser open`. Easiest path: `browser new-city --mode free` (all tiles unlocked, money 不限). A usual city must have reached 小镇 (风车: 街区). Pause, dismiss `#guide-skip` if it is visible.

- **Groups.** `tool --name service`. `[data-facility-group="services"]` is pressed; `[data-service="utility"]` is visible. `click --selector '[data-facility-group="culture"]'`; `[data-service="shrine"]` is visible and `[data-service="utility"]` is not. `click --selector '[data-facility-group="energy"]'`; `[data-service="solar"]` and `[data-service="windmill"]` show. Screenshots `neighborhood/picker-culture.png` and `neighborhood/picker-energy.png`.
- **Culture.** Back to 文化, `click --selector '[data-service="shrine"]'`. Find a street-fronting 2×2 with `tile`. `look`, `hover --peek '#cost-tag'` (tag contains 神社 and, in free build, `自由建造 · 免费`), `click-tile` the back (top-left) corner, `settled`. Opposite corners are `kind: "shrine"`. Browse the building and read `#card-body`. Repeat a no-road lot: tag `需要临街`, no shrine.
- **Energy.** `click --selector '[data-facility-group="energy"]'`, then `[data-service="solar"]` / `[data-service="windmill"]`. Place a solar panel on an empty 1×1 (road optional) and a windmill both inland and on a water or map edge. Cards show 供给, 环境 `无污染 · 无噪音`, and 风况 for the mill. Screenshot `neighborhood/windmill.png`.
- **Proof.** `snapshot --path neighborhood/state.json` plus `list()` kinds. `docs/neighborhood-validation.md` is the product record; this file is the harness recipe. Do not use `edit` to stand in for building.

## Gotchas

- The group buttons are `data-facility-group`, not `data-group` or `data-size`. 大学 / 地方小机场 / 火车站 stay under 公共服务 → 大型 · 客运, not under 文化.
- Culture maintenance uses the park budget slider; clean-energy supply and maintenance use the 水电 slider.
- Resident wishes were removed; a shrine is placed from 公共 → 文化, not from a 心愿 tab.
- The hovered tile is the building's back (top-left) corner.
- Building cards use the closed 统计月 (see [lot and building card](./lot-card.md)): a building placed this month, or any building before the first month ends, shows only its kind label and `暂无上月记录` until the next close.
