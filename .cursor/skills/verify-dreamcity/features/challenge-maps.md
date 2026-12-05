# Challenge maps

A new city can be a 挑战 (#84): one of five fixed maps, each with its own start, rules and one goal — 河心岛, 没有烟囱, 小本经营, 窄长海岸 and 公交之城 (目标：做到 1,000 人，开通 2 条公交线，每条至少 3 站，连续 7 天每天至少 1 人次，月末达标。). Everyone who picks a map gets the same map, and the picker line adds 谁选这张图都是同一个开局，可以和朋友比谁用的月份少。 The primary button becomes 开始挑战 with a 月份从今天算起 note. Tools a map forbids are locked in the tool bar with the reason; the game refuses them even when sent anyway (公交之城 locks both 大道 and 步行商店街). Settings show the map, its goal and the months so far; when the goal is met at a month end the map stamps the city, says so once, and the city list shows a small seal with the months it took. A challenge city never turns into free build. Friends can share the same official start with a 挑战开局分享码 (for example `DC1-NOSMOKE-1UW` or `DC1-SHOESTRING-XJ`): paste it on the welcome dialog to select that map, or copy it from 设置 while the city's terrain still matches the official start. On 河心岛, a road dragged across water outside the two 渡口 boxes is refused: `「河心岛」只能在渡口架桥。`.

## Sub-features

- `challenge-new` picks 玩法 → 挑战 and a map in the new-city dialog; the terrain row gives way to the map row, the map's line and goal show under it, and the start button reads 开始挑战.
- `challenge-fit` keeps the whole dialog on one screen at 1440×900, 1280×800, 960×600 and 390×844.
- `challenge-locks` locks the tile a map forbids (没有烟囱: 工业; 公交之城: 大道 and 步行商店街) with 「挑战里不能用」 / the road-lock label and the rule as its tooltip; 窄长海岸 disables ⊞ 扩张地图; the settings note `#expand-note` reads `⊘ 不能扩张` with the rule as its `title` (the rule is not the note's visible text).
- `challenge-refuse` refuses a forbidden edit with the same reason when it is sent anyway; nothing changes on the map.
- `challenge-note` shows `◎ 挑战「…」 · 第 N 个月 · progress` in settings, with the goal and rules in its `title`; ∞ 转为自由建造 is hidden.
- `challenge-ford` on 河心岛 refuses a bridge outside the north and west 渡口: while the pointer is down, `#cost-tag` already reads `「河心岛」只能在渡口架桥。` (not the usual `N 格街道 · 含 K 格桥 · ¥…`). On release the toast is the same sentence and no tiles change.
- `challenge-stamp` stamps the city at the month end its goal is met: a toast `挑战「…」完成了，用了 N 个月。城市列表里盖上了章。`, the settings note becomes `✓ 挑战「…」完成了：用了 N 个月`, and 我的城市 shows `挑战「…」 · 已完成 · 用了 N 个月` with a red seal `name · N 个月`.
- `challenge-share` in 设置, under `#challenge-note`, shows `#challenge-share` with a readonly `#challenge-share-code` (`aria-label` 挑战开局分享码) and `#copy-challenge-code` (复制挑战码) when the start still matches. Copying may toast `已复制。朋友可以用它从同一张挑战地图开始。`, or `无法自动复制，请手动复制选中的挑战码。` if the clipboard is blocked. The row is hidden on an older or edited challenge city whose terrain no longer matches.
- `challenge-redeem` on the welcome / 我的城市 dialog, when 玩法 is 挑战, shows `#challenge-redeem` with `#challenge-code` (placeholder 粘贴挑战码) and `#use-challenge-code` (使用挑战码). A bad code sets `#challenge-code-status` to `挑战码无效或版本不受支持。` and `aria-invalid` to true. A valid code (whitespace and case ignored) selects that map, rewrites the field to the canonical code, and sets the status to `已选中分享的开局。点「开始挑战」新建城市。`

## How to get to it (user POV)

- First visit, or 设置 → ☰ 我的城市 · 新城市: **玩法: 挑战**, pick a map or paste a 挑战开局分享码 and click **使用挑战码**, then **开始挑战**.
- 设置 shows the challenge note (`◎ 挑战「…」 · 第 1 个月 · progress` on a fresh city; goal and 规则 in its `title`) and, when the start still matches, the share-code row. 我的城市 shows `挑战「…」 · 第 0 个月` until the first month ends (settings already say 第 1 个月); after a stamp it shows the seal and 已完成 · 用了 N 个月.

## Driving it with control-dreamcity

Preconditions:

- `control-dreamcity doctor` reports healthy.
- Session opened with `control-dreamcity browser open` (demo city, usual mode); for the dialog fit, `browser open --welcome`.

- **Picker.** With the welcome dialog open run `browser click --selector 'label.preset:has(input[value="challenge"])'`. `#challenge-row` is visible, `#preset-row` hidden, `#start-guided` reads 开始挑战 and contains `<small>月份从今天算起</small>`, `#challenge-line` contains 目标：做到 2,000 人 (河心岛, the default). Click `label.preset:has(input[value="buses"])`: the line says 目标：做到 1,000 人，开通 2 条公交线，每条至少 3 站，连续 7 天每天至少 1 人次，月末达标。 and 谁选这张图都是同一个开局，可以和朋友比谁用的月份少。 Screenshot `challenge-maps/buses-picker.png`. Click `label.preset:has(input[value="coast"])`: the line says 平均通勤不超过 12 分钟. `browser eval --expr 'd => document.querySelector("#welcome").scrollHeight <= document.querySelector("#welcome").clientHeight + 1'` is `true`.
- **Fit.** Repeat with `browser viewport --width W --height H` for 1280×800, 960×600 and 390×844; screenshot each.
- **New challenge.** `browser new-city --mode challenge --challenge nosmoke` returns `mode: "challenge"`, `challenge: "nosmoke"`; `browser eval --expr 'd => [d.sim.challenge, d.sim.money, d.sim.chMonths, d.sim.free]'` gives `["nosmoke", 20000, 0, 0]`.
- **Share and redeem.** Still on 没有烟囱, open 设置: `#challenge-share` is visible, `#challenge-share-code` is `DC1-NOSMOKE-1UW`, its `aria-label` is 挑战开局分享码, and `#copy-challenge-code` reads 复制挑战码. Then `click --selector '#cities'`, pick 玩法 挑战: `#challenge-redeem` is visible and `#challenge-code` has placeholder 粘贴挑战码. Fill a junk string and `click --selector '#use-challenge-code'`: `#challenge-code-status` is `挑战码无效或版本不受支持。` and `aria-invalid` is `true`. Fill `DC1-SHOESTRING-XJ` and use it: the status is `已选中分享的开局。点「开始挑战」新建城市。` and `input[name="new-challenge"]:checked` is `shoestring`. Screenshot `challenge-maps/share-redeem.png`.
- **Locks.** `browser tool --name zoneI`: `[data-industry="3"]` is disabled, reads 挑战里不能用, its `title` is 「没有烟囱」不能划这种区。, and `[data-industry="7"]` is pressed. For 公交之城 (`--challenge buses`) `browser tool --name road`: both `[data-road-level="3"]` (大道) and `[data-road-level="4"]` (步行商店街) are disabled with 「公交之城」不能修这种路。 (`src/challenges.ts` limits `roads` to `[1, 2]`). For 窄长海岸 (`--challenge coast`) open settings: `#expand-open` is disabled and `#expand-note` reads `⊘ 不能扩张`, with the rule (`「窄长海岸」不能扩张地图。` or similar) in its `title`, not in the visible text.
- **Refusal.** In 没有烟囱 run `browser eval --expr 'd => d.act({ t: "zone", a: { x: 100, y: 120 }, b: { x: 103, y: 123 }, z: 3 })'` → `ok: false`, msg 「没有烟囱」不能划这种区。; after `browser settled`, `browser tile --x 101 --y 121` has `zone: 0`. (This is the patched-front-end check, not play.)
- **Note.** `browser click --selector '#btn-settings'`: `#challenge-note` contains `挑战「没有烟囱」 · 第 1 个月` and the progress, its `title` the goal and 规则; `#go-free` is hidden. Open 我的城市: the current slot contains `挑战「没有烟囱」 · 第 0 个月` (not 第 1 个月).
- **Ford.** `browser new-city --mode challenge --challenge island`. Find a water crossing that is not a 渡口 with `tile()` (`water: true`); do not trust a fixed ring coordinate. On the current fixed-seed island, open water is around x 132–158, y 120–136 (the older example x 165, y 157–173 is dry). `tool --name road`, `hover` then `drag` across that water `--peek '#cost-tag'`. After `settled`, `#toast` is `「河心岛」只能在渡口架桥。` and `tile` on a water cell still has `road: false`.
- **Stamp.** `browser new-city --mode challenge --challenge shoestring`, then build 小本经营's first town with the real tools (the balance run's start): `browser tool --name service`, `browser click --selector '[data-service="utility"]'`, `browser click-tile --x 96 --y 125`; `browser tool --name road`, `browser click --selector '[data-road-level="2"]'` and drag 小路 lines x 99, 108, 117, 126 from y 109 to y 137, and y 109, 118 and 137 from x 99 to x 126; `browser tool --name zoneR` and drag 100,110→107,117, 109,110→116,117, 118,110→125,117 and the same three for y 119→126; `browser tool --name zoneC` over 100,129→107,136 and 109,129→116,136; `browser tool --name zoneI` over 118,129→125,136. Then `browser click --selector '[data-speed="3"]'` and `browser wait --fn '() => window.dreamcity.sim.chDone === 1' --timeout 300000` (about 7 sim months). `#toast` says 挑战「小本经营」完成了; 我的城市's current slot contains 已完成 · 用了 N 个月 and a `.stamp`.
- **Proof.** Screenshots under `challenge-maps/`: `welcome-<W>x<H>.png`, `nosmoke-locked.png`, `coast-settings.png`, `city-list-stamp.png`.

## Gotchas

- The 玩法 and 地图 radios keep their last choice in the page session; `new-city` always sets 玩法 first (挑战 hides the 地形 row, so the terrain radio is only set for 经营 / 自由建造). The 工业区 subtype is also kept: 没有烟囱 falls back to 科技园 (`[data-industry="7"]`) only when the current pick is the locked 工业 tile; if 林场 was already pressed, it stays pressed.
- Three maps used to be the same blank plain; 没有烟囱 is now a 河谷 (river east of the start) and 公交之城 a 海湾 (sea south-west). The start blocks are dry on all of them.
- A stamp only lands at a month end, and only when the goal holds then: 2,000 people passed mid-month and lost by day 30 does not count.
- An empty city still pays road upkeep for the avenue (¥162 a month), so 小本经营's 收支相抵 needs real residents; there is no empty-town shortcut.
- `d.act(...)` is a test hook (a front end sending an edit); never use it to stand in for building when verifying play.
- The months on the clock are sim months since the city was made, not real time.
- The 公交之城 picker blurb may still say only 没有大道 even though 步行商店街 is also locked. Assert the disabled road-level buttons and their tooltip, not that one-line blurb.
- Demolishing a bus stop prunes it off its line; a line left with fewer than two standing stops is dropped. 公交之城 progress and ready counts only standing `kind: "stop"` buildings.
