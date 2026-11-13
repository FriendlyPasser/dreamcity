# Layers and HUD

The left info rail toggles coverage / traffic / happiness layers with a legend; the money chip opens the finance drawer; H or the eye button hides all chrome and restores it.

## Sub-features

- `layer-toggle` opens and closes a layer via `.layer-btn` and shows `#layer-legend`.
- `rail-shortcut` opens a layer from a rail metric button (`#rail-mood` → 满意度, `#rail-commute` → 交通拥堵, `#rail-bus` → 公交覆盖). `#rail-food` is not a layer shortcut: it opens `#industry-dialog`.
- `finance-drawer` opens `#drawer-finance` from `#hud-money`.
- `hide-ui` hides toolbars/drawers via `#hide-ui` or key `h`, then restores.

## How to get to it (user POV)

- Click a layer icon on the left rail (派出所图层, etc.).
- Click 满意度 / 平均通勤 / 公交 rail buttons to open those layers. The 产业 (factory) rail button opens the industry panel, not a layer — see [industry](./industry.md).
- Click the **资金** chip.
- Press **H** or click the eye chip in the top-right.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo or any loaded city (empty city is fine).
- UI not already hidden.

- **Open layer.** Run `click --selector '.layer-btn[data-info="layer:police"]'`. Button `aria-pressed` is `true`; `#layer-legend` visible; `#layer-legend-name` non-empty.
- **Close layer.** Click the same button again. `aria-pressed` is `false`; legend hidden.
- **Rail shortcut.** Run `click --selector '#rail-commute'`. Legend name is 交通拥堵. Optional: `#rail-mood`, `#rail-bus`. Do not use `#rail-food` here — that opens the 产业 panel (title 东西从哪里来).
- **Finance.** Run `click --selector '#hud-money'`. `#drawer-finance` visible. Close with `click --selector '#drawer-finance [data-close-drawer]'`.
- **Hide UI.** Run `press --key h` (or click `#hide-ui`). `body` has class `ui-hidden`; `.toolbar` hidden. Press `h` again to restore; toolbar visible and tools clickable.
- **Proof.** `screenshot --path layers-hud/legend.png` while a layer is open; `snapshot --path layers-hud/legend.json` recording `layersPressed` and `drawers`.

## Gotchas

- Layer buttons use `data-info="layer:…"`, not `data-layer`.
- When UI is hidden, drawer open state is forced closed — restore UI before asserting drawers.
- Do not prove hide-UI while focus is inside `#city-name` or other text fields (keys type literally).
