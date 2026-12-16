# Save and restore cities

Cities autosave on month end, rename, city switch, tab hide, and ~1s after edits (`saveSoon(1000)` edit-idle debounce). At month end the game also rotates a rolling primary-save backup; if the main slot cannot be read, the city is restored from the latest backup and the welcome toast is `无法读取主存档，已从月末备份恢复「…」：…`. Deleting a city clears its `backup:` keys as well. Starting another city parks the current one under 我的城市; reopening it restores buildings, day, money, and each home's 富裕程度 tier plus 积蓄. A named first city reloads after refresh. Older city files migrate silently: every home starts 小康 with ¥0 积蓄, then tiers evolve in play. Version 32 also drops old `letters`, `mailSeen`, and `mailBorn`: there is no mailbox after loading, and a subsequent export contains none of those fields.

## Sub-features

- `autosave-edit-idle` debounces a quiet save ~1s after each successful edit (`saveSoon(1000)`).
- `autosave-on-switch` writes the current city when starting another.
- `month-end-backup` writes a rolling month-end copy of the primary save. It is automatic and only surfaces when the primary slot fails (the `fromBackup` welcome toast). A healthy run will not see that toast; still document it, and do not corrupt a save as proof.
- `reopen-city` loads a parked city from the city list, including each home's `wealth` tier and `savings`.
- `reload-welcome-back` shows 欢迎回到「…」 after a full page reload of a named city.
- `export-import` round-trips a city file (optional deeper check).

## How to get to it (user POV)

- **设置 → ☰ 我的城市 · 新城市 → 从一片空地开始** while a city exists.
- In the city list, click the open control on a non-current row.
- Leave the tab (visibility hidden) or reload the page after naming a city.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; session from `browser open`.
- A mutated city exists (run the build-utility-road-zone happy path at least through paving a road) so restore has a distinguishable footprint.
- Pause before the fingerprint (`click` the pressed `[data-speed]` until none is pressed). Speed is global, not saved per city: a running city keeps adding days and spending upkeep between the fingerprint and the switch, so `day` / `money` won't match.

- **Capture fingerprint.** After builds and `settled`, run `browser eval --expr` with a function that records `list` (`kind@x,y`), `day`, `money`, and each home/cottage `{id,x,y,wealth,savings}` with `savings` rounded to one decimal (`+d.tile(b.x,b.y).savings.toFixed(1)`). On an industrial city also record `sim.rawFreight` (in-transit trucks and arrived factory/lab stock): reopen/export keeps 等货车到厂 / 在途. Keep the JSON.
- **Switch away.** Run `browser new-city`. `state` shows `pop: 0` (wild trees may make `buildings` > 0).
- **Reopen.** Run `click --selector '#btn-settings'` (if needed), `click --selector '#cities'`, then click the non-current `#city-list li:not(.current) [data-open]` (use `browser eval` / a click selector that matches the parked 未命名街区 / named row). Wait until `list()` matches the fingerprint.
- **Proof.** Snapshot and screenshot the restored city; assert day, money, building list, and each fingerprinted home's `wealth` equal the fingerprint. Compare `savings` at one decimal (the card's 人均 ¥N.N), not raw floats. Artifact folder: `artifacts/save-restore/`.

## Gotchas

- There is **no manual save button**; proofs that look for one are wrong.
- City list labels may be `未命名街区` for empty-land starts. Disambiguate with `:not(.current)` plus unique row text, e.g. `li:not(.current):has-text("11 月") [data-open]`; read the rows first, because the date and pop in a row change while the city runs.
- Save format 63 drops leftover 城市小事 fields (`pendingEvent`, `eventDay`, `eventRng`, `eventAt`, `eventOnce`, `eventLast`, and `traces`) when an older city is loaded. There is no `#event-dialog` to dismiss. Save format 64 also drops `sim.tutorial` from older cities (the novice guide was removed in #342). Save format 65 (#355) adds each home's saved workplaces (`city.workplaces`) and `movedWithin` in the 统计月 / yearly migration records; older cities start 市内搬家 at 0 and get workplaces assigned once on load. Save format 66 (#357) adds public-facility jobs and discards the old commute cache while keeping the fixed private workplaces. Save format 67 (#378) switches raw freight to factory fleets: when an older city loads, raw material still on the road is delivered to its factory at once and the trucks list starts empty; saved trucks carry a `cargo` map and a `leg`, and `rawFreight.slow` records the previous day's congestion. Save format 68 (#380) adds fleet delivery: `rawFreight.goods` (goods waiting at each 工坊 / 科技园) and `rawFreight.shelved` (goods delivered to the shops and not yet sold), and trucks gain the legs `deliver` / `export` / `back`; a v67 city loads with its fleets back at home and empty goods and shelves. Save format 69 (current, #381) adds `depot` on a truck that a 货运站 lent to a factory (legs can also be `lend`); older cities have no lent trucks, so every depot's trucks start at the depot. Save format 70 (current, #389) adds incidents: `recentIncidents` (recent 火情 / 警情 / 急病 with the building, day and arrival minutes), `monthIncidents` and `totalIncidents` (per-kind count / answered / minutes plus `burned`), and `incidents` inside a saved `monthStats`; a v69 city loads with empty incident history and zero counts. A building damaged by a slow fire can carry `damagedDays` (1–12). An export through 设置 → ⇪ 导出 reads `"version": 70`; in the file a lent truck is a 7-item row (depot id last), other trucks 6 items.
- Reload proofs need a committed name (`cityName`) and a real navigation; CDP session survives soft reloads via `page.reload` only if you add that command — today prefer switch/reopen through the UI list.
- The intermediate `browser new-city` leaves a fresh city that is auto-paused and still waiting for its first build (#348). Reopening the parked save from that state restores the previous running speed (1×), so under `?e2e` (1× = 500 ms/day) the restored city advances a few days and may grow a home before the next `pause()`. Before reopening, clear the wait with a manual `click --selector '[data-speed="1"]'`, then pause again; a manually paused city keeps speed 0 across the switch. Check that no `[data-speed]` is pressed right after reopen.
- Import does not confirm through `#confirm-dialog` when the outgoing city saves successfully: the current city is parked and the file becomes a new city in 我的城市. `#confirm-dialog` appears only if that outgoing save fails, with 重试 / 不保存，继续… / 取消，留在当前城市 (a second confirm asks 不保存就离开？).
