# Dreamcity verification map

This directory is the maintained source for verifying the user-facing behavior of Dreamcity (梦城). Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `control-dreamcity launch` so the app serves at `http://127.0.0.1:5179/` (preview build by default).
- Open a disposable browser session with `control-dreamcity browser open` (clears IndexedDB; sets `dreamcity.welcomed` unless `--welcome`).
- Run `control-dreamcity doctor` and require `healthy: true`, the expected URL, and `dreamcity.ready`.
- Put `.cursor/skills/verify-dreamcity/bin` on `PATH` (or invoke it by absolute path from the repo root).
- Never drive an instance that was not started by this verification run.
- Canvas interactions assume viewport **1440×900** (the harness opens Chromium at that size).

## Driving conventions

- Start every recipe from baseline (`browser open`, then `new-city` when the feature needs an empty map) unless its preconditions say otherwise.
- Prefer `data-tool`, `data-service`, `data-speed`, and element ids from `src/shell.ts` over coordinates. Use `click-tile` / `drag` only for the isometric canvas.
- Toolbar tools and the 1-9 keys toggle: pressing the already-active tool (except 浏览) closes its panel and returns to 浏览. `browser tool --name X` selects X and will not toggle it off if it is already active; to prove dismiss-by-toggle, `click` the `[data-tool]` button or press the number key while that tool is on.
- Treat every command as literal. Keep Chinese UI labels when asserting visible text.
- Restore or abandon mutated cities via `new-city` / cleanup; do not remove proof artifacts during cleanup.

## Proof and skip reporting

- Capture the user action and the resulting state (screenshot + snapshot JSON + `tile` / `state` reads).
- Mutation proof includes a second read (`tile`, `list`, or re-opened city) after the worker has settled (`browser settled`).
- Record the feature file name with every artifact directory under `artifacts/`.
- Report an unreachable path with the attempted command and the unmet precondition (e.g. transit locked before milestone 2).
- Don't use the test hooks `setMilestone` or `edit` to stand in for play. Reach milestones by growing the city.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with control-dreamcity` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Welcome and new city](./welcome-new-city.md) covers first-visit naming, empty start, demo start, the 故事剧本 tab, and the 台地 terrain radio.
- [Story scenarios](./story-scenarios.md) covers the five 故事剧本 starts, the 剧本 n/2 chip, and the in-city script dialog.
- [Build utility, road, and zones](./build-utility-road-zone.md) covers the core grow loop on a new city.
- [Auto-build](./auto-build.md) covers the construction-toolbar **自动建设** button: turning it on and off, the 自动建设策略 picker (标准混建 / 留绿建园 / 优先中低密), the 11px status note, one edit per sim day (zones and roads, plus services, large facilities, metro / 渡轮 / 有轨电车, books, installments, expansion, bridges, and remodeling / limited demolition), and the pause reasons (including 等待生长 at 24 lots, or 8 after remodeling options fail).
- [Save and restore cities](./save-restore.md) covers autosave, city switch, and reload, including each home's 富裕程度 and 积蓄, plus rolling month-end backups and the restore-from-backup toast.
- [Layers and HUD](./layers-hud.md) covers info layers (including 富裕程度, 健康 and 垃圾 in the two-column layer strip, and 当前就业可达性 in the legend picker; data layers use a watercolour wash), four-way camera rotation (top-bar ↶↷ and Q / E, a 400 ms viewport crossfade), locate flights (带我去 / 最缺 / 告警筹码), wheel easing and drag inertia, the legend's 切换图层 picker and 返回普通地图, finance drawer, and hide-UI.
- [Follow camera](./follow-camera.md) covers 跟拍漫游 from 浏览 clicks on vehicles or pedestrians (including 消防车 / 警车 / 救护车), and leaving with Esc.
- [Eyedropper](./eyedropper.md) covers key I / Alt+click 吸管 picks of roads, zones and facilities.
- [Road levels](./road-levels.md) covers 步行商店街 / 小路 / 街道 / 大道 pave, upgrade-with-diff pricing, free downgrades with no refund, and redo (Ctrl+Y).
- [Lot and building card](./lot-card.md) covers the 浏览-tool card for buildings and empty lots, including the building card's opening sentence (no diagnostic 空置或不生长 list), the `.top-problem` chip, closed 详情 (`details.card-more`) for coverage / 地价 / purchases / 富裕程度 (农场 详情 shows 在岗 / 岗位 and 作物产出, not 入住率 or 地价; home 详情 lists 工作单位 and workplace 详情 lists 员工来自; public facility cards show 在岗 / 岗位; traffic-affected 污染 / 噪音 rows carry a 车流 tag; selecting a shop tints its customer homes; shops / workshops / 林场 / 科技园 also list 在岗 / 岗位; low land value chips 地价偏低, not 客流不足; understaffed farms can chip 缺少工人), 工坊/科技园 `[data-raw-delivery]`, the food-gap line on empty lots, and the home-card 富裕程度 row. Building-card voice / needs / wealth are last month's books: a day-0 demo reads 暂无上月记录 until the first 统计月 closes (工坊/科技园 still show live 已产 / 在途).
- [Terrain, water, and bridges](./terrain-water.md) covers the 平原 / 河谷 / 海湾 / 台地 presets (a new city starts with wild trees, flower patches and, on 平原, ponds; 河谷 shows the river from the opening view; planted and wild trees both cut nearby pollution, but only planted trees get the land-value bonus), refusals on water (with the error sound), zone drags that skip water, and bridge pricing.
- [Map expansion](./map-expansion.md) covers closed blocks, milestone claims, the 扩张地图 view, buying and pricing a block, and persistence.
- [Bus lines](./bus-lines.md) covers bus stops, drafting and saving a line, adding or removing vehicles, bus lanes on 大道, buses running, transfers in the 公交 rail tip, deleting the line, and 查覆盖 when a line is running empty.
- [Trams](./trams.md) covers laying tram track on 街道 / 大道 (and the 小路 refusal), tram stops, a tram line, trams running, and track going with a torn-up road.
- [Metro and underground view](./metro.md) covers tunnels under water and owned land, 2×2 station refusals and undo, metro lines and real cross-river commuters, the underground toggle / U shortcut, three-car trains, station cards and seasonal entrances.
- [Tourism and ferries](./tourism.md) covers station edge refusals and undo, passenger piers, water-only ferry commuting, tourist counts and spending, and day/night passenger art.
- [University](./university.md) covers the one-per-city 4×4 campus under 公共 → 大型 · 客运 (新城 / 5000), street frontage, the research and shop-custom bonuses, undo, and day / night / winter looks.
- [Local airport](./airport.md) covers the one-per-city 6×6 地方小机场 under 公共 → 大型 · 客运 (都会 / 8000), the card (tourists, air freight, noise, upkeep), runway looks, planes, and the ledger rows.
- [Neighborhood culture and clean energy](./neighborhood.md) covers the 公共 groups 文化 / 清洁能源: 神社、澡堂、社区中心, 太阳能板 and 风车, frontage refusals, supply on an exposed windmill, and persistence.
- [Language](./language.md) covers 设置 → 语言 (中文 / 日本語 / English): the preference is local, the page reloads, and this harness pins 中文 unless `--lang ja` or `--lang en` is passed.
- [Background music and soundscape](./city-audio.md) covers the 设置 volume sliders, mute, and zoom-aware street soundscape.
- [Night reflections, smoke and lights](./night-effects.md) covers 写真馆 夜晚 (and ripples at a waterfront), factory chimney smoke under 写真馆 正午 / daytime 7–17h, 昼夜交替 / 一直白天, time-of-day ground shadows, rain/snow haze, wet-ground grading, and winter roof snow on ordinary buildings.
- [City look](./city-look.md) covers the display-only city-centre skyline, paper grain, doorstep and roof props, merged farmland fields with sparse marks, rain umbrellas, and far-art LOD.
- [Photo mode and postcards](./photo-postcard.md) covers the 拍照 button, the 写真馆 panel (time, season, weather, frame), saving a postcard, and leaving with the date and save unchanged.
- [Growth album](./album.md) covers the milestone pictures, yearly 延时回放, the 相册 button in 我的城市, the collage export, carrying the album in a city file, and deleting it with the city.
- [Milestone celebration](./celebration.md) covers the fireworks, confetti, window flash and whole-city camera move at a milestone, the small version for goals / landmarks / festivals, skipping, reduced motion, and the album picture taken during the hold.
- [Growth touches](./growth.md) covers a new building's settle bounce and landing dust (homes use a short ground-anchored ease instead of the overshoot; hand-placed facilities also rise and land, including while paused), a new shop's sign flash, a planted tree's sway, demolish sink-and-fade (trees can fall), dragged roads and zones appearing cell by cell, a 2–3-day season crossfade (pause or 拍照 snaps), their caps, and reduced motion turning them off.
- [Festivals](./festivals.md) covers the 节庆 countdown chip (including 明天是银杏祭 on the last day, and the chip hiding on compact viewports), festival decorations, fireworks and summary. 城市小事 were removed: there is no event dialog, alert chip, or street trace.
- [District character and 町名](./districts.md) covers the 町名 form on any non-wild building card (placeholder 未命名 when the block has no character) and the emergent district seals.
- [Gamepad and Steam Deck](./gamepad.md) covers the on-screen gamepad cursor and hints (physical pad required; otherwise verified-unreachable).
- [Street decorations](./street-decor.md) covers the 树木 tool's options (银杏树 / 花坛 / 小广场 / 喷泉), placing, refusals, undo, the decoration card, day / night / season looks and keeping them through a city switch.
- [Landmarks](./landmarks.md) covers the three 3×3 landmarks in the 公共 tool (locked until their milestone), placing one, the one-per-city refusal, undo, the landmark card, day / night / winter looks with buildings in front correctly hiding the base, and keeping them through a city switch.
- [Free build](./free-build.md) covers 玩法 → 自由建造 in the new-city dialog (money 不限, everything unlocked, whole map open), converting a usual city from settings after a confirm (one way), the 自由建造 mark in 我的城市, and milestones without rewards.
- [Challenge maps](./challenge-maps.md) covers 玩法 → 挑战 and the five-map picker (one screen at every viewport; 公交之城 is 1,000 people and two bus lines of at least three stops that each carry at least one rider a day for seven days, checked at month end), the tool-bar locks with their reasons (公交之城 locks 大道 and 步行商店街; 窄长海岸's settings note reads ⊘ 不能扩张) and the refusal of a forbidden edit (including 河心岛's 渡口-only bridges — find water with `tile()`, do not hard-code old ring coordinates), the same-start comparability line, the challenge note in settings, the unstamped / stamped lines in 我的城市, the month-end stamp with its seal, and 挑战开局分享码 (paste `#challenge-code` / 使用挑战码 on the welcome dialog; 复制挑战码 in 设置 when the start still matches).
- [Large facilities](./large-facilities.md) covers the 标准 / 大型 · 客运 switch under 公共 → 公共服务, the six 3×3 facilities (locked until 城区 / 梦城 / 河港 / 新城), placing one with its hint, cost tag and coverage preview, undo, the facility card's reach and capacity rows, the overload tip on homes, and day / night / winter looks.
- [Industry panel](./industry.md) covers the 产业 panel (one quantity-scaled flow card per commodity, icon-only stage nodes, a 工序图例, amounts in `.ind-detail`, direct finished imports, export branches, and bottleneck icons linked to their layers; titles show the closed 统计月 after the first settlement), the 日用品供应 / 电器供应 layers, the 林场 tile in the 工业区 tool, 货运站 / 码头 under 公共 → 大型, where goods come from on building cards (including the home `.purchase-grid` / `.home-money` rows), and trade and wages in the finance drawer.
- [Ledger, loans, and austerity](./ledger.md) covers the 财政账本 dialog (month-to-date, 6-month forecast, expandable rows), 补贴与经费 in the finance drawer, tax splits (富裕程度 / 产业; the residential master slider is 设定档位 `N 点`, and the 拮据 / 小康 / 宽裕 labels are effective rates such as default 小康 `5.4%`), daily fare income and fare subsidies, 12-month construction installments and reserve-fund interest, the 信用金库 (borrow / repay), cash-risk chips, and 财政紧缩.
- [Population, happiness, and age](./people.md) covers the 人口 panel (five needs, 统计月 migration, wealth mix, age mix, and 年度小结 comparison charts; 工作 move-outs can open the 当前就业可达性 layer), the 年龄结构, 富裕程度 and 健康 layers, and the home card's needs bar and 富裕程度 row.
- [Service budget and coverage](./services.md) covers the 设施预算与覆盖 dialog and the per-service budget sliders in the finance drawer (治安 / 消防 / 医疗 budgets change vehicle counts; after the first settlement those rows show incident counts and average arrival).
- [Incidents and emergency response](./incidents.md) covers 火情 / 警情 / 急病 (#389): map markers, 最近事件 / 修复中 rows on building cards, 消防车 / 警车 / 救护车 following, the burned-down toast, 到场时间 rows on home cards and in the service dialog, the 治安 / 消防 / 医疗到场时间 layers, and station cards without coverage rows.
- [Contextual city hints](./hints.md) covers mid-play 城市提示, 带我去, and 💡 重置提示. 道路要连着城外 needs a zoned lot or a home on the cut network, not just a severed avenue on empty land.
