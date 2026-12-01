# Photo mode and postcards

**⎙ 拍照** in the settings drawer opens photo mode: the game UI goes away, the city pauses, and a small **写真馆** panel appears at the bottom. The player picks a time of day (此刻 / 清晨 / 正午 / 黄昏 / 夜晚), a season (当季 / 春夏秋冬), a weather (当天 / 晴 / 多云 / 小雨 / 小雪) and a frame (16:9, 4:3, 1:1, 9:16 竖); outside the frame the scene is dimmed. The panel also has the same ↶ / ↷ rotation chips as the top bar (`[data-turn]`, 向左旋转 · Q / 向右旋转 · E). Dragging pans and the wheel zooms. **存成明信片** saves a PNG to this computer: the framed scene at twice the on-screen pixel size on a cream card, with the city name, an optional 町名 line in rust under the name when the frame centre is over a block that has a saved custom name or an automatic character name (中央商店街 / 学园町 and the like), then the calendar date, residents and an optional line (≤30 characters) underneath. Live proof: after naming 银杏横丁, the 银杏街区 postcard shows that 町名 under the city name (photo-postcard/maintain-2026-11-29-postcard-named.png). Leaving (Esc or 退出) restores the speed, the season of the sim date, the day's light and weather, and the tool overlays. The sim date and the save never change.

## Sub-features

- `photo-enter`: `#shot` (text `⎙ 拍照`) adds `body.photo-mode`, shows `#photo` and `#photo-frame`, pauses (`[data-speed][aria-pressed="true"]` gone), hides grid, info layers, markers and tool hover.
- `photo-look`: `[data-photo-time|season|weather="…"]` change `dreamcity.time`, `season`, `weather` at once (`weatherMix` snaps to 1); the clock does not run while posed.
- `photo-frame`: `[data-photo-aspect="16:9|4:3|1:1|9:16"]` resizes `#photo-frame` (`dreamcity.photo.frame`) to that ratio, above the panel.
- `photo-keys`: arrows / WASD still pan and Esc leaves. Q / E and the panel's `[data-turn]` chips still rotate the camera (`dreamcity.camera.facing`). P, H, digits and Ctrl+Z do not fire their game actions. Entering the panel focuses `#photo-save`, so Space or Enter will click **存成明信片** unless focus has moved.
- `photo-postcard`: `#photo-save` downloads `城市名-明信片-建城第N年·M月D日.png` (`\ / : * ? " < > |` become `_`); toast `明信片已存到本机：… （W×H）。`; `dreamcity.photo.saved` holds the file name and pixel size.
- `photo-exit`: Esc / `#photo-exit` removes `photo-mode`, restores speed, season, time and weather; `JSON.stringify(dreamcity.sim)` equals the value before entering.

## How to get to it (user POV)

- Open 设置 (`#btn-settings`) and click **⎙ 拍照**.
- Pick a time, season, weather and frame in the 写真馆 panel; drag the map to frame the street.
- Optionally type a line, click **⎙ 存成明信片**, then leave with **退出 · Esc**.

## Driving it with control-dreamcity

Preconditions: healthy doctor; `browser open` on the demo; pause with `press --key p` so the before/after sim compare is exact. Note: the box-local `/workspace/pr-review/m17-*` scripts are not in this repo and may be missing, so the steps below use `control-dreamcity` only.

- **Before.** `eval --expr 'd => { window.__before = JSON.stringify(d.sim); return d.sim.day }'`.
- **Enter.** `click --selector '#btn-settings'`, `click --selector '#shot'`; `#photo` visible, `body.photo-mode`.
- **Look.** `click --selector '[data-photo-time="night"]'`, `'[data-photo-season="winter"]'`, `'[data-photo-weather="snow"]'`, `'[data-photo-aspect="9:16"]'`, wait ~2 s; `eval --expr 'd => [d.season, d.weather, d.night > .9, d.photo.frame]'` reads `winter`, `snow`, `true` and a 9:16 rect. Screenshot `photo-postcard/9x16-night-winter-snow.png`.
- **Postcard.** `fill --selector '#photo-note' --value '…'`; then `download --selector '#photo-save' --path photo-postcard/postcard.png` clicks 存成明信片 and writes the PNG under artifacts (it returns the file name and byte count). `dreamcity.photo.saved` gives the name and pixel size (about twice the frame plus border).
- **Exit.** `press --key Escape`; `eval --expr 'd => JSON.stringify(d.sim) === window.__before'` is `true`; season, weather, time and speed match the values read before entering.

## Gotchas

- `eval` returns a string raw on stdout and truncates very large results; save postcards with `browser download` instead.
- Photo mode follows the sim date's festival: decorations of a running festival stay even with another season picked.
- The scene background is CSS on `#scene`, not in the canvas; the postcard repaints it, so a page screenshot and the postcard differ slightly in edge colour.
- Pressing a game key while the note field has focus only types; Esc there first leaves the field, a second Esc leaves photo mode.
- With the game paused before entering, weather particles in the base game do not fade in (the weather mix only moves while running); photo mode shows its weather at once.
