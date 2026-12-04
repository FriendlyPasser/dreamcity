# Lot and building card

With the 浏览 tool (toolbar label; harness `tool --name select`), clicking a building opens its card (a shop's generated name or a home's street address as the title, the kind and floors in the subtitle). After a month has closed, a zoned building shows a five-cell `.needs-bar` on homes (住 / 食与物 / 工作 / 安心 / 乐), then — if the lot has a problem — a `.top-problem` chip for the worst issue (label plus a value, e.g. `水电不足` `94%`, or `服务超载`) sitting above `.voice`, then the people sentence (`.voice`). Coverage, land value, `.purchase-grid` / `.home-money`, 富裕程度 (`.wealth-pill` 拮据 / 小康 / 宽裕, then `人均 ¥N.N ·` a short reason), 健康度 and 教育 sit inside a closed `<details class="card-more">` titled 详情; open the summary to read them. A 农场 card is different: 详情 shows 在岗 / 岗位 (and 作物产出), plus 水电 / 污染 / 工业税, but not 入住率 or 地价 — farms no longer fill by land value, and output follows who actually showed up. Shops, workshops, 林场 and 科技园 also list 在岗 / 岗位 in 详情 once analysis has arrived (they still show 入住率 and 地价). An understaffed farm (水电 already on, 在岗 < 岗位) can show a `.top-problem` chip 缺少工人 with the `在岗 / 岗位` counts. Low land value on a shop or a non-farm workshop/林场 is the chip 地价偏低 (the value is the land-value percent), not 客流不足; the voice may say 这一带的地价低些。… Facilities and landmarks still show their stats and 地价 in the open body. Building cards no longer list 空置或不生长 reasons or 状态尚可; empty zoned lots still do. 宽裕 homes draw paler walls, window flower boxes and a white cornice; 拮据 homes draw dingier walls, façade patches and laundry. Shops, services and empty lots have no wealth row. 工坊 / 科技园 also keep a live `<section data-raw-delivery>` (已产 / 产能, and 在途 / 等货车到厂 when trucks are coming), even if the rest of the card is still `暂无上月记录`. A 工坊 block also lists 今日开工产线 and, when short, today's 原料不足 (live, not the last 统计月 snapshot). Clicking a named road opens a street card whose name can be edited. Clicking an empty zoned lot opens a lot card titled `<区> · 空地` that says why the lot is not growing, and, when the lot's road network has residents short of food, one more line naming the gap (missing shops, farms, or workshops) and whether this lot is the fix. After returning to 浏览, a collapsing tool panel no longer eats the click. Cards ease in and out: assert the `hidden` attribute, and do not click a card that is leaving.

## 垃圾设施与楼前垃圾（#109）

- 住宅 / 商店卡显示「楼前垃圾」数量与上限。道路旁袋子只在积存超过 8% 时出现，是独立叠加图形，不进入建筑纹理键。
- 四设施卡显示日能力、今天收运或处理、站内暂存 / 累计填埋 / 剩余容量；回收中心有再生木材与零件，焚烧厂有实际余热水电。
- 填埋已满时 `#landfill-park` 显示「改造成公园」，点击后同址变成 3×3 大公园；Ctrl+Z 恢复填埋量与资金。未满不显示按钮。经营模式需 ¥1,200，自由建造免费。
- 证据：四视口 `garbage-card.png`；实际按钮与撤销由 `e2e/garbage.spec.ts` 覆盖。

## Sub-features

- `home-purchases` (#170): `.purchase-grid` aligns equal-width bars for `[data-good="food|daily|appl"]`, with daily demand beside each. `[data-seg="bought|short|poor"]` represents 买到 / 缺货 / 钱不够; legend and bar titles/accessible labels distinguish stock from affordability. `.home-money` shows income, wages and tax per day with icons. `[data-library] progress` shows coverage, compact growth and satisfaction bonuses; `details` starts closed and opens via 计算说明. Verify food 100% bought, daily goods partly unaffordable, appliances 100% unaffordable at 1440×900 and 390×844; bars must align without horizontal overflow. Deterministic rendering fixture: `e2e/house-detail.spec.ts`.

- `health-row`: 住宅卡显示「健康度」百分比、出勤系数（最低 85%）、「健康因素」的医疗 / 公园覆盖与污染 / 噪音，以及「健康与收入」当天工资减少额；非住宅没有健康行。经画布点击工坊旁住宅，截图 `health/health-card.png`。

- `education-row`: 住宅卡显示受教育程度（低 / 中等 / 高 + %）和教育与收入（科技园在岗、教育上限 / 零教育上限、科技园与工坊日薪对照）。非住宅不显示。覆盖临街保育园时还显示保育园托育、成人参与率提高和新增劳动力；远处住宅没有托育行。截图 `education-nursery/education-home-card.png`。

- `month-books` is how every building card is drawn. After the first month closes, the card has an eyebrow `建城第 N 年 · M 月 统计` and shows that closed month's snapshot (shops: 上月营业额 / 上月利润, folded into 详情 on zoned buildings). Before the first settlement — and for any building that did not exist at the last month end — the card is the kind label (`街角小店`, `花园住宅`, `街景装饰`, `地方小机场`, …) plus `暂无上月记录`. The live name / subtitle / voice / needs / 地价 body is not shown in that state, except 工坊 / 科技园 which still show `[data-raw-delivery]` (已产 / 产能, 在途). The demo 银杏街区 starts on day 0 with no `buildingMonth`, so a shop click is `街角小店` / `暂无上月记录`, not `1 层 · 理发店`. Speed the city past the first month end (or inspect a building that already lived through one) before asserting those rows.
- `building-card` shows `#building-card` for a clicked building.
- `shop-kind`: a shop's subtitle reads `<floors> 层 · <kind>` and a mixed-use building's `<floors> 层 · 底层<kind>`, with one of 面包房 食堂 拉面店 书店 花店 喫茶店 杂货铺 青果店 理发店 汤屋. The kind is fixed by the building id; on the map it shows as the shop's sign picture, awning and doorstep props (signs and lanterns glow at night). A mixed-use home on a good day says `楼下是<shop name>。…` (or `楼下是<kind>。…` if the name is missing).
- `shop-name`: a shop's (and mixed-use building's) card title is a generated shop name such as `森之面包房` or `月见书店`, fixed by the city seed and the building id. Auto names are not saved.
- `street-name`: each continuous straight road (a two-tile-wide road is one street) has a generated name — 大道 end in 通, 街道 in 町, 小路 in 坂 or 小路. At zoom ≥ 1.2 the name is written faintly on the road. Clicking the road with 浏览 opens a street card with a 街名 field; a changed name is saved, an empty field restores the auto name.
- `house-number`: a home's card title is the address (`绿町三丁目 12 号`), and the type and floors move to the subtitle (`花园住宅 · 2 层`). Numbers are unique on a street.
- `card-voice` puts one sentence (`#card-body .voice`) right under the title of a zoned building's card (homes, shops, mixed-use, workshops, farms). The sentence is still keyed off the internal vacancy/growth reason, but the card does not show a 空置或不生长 list or a 状态尚可 line. The same building and reason always give the same sentence. Services, trees, bus stops and tech parks (`kind: "lab"`) have none.
- `lot-card` shows `<区> · 空地`, a small subtitle `x, y`, plus 为什么不生长 or 可以生长 and one reason line.
- `lot-food` adds the food-gap line for whichever gap is worst on the lot's road network (retail / farm / mill). Retail worst: non-shop zones get `这片路网缺商店，居民买不到足够的食物：附近划商业区`; 商业区 / 商住一体区 get `这片路网的商店不够，居民买不到足够的食物：这块地长出商店正好补上`. Farm worst: most zones get `这片路网缺农田（作物 X / 需要 Y 份）：附近划农业区`; 农业区 gets `这片路网缺作物：农田在这里会长得更快`. Mill worst: most zones get `这片路网缺工坊…：附近划工业区`; 工业区 gets the「工坊在这里会长得更快」form.
- `close` hides the card with Escape or `#card-close`. Wait until `#building-card[hidden]` (enter/exit motion); do not click a card that is leaving.
- `needs-bar` on a residential building card shows five `.need-cell` (住 / 食与物 / 工作 / 安心 / 乐) on the open face.
- `top-problem` draws a `.top-problem` chip (icon, label, value) above `.voice` when the lot has a worst issue (e.g. `水电不足` `94%`, `服务超载`, `原料不足`, `地价偏低` `N%`, or on an understaffed 农场 `缺少工人` `N / M`). Low land value is 地价偏低, never 客流不足 (including workshops, 林场 and 科技园).
- `card-more` folds coverage, 地价, purchases, 富裕程度, 健康度 and 教育 into `#card-body details.card-more` (详情), which starts closed. Click `details.card-more > summary` before asserting those rows. On a 农场, 详情 has 在岗 / 岗位 and 作物产出, and does not include 入住率 or 地价. Shops, workshops, 林场 and 科技园 show 在岗 / 岗位 as well as 入住率 and 地价.
- `wealth-row` on a residential building card shows 富裕程度, a `.wealth-pill` (`拮据` / `小康` / `宽裕`), and `人均 ¥N.N ·` a reason, inside 详情. Non-residential cards omit this row.
- `raw-delivery` on 工坊 / 科技园 shows `[data-raw-delivery]` with 已产 / 产能 and, when relevant, 在途 / 等货车到厂, including before the first 统计月. A 工坊 also shows 今日开工产线 and today's 原料不足 when short.

## How to get to it (user POV)

- Pick **浏览** on the toolbar, then click a building or an empty zoned tile on the map.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open`; `browser new-city`; `look --x 106 --y 121 --zoom 1.2`.
- For building-card rows (shop kind, home address, voice, needs, wealth), the city must have closed at least one 统计月 and the building must have existed then. The fresh demo does not; run it to day 31 (or reopen a settled city such as a named city that has already passed a month) and pause before those clicks.
- For `lot-food`, the road network needs residents and no shops: build the utility and road from [build-utility-road-zone](./build-utility-road-zone.md), but zone only residential. Empty-lot cards are live (not month-settled) and do not need a closed month.

- **Residents, no shops.** Run `tool --name service`, `click --selector '[data-service="utility"]'`, `click-tile --x 100 --y 125`, `settled`; `tool --name road`, `drag --from 106,126 --to 106,115`, `settled`; `tool --name zoneR`, `drag --from 107,115 --to 109,126`, `settled`. Run `click --selector '[data-speed="3"]'`, `wait --fn '() => window.dreamcity.sim.pop >= 5' --timeout 120000`, then `click --selector '[data-speed="3"]'` to pause.
- **Residential lot card.** Run `tool --name select`, then `click-tile` on a residential tile that `tile` reports with `zone` set and `building: 0` (scan `107–109,115–126` after growth — `--x 107 --y 124` often already has a tree). Read `browser eval --expr '() => document.querySelector("#card-body").innerText'`: it starts with `住宅区 · 空地` (for example `中密度住宅区 · 空地`) and contains `这片路网缺商店`.
- **Commercial lot card.** Run `tool --name zoneC`, `drag --from 104,119 --to 105,122`, `settled`, `tool --name select`, `click-tile --x 105 --y 120`. The card starts with `商业区 · 空地` and contains `长出商店正好补上`.
- **Building card.** `click-tile --x 101 --y 126` (the utility's front tile). The card body starts with `水电站`.
- **Shop kind and name.** On the demo after the first settlement (or any settled city), `tool --name select`, `look --x 119 --y 137 --zoom 2.5`, `click-tile --x 118 --y 136`: the card title is a generated shop name and the subtitle is `1 层 · 理发店` (demo building #41, 剪风理发), under the 统计月 eyebrow. On a fresh demo (day 0) the same click is only `街角小店` / `暂无上月记录`. Assert the subtitle has the `层 · ` form and a kind from the list rather than one exact title if the seed changes.
- **Home address.** `look --x 123 --y 119 --zoom 2.5`, `click-tile` a 花园住宅 that fronts a road: the title matches `…町…丁目 … 号` (or `…通/坂/小路 … 号`) and the subtitle is `花园住宅 · 2 层`.
- **Street name and rename.** `look --x 130 --y 132 --zoom 1.6`: road labels such as `月见町` are visible on the asphalt. `click-tile` a road tile (not a building); the card title is the street name and `#street-name` is an input. Set it to `夕烧小路`, then `press --key Tab` or blur it, and reopen the card: the title is `夕烧小路`. Leave it empty to restore the auto name.
- **Card sentence.** On the demo after the first settlement (`browser open`, run to day 31 or reopen a settled city, then pause with `click --selector '[data-speed="1"]'`), `tool --name select`, `look --x 135 --y 119 --zoom 1.6`, `click-tile --x 135 --y 119` (a 花园住宅 with 公园 0%). `eval --expr '() => document.querySelector("#card-body .voice")?.textContent'` returns a non-empty sentence. `#card-body` has no `.reasons` list and does not contain 状态尚可 or 空置或不生长. Click a 小工坊 (`153,119`) or 农场 (`157,129` on the current demo; `158,130` may also work) for a workshop or farm sentence; `121,121` (水电站) has no `.voice`. Open 详情 on the 农场: the body has 在岗 / 岗位 and 作物产出, and does not contain 入住率 or 地价 (a neighbouring 小工坊 still shows 入住率, 地价 and 在岗 / 岗位; if land value is low the chip is 地价偏低, not 客流不足). A home card also has `.purchase-grid` and `.home-money`. Screenshot `lot-card/home-card.png`.
- **Needs bar and wealth row.** On the demo after the first settlement, `tool --name select`, `look` a 花园住宅 at its origin tile (isometric picking can land on the shop next door if you click the geometric centre), then `click-tile` that origin (scan `list()` for `kind` `home` / `cottage`). `#building-card .needs-bar .need-cell` counts 5, labelled 住 / 食与物 / 工作 / 安心 / 乐. The card also contains 富裕程度; `.wealth-pill` is `拮据` / `小康` / `宽裕`; the row includes `人均 ¥`. `tile(x,y)` reports `wealth` and `savings`. Screenshot `lot-card/wealth-card.png`.
- **Close.** `press --key Escape` or `click --selector '#card-close'`; `#building-card` is `hidden`.
- **Proof.** `screenshot --path lot-card/food-gap.png` and `snapshot --path lot-card/food-gap.json` with the card open, plus the card text from `eval`.

## Gotchas

- **图书馆助学（#109）**：真实选择器建造图书馆后，浏览该馆应解释教育上升最高 2×、满意度最高 +2 个百分点、无学校不能提高教育。附近住宅的「图书馆助学」显示非零覆盖、每天弥合差距比例与倍率；只加快上升，不改变目标 / 回落。证据 `artifacts/library/library-card.png`、`artifacts/library/library-home-card.png`。

- Click an empty tile with the **浏览** tool; with a zone tool active the click paints instead of inspecting.
- The food line is absent while the network feeds itself or nobody lives there yet (the demo 银杏街区 feeds itself, so its lots show no food line). A new city with no residents also shows none.
- On a lot with no water/power the reason line is `…没有水电…` and the food line can still follow; assert by substring, not the whole card.
- Any non-wild building card also grows `#district-card` / `#district-name` (placeholder 未命名 when the block has no character); a map seal still needs a characterful 32×32 block (see [districts](./districts.md)). Clicking a vehicle or pedestrian in 浏览 starts 跟拍 and closes the building card (see [follow camera](./follow-camera.md)).
- The sentence is chosen by building id, so neighbours with the same problem can say different things: assert on `.voice` being present and non-empty, not on one exact sentence. Do not expect a 空置或不生长 / 状态尚可 list on a building card; empty-lot `.reasons` are unchanged.
- `click-tile` on the demo can land on the building next door (isometric picking); read the card title before asserting.
- A building in front can cover the lot you click; `look` the camera at the lot first.
- Building cards are last month's settled report, not a live inspect. A fresh demo, a new city in its first month, or a decoration / airport / shop placed this month, shows only `<kind>` + `暂无上月记录` until the next month ends. Empty-lot and street-name cards are unchanged (they are not month-settled).
