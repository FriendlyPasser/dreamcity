# Challenge maps

A new city can be a 挑战 (#84): one of five fixed maps, each with its own start, rules and one goal — 河心岛, 没有烟囱, 小本经营, 窄长海岸 and 公交之城. Everyone who picks a map gets the same map. Tools a map forbids are locked in the tool bar with the reason; the game refuses them even when sent anyway. Settings show the map, its goal and the months so far; when the goal is met at a month end the map stamps the city, says so once, and the city list shows a small seal with the months it took. A challenge city never turns into free build.

## Sub-features

- `challenge-new` picks 玩法 → 挑战 and a map in the new-city dialog; the terrain row gives way to the map row, the map's line and goal show under it, and the start button reads 开始挑战.
- `challenge-fit` keeps the whole dialog on one screen at 1440×900, 1280×800, 960×600 and 390×844.
- `challenge-locks` locks the tile a map forbids (没有烟囱: 工业; 公交之城: 大道) with 「挑战里不能用」 and the rule as its tooltip; 窄长海岸 disables ⊞ 扩张地图 and says why in the settings note.
- `challenge-refuse` refuses a forbidden edit with the same reason when it is sent anyway; nothing changes on the map.
- `challenge-note` shows 「挑战「…」 · 第 N 个月 · goal · progress · rules」 in settings; ∞ 转为自由建造 is hidden.
- `challenge-stamp` stamps the city at the month end its goal is met: a toast 「挑战「…」完成了，用了 N 个月」, the note turns to 完成了, and 我的城市 shows 「挑战「…」 · 已完成 · 用了 N 个月」 with a red seal 「name · N 个月」.

## How to get to it (user POV)

- First visit, or 设置 → ☰ 我的城市 · 新城市: **玩法: 挑战**, pick a map, **开始挑战**.
- 设置 shows the challenge note; 我的城市 shows the stamp once done.

## Driving it with control-dreamcity

Preconditions:

- `control-dreamcity doctor` reports healthy.
- Session opened with `control-dreamcity browser open` (demo city, usual mode); for the dialog fit, `browser open --welcome`.

- **Picker.** With the welcome dialog open run `browser click --selector 'label.preset:has(input[value="challenge"])'`. `#challenge-row` is visible, `#preset-row` hidden, `#start-guided` reads 开始挑战, `#challenge-line` contains 目标：做到 2,000 人. Click `label.preset:has(input[value="coast"])`: the line says 平均通勤不超过 12 分钟. `browser eval --expr 'd => document.querySelector("#welcome").scrollHeight <= document.querySelector("#welcome").clientHeight + 1'` is `true`.
- **Fit.** Repeat with `browser viewport --width W --height H` for 1280×800, 960×600 and 390×844; screenshot each.
- **New challenge.** `browser new-city --mode challenge --challenge nosmoke` returns `mode: "challenge"`, `challenge: "nosmoke"`; `browser eval --expr 'd => [d.sim.challenge, d.sim.money, d.sim.chMonths, d.sim.free]'` gives `["nosmoke", 20000, 0, 0]`.
- **Locks.** `browser tool --name zoneI`: `[data-industry="3"]` is disabled, reads 挑战里不能用, its `title` is 「没有烟囱」不能划这种区。, and `[data-industry="7"]` is pressed. For 公交之城 (`--challenge buses`) `browser tool --name road`: `[data-road-level="3"]` is disabled with 「公交之城」不能修这种路。 For 窄长海岸 (`--challenge coast`) open settings: `#expand-open` is disabled and `#expand-note` reads 「窄长海岸」不能扩张地图。
- **Refusal.** In 没有烟囱 run `browser eval --expr 'd => d.act({ t: "zone", a: { x: 100, y: 120 }, b: { x: 103, y: 123 }, z: 3 })'` → `ok: false`, msg 「没有烟囱」不能划这种区。; after `browser settled`, `browser tile --x 101 --y 121` has `zone: 0`. (This is the patched-front-end check, not play.)
- **Note.** `browser click --selector '#btn-settings'`: `#challenge-note` contains 挑战「没有烟囱」 · 第 1 个月; `#go-free` is hidden.
- **Stamp.** `browser new-city --mode challenge --challenge shoestring`, then build 小本经营's first town with the real tools (the balance run's start): `browser tool --name service`, `browser click --selector '[data-service="utility"]'`, `browser click-tile --x 96 --y 125`; `browser tool --name road`, `browser click --selector '[data-road-level="2"]'` and drag 小路 lines x 99, 108, 117, 126 from y 109 to y 137, and y 109, 118 and 137 from x 99 to x 126; `browser tool --name zoneR` and drag 100,110→107,117, 109,110→116,117, 118,110→125,117 and the same three for y 119→126; `browser tool --name zoneC` over 100,129→107,136 and 109,129→116,136; `browser tool --name zoneI` over 118,129→125,136. Then `browser click --selector '[data-speed="3"]'` and `browser wait --fn '() => window.dreamcity.sim.chDone === 1' --timeout 300000` (about 6 sim months). `#toast` says 挑战「小本经营」完成了; 我的城市's current slot contains 已完成 · 用了 N 个月 and a `.stamp`.
- **Proof.** Screenshots under `challenge-maps/`: `welcome-<W>x<H>.png`, `nosmoke-locked.png`, `coast-settings.png`, `city-list-stamp.png`.

## Gotchas

- The 玩法 and 地图 radios keep their last choice in the page session; `new-city` always sets 玩法 first (挑战 hides the 地形 row, so the terrain radio is only set for 经营 / 自由建造).
- Three maps used to be the same blank plain; 没有烟囱 is now a 河谷 (river east of the start) and 公交之城 a 海湾 (sea south-west). The start blocks are dry on all of them.
- A stamp only lands at a month end, and only when the goal holds then: 2,000 people passed mid-month and lost by day 30 does not count.
- An empty city still pays road upkeep for the avenue (¥162 a month), so 小本经营's 收支相抵 needs real residents; there is no empty-town shortcut.
- `d.act(...)` is a test hook (a front end sending an edit); never use it to stand in for building when verifying play.
- The months on the clock are sim months since the city was made, not real time.
