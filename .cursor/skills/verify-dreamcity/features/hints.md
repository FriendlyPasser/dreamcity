# Contextual city hints

After the 7-step novice guide is skipped or finished, the same `#guide` card can show one **城市提示** at a time: a short nudge about something already going on in the city, with a **带我去** (or a more specific go-label) button that opens the right tool, layer, or spot. There are eight hints, in a fixed order, and each is shown at most once until the player resets them. After a hint is dismissed (or its situation clears), the next one waits until 30 sim days have passed and 5 real minutes have elapsed since the city was loaded (`HINT_GAP_DAYS` / `HINT_QUIET_MS` vs `loadedAt`; `dreamcity.hints()` also returns `due` and `pace`). 设置 → 💡 重置提示 (`#hints-again`) clears the seen list and that spacing, so a still-due hint can return at once. The ? 操作说明 dialog (`#help` → `#help-dialog`) uses the same help copy, including the line that Q / E 旋转镜头. Hints do not appear in the demo district, or while the novice guide is still running.

## Sub-features

- `hint-card` shows `#guide` with `#guide-step` equal to 城市提示, a title in `#guide-title`, a body in `#guide-body`, and `#guide-go` visible (带我去 ›, or 去扩张 / 看食物供应 / 去建公交 / 看服务覆盖 when that is the hint).
- `hint-go` clicks `#guide-go`: the card goes away (that hint is marked seen), the promised tool / layer / expansion view / camera move happens, and a status line may read `已打开：…` or the camera is at the spot.
- `hint-skip` clicks `#guide-skip` on a city hint (the button reads 知道了, aria-label 知道了，不再提示这条): that hint is marked seen and the card hides (it does not skip the whole hint system).
- `hints-reset` clicks `#hints-again` in 设置, clears `hintPace`, and allows a still-due hint to show again immediately.
- `eight-hints` are, in order: 道路要连着城外, 可以买下旁边的地块了, 城里食物有点紧, 这条路有点堵了, 试试开通一条公交线, 道路可以直接架桥过河, 高密度住宅与服务容量, 工坊烟尘吹到住宅了.

## How to get to it (user POV)

- Play a usual (non-demo) city after skipping or finishing 新手引导, until one of the eight situations is true.
- Click **带我去 ›** (or the specific go-label), or **知道了** to dismiss just that hint.
- 设置 → 💡 重置提示 to see a due hint again.
- 设置 → ✎ 新手引导 is the 7-step guide, not these hints — see [welcome and new city](./welcome-new-city.md).

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; a usual city, not the demo, with the novice guide already skipped or finished (`sim.tutorial` is `< 0` or past the last step). Analysis must be ready (`dreamcity.worker.snapshots > 0`).

- **No hint on a fresh empty city.** After `browser new-city` and `#guide-skip`, `#guide` stays hidden: a new map has a road to the edge, the river on 河谷 sits on unbought land, and there are no residents yet, so none of the eight situations is due.
- **Outside connection.** The hint is due only when a zoned empty lot is blocked as `outside`, or a home is on a disconnected network (`dueHints` in `src/hints.ts` via `growthBlockers` / `disconnectedHome`). Cutting the starting avenue on a still-unzoned empty map is not enough — `#guide` stays hidden. In that usual city, first place a 水电站, keep a road to a small 住宅区 (the [build-utility-road-zone](./build-utility-road-zone.md) loop is enough), then erase the avenue where it leaves the open land toward the map edge (on the default map, around x 150–180, y 127–128; also check the west exit if one remains). After analysis updates (a short run at speed 1 is enough; do not leave it running for years), `#guide` is visible, `#guide-step` is 城市提示, `#guide-title` is 道路要连着城外, `#guide-go` reads 带我去 ›, and `#guide-skip` reads 知道了.
- **Go.** `click --selector '#guide-go'`. The card hides (`#guide[hidden]`; the card has enter/exit motion), that hint is marked seen, the 道路 tool is selected, the camera pans, and `#toast` reads `已定位：不通城外的街区`. If another hint is already in `hints().due`, `#guide` stays hidden until the 30-day / 5-minute gap (`hints().pace`).
- **Reset.** `click --selector '#btn-settings'`, then `click --selector '#hints-again'`. Toast reads `已重置城市提示：接下来遇到相关情况会重新提醒。` Close settings. If the road is still cut, the same 城市提示 returns immediately (reset also clears the spacing).
- **Proof.** `screenshot --path hints/outside.png` with the 城市提示 card visible; capture `#guide-title` and `#guide-go` with `eval`.

## Gotchas

- A 城市小事 waiting for a choice (`sim.pendingEvent`), an open `<dialog>`, photo mode, a celebration, or the 扩张地图 view all hide the hint card until that is cleared. The last title may still sit in the hidden `#guide` element; `dreamcity.hints().active` is the real signal.
- `browser open` on the demo (银杏街区) never shows these hints. Always use `new-city` (or a saved usual city).
- While `sim.tutorial` is 0…6 the card is the novice guide, not a city hint. Skip or finish it first. `#guide-skip` means two different things: on the novice guide it is 跳过 and dismisses the whole tutorial; on a city hint it is 知道了 and only marks that one hint seen.
- Only one hint is shown at a time, in priority order. A city that is also short of food and missing a bridge will show the earlier one first (道路要连着城外, then 扩张, then 食物, …, then 架桥).
- Go-labels are not always 带我去: 扩张 uses 去扩张, food uses 看食物供应, buses 去建公交, high-rise 看服务覆盖.
- An empty, unzoned city with the avenue cut will not show 道路要连着城外. `growthBlockers` only marks empty *zoned* lots, and `disconnectedHome` needs a home. Zone (or wait for a house) before treating a missing card as a product gap.
- `#help` (操作说明) shares copy with these hints but is a different dialog (`#help-dialog`). Do not treat it as a hint card. The foot of that dialog also names 触屏双指捏合缩放, 按住 X 透视高楼, and Ctrl+Y 或 Ctrl/⌘+Shift+Z 重做, and the 道路与城外连接 paragraph names 步行商店街（¥35/格）可铺电车轨道. `click --selector '#help'` and read those lines; screenshot `hints/help.png`.
