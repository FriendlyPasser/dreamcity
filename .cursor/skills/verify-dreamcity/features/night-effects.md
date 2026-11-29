# Night reflections, smoke and lights

At night, vehicles show lights, and open water near the shore can show reflections. Chimneys emit smoke in kind, season and time windows: factories from 7–17h (daytime), bathhouses from 17–21h, and homes / cottages in winter from 5–8h (`chimneyActive` in `src/ambience.ts`). 写真馆 → **夜晚** is the user path to night without waiting on the clock; it is not the path to factory smoke. 设置 → `#daynight` toggles **☾ 昼夜交替** and **☀ 一直白天**. Ground shadows are painted under buildings and trees and follow the clock (long at dawn and dusk, short at noon, faint at night and under cloud). In 小雨 / 小雪 the top of the screen greys (rain more than snow), wet ground shifts cooler, and 住宅 / 小店 / 商住楼 roofs carry winter snow (flat roofs a cap; pitched roofs from the ridge, a strip of tiles left at the eave). Walkers' umbrellas live in [city look](./city-look.md).

## Sub-features

- `photo-night`: in 拍照模式, `[data-photo-time="night"]` sets `dreamcity.photo.time` to `night` and `dreamcity.night` to 1.
- `smoke`: `dreamcity.nightFx.smoke` is a count of active chimneys (a `?e2e` hook). Factory chimneys count in the daytime window, so a 写真馆 **夜晚** pose over the demo factories can still read `smoke === 0`.
- `ripples`: `nightFx.ripples > 0` only when looking at a night-time waterfront, not inland.
- `always-day`: `#daynight` (`aria-pressed` is true for ☾ 昼夜交替). 一直白天 clears night presentation.
- `shadows-weather`: time-of-day ground shadows, rain/snow haze, wet-ground grading, and winter roof snow on ordinary 住宅 / 小店 / 商住楼. Pose with 写真馆 冬 / 小雨 / 小雪; screenshot `night-effects/maintain-2026-11-29-winter-snow.png`.

## How to get to it (user POV)

- Open **拍照**, pick **夜晚**, look toward water (for reflections) or wait for a bathhouse evening / winter-morning chimney.
- To see factory smoke, open **拍照** and pick **正午** (or wait until daytime 7–17h) over a factory.
- Or wait for night, or switch **昼夜交替** / **一直白天** in 设置.

## Driving it with control-dreamcity

Preconditions: healthy doctor; the demo has factories and water. Pause is fine for a posed photo. A photo pose keeps particles running.

- **Photo night.** `#btn-settings` → `#shot`. `click --selector '[data-photo-time="night"]'` (`aria-pressed=true`). `dreamcity.night` is 1. `nightFx.smoke` may be 0 over the demo factories (their chimneys are daytime-only). Point the camera at shore water if you want `nightFx.ripples > 0`. Screenshot `night-effects/photo-night.png`.
- **Factory smoke.** Still in 拍照, `look` a factory, `click --selector '[data-photo-time="noon"]'`. `nightFx.smoke` is > 0 on the demo. Screenshot `night-effects/noon-smoke.png`. Leave with `#photo-exit` or Escape.
- **Always-day control.** In 设置, `#daynight` reads ☾ 昼夜交替 when alternating (`aria-pressed=true`).
- **Proof.** The 夜晚 button and `night === 1` for night; the 正午 (or clock midday) pose and `nightFx.smoke > 0` for factory chimneys. Do not treat `setTime` as the user path; say so if you only used it to reach a waterfront look.

## Gotchas

- `nightFx` and `night` are e2e hooks. The user-visible path is 写真馆 or the clock.
- Do not assert `nightFx.smoke > 0` on a 写真馆 夜晚 pose over factories; that window is 7–17h, not night.
- An inland look at night can have `ripples === 0` even when some other chimney is on. Point the camera at shore water before calling ripples missing.
- Album / postcard shots must not leave a fade or photo pose on the live view; exit 拍照 before other recipes.
