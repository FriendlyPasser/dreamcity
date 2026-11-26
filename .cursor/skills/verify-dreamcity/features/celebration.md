# Milestone celebration

When the city passes a milestone (小村, 小镇, 街区, … through 港湾都市 at 15,000 and 梦之都 at 28,000) the banner rises as before, and on top: fireworks and confetti over the screen, every lit window in the city flashes twice and the bunting brightens and waves, and the camera slowly pulls out to show the whole built-up area, holds there, then glides back to exactly where the player was. About 5 seconds in all. A goal reached, a landmark built, a festival opening and a 挑战 completed get a small version: one burst, confetti and a softer flash, no camera move. Any click, wheel or key skips it; the camera is back at once. With **prefers-reduced-motion** there is no celebration at all, only the banner (and its sound). Presentation only: nothing reaches the sim or the save.

The milestone's album picture ([Growth album](./album.md)) is taken when the pull-out ends (the camera is holding on the whole city), so its one-off render cost does not stutter the move. Without a camera move it is taken on the next frame, as before.

## Sub-features

- `celebration-big`: `dreamcity.celebration` goes `phase` `out` → `hold` → `back` → `party` → `null`; `moving` is true during the first three; `camera` at the end equals `camera` before, exactly. `#banner-skip` (「点一下或按任意键跳过」) shows while the camera moves.
- `celebration-flash`: `celebration.glow` pulses 0 → ~1 → 0 twice in 2.4 s; in daytime the city's window sprites appear for the flash (`dreamcity.lit > 0`) and go again after. Bunting brightens toward its daytime colour and waves at every zoom while `glow > 0`; `celebration.flags` is the number of visible flags during the flash (0 otherwise).
- `celebration-skip`: `pointerdown` anywhere, `wheel` or a key → `active` false, `skipped` +1, camera home, particles 0. A click on the map during the camera move is swallowed (no building card, no tool action). Esc only skips.
- `celebration-small`: goal / landmark / festival opening → `size` `small`, `moving` false, camera unchanged.
- `celebration-still`: `celebration.still` says why the last one kept the camera still: `small`, `reduced`, `e2e` (`?e2e` without `?celebrate`), `empty` (no buildings), `photo`, `expand`, `drag`, `dialog`; empty string = it moved.
- `celebration-album`: the milestone's `album.shots` goes up during `hold` (or the next frame when the camera stays still); `celebration.albumDue` is the number of pictures waiting.

## How to get to it (user POV)

- Grow a city past a milestone (a new guided city reaches 小村 at 50 residents) and leave the mouse alone for 5 seconds.
- Click anywhere, scroll or press a key to skip.
- Turn on the OS "reduce motion" setting: only the banner appears.

## Driving it with control-dreamcity

Preconditions: healthy doctor. **`browser open --query "?celebrate"`**: the harness always adds `?e2e`, which turns the camera move off (tests click tiles through it); `?celebrate` turns it back on. Note: the box-local `/workspace/pr-review/m17-*` scripts are not in this repo and may be missing, so the steps below use `control-dreamcity` only.

- **Big.** Grow to 小村 as in [album.md](./album.md); `wait --fn '() => window.dreamcity.celebration.phase === "out"'`, then `"hold"`, then `"party"`; screenshot each. Do not click, drag or press anything meanwhile: it skips.
- **Skip.** At the next milestone, `wait --fn '() => window.dreamcity.celebration.moving'`, `click-tile`; `celebration.active` false, `#building-card` hidden, camera back.
- **On demand.** `eval --expr 'd => d.party("big")'` (or `"small"`) starts one without a milestone: test hook, no banner, no album picture.
- **Dense-city cost (box-local, optional).** `/workspace/pr-review/m17-celeb-perf.sh` (port 5198), when present, measures frame times idle, during a big and a small one, and after.

## Gotchas

- Harness commands that click, drag or press keys skip a running celebration (goals reached during the guided build start small ones). Wait for the one you want before acting.
- Several milestones passed in one step get one celebration and all their pictures.
- A milestone during a small celebration upgrades it; a small one during a milestone only adds sparkle.
- Switching city cancels a celebration and drops pictures not yet taken.
- With the 拍照 mode, the 扩张地图 view, a dialog open or the mouse held down, the milestone celebration keeps the camera still (`still` tells which).
