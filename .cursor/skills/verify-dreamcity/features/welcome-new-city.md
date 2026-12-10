# Welcome and new city

A first-time visitor cannot dismiss `#welcome` (title 欢迎来到梦城) with Escape or the close button; it stays until a start button (or Enter on `#new-name`, which clicks 从一片空地开始 on 常规开局, or 开始剧本 when the 故事剧本 tab is selected) runs. A blank name is allowed and becomes 未命名街区 on 经营 / 自由建造; a 挑战 start with a blank name uses the map name instead (河心岛, 没有烟囱, …). Returning players open the same dialog as 我的城市: close is available, and they can start from empty land, pick 玩法 经营 / 自由建造 / 挑战, or load 先逛逛银杏街区. The dialog also has a **故事剧本** tab (see [story scenarios](./story-scenarios.md)). 地形 now includes **台地** as well as 平原 / 河谷 / 海湾 (see [terrain, water, and bridges](./terrain-water.md)). A new empty-land city is not bare: it starts with wild trees, flower patches and (on 平原) ponds — see [terrain, water, and bridges](./terrain-water.md). A fresh 经营 or 自由建造 empty start begins **paused** (no `[data-speed]` pressed; speed 0) until the first successful construction edit (road / zone / facility / tree / stop / lane / track / tunnel / expand, …), which auto-switches to 一倍速; a manual speed click clears that wait. 挑战 / 故事剧本 / 先逛逛银杏街区 / resumed saves keep their running clock (#348 / #362). There is no novice guide (removed in #342). Mid-play 城市提示 (带我去 / 💡 重置提示) are a separate card on the same `#guide` element; see [contextual city hints](./hints.md).

## Sub-features

- `welcome-block-dismiss` keeps the welcome dialog open until a start button runs (Escape does nothing; `#welcome-close` is hidden when there is no current city). A blank name becomes 未命名街区 on 经营 / 自由建造, or the map name on 挑战.
- `welcome-name` creates the city from the name field (Enter or primary button).
- `start-new` starts a new map (population 0, no zones; wild trees are already placed, so `dreamcity.buildings` is not 0) with 公共 → 水电站 already selected, `#guide` hidden, and the sim paused until the first successful construction edit (see `start-paused`).
- `start-paused` (#348 / #362): after 从一片空地开始 (经营 or 自由建造), no `[data-speed]` has `aria-pressed` `true` (doctor reports speed `0`; the `window.dreamcity` debug object does not expose a speed field). The first successful construction edit (for example planting a 水电站) presses `[data-speed="1"]` (一倍速); a failed refuse or a non-construction edit (taxes, rename, …) leaves it paused. Clicking a speed button (or Space) before any build clears the wait, so a later build will not auto-resume. 挑战 / 剧本 / demo starts do not wait.
- `start-demo` loads the demo street instead of empty land.

## How to get to it (user POV)

- Open Dreamcity with no prior `dreamcity.welcomed` flag (first visit).
- Choose **从一片空地开始** on the welcome / 我的城市 dialog.
- Choose **先逛逛银杏街区** for the demo.
- Open **设置 → ☰ 我的城市 · 新城市** later to start another city.
- 玩法 → 挑战 hides 地形, relabels the primary button 开始挑战, and shows the 挑战开局分享码 row (`#challenge-redeem`); see [challenge maps](./challenge-maps.md).

## Driving it with control-dreamcity

Preconditions:

- `control-dreamcity doctor` reports healthy at `http://127.0.0.1:5179/`.
- Session opened with `control-dreamcity browser open --welcome` so the welcome dialog is shown.
- No reliance on leftover IndexedDB cities (open clears the DB).

- **Blocked dismiss.** Press Escape. Run `control-dreamcity browser press --key Escape`. The `#welcome` dialog stays open (`welcomeVisible` true in a snapshot); `#welcome-close` is hidden when there is no current city.
- **Name city.** Fill the name and commit. Run `control-dreamcity browser fill --selector '#new-name' --value '晨光镇'` then `control-dreamcity browser press --key Enter`. `#welcome` closes and `browser state` shows `cityName` `晨光镇`.
- **Empty start (returning session).** Open without `--welcome`, then run `control-dreamcity browser new-city`. Population is 0 and there are no zones, but wild trees are already placed (`dreamcity.buildings` is not 0). `#guide` is hidden and `[data-service="utility"]` has `aria-pressed` `true`. No `[data-speed]` is pressed and speed is `0` until the first successful construction edit, which presses `[data-speed="1"]`.
- **Plant by the avenue.** Click the tile just north of the avenue, then the tile just south of it (`clickTile`). Each click places a 水电站 whose footprint touches the avenue (#342 snapping). The first successful plant also auto-resumes to 一倍速 (`[data-speed="1"]` pressed). The 公共 grid starts folded (`#services` hidden, `#services-toggle` reads 换设施 ▾), so both tiles are on the canvas without panning (#347).
- **Proof.** Run `control-dreamcity browser snapshot --path welcome-new-city/after-name.json` and `control-dreamcity browser screenshot --path welcome-new-city/after-name.png`. Artifacts show the named city chrome (date/money/pop) without the welcome dialog.

## Gotchas

- Without `--welcome`, init script sets `dreamcity.welcomed=1` and skips the naming dialog — correct for most features, wrong for this one. The same open pins `dreamcity.lang` to 中文 when the key is missing; see [language](./language.md).
- Until a name is committed, the in-memory default is still the demo (`openDemo()`) under the modal (`cityId` is null). `browser open --welcome` / `doctor` may report demo building/pop counts; assert `#welcome` open state and the post-name `cityName`, not those counts.
- Before the Escape check, run `wait --fn '() => document.querySelector("#welcome").open'`; in one run, a read straight after a relaunch saw the dialog still closed.
- The dialog also holds the 地形 radios (平原 / 河谷 / 海湾 / 台地, default 平原); terrain is covered in [terrain-water](./terrain-water.md).
- It also holds the 玩法 radios (经营 / 自由建造 / 挑战, default 经营); free build is covered in [free-build](./free-build.md). `new-city` sets the mode (and 挑战 map) as well as the terrain.
- `browser open` refuses while a browser from this run is alive (`browser already open`). Run `cleanup` and `launch` before `open --welcome`.
- Esc while the name field is focused may commit/blur depending on drawer state; assert `#welcome` open state, not focus.
- `new-city` clicks `#start-new` through settings. A first-visit start, or a new city started after 浏览, folds the 公共 grid. If the previous city left the grid open (`#services-toggle` still reads 收起 ▴), starting another city from 我的城市 currently keeps it open. Treat that as a product gap; the #347 proof path is first-visit / post-浏览.
- Demo start leaves a populated map — do not use it as the baseline for build-loop proofs.
- The 玩法 radios include 挑战; picking it is covered in [challenge-maps](./challenge-maps.md). `#challenge-line` appends 谁选这张图都是同一个开局，可以和朋友比谁用的月份少。 and `#start-new` becomes `开始挑战 <small>月份从今天算起</small>`.
