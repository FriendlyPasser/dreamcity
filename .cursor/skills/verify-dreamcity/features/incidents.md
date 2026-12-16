# Incidents and emergency response

Since #389, buildings can have 火情 (fire), 警情 (police) and 急病 (clinic) incidents. A station sends a vehicle, and how long it takes to arrive decides the outcome: a fire that a 消防车 reaches late burns the building down (toast `<x>, <y> · 那栋楼烧没了，街坊都惦记着。`), a fire reached slowly leaves it 修复中 for up to 12 days, and slow 警情 lower nearby 安心 for a while. On the map, each incident from the last 3 days leaves a small round marker above the building (red flame for 火情, blue shield for 警情, green cross for 急病); markers are hidden in the underground view, the annual view and photo mode, and are left out of album pictures. The dispatched 消防车 / 警车 / 救护车 drives along the roads, waits at the scene and drives back, and can be followed in 浏览 (see [follow camera](./follow-camera.md)). The building's card starts with a `<section data-incident-rows>`: `修复中 N 天` while it is being repaired, and `[data-recent-incident]` `最近事件` `<火情|警情|急病> · N.N 分钟` (or `无法到达`) for its latest remembered incident. These rows are live, so they also show while the rest of the card still says `暂无上月记录`. A home's 详情 lists `消防到场时间`, `治安到场时间` and `医疗到场时间` in minutes (or 无法到达), and 健康因素 starts with `医疗到场时间 N.N 分钟` (see [lot and building card](./lot-card.md)). After the first settlement, the 治安 / 消防 / 医疗 rows of `#service-dialog` show `<警情|火情|急病> · N` and `平均到场 · N.N 分钟` (or `—`) for the closed 统计月 (see [services](./services.md)). The `police` / `fire` / `clinic` layers are named 治安到场时间 / 消防到场时间 / 医疗到场时间 with legend 较慢 / 较快 (see [layers and HUD](./layers-hud.md)).

## Sub-features

- `incident-marker`: a round marker with a light outline floats above a building that had an incident in the last 3 days (one marker per tile, the latest incident wins). Fresh answered incidents are drawn solid, older ones or burned / unreachable ones lighter.
- `incident-rows`: the building card begins with `[data-incident-rows]`, holding `修复中 N 天` (damaged building) and/or `[data-recent-incident]` `最近事件 <kind> · N.N 分钟`. Empty when the building has neither.
- `emergency-vehicle`: a 消防车 (red), 警车 or 救护车 leaves its station along the roads, stays at the scene, then returns. In 浏览 a canvas click on it starts 跟拍漫游; `#follow-card` reads `<time> · 消防车 · 赶往现场`, then `正在处理`, then `回程`.
- `burned-toast`: when a fire burns a building down, the status line reads `<x>, <y> · 那栋楼烧没了，街坊都惦记着。`
- `response-rows`: a home's 详情 shows 服务覆盖 for 水电 / 教育 / 公园 only, then 消防到场时间 / 治安到场时间 / 医疗到场时间.
- `service-incidents`: after the first settlement, the 治安 / 消防 / 医疗 rows in `#service-dialog` show the closed month's incident count and average arrival time.
- `response-layers`: `.layer-btn[data-info="layer:police|fire|clinic"]`, the service dialog's 看图层, and 安心 看图层 in the population dialog open the matching 到场时间 layer (legend 较慢 / 较快).
- `station-card`: 消防站 / 派出所 / 社区诊所 (and 消防总站 / 公安分局 / 综合医院) cards show 在岗 / 岗位 and 地价, with no 覆盖 or capacity rows. Their placement hint reads `<name> · <消防|治安|医疗>到场时间 · ¥… · 月维护 ¥…`.

## How to get to it (user POV)

- Let a city with residents and 消防站 / 派出所 / 社区诊所 run; incidents happen on their own during daily steps.
- Look for markers above buildings, then click the building in 浏览 to read 最近事件 / 修复中.
- In 浏览, click a 消防车 / 警车 / 救护车 on the road to follow it; Esc leaves.
- Open 详情 on a home card for the three 到场时间 rows.
- Open **水电与服务** for the incident counts and average arrival, or open the 治安到场时间 / 消防到场时间 / 医疗到场时间 layers.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open`. Incidents need residents, so use the demo 银杏街区 (设置 → ☰ 我的城市 · 新城市 → 先逛逛银杏街区) and let it run, or import a city that is about to have one.
- **Deterministic fire.** The repository's `e2e/incident-city.ts` builds a save named 消防演练 (free build, one road, 消防站 at 119,126, 花园住宅 at 126,126, rng chosen so the day-0 fire hits that home, 消防到场 5.5 分钟) and returns the departure clock `time`. Generate it outside the skill (for example `npx tsx` a small script that imports `incidentCity()` and writes the save), then import it with 设置 → 导入 (`#import`, which opens the hidden `#import-file`). Wait until `sim.cityName` is 消防演练 and `sim.day` is 0.
- **Day/night.** Put the clock in 昼夜交替 (设置 → `#daynight` reads `☾ 昼夜交替`). A replay is only started while the visual clock is in its scheduled period, and this fire is scheduled at night (about 04:10). With `☀ 一直白天` the clock stays at 11:02, so this engine never appears (see Gotchas). `eval --expr 'd => d.setTime(0.17393576928218532)'` sets the clock to the departure time (setup only).
- Slower days make aiming easier: `eval --expr 'd => d.setDayMs([Infinity, 3600, 1800, 900])'` before importing is setup only.

- **Engine on the road.** `tool --name select`, `look --x 125 --y 128 --zoom 1.3`, then `click --selector '[data-speed="1"]'`. Poll `eval --expr 'd => d.vehicleSpots.find(v => v.kind === "emergency")'` (aiming hook) and pause with `click --selector '[data-speed="1"]'` when it is on the road (x about 121–125). Screenshot `incidents/engine.png`: a red 消防车 on the road and a red marker above the home.
- **Follow.** Convert with `screenOf(v.x-0.5, v.y-0.5)` and click the sprite with `click-xy`, a little above the tile centre. `#follow-card` is visible and contains `消防车 · 赶往现场`. Resume speed 1: the label changes to `正在处理`, then `回程`, and the card hides by itself when the engine returns. If it is still open, `press --key Escape` hides it. Screenshot `incidents/engine-follow.png`.
- **Home card.** Pause, `look --x 126 --y 127 --zoom 1.6`, `click-tile --x 126 --y 126`. `#building-card` is visible; `[data-incident-rows]` contains `最近事件` and `火情 · 5.5 分钟`, even though the body reads `花园住宅` / `暂无上月记录`. Screenshot `incidents/home-incident-card.png`.
- **Demo incidents.** On the demo, run at speed 3 for a few minutes. `eval --expr 'd => d.sim.totalIncidents'` grows (`clinic`, `police`, later `fire`), `vehicleSpots` shows `kind: "emergency"` from time to time, and recent incident buildings show markers. Click such a building and read `[data-incident-rows]`.
- **Response rows.** On a settled demo home, open 详情 (`details.card-more > summary`). 服务覆盖 lists 水电 / 教育 / 公园; below it are 消防到场时间, 治安到场时间 and 医疗到场时间 (`N.N 分钟` or 无法到达).
- **Service rows.** `click --selector '#rail-power'`. The subtitle reads `消防、治安和医疗预算影响车辆数，不改变覆盖范围；点「最缺」定位到最需要的街区。` After the first settlement the 治安 row shows `警情 · N` and `平均到场 · N.N 分钟` (or `—`), 消防 shows `火情 · N`, 医疗 shows `急病 · N`.
- **Station card.** Click a 消防站 / 派出所 / 社区诊所 in 浏览: the card shows 在岗 / 岗位 and 地价, and no 覆盖 / 本座容量 / 片区服务 rows. A 小学 next to it still shows those rows.
- **Proof.** Screenshots of the followed engine, the home card with 最近事件, and the service rows; record `sim.recentIncidents` / `sim.totalIncidents` in the snapshot.

## Gotchas

- Emergency vehicles are replayed on the visual day/night clock, not the sim day. Each replay is tied to a period (morning 07–09, day 06–22 outside rush hours, evening 17–19, night otherwise) and starts only while the visual clock is in that period. Under `☀ 一直白天` the clock is fixed at 11:02 (day), so replays scheduled for night, morning or evening never start. The verification browser can keep `dreamcity.alwaysDay = 1` from an earlier night-effects check; switch to 昼夜交替 before waiting for an engine. The incident itself is still recorded and still shows on the card and as a marker.
- `vehicleSpots` is an e2e/`?e2e` aiming hook. The proof is the canvas click and `#follow-card`.
- Follow ends by itself when the emergency vehicle returns to its station.
- Incident rows are live and sit above the month-settled body, so a card that says `暂无上月记录` can still show 最近事件 / 修复中.
- `click-tile` on the isometric map can land on the building next door or a tree; read the card title before asserting.
- Markers last 3 days and are hidden underground, in the annual view and in photo mode; do not expect them in album pictures.
- The burned-down toast repeats the coordinates of the burned building; a burned building is removed, so its card cannot be opened afterwards.
