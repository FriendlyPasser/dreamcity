# Road levels

Roads come in four grades, shown in picker order 步行商店街, 小路, 街道, 大道. Dragging over empty ground paves; dragging over existing road upgrades or downgrades. An upgrade charges only the cost difference; a downgrade is free and does not refund. The tool hint still says 升级或降级，只收差价. 步行商店街 (¥35/格) bans cars and trucks, allows tram track, and gives along-street shops a +12% boost. Ordinary 街道 and 小路 (not 大道 or 步行商店街) stand a utility pole every third tile on one curb, wired to the next pole on that line; poles drop out under far art and in the underground view. At far zoom, 大道 read a shade darker between continuous tree belts.

## Sub-features

- `pick-level` selects 步行商店街 / 小路 / 街道 / 大道 via `[data-road-level]` (values `4`, `2`, `1`, `3` in that UI order).
- `pave-path` lays a graded road on empty tiles, including 步行商店街 (`level` 4).
- `upgrade-diff` rebuilds an existing run and charges ¥ diff only.
- `undo-level` restores the previous grade with Ctrl+Z.
- `redo-level` reapplies it with Ctrl+Y (or Ctrl/⌘+Shift+Z); the toast is 已重做铺路。

## How to get to it (user POV)

- Choose toolbar **道路**, then pick a grade tile in the context strip (步行商店街 / 小路 / 街道 / 大道).
- Drag along the grid; on existing roads the cost tag says **改建**.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser new-city`; `look --x 106 --y 121 --zoom 1.2`.
- Pause sim so upkeep cannot race money checks: click the pressed `[data-speed]` until none is pressed (`state.speed` `0`). Prefer that over `Space` — Space toggles back to the last non-zero speed and can *start* the clock.

- **Pave 小路.** Run `tool --name road`, `click --selector '[data-road-level="2"]'`, `drag --from 106,126 --to 106,118`, `settled`. `tile --x 106 --y 120` has `"level": 2`.
- **Upgrade to 大道.** Note money. Run `click --selector '[data-road-level="3"]'`, drag the same span, `settled`. Tile level is `3`; money dropped by `9 * (50 - 12)` for a 9-tile run.
- **Undo.** Run `press --key Control+z`, `settled`. Level returns to `2`.
- **Pedestrian street and redo.** `click --selector '[data-road-level="4"]'`, drag a short empty stretch, `settled`: the cost tag looks like `3 格步行商店街 · ¥105`, `tile().level` is `4`, and the toast is `新铺 3 格步行商店街，花费 ¥105`. `press --key Control+z`, `settled`: the tiles are empty and the toast is `已撤销铺路，退回 ¥105。` `press --key Control+y`, `settled`: level 4 returns and the toast is `已重做铺路。` Screenshots `road-levels/pedestrian.png`, `road-levels/redo.png`.
- **Proof.** Store before/after money and tile level JSON under `artifacts/road-levels/`; include a screenshot of the graded stretch and of 步行商店街.

## Gotchas

- Level enum: `1` 街道, `2` 小路, `3` 大道, `4` 步行商店街 (see `src/roads.ts`) — do not assume increasing id means increasing capacity; 4 is not “higher than 大道”.
- Pause before money assertions; monthly upkeep otherwise flakes CI-style proofs.
- Undo stack depth is limited; do not interleave unrelated edits when proving level undo.
