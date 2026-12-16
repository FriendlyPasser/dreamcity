# Large facilities

From 城区 on, **公共 → 公共服务** has a 标准 / 大型 · 客运 switch above the facility tiles (hidden before any large facility is unlocked, so the early panel is unchanged). 文化 and 清洁能源 are separate groups; see [neighborhood culture and clean energy](./neighborhood.md). 大型 · 客运 swaps the six 2×2 facilities for their 3×3 versions: **中学** and **综合医院** (unlocked at 城区 / 1000 residents), **公安分局** and **消防总站** (梦城 / 2000), **城市公园** (河港 / 3000) and **大型水电站** (新城 / 5000). The landmarks stay visible under both. 货运站 and 码头 also appear under 大型 (hidden under 标准); they are covered in [industry](./industry.md). Each large one counts toward the same service as its small kind: it reaches further along the roads, holds more people where the service has a capacity (中学 2400; the plant supplies 6500) and costs less upkeep per resident, but costs about three small ones up front. Since #389 综合医院 / 公安分局 / 消防总站, like 社区诊所 / 派出所 / 消防站, answer incidents: what matters is the 医疗 / 治安 / 消防到场时间, not a coverage radius or a resident capacity. They need a free 3×3 lot with a street along one side, have no one-per-city limit, are undoable, and are saved with the city.

## Sub-features

- [地方小机场](airport.md)：都会 8000 人解锁，6×6 正方形，公共 → 大型 · 客运，每城一座。

- `facility-switch` presses `[data-size="large"]`: `[data-service="highschool|hospital|policehq|firehq|citypark|powerplant"]` show and the small six hide (`hidden`); `[data-service="depot"]` 货运站 and `[data-service="dock"]` 码头 also show under 大型 only (see [industry](./industry.md)). `[data-size="small"]` swaps back. With a service selected, the switch selects the same service's other size; picking a freight tile forces 大型.
- `facility-locked` shows `.svc-size` hidden before 城区; after it, a still-locked large button is disabled with `居民 2000 解锁` (etc.).
- `facility-place` with 中学 selected: `#tool-hint` reads `… · 3×3 · 覆盖沿道路 26 格 · 容量 2400 人 · ¥6,500 · 月维护 ¥260`; hovering a lot shows the 3×3 outline and `#cost-tag` `中学 · ¥6,500 · 月 ¥260`, plus the coverage preview of the 中学 layer; click builds it: money drops by 6,500, `#toast` `中学建好了。…月维护 ¥260。`
- `facility-undo` with Ctrl+Z: `已撤销建设施，退回 ¥6,500。`
- `facility-card` with the browse tool on any of its tiles: `中学 大型公共设施 · 3×3`, its line, `覆盖 沿道路 26 格`, `本座容量 2400 人`, `片区服务 / 容量 N / M 人`, 地价. A small facility's card now reads `公共设施` with the same rows (小学: 800 人). Since #389 this holds for 小学 and other coverage services only: 消防站 / 派出所 / 社区诊所 and 消防总站 / 公安分局 / 综合医院 cards show 在岗 / 岗位 and 地价, with no 覆盖, 本座容量 or 片区服务 rows, and their placement hint reads `<name> · <消防|治安|医疗>到场时间 · ¥… · 月维护 ¥…` instead of `覆盖沿道路 N 格`. A plant shows 供给 and 全城用量 / 供给. Since #357 facility cards also show `在岗 / 岗位` above these rows, and capacity follows staffing (see [lot and building card](./lot-card.md) `facility-staffing`).
- `facility-tip` on a home with children inside an overloaded 小学 catchment (since #389 the overload sentence is checked for 小学 only, not 诊所 / 派出所 / 消防站): `#card-body .voice` carries the overload sentence (there is no diagnostic reason list). The wording is a generic queue / crowding line (附近的人越来越多了… / 学校和诊所里都挤满了人… / 人多了，那边有点忙不过来…); it does not tell the player to add another small facility or upgrade to the large kind. Capacity and 片区服务 stay on the facility card.
- `facility-look` draws each by day, night (windows) and in winter (snow on the park and the cooling tower).
- `university` adds the one-per-city 4×4 campus under 大型 at 新城; see [university](./university.md).

## How to get to it (user POV)

- Grow the city to 城区 (1000 residents) or later; press **公共** (key 6), stay on **公共服务**, then **大型 · 客运** above the tiles.
- Click one, hover a lot beside a street, click to build. Ctrl+Z to undo; 拆除 to remove.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open`. Two ways in:
  - **Real milestones:** `press --key F3`, `click --selector '#stress'` — the stress city reaches 都会 on day 1. Run it at speed 3 until money ≥ ¥45,000 (all six), then pause.
  - **Demo:** `eval 'd => d.setMilestone(4)'` as setup only (no reward money; the demo's ¥20,000 pays for two or three).
- Find a 3×3 lot with `eval` (no road / building / zone / water, `open`, a road tile along one side). The stress city is full: clear a block first with `tool --name erase` and `drag --from 123,123 --to 129,129` (and `132,123 → 138,129`); its corners `123,123`, `127,123`, `123,127`, `127,127`, `132,123`, `136,123` then fit one each.

- **Switch.** `tool --name service`, `click --selector '[data-size="large"]'`; `[data-service="highschool"]` is visible, `[data-service="school"]` hidden. Screenshot `facilities/picker-large.png`.
- **Place.** For each kind: `tool --name service` if the grid is folded, `click --selector '[data-service="K"]'` (the grid then folds to the title row, #347), `look --x X+1 --y Y+1 --zoom 1` to frame the 3×3 lot, `hover --x X --y Y --peek '#cost-tag'`, `click-tile --x X --y Y`, `settled`; `tile --x X+1 --y Y+1` reads `kind: "K"`; `#toast` `…建好了。…`. The dock / title row can still clip a large footprint at low zoom — press H if `click-tile` hits chrome.
- **Card.** `tool --name select`, `click-tile` one of its tiles; read `#card-body`.
- **Looks.** `eval 'd => d.setTime(.5)'` / `.02`, `d.setDay(120)` for winter; `look --zoom .45` for far. Screenshots `facilities/*-day|night|winter.png`.

## Gotchas

- During fiscal austerity, construction hover and toast become `... · 紧缩中暂停新建` / `紧缩状态下暂停新建...` and hide the usual refuse strings. See [ledger, loans, and austerity](./ledger.md).
- The hovered tile is the facility's back (top-left) corner, not its centre.
- A hidden tile (`hidden`) cannot be clicked: press the matching size first.
- A large facility can have its own coverage layer: selecting 中学 calls `setLayer('highschool')` and the legend name is 中学覆盖 (reachable from the facility or from `#layer-picker`; not on the rail). Do not expect 小学覆盖 here. Selecting 消防站 / 派出所 / 社区诊所 (or their large versions) opens the 消防到场时间 / 治安到场时间 / 医疗到场时间 layer (legend 较慢 / 较快).
- `setMilestone` skips milestone rewards.
- Building cards use the closed 统计月 (see [lot and building card](./lot-card.md)): a building placed this month, or any building before the first month ends, shows only its kind label and `暂无上月记录` until the next close.
