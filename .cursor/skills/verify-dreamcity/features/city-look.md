# City look (skyline, paper, streetscape)

The city picture has a stable look of its own, separate from tools and dialogs. A built-up centre can grow a taller skyline around a neighbourhood peak (display only), ordinary 街道 and 小路 carry utility poles and wires, developed waterfronts pick up a timber quay, some house and shop fronts get a doorstep prop, roofs pick a prop, farms are a solid crop colour with a corner mark, and a faint paper grain sits over the whole view (including album shots and postcards). Zooming out switches homes, shops and mixed-use to a simpler far-art drawing; 大道 read as a darker far ribbon with tree-band edges (#361), and undeveloped land beyond the city fades into patchwork fields and woods. 写真馆 can pose 冬 / 小雨 / 小雪 to show roof snow, rain umbrellas, wet ground and a top-of-screen haze.

## Sub-features

- `skyline` is picture-only extra height from `src/skyline.ts` (#343 / #361): occupied homes and shops (occ > 0.15) score a neighbourhood peak; buildings within about 19 tiles of that centre rise by distance × growth, up to +4 floors on 高层 / 塔楼, +5 on 商住楼, +3 on 小店, +1 on 住宅. Growth is none below about 200 homes and shops and full near 600. Saved floor counts and the simulation stay unchanged; picking and 透视高楼 use the shown height. The demo 银杏街区 is well below the threshold.
- `paper` is a faint full-screen grain and wash (`src/paper.ts`) that pans with the camera and keeps a constant size at every zoom. Album pictures and postcards include it.
- `doorstep-roof` places at most one doorstep prop (自动贩卖机 / 自行车 / 盆栽 / 町内告示板; about one third of 住宅 and corner 小店 fronts stay empty; cottages never get one; vending machines light up at night) and a roof prop (盆栽、晾衣、太阳能板、天线、小菜园、鸽笼、水塔、凉棚、圆水箱, sometimes an AC unit). Far art omits both.
- `farms` draw each field as one solid crop fill (no furrows) with a scarecrow, small shed or greenhouse at the back corner; winter is dark fallow soil with residual snow, not a white blanket.
- `umbrellas` appear on walking residents when rain is heavy (`rain > 0.5`); a sitting elder does not put one up.
- `forest` draws a grown 林场 tile (`kind: "forest"`, industry 9) as a 2x2 stand: broadleaf crowns at street-tree scale (winter uses the shared bare winter tree), firs as three stacked tiers with winter snow caps, plus a roadside log pile (`src/art.ts` `drawForest`).
- `quay` (#343 / #361): open waterfront tiles get a timber quay strip (`src/waterfront.ts`); occupied or road-edge quays are narrower, empty quays wider with occasional trees. Far zoom keeps the quay readable.
- `far-art` replaces 住宅 / 店铺 / 商住楼 drawings when zoom goes below 0.42 (back to full detail above 0.48): silhouettes, colours, awnings and night windows stay, but windows, balconies, laundry and the props above drop out. Line weight is heavier on the silhouette and finer on inner detail.
- `vacant-art` (#270 / #311): a powered, nearly empty zoned building (`occ < 0.25`, not still filling) is drawn vacant at mid zoom — curtains in the windows, weeds along the base, and no night window glow. The HUD may also show `🏚 N 栋空置` (`[data-alert="abandoned"]`). A healthy 银杏街区 demo typically has none; reach it on a city that already shows that chip (or after long vacancy), then `look` at zoom ~1.5 by day and in 写真馆 夜晚.
- `street-motion` (#353 / #360): street cars and walkers are drawn from simulated journeys (`src/streetmotion.ts`, `pedestrians.ts`, `vehicles.ts`). Commute density follows morning / evening / day / night; pedestrians head to real destinations; tourists and transit passengers stay visible on the street; vehicles yield at intersections. 写真馆 time-of-day keeps the frozen traffic pose. Counts flicker — prove with a visible mover and [follow camera](./follow-camera.md), not a fixed sprite tally.
- Related looks that live in other feature files: time-of-day ground shadows, rain/snow haze and winter roof snow in [night reflections, smoke and lights](./night-effects.md); utility poles and far-zoom 大道 in [road levels](./road-levels.md); countryside fields/woods and empty-zone fenced lots in [terrain, water, and bridges](./terrain-water.md) and [build utility, road, and zones](./build-utility-road-zone.md); the watercolour wash on data layers in [layers and HUD](./layers-hud.md).

## How to get to it (user POV)

- The look is always on. Zoom the wheel (or `look --zoom`) out to read far art, avenues and countryside, and in to read poles, doorstep props, farms and roof snow.
- Open 设置 → **⎙ 拍照** and pick **冬** / **小雨** / **小雪** to pose weather and season without waiting on the calendar. Exit with Esc so later recipes see the real date.

## Driving it with control-dreamcity

Preconditions: healthy doctor; `browser open` on the demo 银杏街区 is enough for paper, poles, farms, empty lots, far art, countryside at the map edge, winter roof snow and rain umbrellas. Skyline rise needs a much larger city (about 200+ homes and shops); do not treat a flat demo skyline as a product gap.

- **Far and paper.** `look --x 128 --y 128 --zoom 0.36`. The town sits in patchwork fields; paper grain is visible across the frame, including the empty margins. Screenshot `city-look/maintain-2026-11-29-far.png`.
- **Poles.** Find a `tile().level === 1` 街道, `look` at zoom 1.5. Poles stand every third tile on one curb, with wires to the next pole; none on 大道 or 步行商店街. Screenshot `city-look/maintain-2026-11-29-poles.png`.
- **Farm.** `list()` a `kind: "farm"`, `look` at zoom 1.5: solid crop colour, a corner mark, no furrows. Screenshot `city-look/maintain-2026-11-29-farm.png`.
- **Empty lot.** A zoned tile with no building shows a low fence around a weedy, zone-tinted plot (grid lines only while a zone tool is selected).
- **Winter / rain.** `click --selector '#btn-settings'`, `click --selector '#shot'` (`body.photo-mode`, `#photo` visible). `click --selector '[data-photo-season="winter"]'` and `[data-photo-weather="snow"]`: ordinary 住宅 / 小店 / 商住楼 roofs carry snow (flat roofs a cap; pitched roofs from the ridge, a strip of tiles left at the eave). Then `[data-photo-weather="rain"]` and `[data-photo-time="noon"]`: walkers hold umbrellas, ground shifts cooler, a grey haze sits at the top of the screen. Screenshot `city-look/maintain-2026-11-29-winter-snow.png` and `city-look/maintain-2026-11-29-rain-umbrellas.png`. Esc leaves 写真馆.
- **Skyline (when eligible).** On a city with enough homes and shops, compare a high-land-value 高层 / 塔楼 `look` against `tile()` / listing floors — the shown height can exceed the saved floors. On 银杏街区, `list()` homes + shops + towers stays around 30, so no extra floors.

## Gotchas

- Skyline, poles, paper, doorstep and roof props, farm marks and far art are picture-only: they do not change the save, upkeep or simulation.
- Far-art zoom uses a 0.42 / 0.48 hysteresis so the drawing does not flicker. At 0.45 the view may still be the last mode.
- Factory chimney smoke still follows the 7–17h window in [night-effects](./night-effects.md); a 写真馆 夜晚 pose will not puff factories.
- The demo is too small for a skyline. Do not keep zooming or growing one short session hoping the centre will sprout extra floors.
