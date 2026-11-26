# Auto-build

The construction toolbar has an **自动建设** button (`#auto-build`) beside the tools, a **自动建设策略** select (`#auto-build-strategy`), and a status button `#auto-build-note`. The button and note use 11px type. Clicking the button starts a day-by-day helper that first places a 水电站 when the road network has no supply, then places 2×2 residential / commercial / industrial zones by demand, or extends a connected street when it needs road access (it will not build bridges). Clicking it again (label 停止自动建设) stops it. While it is on, each sim day with speed > 0 takes at most one edit; failed or paused steps write a short label on `#auto-build-note` (click the note to expand the detail, also stored in `title`).

## Sub-features

- `toggle` clicks `#auto-build`: `aria-pressed` becomes `true` and the label is 停止自动建设. A second click returns `false` and 自动建设, and clears the note. The control stays clickable at 1440×900, 1280×800, 960×600 and 390×844.
- `strategy` is `#auto-build-strategy` (`aria-label` 自动建设策略) with options 标准混建 (`standard`), 留绿建园 (`green`, will place a pocket park when it can) and 优先中低密 (`low-medium`). The choice is `localStorage` key `dreamcity.autoBuildStrategy`, not in the city save; it survives reload. The default on a fresh profile is 标准混建.
- `utility-first` on a new 经营 city (starting avenue, no 水电站, no zones) places a 水电站 beside the road before any zone or extra street.
- `step` on a ticking city (speed ≥ 1) that already has hydropower places a 2×2 zone beside a connected road, or lays a short street toward demand, once per sim day. Zones keep houses out of factory pollution and factories out of existing homes. Auto-build edits are not undoable (Ctrl+Z does not roll them back).
- `pause-note` writes `#auto-build-note` (a button) and skips the edit when it cannot go on. The collapsed text is the short label: `资金不足`, `缺水电`, `暂时没有建设需求`, `挑战规则不允许`, `紧缩暂停建设`, `地块已用完，需要扩张地图`, `地块已用完`, `水面阻挡`, or `建设受阻`. `title` and a click to expand show the detail, for example `资金不足，需 ¥3,200（水电站及维护）。`, `水电经费为零，请先恢复水电经费；自动建设不会替你调整预算。`, or `剩余空地被水面阻挡，自动建设不会架桥；请手动接通可开发的干地。`.
- `stop` after a click: further days do not add roads or zones.

## How to get to it (user POV)

- On any city, click **自动建设** in the construction toolbar (to the right of the numbered tools). The strategy select sits beside it. Leave the sim running. Click **停止自动建设** to stop.
- The status button to the right of the button shows a short pause label; click it for the full reason.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; a new 经营 city is enough to prove `utility-first`. For later zone steps, the demo or any city with hydropower and some money also works.

- **Toggle and type.** Confirm `#auto-build-strategy` exists, defaults to `standard` (标准混建) unless `localStorage` already has another value, and lists 留绿建园 / 优先中低密. `click --selector '#auto-build'`. The button text is 停止自动建设 and `aria-pressed` is `true`. Computed `font-size` of `#auto-build` and `#auto-build-note` is `11px`. Click again to turn it off.
- **Utility first.** `browser new-city`, skip the guide. Confirm no utility in `list()`. `click --selector '#auto-build'`, `click --selector '[data-speed="1"]'`, `wait --fn` until `list()` includes a utility (usually the next day). Screenshot `auto-build/utility-first.png`.
- **Step.** After a 水电站 exists, keep auto-build on and wait until some `tile().zone` is non-zero (a few more days). Screenshot `auto-build/stepped.png`.
- **Stop.** `click --selector '#auto-build'`; `aria-pressed` is `false`, label 自动建设. Wait a few more days: zone and road counts stay still.
- **Proof.** `screenshot --path auto-build/toolbar.png` with the button visible; `screenshot --path auto-build/stepped.png` after a step.

## Gotchas

- Ticks only when speed > 0 and the calendar day changes. A paused city will not step or write a demand note.
- The cash reserve is the 水电 monthly upkeep (¥200) plus the 水电站 cost (¥3,000) when a plant is still needed — not a flat last ¥100. The short label is `资金不足`; the expanded note names what the reserve is for.
- Austerity uses the short label `紧缩暂停建设`; the expanded note is the same refusal a manual build would show, not a toast.
- Auto-build does not build bridges. A map whose remaining land is water gets `水面阻挡`.
- Do not treat `edit({ t: "zone" | "road" })` injection as a proof of this button.
