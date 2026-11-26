# Trams

From 街区 (400 residents) the 公交 tool can lay tram track on existing 街道, 大道 and 步行商店街 (¥40 a tile, no extra land), place tram stops beside tracked roads (¥800 each), and join two or more tram stops into a tram line. Trams run along the track, stop at each station, and are counted apart from buses. A 小路 cannot take track, and tearing up a road takes its track with it (undo brings both back).

## Sub-features

- `refuse` drags 公交 → 铺轨 (`[data-transit="track"]`) over a 小路. The cost tag reads `小路太窄，铺不了轨道`, the toast reads `小路太窄，铺不了电车轨道。轨道只能铺在街道、大道和步行商店街上。`, and `sim.tracks` does not grow.
- `track` drags 铺轨 along a 街道, 大道 or 步行商店街. The cost tag reads `电车轨道 N 格 · ¥…` (¥40 a tile), `sim.tracks` grows by N, and rails appear on the road: in grey setts on a 街道, on a green median with sleepers on a 大道, with a yellow box and white stripes where the track crosses another street. A second drag over track that is all there takes it up (`拆掉 N 格轨道`).
- `stop` places a tram stop with 电车站 (`[data-transit="tramstop"]`) on a free tile beside a tracked road. The tile `kind` becomes `tramstop` and ¥800 is spent. Beside a road without track the toast reads `电车站要挨着铺了轨道的路。…`.
- `line` drafts a tram line with 线路 (`[data-transit="line"]`) by clicking tram stops. `#line-draft-text` reads `新电车线路：2 站 · …`. A bus stop clicked into a tram draft is refused (`一条线路只能连接同一种站点；渡轮请连接客运码头。`).
- `run` saves the line: `#line-list` shows `电车 1 号线` with a `电车` tag and the fare suffix ` · 月票 +¥5/段`, `sim.lines[0].mode` is `tram`, and `trams > 0` once the sim runs (`buses` stays 0).
- `teardown` clears a stretch of the tracked road with 拆除. `sim.tracks` drops by the cleared tiles; Ctrl+Z restores the road and the track.
- `layer` picking the tool opens the `公共交通` layer; tram routes use a deeper palette than bus routes.

## How to get to it (user POV)

- Toolbar 公交 (key 7), then 电车站 / 铺轨. Below 街区 those two tiles get class `locked` and the hint reads `路面电车在居民达到 400 人（街区）时解锁`.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor and `browser open` on the demo city (it is at milestone 3, 街区, so trams are unlocked). Pause with `click --selector '[data-speed="1"]'`.

- **A 小路 to refuse.** Run `look --x 124 --y 121 --zoom 1.2`, `tool --name road`, `click --selector '[data-road-level="2"]'`, `drag --from 114,116 --to 114,121`, `settled`. `tile --x 114 --y 118` has `level: 2`.
- **Refuse.** Run `tool --name transit`, `click --selector '[data-transit="track"]'`, `drag --from 114,120 --to 114,117 --peek '#cost-tag'`: the tag reads `小路太窄，铺不了轨道`; after `settled`, `eval --expr 'd => d.sim.tracks.length'` is `0`.
- **Track.** Note the money, then `drag --from 118,122 --to 144,122 --peek '#cost-tag'` and `settled`: the tag reads `电车轨道 27 格 · ¥1080`, `sim.tracks.length` is 27, and the money dropped by 1080.
- **Stops.** Clear `126,121` and `135,121` with 拆除 if a building took them. `click --selector '[data-transit="tramstop"]'`, `click-tile --x 126 --y 121`, `click-tile --x 135 --y 121`, `settled`: both tiles have `kind: "tramstop"`.
- **Line.** `click --selector '[data-transit="line"]'`, `click-tile --x 126 --y 121`, `click-tile --x 135 --y 121`: `#line-draft-text` contains `新电车线路`. `click --selector '#line-save'`, `settled`: `#line-list` contains `电车 1 号线`.
- **Run.** `click --selector '[data-speed="1"]'`, `wait --fn '() => window.dreamcity.trams > 0' --timeout 30000`, screenshot.
- **Teardown.** Pause, `tool --name erase`, `drag --from 128,122 --to 128,123`, `settled`: `sim.tracks.length` is 26. `press --key Control+z`, `settled`: 27 again and `tile --x 128 --y 122` is a road.

## Gotchas

- During fiscal austerity, construction hover and toast become `... · 紧缩中暂停新建` / `紧缩状态下暂停新建...` and hide the usual refuse strings. See [ledger, loans, and austerity](./ledger.md).
- The transit panel is tall with eight tiles (建站 / 线路 / 渡轮线路 / 专用道 / 电车站 / 铺轨 / 地铁站 / 隧道): a drag that starts under it selects page text instead of drawing. Keep drags in the upper half of the canvas.
- The demo keeps growing while it runs, so a building can take a roadside lot; clear it first.
- A tram stop needs track on the road tile right beside it (four-neighbour), not just any road.
- In a new city trams stay locked until 街区; report it as unreachable with the pop reached rather than calling `setMilestone`.
