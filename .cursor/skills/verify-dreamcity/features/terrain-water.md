# Terrain, water, and bridges

A new city can start on one of four terrains — 平原 (flat, with a few ponds), 河谷 (a river from the north edge to the south edge east of the start area, plus a lake; with nature on, the river is close enough to see from the opening view), 海湾 (sea along the south-west), or 台地 (one- to two-step terraces with ramps and a south-east lowland stream, so a new 台地 city has water and bridge sites, not only terraces; the radio hint is still 一至二阶台地与坡道). Every new city is planted with wild trees and flower / grass patches in the start area and beyond. Planted and wild trees both cut nearby pollution; only a planted tree also raises nearby land value. Beyond the built-up edge (from about 3 tiles out) undeveloped land fades into patchwork fields and woods, and the fog over unopened blocks is light enough for that countryside to show through. Open ground also carries faint texture (grass tufts, gravel, worn asphalt on 街道 / 小路). Water can't be built on: trees, services, and bus stops on water are refused with `水面不能建造，只能铺桥。` and the error sound, and a zone drag skips water tiles. A road laid across water becomes a bridge and costs ¥80 more per water tile. The demo 银杏街区 has a small river near x≈200 with a bridge on the road out of town.

## Sub-features

- `preset` picks 平原 / 河谷 / 海湾 / 台地 from the `地形` radios in the 新城市 dialog (`input[name="new-preset"]` values `plain|valley|bay|terrace`); the start toast reads `一片新的河谷` (or 平原 / 海湾 / 台地). `land().preset` matches; on 台地, `land().terrace` is the elevated-tile count (thousands on a new map) and `land().water` / water tiles are non-zero because of the south-east stream (the starting avenue stays dry).
- `starting-nature` on a new 经营 / 自由建造 city (`createNew`, nature always on): `list()` includes trees with `wild` set, the ground shows flower patches, 平原 has one to three ponds outside the start blocks, and 河谷's river is visible from the opening camera. Those wild trees still reduce pollution (open 污染 while paused; the wash is weaker around them) but do not get the planted-tree land-value bonus. `dreamcity.buildings` is therefore not 0. The demo keeps its own planted layout.
- `water-refuse` refuses trees, services, and bus stops on water: the hover tag reads `种树 · 水面不能建造，只能铺桥` (or `公交站 · …`), and the click shows the toast and plays the error sound. Nothing is built and no money is spent.
- `zone-skip` makes a zone drag skip water. A drag that is all water is a refusal: the tag reads `N 格水面不能划区`, the toast reads `没有可以划区的空地（跳过 N 格水面）。`, and the error sound plays. A mixed drag zones the dry tiles with the zone sound and the toast `划出 K 格…（跳过 N 格水面）`. A drag over dry roads only is still a silent no-op: the toast reads `没有可以划区的空地。` and there is no sound.
- `bridge` lets a road dragged across water become a bridge. While dragging, the tag reads `9 格街道 · 含 5 格桥 · ¥580`, and the toast after release reads `新铺 9 格街道（其中 5 格是桥），花费 ¥580。`. Each bridge tile is priced at the road level's cost plus ¥80.
- `demo-river` gives the demo city water tiles and a bridge on the road out of town (rows 131–132, x≈196–200).
- `terrace-ramp` on a 台地 city paves a one-step edge (`tile().step` differs by 1): the road is laid on both tiles and the toast is a normal 新铺… line. A two-step drag is refused — the hover tag is `坡度太陡，一次只能跨一阶`, the commit toast is `坡度太陡：道路一次只能跨一阶台地。` Buildings on mixed elevations toast `这里有台地高差，建筑需要平整的同阶地面。` On a typical starting 2×2, adjacent open tiles may only differ by one step, so the steep refusal can be `verified-unreachable` until more land is opened.

## How to get to it (user POV)

- 设置 → `☰ 我的城市 · 新城市` (or the first-visit welcome dialog) → pick 地形 → 从一片空地开始 / 先逛逛.
- With 树木, 公共, or 公交 → 建站 selected, hover or click a water tile.
- With a zone tool, drag a rectangle over water.
- With 道路, drag across a river or the shore.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor and `browser open`; the demo city is loaded. Pause first with `click --selector '[data-speed="1"]'` (the demo runs at 1×), so that a month end can't change the money between two readings.
- Find water with `eval --expr 'd => { const y = 110; for (let x = 180; x < 230; x++) if (d.tile(x, y).water) { let w = 0; while (d.tile(x+w, y).water) w++; return { x, y, w }; } }'`. At 79595fe this returns `{x:197, y:110, w:5}`. The river wiggles with y, so re-read it on each row you use.

- **Tree on water.** Run `look --x 198 --y 110 --zoom 1.4`, `tool --name tree`, then `hover --x 198 --y 110`. The `peek` is `种树 · 水面不能建造，只能铺桥`. Then run `click-tile --x 198 --y 110 --audio` and `settled`. `audio` shows `Oscillator: 2, AudioBufferSource: 0` (the error cue). `tile` has `water: true` and no `kind`, the money is unchanged, and the `#toast` reads `水面不能建造，只能铺桥。`.
- **Bridge.** Run `tool --name road`, `click --selector '[data-road-level="1"]'` (page session keeps the last grade), then `drag --from 195,110 --to 203,110 --peek '#cost-tag'`. The `peek` is `9 格街道 · 含 5 格桥 · ¥580`. After `settled`, `tile --x 199 --y 110` has `road: true, water: true`, the money dropped by exactly 580 (9 × ¥20 + 5 × ¥80), and the toast is `新铺 9 格街道（其中 5 格是桥），花费 ¥580。`.
- **Zone on water.** Run `tool --name zoneR` and `look --x 202 --y 100 --zoom 1.4`. Then `drag --from 201,99 --to 203,102 --peek '#cost-tag' --audio` over an all-water rectangle (check it first with `tile`). The `peek` is `12 格水面不能划区`, `audio` is `Oscillator: 2, AudioBufferSource: 0`, and the toast is `没有可以划区的空地（跳过 12 格水面）。`.
- **Mixed drag and control.** A drag over shore plus water, such as `--from 200,98 --to 202,102`, gives `audio` `Oscillator: 1, AudioBufferSource: 1` (the zone cue) and the toast `划出 1 格…（跳过 14 格水面）`. A drag over dry road tiles only, such as `look --x 191 --y 131` then `drag --from 190,131 --to 192,131 --audio`, gives `audio` all zeros and the toast `没有可以划区的空地。`.
- **Bus stop on water.** After the bridge, pick a water tile with no road (`tile` shows `water: true` and `road: false` — e.g. `{x:200,y:100}` on the demo river, not the bridge row you just paved). Run `tool --name transit`, `click --selector '[data-transit="stop"]'` if the mode is still 线路, then `hover` that tile. The `peek` is `公交站 · 水面不能建造，只能铺桥`, and `click-tile --audio` gives the error cue.
- **Presets.** Run `new-city --preset valley`. It returns `preset: "valley"`, `land()` shows `water > 768` and 4 of 64 blocks open, a bridge exists where row 127 crosses the river (`eval` loop over `tile(x,127)` for `water && road`), and the toast is `「未命名街区」：一片新的河谷。…`. Run `new-city --preset bay`: `tile(10,245).water` is `true`, `tile(245,10).water` is `false`, and `tile(128,128).water` is `false`. Run `new-city --preset terrace`: it returns `preset: "terrace"`, `land().terrace` is in the tens of thousands, and the toast is `「未命名街区」：一片新的台地。…`. Skip the guide, pause, find two adjacent open tiles whose `step` differs by 1, `tool --name road`, `click --selector '[data-road-level="1"]'`, drag across that edge, `settled`: both tiles have `road: true`. Screenshot `terrain-water/new-terrace.png` and `terrain-water/terrace-ramp.png`.
- **Proof.** Save `screenshot` and `snapshot` under `artifacts/terrain-water/` (`tree-on-water.png`, `bridge.png`, `zone-on-water.png`, `new-valley.png`, `new-bay.png`). Keep the `peek` and `audio` JSON with them.

## Gotchas

- During fiscal austerity, construction hover and toast become `... · 紧缩中暂停新建` / `紧缩状态下暂停新建...` and hide the usual refuse strings. See [ledger, loans, and austerity](./ledger.md).
- The 地形 radio keeps its last choice for the rest of the page session. `new-city` without `--preset` sets 平原 explicitly; drive the radios by hand only if you are testing them.
- `[data-road-level]` also keeps its last choice for the rest of the page session (including after switching cities). The bridge numbers above assume 街道; click `[data-road-level="1"]` before the drag or the tag/toast will say 小路 / 大道 with a different ¥ total.
- The terrain seed is random for every new city, so river and lake positions change. Find water with `tile()` reads instead of hard-coding tiles in a new city. The demo river is fixed.
- `drag` and `hover` points must be on screen. A point under the toolbar or off the 1440×900 viewport silently does nothing, and `peek` is `null`. Run `look` at the target first.
- A bridge tile counts as water for zoning, so a zone drag across a bridge reports `跳过 N 格水面` with the error sound.
- A bridge tile is water *and* road: 公交站 / 树木 / 公共 refuse pure water, but hovering a bridge often shows a road tag (or `peek: null` if the mode is still 线路). Drive `water-refuse` on a non-road water tile.
- `--audio` counts Web Audio nodes through CDP. The error cue is 2 oscillators and no noise buffer, the zone cue is 1 oscillator plus 1 buffer, and a tool switch is 2 oscillators. Switch tools before the measured action, not during it. Keep the city paused, because the ambient birdsong adds oscillators while the sim runs. A user who muted sound (`dreamcity.muted`) gets no nodes at all.
- `[data-green]` keeps its last choice for the rest of the page session, like road level. The tree-on-water tag is `种树 · 水面不能建造，只能铺桥` only when 银杏树 (`[data-green="-1"]`) is pressed; after placing a 喷泉 it reads `喷泉 · 水面不能建造，只能铺桥`. The toast is the same.
