# Landmarks

The **公共** tool lists three 3×3 landmarks after the services: **河港灯塔** (¥12,000, unlocked at 河港 / 3000 residents), **梦城美术馆** (¥20,000, 新城 / 5000) and **电视塔** (¥30,000, 都会 / 8000). Each city can have one of each. A landmark needs a free 3×3 lot (no road, building, water or closed block) with a street along at least one side; it clears any zoning under it. It lifts land value and happiness within 8 / 10 / 12 tiles, serves nobody and has no monthly upkeep. It is undoable (refunded), can be erased and rebuilt elsewhere, is saved with the city, and the 都会 goal 「三座地标」 pays ¥15,000 once all three stand.

## Sub-features

- `landmark-locked` shows a locked landmark button disabled with `居民 3000 解锁` (etc.).
- `landmark-picker` shows `#services [data-service="lighthouse|gallery|tvtower"]` with `¥12,000 · 3×3`; pressing one sets `#tool-hint` to `河港灯塔 · 3×3 · 临街 · 每城一座 · 周边 8 格地价、满意度 ↑ · ¥12,000` (the long flavour line lives in `title`, e.g. `红白条纹的灯塔，夜里转着光`).
- `landmark-place` hovers a 3×3 outline from the hovered tile (the tile is the back corner), `#cost-tag` `河港灯塔 · ¥12,000`; click builds it: money drops by the price, `#toast` `河港灯塔落成了。…`, the button reads `已建成 · 每城一座`.
- `landmark-refuse` on a second lot reads `#cost-tag` `河港灯塔 · 每城一座，已建成` and the click toasts `河港灯塔每座城市只能有一座，已经建在 (x, y)。…`; a lot without 3×3 room has `#cost-tag` `河港灯塔 · 需要 3×3 空地` and the click toasts `这里放不下：需要 3×3 的空地。`; without a street, `#cost-tag` is `河港灯塔 · 需要临街` and the click toasts `河港灯塔需要临街，游客要能走到门口。`
- `landmark-undo` with Ctrl+Z: `已撤销建地标，退回 ¥12,000。`
- `landmark-card` with the browse tool on any of its 9 tiles (or on its tall part): `河港灯塔 地标`, its line, `影响范围 周边 8 格的地价与满意度`, 地价.
- `landmark-look` draws each landmark by day, night (lights, the lighthouse beam, the tower's red beacon) and in winter (snow); buildings nearer the viewer hide its base and it hides the ones behind it.
- `landmark-persist` keeps landmarks through switching cities and back.

## How to get to it (user POV)

- Grow the city to 河港 (3000 residents) or later; press **公共** (key 6); the landmarks sit after the services.
- Click one, hover a lot beside a street, click to build. Ctrl+Z to undo; 拆除 to remove.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open`. Two ways in:
  - **Real milestones:** F3 (`press --key F3`), `click --selector '#stress'` — the stress city reaches 都会 on day 1. Run it at speed 3 until money ≥ ¥62,000 (all three), then pause.
  - **Demo:** `eval 'd => d.setMilestone(6)'` as setup only (no reward money, so only the lighthouse is affordable on ¥20,000).
- Find a lot with `eval`: a 3×3 with no road / building / zone / water and `open`, and a road tile on one side (the demo usually gives `120,115`). `look --x X+1 --y Y+1 --zoom 1.6`.

- **Locked.** Before the milestone: `tool --name service`; `[data-service="lighthouse"]` is disabled and reads `居民 3000 解锁`.
- **Place.** `click --selector '[data-service="lighthouse"]'`; `hover --x X --y Y --peek '#cost-tag'` → `河港灯塔 · ¥12,000`; `click-tile --x X --y Y`, `settled`; `tile` at `X..X+2, Y..Y+2` reads `kind: "lighthouse"`; money fell by 12,000; `#toast` `河港灯塔落成了。…`. Screenshot `landmarks/place.png`.
- **Refuse.** On another free lot: `#cost-tag` `河港灯塔 · 每城一座，已建成`; click: nothing built, `#toast` names `(X, Y)`.
- **Undo.** `press --key Control+z`, `settled`: the 9 tiles are empty, money back, `#toast` `已撤销建地标，退回 ¥12,000。`
- **Card.** `tool --name select`, `click-tile` one of its tiles: `#card-body` reads `河港灯塔 地标 …影响范围 周边 8 格的地价与满意度…地价`.
- **Goal.** With all three built, resume for a day: `#toast` `目标「三座地标」达成…（+¥15,000）`.
- **Looks.** `eval 'd => d.setTime(.5)'` / `.02`; `d.setDay(120)` for winter (this writes `sim.day`; `setTime` stays presentation-only); `look --zoom .45` for far. Screenshots `landmarks/*-day|night|winter.png`.
- **Persist.** `new-city`, reopen the parked city from `#cities` → `#city-list li:not(.current) [data-open]`; the same tiles read the landmark kind.

## Gotchas

- During fiscal austerity, construction hover and toast become `... · 紧缩中暂停新建` / `紧缩状态下暂停新建...` and hide the usual refuse strings. See [ledger, loans, and austerity](./ledger.md).
- The hovered tile is the landmark's back (top-left) corner, not its centre.
- A building in front still takes the click on tiles it covers (same as decorations); click a tile of the landmark that is not covered, or its tall part above the roofs.
- `setMilestone` skips milestone rewards; the demo cannot afford the gallery or tower without the stress city.
- The 「三座地标」 goal is checked on a sim step, so a paused city does not claim it until it runs.
- Only square footprints are proven to sort correctly (1×1 to 4×4); do not add a 3×2 building without changing the depth sort.
- Building cards use the closed 统计月 (see [lot and building card](./lot-card.md)): a building placed this month, or any building before the first month ends, shows only its kind label and `暂无上月记录` until the next close.
