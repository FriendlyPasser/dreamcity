# Auto-build

The construction toolbar has an **自动建设** button (`#auto-build`) beside the tools, a **自动建设策略** select (`#auto-build-strategy`), and a status button `#auto-build-note`. The button and note use 11px type. Clicking the button starts a day-by-day helper that takes at most one edit per sim day (speed > 0). A day may answer a 城市小事 or 街坊故事, adjust 水电经费 / other service budgets / taxes / 补贴与经费 / loans when the books require it, start a 12-month installment when cash is short, place a 水电站 (or a 发电厂, 太阳能板, or 风车 when a plant will not fit beside the road), fill a service gap or place an unlocked large facility / unique (中学, 综合医院, 火车站, 客运码头, 大学, 机场, …), plan a transit step (公交, 有轨电车, 地铁隧道与车站, or 渡轮), upgrade a jammed 街道 into a 大道, lay a 2×2 zone by demand (or a pocket park under 留绿建园), extend a street, rezone an idle empty lot, buy an 扩张 block, build a bridge when a bank is in reach, or remodel: erase trees, decorations, and zoned buildings below 35% occupancy or whose zone has no demand (keepsakes and 街坊故事 buildings stay). During 紧缩, after bookkeeping, it may also trim unused stops and spare facilities before construction pauses. Clicking it again (label 停止自动建设) stops it. Failed or paused steps write a short label on `#auto-build-note` (click the note to expand the detail, also stored in `title`).

## Sub-features

- `toggle` clicks `#auto-build`: `aria-pressed` becomes `true` and the label is 停止自动建设. A second click returns `false` and 自动建设, and clears the note. The control stays clickable at 1440×900, 1280×800, 960×600 and 390×844.
- `strategy` is `#auto-build-strategy` (`aria-label` 自动建设策略) with options 标准混建 (`standard`), 留绿建园 (`green`, will place a pocket park when it can) and 优先中低密 (`low-medium`). The choice is `localStorage` key `dreamcity.autoBuildStrategy`, not in the city save; it survives reload. The default on a fresh profile is 标准混建.
- `utility-first` on a new 经营 city (starting avenue, no 水电站, no zones) places a 水电站 beside the road before any zone or extra street. If 水电经费 is below 100% while the city still needs supply, that day's step restores it to 100% instead of pausing.
- `step` on a ticking city (speed ≥ 1) that already has hydropower takes one edit the next day: a 2×2 zone beside a connected road, a short street toward demand, a missing neighbourhood service, unlocked large facility or catalogue unique, a transit step (bus / tram / metro / ferry) when that mode's surplus gate is met (or the city is 自由建造, or a corridor is already in progress), a jammed 街道 upgraded to 大道, an idle empty lot rezoned to something in demand, an 扩张 purchase, a bridge when a bank is in reach, an installment-funded place when cash is short, or a remodel / demolition step as above. After population passes 400, new residential lots pick low / mid / high density from land value (优先中低密 stays mid / low). Auto-build edits are not undoable (Ctrl+Z does not roll them back).
- `pause-note` writes `#auto-build-note` (a button) and skips the edit when it cannot go on. The collapsed text is the short label: `资金不足`, `缺水电`, `暂时没有建设需求`, `挑战规则不允许`, `紧缩暂停建设`, `地块已用完，需要扩张地图`, `地块已用完`, `水面阻挡`, `建设受阻`, or `等待生长`. `title` and a click to expand show the detail, for example `资金不足，需 ¥3,200（水电站及维护）。`, `水电供给不足，已开放空地仍在，但当前路网旁放不下水电站；请接通道路或调整已有布局。`, `已划好的空地有 24 格可以生长，等它们住满再划新区。`, or `剩余空地被水面阻挡，附近找不到能架桥的岸；请手动接通可开发的干地。`.
- `books-and-events` while auto-build is on may, as that day's single edit, pick a 城市小事 or 街坊故事 choice, turn on 垃圾分类 after a 回收中心 exists, convert a full 填埋场 to a park, cut a line with no riders or lean non-utility budgets when cash is negative or 紧缩, raise taxes only during 紧缩 and drop them after, add 节日 / 育儿经费 when the monthly surplus allows, and borrow or repay through the 信用金库. These bookkeeping edits still run during 紧缩.
- `stop` after a click: further days do not add roads, zones, facilities, or bookkeeping edits.

## How to get to it (user POV)

- On any city, click **自动建设** in the construction toolbar (to the right of the numbered tools). The strategy select sits beside it. Leave the sim running. Click **停止自动建设** to stop.
- The status button to the right of the button shows a short pause label; click it for the full reason.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; a new 经营 city is enough to prove `toggle`, `utility-first`, and the 水电经费 restore. For later zone steps, the demo or any city with hydropower and some money also works. Pause the sim first (`[data-speed]` that is `aria-pressed=true`, or confirm none is pressed): a new city may already be ticking, and a toggle check must not spend a sim day.

- **Toggle and type.** Confirm `#auto-build-strategy` exists, defaults to `standard` (标准混建) unless `localStorage` already has another value, and lists 留绿建园 / 优先中低密. `click --selector '#auto-build'`. The button text is 停止自动建设 and `aria-pressed` is `true`. Computed `font-size` of `#auto-build` and `#auto-build-note` is `11px`. Click again to turn it off.
- **Budget restore.** `browser new-city` starts a guided 经营 city (`#start-guided`); click `#guide-skip` to dismiss the 新手引导, and pause if the sim is ticking. Open the finance drawer (`#hud-money`) and set `[data-budget="utility"]` to `50` (the slider minimum) before any auto-build day runs. `#budget-utility` reads `50%`. Confirm `list()` has no utility yet. `click --selector '#auto-build'`, `click --selector '[data-speed="1"]'`, `wait --fn` until `#budget-utility` is `100%` (the first day). Kinds should still be only wild trees that day. The note must not say `自动建设不会替你调整预算`. Screenshot `auto-build/budget-restore.png`.
- **Utility first.** After the budget is 100% (or on a fresh city that was already at 100%), keep auto-build on and speed ≥ 1. Confirm no utility in `list()` first if this is a new city. `wait --fn` until `list()` includes a utility (usually the next day). Screenshot `auto-build/utility-first.png`.
- **Step.** After a 水电站 exists, keep auto-build on and wait until some `tile().zone` is non-zero (a few more days). Screenshot `auto-build/stepped.png`.
- **Stop.** `click --selector '#auto-build'`; `aria-pressed` is `false`, label 自动建设. Wait a few more days: zone and road counts stay still. Buildings may still grow on lots that were already zoned — do not assert a frozen building count.
- **Proof.** `screenshot --path auto-build/toolbar.png` with the button visible; `screenshot --path auto-build/stepped.png` after a step.

## Gotchas

- Ticks only when speed > 0 and the calendar day changes. A paused city will not step or write a demand note.
- The cash reserve is the 水电 monthly upkeep (¥200) plus the 水电站 cost (¥3,000) when a plant is still needed — not a flat last ¥100. The short label is `资金不足`; the expanded note names what the reserve is for.
- Austerity uses the short label `紧缩暂停建设` for construction; the expanded note is the same refusal a manual build would show, not a toast. Bookkeeping edits (budgets, taxes, loans, events) still run during 紧缩.
- Auto-build will try to build a bridge when a bank is in reach. The short label `水面阻挡` and the detail `附近找不到能架桥的岸` appear only when it cannot. A short new-city run often never places a bridge (the project's own autoplay on default starting money often does not either).
- A *new* transit corridor waits on a per-mode surplus gate (src/autobuildtransit.ts MODE_PLAN): first bus ¥100, an extra bus ¥260, tram ¥200, metro ¥140 if cash ≥ ¥10,000 else ¥220, ferry ¥80 if two orphan piers and cash ≥ ¥4,000 else ¥180. An in-progress corridor is not held for surplus. 自由建造 still skips the gate.
- `等待生长` appears when at least 24 already-zoned lots can still grow. After remodeling options have failed, the same short label is also used at only 8 lots (REDEV_WAIT_LOTS). Do not expect it on a brand-new city.
- Do not treat `edit({ t: "zone" | "road" | "budget" | "service" })` injection as a proof of this button.
