# Road levels

Roads come in three grades — 街道, 小路, 大道 — picked in the tool context strip. Dragging over empty ground paves; dragging over existing road upgrades or downgrades. An upgrade charges only the cost difference; a downgrade is free and does not refund. The tool hint still says 升级或降级，只收差价.

## Sub-features

- `pick-level` selects 小路 / 街道 / 大道 via `[data-road-level]`.
- `pave-path` lays a graded road on empty tiles.
- `upgrade-diff` rebuilds an existing run and charges ¥ diff only.
- `undo-level` restores the previous grade with Ctrl+Z.

## How to get to it (user POV)

- Choose toolbar **道路**, then pick a grade tile in the context strip.
- Drag along the grid; on existing roads the cost tag says **改建**.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser new-city`; `look --x 106 --y 121 --zoom 1.2`.
- Pause sim so upkeep cannot race money checks: click the pressed `[data-speed]` until none is pressed (`state.speed` `0`). Prefer that over `Space` — Space toggles back to the last non-zero speed and can *start* the clock.

- **Pave 小路.** Run `tool --name road`, `click --selector '[data-road-level="2"]'`, `drag --from 106,126 --to 106,118`, `settled`. `tile --x 106 --y 120` has `"level": 2`.
- **Upgrade to 大道.** Note money. Run `click --selector '[data-road-level="3"]'`, drag the same span, `settled`. Tile level is `3`; money dropped by `9 * (50 - 12)` for a 9-tile run.
- **Undo.** Run `press --key Control+z`, `settled`. Level returns to `2`.
- **Proof.** Store before/after money and tile level JSON under `artifacts/road-levels/`; include a screenshot of the graded stretch.

## Gotchas

- Level enum: `1` 街道, `2` 小路, `3` 大道 (see `src/roads.ts`) — do not assume increasing id means increasing capacity.
- Pause before money assertions; monthly upkeep otherwise flakes CI-style proofs.
- Undo stack depth is limited; do not interleave unrelated edits when proving level undo.
