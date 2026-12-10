# Free build

A city can be played as 自由建造 (#84): money reads 不限, every facility and high-rise is unlocked from day one and the whole map is open, while residents, commuting, food and mood run as usual. Milestones are still celebrated but pay nothing. A usual city can be turned into one from settings after a confirmation, and never back. The city list marks such cities 「自由建造」.

## Sub-features

- `free-new` picks 玩法 → 自由建造 in the new-city dialog; the city starts with money 不限 and every map block open, and like a 经营 empty start it begins paused until the first successful construction edit (see [welcome-new-city](./welcome-new-city.md) `start-paused`).
- `free-unlocked` lets the 公共 tool build any facility (e.g. 电视塔) on the first day, with nothing spent.
- `free-convert` turns a usual city into free build from 设置 → ∞ 转为自由建造, after a confirm; 再想想 leaves it as it was.
- `free-one-way` hides the convert button once a city is free; there is no way back.
- `free-list` shows 「自由建造 · …」 on the city's line in 我的城市.
- `free-milestone` celebrates a milestone with 「自由建造 · 只记下这一刻」 instead of a reward.

## How to get to it (user POV)

- 设置 → ☰ 我的城市 · 新城市, choose **玩法: 自由建造**, then **从一片空地开始**.
- In any usual city: 设置 → **∞ 转为自由建造** → **改成自由建造** in the confirm dialog.
- 设置 → ☰ 我的城市 to see the city list mark.

## Driving it with control-dreamcity

Preconditions:

- `control-dreamcity doctor` reports healthy.
- Session opened with `control-dreamcity browser open` (demo city, usual mode).

- **New free city.** Run `control-dreamcity browser new-city --mode free`. It returns `"mode": "free"`; `browser eval --expr 'd => [d.sim.free, document.querySelector("#money").textContent, d.land().open.every(v => v === 1)]'` gives `[1, "不限", true]`. Speed is `0` with no `[data-speed]` pressed until the first successful build.
- **Build a locked facility.** Run `browser tool --name service`, `browser click --selector '[data-size="large"]'`, `browser click --selector '[data-service="tvtower"]'`, then `browser click-tile` on a free 3×3 lot whose south side touches the avenue, and `browser settled`. `browser tile` on the lot's centre shows `kind: "tvtower"`, `#toast` says 电视塔落成了, `#money` still reads 不限.
- **Convert a usual city.** In a usual city run `browser click --selector '#btn-settings'`, `browser click --selector '#go-free'`. `#confirm-dialog` opens and `#confirm-body` says 不能再改回经营. `browser click --selector '[data-choice="cancel"]'` leaves `d.sim.free` 0 and closes the settings drawer; click `#btn-settings` and `#go-free` again, then `[data-choice="ok"]` gives `d.sim.free` 1 and `#money` 不限. `#expand-note` is emptied and hidden once every block is open (no challenge rule); `整张地图都已开放` is the `#expand-open` tooltip (no 地图扩张： prefix), and `整张地图都已开放。` is a toast only if the player opens 扩张地图. Conversion also clears outstanding loans, installment plans and austerity.
- **One way.** Reopen settings: `#go-free` is hidden.
- **City list.** Run `browser click --selector '#cities'`; `#city-list .slot.current` contains 自由建造.
- **Proof.** `browser screenshot --path free-build/free-city.png` after the tower, `free-build/confirm.png` with the dialog open, and `free-build/city-list.png` with 我的城市 open.

## Gotchas

- The 玩法 radio keeps its last choice in the page session, like 地形; `new-city` always sets it (default `build`), so other recipes are not turned free by accident.
- The 大型 switch in the 公共 tool shows in a free city from day one (everything is unlocked); in a usual city it appears only at 城区.
- Facility buttons still show their price and upkeep in a free city; nothing is deducted. Assert `#money` text, not `d.sim.money` (a free city keeps a large internal number).
- The 我的城市 mark comes from the saved index; a city converted just now shows it after its next save (the convert edit saves soon; switching cities saves at once).
- Demo start is always a usual city.
- `new-city` waits for the picked mode as well as an empty city: going from one empty city to another passes the emptiness check at once, so reading `sim.free` right after it used to report the old city's mode.
- `new-city` started with the settings drawer already open could find it shut by the time it clicked `#cities` (seen after a CDP reconnect); it now reopens the drawer once and retries.
