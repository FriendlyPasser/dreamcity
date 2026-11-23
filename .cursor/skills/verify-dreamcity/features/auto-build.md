# Auto-build

The construction toolbar has an **自动建设** button (`#auto-build`) beside the tools, with a status line `#auto-build-note`. Both use 11px type. Clicking the button starts a day-by-day helper that places 2×2 residential / commercial / industrial zones by demand, or extends a connected street when it needs road access. Clicking it again (label 停止自动建设) stops it. While it is on, each sim day with speed > 0 takes at most one edit; failed or paused steps write a short note instead of building.

## Sub-features

- `toggle` clicks `#auto-build`: `aria-pressed` becomes `true` and the label is 停止自动建设. A second click returns `false` and 自动建设, and clears the note. The control stays clickable at 1440×900, 1280×800, 960×600 and 390×844.
- `step` on a ticking city (speed ≥ 1) places a 2×2 zone beside a connected road, or lays a short street toward demand, once per sim day. Zones keep houses out of factory pollution and factories out of existing homes. Auto-build edits are not undoable (Ctrl+Z does not roll them back).
- `pause-note` writes `#auto-build-note` and skips the edit when it cannot go on: `暂时没有建设需求`, `资金不足，保留周转金` (keeps ¥100 in hand), `资金不足，无法延伸道路`, `没有合适的空地`, `暂时无法建设`, or the austerity refusal (`紧缩状态下暂停新建…`).
- `stop` after a click: further days do not add roads or zones.

## How to get to it (user POV)

- On any city, click **自动建设** in the construction toolbar (to the right of the numbered tools). Leave the sim running. Click **停止自动建设** to stop.
- The status line to the right of the button explains a pause.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; a city with a water plant and some money, so demand can be met (a new 经营 city plus one 水电站 is enough; the demo also works).

- **Toggle and type.** `click --selector '#auto-build'`. The button text is 停止自动建设 and `aria-pressed` is `true`. Computed `font-size` of `#auto-build` and `#auto-build-note` is `11px`. Click again to turn it off.
- **Step.** `browser new-city`, skip the guide, `tool --name service`, `click --selector '[data-service="utility"]'`, `click-tile --x 100 --y 125`, `settled`. Note the zone count (`tile` / a scan of `dreamcity.tile`). `click --selector '#auto-build'`, `click --selector '[data-speed="1"]'`, `wait --fn` until some `tile().zone` is non-zero (a few days). Screenshot `auto-build/stepped.png`.
- **Stop.** `click --selector '#auto-build'`; `aria-pressed` is `false`, label 自动建设. Wait a few more days: zone and road counts stay still.
- **Proof.** `screenshot --path auto-build/toolbar.png` with the button visible; `screenshot --path auto-build/stepped.png` after a step.

## Gotchas

- Ticks only when speed > 0 and the calendar day changes. A paused city will not step or write a demand note.
- Auto-build does not spend the last ¥100, and will not plan a road that would leave less than that.
- Austerity uses the same refusal as a manual build, shown in the note, not a toast.
- Do not treat `edit({ t: "zone" | "road" })` injection as a proof of this button.
