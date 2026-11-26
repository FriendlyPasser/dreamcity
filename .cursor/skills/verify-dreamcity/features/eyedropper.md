# Eyedropper

**I** toggles 吸管 mode (toast `吸管：点击要拾取的道路、建筑或设施。`). Click a road, zone, facility or transit piece to select that build tool and its subtype without changing the map. In **浏览**, **Alt+click** is the same one-shot pick. Esc or I again cancels.

## Sub-features

- `toggle`: `press --key i` shows the toast; I or Esc leaves the mode.
- `pick-road`: click a 街道 / 小路 / 大道 / 步行商店街; `[data-tool="road"]` and the matching `[data-road-level]` are pressed; the tile is unchanged.
- `alt-click`: in 浏览, Alt+click picks without a prior toggle.
- `refuse`: empty ground toasts `吸管：这里没有可拾取的建造工具。`; a locked facility toasts `吸管：尚未解锁。`

## How to get to it (user POV)

- Press **I** from almost any tool, then click the thing you want to copy. There is no toolbar button.
- Or, in 浏览, Alt+click it.

## Driving it with control-dreamcity

Preconditions: healthy doctor; the demo or any city with a known road. `tool --name select`.

- **Toggle.** `press --key i`. `#toast` is `吸管：点击要拾取的道路、建筑或设施。`
- **Pick a road.** `look` at a road tile, `click-tile` on it. `dreamcity.tool` is `road`; `[data-tool="road"]` is `aria-pressed=true`; the matching `[data-road-level]` is pressed (a 街道 is `"1"`); `tile()` is unchanged. Screenshot `eyedropper/picked-road.png`.
- **Leave.** `press --key Escape` (or I again).
- **Proof.** The toast, the pressed tool/level, and the unchanged tile.

## Gotchas

- There is no `data-tool` for the eyedropper itself; proof is the toast plus the tool that gets selected.
- Alt+click is a one-shot in 浏览 only.
- Do not treat this as a map edit; if `tile()` changes, the click missed 吸管 and paved or built instead.
