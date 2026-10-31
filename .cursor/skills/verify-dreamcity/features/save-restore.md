# Save and restore cities

Cities autosave (month end, rename, city switch, tab hide). Starting another city parks the current one under 我的城市; reopening it restores buildings, day, and money. A named first city reloads after refresh.

## Sub-features

- `autosave-on-switch` writes the current city when starting another.
- `reopen-city` loads a parked city from the city list.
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

- **Capture fingerprint.** After builds and `settled`, run `browser eval --expr 'd => ({ list: d.list().map(b => `${b.kind}@${b.x},${b.y}`).sort(), day: d.sim.day, money: d.sim.money })'` and keep the JSON.
- **Switch away.** Run `browser new-city`. `state` shows `buildings: 0`.
- **Reopen.** Run `click --selector '#btn-settings'` (if needed), `click --selector '#cities'`, then click the non-current `#city-list li:not(.current) [data-open]` (use `browser eval` / a click selector that matches the parked 未命名街区 / named row). Wait until `list()` matches the fingerprint.
- **Proof.** Snapshot and screenshot the restored city; assert day/money/list equal the fingerprint. Artifact folder: `artifacts/save-restore/`.

## Gotchas

- There is **no manual save button**; proofs that look for one are wrong.
- City list labels may be `未命名街区` for guided starts — disambiguate with `:not(.current)`.
- Reload proofs need a committed name (`cityName`) and a real navigation; CDP session survives soft reloads via `page.reload` only if you add that command — today prefer switch/reopen through the UI list.
- Import confirms through `#confirm-dialog` — cancel leaves state unchanged.
