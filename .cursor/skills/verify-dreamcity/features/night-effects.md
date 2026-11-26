# Night reflections, smoke and lights

At night, chimneys emit smoke in kind, season and time windows, vehicles show lights, and open water near the shore can show reflections. 写真馆 → **夜晚** is the user path to night without waiting on the clock. 设置 → `#daynight` toggles **☾ 昼夜交替** and **☀ 一直白天**.

## Sub-features

- `photo-night`: in 拍照模式, `[data-photo-time="night"]` sets `dreamcity.photo.time` to `night` and `dreamcity.night` to 1.
- `smoke`: `dreamcity.nightFx.smoke` is a count of active chimneys (also appears by day for factories). It is a `?e2e` hook.
- `ripples`: `nightFx.ripples > 0` only when looking at a night-time waterfront, not inland.
- `always-day`: `#daynight` (`aria-pressed` is true for ☾ 昼夜交替). 一直白天 clears night presentation.

## How to get to it (user POV)

- Open **拍照**, pick **夜晚**, look toward water or a chimney.
- Or wait for night, or switch **昼夜交替** / **一直白天** in 设置.

## Driving it with control-dreamcity

Preconditions: healthy doctor; the demo has chimneys. Pause is fine for a posed photo.

- **Photo night.** `#btn-settings` → `#shot`. `click --selector '[data-photo-time="night"]'` (`aria-pressed=true`). `dreamcity.night` is 1; `nightFx.smoke` is > 0 on the demo. Screenshot `night-effects/photo-night.png`. Leave with `#photo-exit` or Escape.
- **Always-day control.** In 设置, `#daynight` reads ☾ 昼夜交替 when alternating (`aria-pressed=true`).
- **Proof.** The 夜晚 button, `night === 1`, and the smoke read. Do not treat `setTime` as the user path; say so if you only used it to reach a waterfront look.

## Gotchas

- `nightFx` and `night` are e2e hooks. The user-visible path is 写真馆 or the clock.
- An inland look at night can have `ripples === 0` even when smoke is on. Point the camera at shore water before calling ripples missing.
- Album / postcard shots must not leave a fade or photo pose on the live view; exit 拍照 before other recipes.
