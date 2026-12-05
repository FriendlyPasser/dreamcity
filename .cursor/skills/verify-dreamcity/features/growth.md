# Growth touches

Small moments while the city grows (#83 part 5). A new non-home building rises from the ground, overshoots to about 106 % at the landing, dips a little and settles at full height (rise time = one sim day, 250–1000 ms, then a quarter more to settle). A newly grown home instead uses a 420 ms ground-anchored eased scale from about 0.82 to 1, with no overshoot; dust still puffs when it lands. Where it lands, a few puffs of dust drift out along its front edges. A new shop's signs (board, round, arch, blade and the tall corner sign) light up with two soft pulses and a small sparkle. A tree sways a few damped swings (about 1.4 s) when it is planted with the 树木 tool or grows in. Presentation only: nothing reaches the sim or the save. Hand-placed facilities and other edits also rise and land (the snapshot is taken before `applyEdit`), including while the sim is paused; dragged roads appear cell by cell in about 300 ms, zones in about 180 ms. Erasing a building sinks and fades for about 300 ms with landing dust at its feet; a tree can also fall (sprite skew). A season change crossfades over two to three sim days (trees by hash, ground and snow on a front); pause or 拍照 snaps to the new season at once. With **prefers-reduced-motion** none of it runs: new buildings appear at full height, demolish is instant, and seasons snap.

Dust, flashes and sways are capped (90 puffs, 16 flashes, 40 swaying trees); past a cap the touch is skipped (`growth.skipped`). Landing dust and shop flashes are not started when zoomed out below 0.45 (too small to see). The album picture hides the dust layer.

## Sub-features

- `growth-settle`: `dreamcity.growth.rising` is the number of buildings still rising / settling; it goes back to 0. `landings` counts buildings that touched down.
- `growth-dust`: `growth.puffs` > 0 for about half a second after a landing, ≤ 90.
- `growth-sign`: `growth.flashes` > 0 after a shop lands, ≤ 16; `flashed` counts them.
- `growth-sway`: `growth.sways` > 0 for ~1.4 s after a tree is planted; `swayed` counts them, `maxLean` is the largest lean applied to a sprite (radians, ~0.1).
- `growth-reduced`: with reduced motion, `rising`, `puffs`, `flashes`, `sways` stay 0 and `regrow` returns 0; demolish and season also snap (`cityMotion.departing` stays 0).
- `demolish-sink`: after a real 拆除 (`tool --name erase` + `click-tile`), `cityMotion.departing` is 1 for about 300 ms and `departingPose(id)` shows falling alpha (trees also skew). When `departing` returns to 0, `departingPose(id)` is null and the tile has no building — the sprite must not linger. The toast is 拆除完成。
- `edit-reveal`: a dragged road or zone appears tile by tile (`cityMotion.revealing` > 0 mid-drag or just after).
- `season-mix`: after a season boundary with the clock running, `cityMotion.season` has `from`, `to` and `progress` until it completes; pause or 写真馆 season snaps.

## How to get to it (user POV)

- Zone a street in a new city and play at ▶▶▶ zoomed in: buildings pop up and settle, shops flash their signs.
- Pick 树木 → 银杏树 and click a free tile: the tree sways.

## Driving it with control-dreamcity

Preconditions: healthy doctor; `browser open`; `browser new-city`; pause, then `look --x 106 --y 116 --zoom 1` (landing dust and shop flashes start only at zoom ≥ 0.45; a 树木-tool 银杏树 still sways at any zoom).

- **Counters (control-dreamcity).** The `growth` counters `landings`, `flashed`, `swayed` and `maxLean` only go up, so the CLI can read them after the fact. On a new city: `tool --name tree`, `click --selector '[data-green="-1"]'`, `click-tile` a free lot; `eval --expr 'd => JSON.stringify(d.growth)'` shows `swayed` +1 and `maxLean` about 0.1. Grow the city (see [album.md](./album.md)) and read it again: `landings` and `flashed` (after a shop) went up, `rising` / `puffs` / `flashes` / `sways` are back to 0.
- **Frame-level (box-local, optional).** `/workspace/pr-review/m17-growth.sh` (port 5197, under `flock /workspace/pr-review/.harness.lock`): guided new city, zoom 1.6, ▶▶▶; `m17-growth-shots.mjs` screenshots the first frame with a rising building, dust and a sign flash over CDP; `m17-growth-tree.mjs` plants a tree with a real click; `m17-growth-reduced.mjs` emulates reduced motion and checks nothing moves while the city keeps growing.
- **On demand.** `eval --expr 'd => d.regrow(200, 40)'`: the first 200 visible buildings rise again and 40 visible trees sway (test hook, picture only; 0 with reduced motion).
- **Dense-city cost (box-local, optional).** `/workspace/pr-review/m17-growth-perf.sh <worktree> <label>` (port 5198): idle frame times, then four bursts of `regrow(200, 40)`.

## Gotchas

- The CLI is too slow to catch a 1.4 s sway or a half-second puff; read the cumulative counters, or use the box-local CDP scripts (`polling: 'raf'`) when present.
- `emulateMedia` over CDP lasts only while that connection is open.
- Hand-placed facilities now also rise and land, even while paused. A tree placed by hand still sways. The CLI is also too slow to catch a 300 ms demolish sink — poll `cityMotion.departing` / `departingPose` over CDP, or read the toast 拆除完成 after the fact.
