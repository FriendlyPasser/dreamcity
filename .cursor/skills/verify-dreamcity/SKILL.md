---
name: verify-dreamcity
description: "Drive the Dreamcity (梦城) web city-builder through its real Vite UI with Playwright/CDP: launch, doctor, exercise mapped features, capture evidence. Use whenever verifying Dreamcity user-facing behavior, before claiming a UI fix works, or during /maintain-verification-skill."
---

# Verify Dreamcity

Agent-facing harness for **Dreamcity** (梦城): a Vite + TypeScript + PixiJS isometric city builder. Primary surface is the **browser UI** at a local Vite URL. Secondary surfaces (Tauri desktop, Node unit tests, `npm run perf`) are out of scope for this skill unless a feature file says otherwise.

Never drive an instance you did not start. Never kill by process name — only the PIDs recorded by `launch` / `browser open`.

## Launch

From the repo root (`FriendlyPasser/dreamcity`). Node.js 26.x LTS is required (see `.node-version`); if `node -v` is not 26.x, run `nvm install 26 && nvm use 26` first.

```bash
# One-time per machine
npm ci
npx playwright install chromium   # Linux clean box: add --with-deps

export PATH="$PWD/.cursor/skills/verify-dreamcity/bin:$PATH"
# Optional overrides:
#   DREAMCITY_ROOT, DREAMCITY_VERIFY_RUN, DREAMCITY_VERIFY_PORT (default 5179),
#   DREAMCITY_VERIFY_CDP (default 9229), DREAMCITY_VERIFY_ARTIFACTS

control-dreamcity cleanup          # clear a stranded prior run
control-dreamcity launch           # build + vite preview on 127.0.0.1:5179
# Faster iteration (HMR, no production build):
# control-dreamcity launch --mode dev
```

**Ready means:** `launch` printed `"ok": true` and `curl -sf http://127.0.0.1:5179/` returns 200. That is process-ready only. **Usable** means a browser session has `window.dreamcity.worker.snapshots > 0` (first sim snapshot applied). Open the browser next:

```bash
control-dreamcity browser open           # skips welcome; clears IndexedDB; ?e2e
# First-visit / naming flows:
control-dreamcity browser open --welcome
```

`browser open --welcome` returns only after `#welcome` is open. The dialog opens a moment after the first snapshot, so a key pressed before that tests nothing.

Default port **5179** (not the app's 5173 / e2e 4173) so verification does not collide with a developer's `npm run dev` or `npm run test:e2e`. Different port ⇒ different origin ⇒ isolated IndexedDB.

Teardown: `control-dreamcity cleanup` (see Cleanup).

## Doctor

```bash
control-dreamcity doctor
```

Exit 0 only when: Vite PID alive, HTTP 200 at the recorded URL, and (if a browser was opened) `dreamcity.ready === true` with snapshots > 0. Printout includes `rev`, `mode`, money/pop/day/cityName. Run doctor before the first drive, after any failed drive, and whenever the UI looks wedged.

## Drive

Harness: **`control-dreamcity browser …`** reconnects over CDP to the Chromium started by `browser open`. Prefer stable handles from this repo:

| Handle | Meaning |
| --- | --- |
| `[data-tool="road"]` etc. | Toolbar tools: `select` `road` `zoneR` `zoneC` `zoneI` `service` `transit` `tree` `erase`. Re-clicking the active tool (or its 1-9 key) closes its panel and returns to 浏览 / `select`. |
| `#auto-build` `#auto-build-note` `#auto-build-strategy` | Construction-toolbar 自动建设 / 停止自动建设 (`aria-pressed`), its 11px status note, and 自动建设策略 (`standard` 标准混建 / `green` 留绿建园 / `low-medium` 优先中低密). While on, a day may also adjust books, place facilities or transit, expand, or build a bridge |
| `[data-speed="1\|2\|3"]` | Speed; pressed speed is paused when clicked again → `aria-pressed` of none / `0` via state |
| `[data-facility-group="services\|culture\|energy\|garbage"]` `[data-service="utility"]` `#services-toggle` etc. | The grid is open only after switching to 公共 from the toolbar or `#services-toggle` (换设施 ▾ / 收起 ▴); picking a tile folds it (#347). Public facility groups (公共服务 / 文化 / 清洁能源 / 垃圾) and tiles (水电站; 文化: `shrine` / `bathhouse` / `community`; 清洁能源: `solar` / `windmill`; 大型 · 客运 also 货运站 / 码头: `depot` / `dock`, 火车站 / 客运码头 / 大学 / 地方小机场: `station` / `pier` / `university` / `airport`) |
| `[data-road-level="1\|2\|3\|4"]` | 街道 / 小路 / 大道 / 步行商店街 (`4`) |
| `[data-density]` / `[data-industry]` | Residential / industry sub-types (林场 is `[data-industry="9"]`) |
| `[data-green="-1\|0\|1\|2"]` | 树木 tool options: 银杏树 / 花坛 / 小广场 / 喷泉 |
| `[data-transit="stop\|line\|lane\|tramstop\|track\|ferry\|metrostation\|tunnel"]` `#line-save` `#line-list` `[data-line-del="N"]` `[data-line-veh]` | Bus / tram / metro stops, lines, bus lanes, tram track, tunnels, ferry lines, per-line vehicles |
| `#underground` / key `u`, `dreamcity.metros` | Underground view toggle (`aria-pressed`); metro train count, not proof of real riders |
| `#tourists` `#rail-bus` `#guide-skip` `#import-file` | `#tourists` sits under `#rail-jobs`: `岗位`, or two lines `岗位` / `游客 N` (no `/天`; meaning is in `title`). `#rail-bus` is actual commuter ridership tooltip; `#guide-skip` dismisses the current city hint; `#import-file` imports a fixture through the save-file UI |
| `input[name="new-preset"][value="plain\|valley\|bay\|terrace"]` | 地形 radios in the 新城市 dialog (台地 is `terrace`) |
| `#regular-tab` `#scenario-tab` `input[name="new-scenario"]` `#start-scenario` `#open-scenario` `#scenario-dialog` | 常规开局 / 故事剧本 in the 新城市 dialog; in-city 剧本 n/2 chip |
| `input[name="new-mode"][value="build\|free\|challenge"]` `#go-free` | 玩法 radios (经营 / 自由建造 / 挑战) in the 新城市 dialog; convert-to-free in settings |
| `input[name="new-challenge"][value="island\|nosmoke\|shoestring\|coast\|buses"]` `#challenge-row` `#challenge-line` `#challenge-note` `#challenge-redeem` `#challenge-code` `#use-challenge-code` `#challenge-share` `#challenge-share-code` `#copy-challenge-code` `.stamp` | 挑战 map picker and its line; 挑战开局分享码 (welcome redeem / 设置 copy); the challenge note in settings; the seal in 我的城市 |
| `#expand-open` `#expand-note` `#expand-bar` `#expand-text` `#expand-done` | Map expansion (in settings) |
| `#cost-tag` `#toast` `#confirm-dialog` `#confirm-choices button` | Hover/drag preview, status line, confirms |
| `#btn-settings` `#cities` `#start-new` `#start-demo` `#hints-again` `#guide-go` | Settings → 我的城市 → new / demo; 城市提示 |
| `#hud-money` `#drawer-finance` `#funding-policies` `[data-funding]` `#tax-split-r` `#tax-split-i` `#installment-plans` `#installment-option` `#installment-toggle` `#drawer-settings` `#open-ledger` `#open-services` `#open-treasury` `#ledger-dialog` `#pop-dialog` `#pop-yearbook` `#service-dialog` | Finance / settings drawers; 补贴与经费; tax splits; 12-month installments; 账本 / 人口 (含年度小结 charts) / 服务 dialogs |
| `#rail-food` `#industry-dialog` `.ind-row[data-chain]` `.ind-node[data-stage]` `.ind-band[data-flow]` `.ind-short[data-reason]` `.ind-stages` `.ind-detail` | 产业 panel: quantity-scaled flow cards, icon-only stage nodes, 工序图例, `.ind-detail` amounts, supply-layer stations and bottleneck icons |
| `.layer-btn[data-info="layer:police"]` `.layer-btn[data-info="layer:age"]` `.layer-btn[data-info="layer:wealth"]` `.layer-btn[data-info="layer:health"]` `#layer-picker` `#layer-return` `#work-access-legend` `#rail-jobs` `#jobs` `#ms-count` `#rail-power` `.top-problem` `details.card-more` `[data-raw-delivery]` | Coverage layers (年龄结构, 富裕程度 and 健康 in the two-column `.rail-layers` grid; 中学覆盖 / 图书馆覆盖 / 当前就业可达性 are not on the rail but are in `#layer-picker`); legend 返回普通地图; `#rail-jobs` opens 人口 (tooltip is `jobsTip`: 居民 / 劳动力 / 岗位供给 / 实际就业 / 待业; `#jobs` is the job count only; `#ms-count` is `→ {next.pop}`); `#rail-power` opens 服务. On a zoned building card: `.top-problem`, closed `details.card-more` (详情), and 工坊/科技园 `[data-raw-delivery]` |
| `.top-actions [data-turn]` / keys `q` `e` | Four-way isometric camera rotation; proof is `dreamcity.camera.facing` |
| `#lang` | 设置 → 语言 (中文 / 日本語 / English); changing it reloads the page |
| `#follow-card` | 跟拍漫游 / 退出跟拍 Esc |
| `#district-card` `#district-name` | 町名 on a building card in a characterful block |
| `#album-timelapse` `#timelapse` `#timelapse-play` `#timelapse-seek` `#timelapse-speed` | 相册 → 延时回放 |
| `#sound` `#volume` `#music-volume` `#effects-volume` | Mute and the three volume sliders in 设置 |
| `#daynight` | ☾ 昼夜交替 / ☀ 一直白天 |
| keys `i`, hold `x`, `Ctrl+Y` | 吸管; 透视高楼 (hold X); redo (also Ctrl/⌘+Shift+Z) |
| `#hide-ui` / key `h` | Hide chrome |
| `window.dreamcity` | Read-only test hooks: `look` `screenOf` `tile` (incl. `water` / `open` / `wealth` / `savings` / `step`) `land()` (`preset` `water` `terrace` `open[]` `expandView`) `list` (incl. `wealth`) `sim` (incl. `scenario` / `scenarioStage` / `districtNames`) `worker` `buses` `trams` `camera` (incl. `facing`, omitted until the first turn) `cameraMotion` `locate` `cityMotion` `departingPose` `soundscape` `night` `nightFx` `xray` `vehicleSpots`. `setMilestone` / `edit` are e2e setters, not proof paths (`queueEvent` was removed with 城市小事) |

Common sequence:

```bash
control-dreamcity doctor
control-dreamcity browser new-city
control-dreamcity browser look --x 106 --y 121 --zoom 1.2
control-dreamcity browser tool --name service
control-dreamcity browser click --selector '[data-service="utility"]'
control-dreamcity browser click-tile --x 100 --y 125
control-dreamcity browser settled
control-dreamcity browser tool --name road
control-dreamcity browser drag --from 106,126 --to 106,115
control-dreamcity browser settled
control-dreamcity browser state
control-dreamcity browser tile --x 106 --y 118
```

Extra drive options:

- `browser look` snaps the camera immediately (it calls `finishCamera('takeover')` and does not fly). To prove a locate flight, call `dreamcity.locate` with a full Spot, or click 带我去 / 最缺 / a HUD 无水电 or 空置 chip, then read `dreamcity.cameraMotion.flying`. After Q / E, wait until `cameraMotion.turning` is false before asserting `camera.facing`.

- `browser open [--welcome] [--lang zh|ja|en] [--query]` pins `dreamcity.lang` to 中文 when the key is missing (pass `--lang ja` or `--lang en` to start in 日本語 or English). A language switch reloads the page and is not overwritten.
- `browser new-city [--preset plain|valley|bay|terrace] [--mode build|free|challenge] [--challenge island|nosmoke|shoestring|coast|buses]` always sets the 玩法 radio (default 经营) and then the 地形 radio (default 平原, including 台地) or, for 挑战, the 地图 radio (default 河心岛), because they keep their last choice in the page session. It returns the resulting `preset`, `mode` and `challenge`. If `#welcome` is already open (`browser open --welcome`), this command uses that dialog and does not click 设置. `--scenario smoke|islands|academy|spring|harbor` instead opens 故事剧本, starts that script, and returns `scenario`, `pop` and `mode: "scenario"` (do not combine it with `--mode` / `--preset` / `--challenge`).
- `browser fill --selector S --value V` types into an input. An empty `--value ''` is a real empty string (for example clearing 町名 before 保存町名); the CLI must not coerce it to the boolean `true`.
- `browser click-xy --x --y` clicks CSS pixels (needed to hit a follow-cam sprite; derive them from `vehicleSpots` + `screenOf`).
- `browser hover --x X --y Y [--peek '#cost-tag']` moves the mouse onto a tile and returns the element's text (the hover cost or refusal tag).
- `browser drag … --peek '#cost-tag'` reads the tag while the button is still down, before release.
- `--audio` on `drag` / `click-tile` counts the Web Audio nodes created by the action through CDP (read-only). The error cue is `Oscillator: 2, AudioBufferSource: 0`, the zone cue is `1 / 1`, and a silent no-op is all zeros. Keep the sim paused while measuring.
- `browser download --selector S --path P` clicks a button that saves a file (postcard, album collage) and writes that file under artifacts instead of the browser's downloads; it returns the file name and byte count.
- `browser viewport --width W --height H` resizes the page (layout checks at 1280×800, 960×600, 390×844); `browser open` puts it back to 1440×900.
- `browser wait --fn` accepts either an expression or a `() => …` function and polls until it is truthy.

`browser tool --name X` selects tool X (idempotent). After dismiss-by-toggle, a second click on the already-active tool returns to 浏览; this command will not click again and will not hang. To prove the toggle, `browser click --selector '[data-tool="X"]'` (or press the number key) while X is already active. For 公共, this command also opens the facility grid: if the grid is folded (new-city preselect, a prior pick, 带我去, or 吸管 — `#services-toggle` reads 换设施 ▾), it clicks the toggle and waits until `#services` is visible, matching the e2e `game.tool('service')` helper. To place the preselected 水电站 without opening the grid, do not call `tool --name service`; just `click-tile` (see [welcome-new-city](features/welcome-new-city.md)).

Follow the feature file under `features/` for the journey you are proving. Recipes act through the real canvas and DOM — do not call internal setters to fake a completed user action (hooks like `look` / `screenOf` are camera/read helpers only). Panels, cards and `#guide` use enter/exit motion: assert the `hidden` attribute (not on-screen visibility mid-exit), and do not click a control that is leaving.

## Evidence

Named location (survives cleanup):

```
.cursor/skills/verify-dreamcity/artifacts/
```

Override with `DREAMCITY_VERIFY_ARTIFACTS`. Capture **action + resulting state**:

```bash
control-dreamcity browser screenshot --path build-utility-road-zone/after-road.png
control-dreamcity browser snapshot --path build-utility-road-zone/after-road.json
control-dreamcity browser state > .cursor/skills/verify-dreamcity/artifacts/build-utility-road-zone/state.json
```

Proof standards:

- Exercise the real user path (toolbar + canvas drag/click), not `edit({…})` injection.
- Verify side effects: `tile().road`, `list()` building kinds, money delta, IndexedDB city list after switch.
- Soft GPU: Chromium is launched with SwiftShader (same as e2e). Frame timing is not a proof target here.
- Record the feature file id and entry point with every artifact folder.

## Cleanup

```bash
control-dreamcity cleanup
```

Kills only the Vite and Chromium PIDs written to `$DREAMCITY_VERIFY_RUN/run.json` (default `/tmp/dreamcity-verify-$USER/run.json`). Removes run state and logs. **Does not delete** anything under `artifacts/`. After cleanup, confirm evidence still exists at the paths you wrote.

Run cleanup after failed iterations too so ports 5179 / 9229 are not stranded.

## Helpers

| Script | Role |
| --- | --- |
| `.cursor/skills/verify-dreamcity/bin/control-dreamcity` | Executable CLI: `launch` `doctor` `cleanup` `browser …` (incl. `download`) |
| `.cursor/skills/verify-dreamcity/helpers/prove-build-loop.sh` | End-to-end smoke that proves one mapped feature |

Invocation expects repo `node_modules/playwright` (declared in package.json). Put `bin/` on `PATH` or call it by absolute path.

## Feature map

See [`features/README.md`](features/README.md). Features: welcome/new city, [story scenarios](features/story-scenarios.md), build utility→road→zone, [auto-build](features/auto-build.md) (including the strategy picker), save/restore (including month-end backups), layers/HUD (including the legend picker, 当前就业可达性, Q / E camera rotation with a 400 ms crossfade, locate flights, wheel easing and drag inertia), [follow camera](features/follow-camera.md), [eyedropper](features/eyedropper.md), road levels (including 步行商店街), lot/building card, terrain/water/bridges (including 台地 and one-step ramps), map expansion, bus lines (including vehicles, lanes, transfers, fare suffix), trams, [metro and underground view](features/metro.md), [tourism and ferries](features/tourism.md), [university](features/university.md), [local airport](features/airport.md), [neighborhood culture and clean energy](features/neighborhood.md), [language](features/language.md) (中文 / 日本語 / English), [background music and soundscape](features/city-audio.md), [night reflections, smoke and lights](features/night-effects.md), [city look (skyline, paper, streetscape)](features/city-look.md), photo mode and postcards, growth album (including yearly timelapse replay), milestone celebration, growth touches (including demolish sink, hand-placed landings, and season crossfade), festivals, [district names](features/districts.md), street decorations, landmarks, free build, challenge maps, large facilities, industry panel, ledger/loans/austerity (including 补贴与经费, tax splits with effective residential rates, daily fare posting, installments and reserve interest), population/happiness/age/wealth (including 年度小结 charts), service budgets, [incidents and emergency response](features/incidents.md) (火情 / 警情 / 急病, 到场时间, emergency vehicles), contextual city hints, [gamepad](features/gamepad.md).

## Isolation

- One verification instance at a time per `DREAMCITY_VERIFY_RUN`.
- Do not point this harness at a developer's already-open tab.
- Desktop (Tauri) is not launched by this skill.
