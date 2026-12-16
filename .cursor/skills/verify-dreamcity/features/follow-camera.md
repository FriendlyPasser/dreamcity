# Follow camera

In **浏览**, clicking a visible tram, ferry, bus, resident, truck, or 消防车 / 警车 / 救护车 starts follow-cam. `#follow-card` shows **跟拍漫游** and a subject line (for example `12:33 · 货车 · 去程 · 运送货物`) plus **退出跟拍 Esc**. Escape, a drag-pan, or a wheel zoom exits and restores the tool hint.

## Sub-features

- `start` with tool `select`: click a mover; `#follow-card` is unhidden; `#tool-context-head` / `#tool-hint` hide.
- `track`: the camera follows the subject while the sim runs.
- `exit`: Escape, drag, or wheel hides the card and brings the hint back. Changing tool, opening underground / 扩张地图 / 吸管 / 拍照, or hide-UI also stops follow.
- `subjects`: bus, tram, ferry, truck or garbage truck, shopping cars, and walkers. A truck or garbage truck says which leg it is on (#369): `货车 · 去程 · 运送货物` / `货车 · 回程`, `垃圾车 · 去程 · 收运垃圾` / `垃圾车 · 回程`; the label switches when the truck turns back. A car or walker on a shopping trip (#354) reads `家 → <shop name>` (for example `家 → 温泉汤屋`). Since #389 emergency vehicles can be followed too: `消防车` / `警车` / `救护车` plus `赶往现场`, `正在处理` (waiting at the scene) or `回程` (for example `04:59 · 消防车 · 赶往现场`); follow ends by itself when the vehicle returns to its station. See [incidents and emergency response](./incidents.md).

## How to get to it (user POV)

- Choose toolbar **浏览**. Click a vehicle or a pedestrian on the canvas.
- Press Esc, or drag/zoom, to leave.

## Driving it with control-dreamcity

Preconditions: healthy doctor; the demo (银杏街区) or any city with moving vehicles. Pause so the sprite stays put while you aim. `tool --name select`.

- **Aim.** `eval --expr` a `vehicleSpots` entry (kind `truck` / `bus` / `emergency` / …) and `screenOf(v.x-0.5, v.y-0.5)`, then subtract a small upward offset (`8 * camera.zoom`) so the click hits the sprite, not only the tile centre. `look` near that tile at zoom ≥ 1.4.
- **Start.** `click-xy --x X --y Y` at those CSS pixels. `#follow-card` is visible and contains 跟拍漫游 and the subject (on the demo, a truck reads `货车 · 去程 · 运送货物` or `货车 · 回程`, and shopping cars read `家 → <shop>`). Screenshot `follow-camera/follow.png`.
- **Exit.** `press --key Escape`. The card is hidden; `#tool-hint` returns to `拖动探索 · 点击车辆或行人跟拍 · I 或 Alt＋点击拾取工具`.
- **Proof.** The card text and the two visibility reads. A plain `click-tile` on the integer tile often misses the sprite.

## Gotchas

- `vehicleSpots` is an e2e/`?e2e` aiming hook, not the user action. The proof is the canvas click and `#follow-card`.
- Clicking a building in 浏览 still opens the lot card; follow only starts when the click hits a mover.
- A paused city is easier to aim at; unpause if you also want the camera to travel.
