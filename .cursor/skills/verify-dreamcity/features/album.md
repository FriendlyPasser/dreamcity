# Growth album

Every time the city reaches a milestone (小村, 小镇, 街区, … through 港湾都市 at 15,000 and 梦之都 at 28,000), the game takes a small picture (360×225) from a fixed camera: the centre of the built-up area at zoom 0.5, in that day's season and light. The player's own view does not move. In **我的城市** each city has a **相册** button; it opens a dialog with the pictures in milestone order, captioned with the milestone, date and residents, and for the city being played one more dashed **现在** picture (not stored). **导出拼图** saves them as one PNG sheet. Pictures live in this browser's IndexedDB beside the city, never in the save; deleting a city deletes its pictures. Settings has **导出时带上成长相册**: when ticked, the exported city file carries the album and importing it gives the new city the same pictures.

## Sub-features

- `album-shot`: at a milestone `dreamcity.album.shots` goes up by one per milestone passed; `dreamcity.camera` is the same before and after.
- `album-store`: IndexedDB key `album:<cityId>` holds the pictures; at most 12, each ≤ 64 KB; one per milestone level.
- `album-dialog`: `#city-list li[data-city] [data-album]` opens `#album-dialog`; `#album-list li` one per picture, `li.now` last for the current city; `#album-note` is a short count (`⎙ N 张 · first → 现在`) or `还没有里程碑照片 · 现在` when the current city has no milestone shots, with the full sentence as its `title`.
- `album-collage`: `#album-export` downloads `城市名-成长相册.png`; toast `成长相册拼图已存到本机：…（W×H）。`.
- `timelapse`: each 3 月 1 日 also stores an annual frame in IndexedDB `timelapse:<cityId>` (max 60, 480×300). `#album-timelapse` toggles **▶ 延时回放** / **里程碑照片**. The empty copy is `还没有年度照片，每年 3 月 1 日起会自动拍一张。` Play/seek are disabled until there are at least two yearly frames (`#timelapse-play` ▶ 播放 / Ⅱ 暂停, `#timelapse-seek` 回放进度, `#timelapse-speed` default 4 帧/秒). In replay, `#album-export` relabels to **导出成长对比长图** (file `城市名-成长对比.png`, toast `成长对比长图已存到本机：…`). Yearly frames are not written into the exported city file.
- `album-file`: `#export-album` checked → exported JSON has `album`; unchecked → no `album` key. Import of such a file: toast `相册 N 张也一起导入了。` (full stop included).
- `album-delete`: deleting a city in 我的城市 removes `album:<id>` and `timelapse:<id>`; other cities keep theirs.

## How to get to it (user POV)

- Grow a city past a milestone (a new guided city reaches 小村 at 50 residents).
- Open 设置 → **☰ 我的城市 · 新城市**, click **相册** beside the city.
- Click **⎙ 导出拼图**; close with **合上相册**.
- In 设置, tick **导出时带上成长相册** before **⇪ 导出** to carry the album in the file.

## Driving it with control-dreamcity

Preconditions: healthy doctor; `browser open`; `browser new-city`. Note: the box-local `/workspace/pr-review/m17-*` scripts are not in this repo and may be missing, so the steps below use `control-dreamcity` only.

- **Grow to 小村.** `look --x 106 --y 116 --zoom 1` first so every drag end is on screen (an off-screen end still returns `ok` but zones nothing). Utility at 100,125; road `drag --from 106,126 --to 106,106`; `zoneR` 107,106→109,126 and 103,106→105,114; `zoneC` 103,116→105,122; `tool --name select`; `click --selector '[data-speed="3"]'`; `wait --fn '() => window.dreamcity.album.shots >= 1' --timeout 300000` (about 1–3 min on a loaded box). The banner reads 小村; `camera` unchanged.
- **Album.** Pause (`press --key p`), `click --selector '#btn-settings'`, `'#cities'`, `'#city-list li.current [data-album]'`; `#album-list li` has 小村 then 现在 (a city with no milestone shots still shows 现在, and `#album-note` is `还没有里程碑照片 · 现在`). Screenshot `album/album-dialog.png`.
- **Timelapse empty.** `click --selector '#album-timelapse'`: the button reads 里程碑照片; `#timelapse-empty` is `还没有年度照片，每年 3 月 1 日起会自动拍一张。`; `#album-export` reads 导出成长对比长图; `#timelapse-play` is disabled. Screenshot `album/timelapse-empty.png`. Click `#album-timelapse` again to return to milestone photos.
- **Collage.** From the milestone view, `download --selector '#album-export' --path album/collage.png` writes `城市名-成长相册.png`; `#toast` reads `成长相册拼图已存到本机：…（W×H）。`.
- **Dense-city cost (box-local, optional).** `/workspace/pr-review/m17-album-perf.sh` (port 5198), when present, calls the `albumNow()` hook five times on the dense city and reads frame times before / after.

## Gotchas

- A city becomes a 我的城市 entry only after its first auto-save, a moment after boot or creation. A milestone before that (only possible through test hooks) has no city id and takes no picture.
- `setMilestone` is a test hook: lowering it makes the next day pass the milestones again, which does take pictures. Do not use it as proof of play.
- A struggling city can lose residents after a milestone; the picture stays (one per level, the first time counts).
- The stress-test city is not in 我的城市, so it has no album button; use `albumNow()` there.
- The outside-the-map background in a picture is the scene colour under the day's tint, so winter or rain pictures have a grey border area.
