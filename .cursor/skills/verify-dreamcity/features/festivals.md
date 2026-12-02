# Festivals and city events

Four seasonal festivals run on fixed calendar dates for 7 days each: **雪灯节** (2/10), **花见** (4/1), **夏日祭** (7/20) and **银杏祭** (11/3). The chip `#fest` beside the date counts down to the next one (hidden at viewport widths ≤1100px, including 960×600 and 390×844), turns warm (`.soon`) in the last 7 days, and reads `X · 第 N 天` (`.on`) while it runs. During a festival the map gets lantern and flag strings across the streets, a small 櫓 with strings to the corners in every park, 屋台 stalls, crowds, more pedestrians, and fireworks at night. The decorations come down when it ends. None of this is saved: it is all drawn from the sim date. How lively a festival is depends on the city (花见: cherry trees and parks; 夏日祭: shops and food supply; 银杏祭: ginkgo trees; 雪灯节: mood and homes near water). Livelier means more decorations, a bigger mood lift and more shop income. On the last day a toast sums it up in one line against last year.

City events (城市小事, 15 kinds, including the age events 入学式, 成人式, 街区里的婚礼 and 金婚纪念) are chosen by season and city state. The dialog names the street (`#event-place`, 「地点：…」); each answer leaves a small trace on that street for about 20 days (a table, stalls, a snowman, leaf piles…). The camera glances there (`actions.glance`, 5 seconds) and, if it is still at that spot, returns to the pre-answer view and closes the building card. A pan, zoom, or rotation during the hold cancels the return. (Hint 带我去 / 最差 / 最缺 still use `locate` and do not auto-return.) Answers can be undone with Ctrl+Z.

## Sub-features

- `fest-chip`: `#fest` text and classes, and its `title` (liveliness inputs, last year's attendance; may also include `节日经费：…` when funding is not 不拨, and liveliness parts such as `神社覆盖 %`).
- `fest-notice`: status line `再过 N 天是X。…` once when the 7-day notice window opens, `X开始了。…` on day 1.
- `fest-decor`: `window.dreamcity.festive.pieces > 0` while on, 0 off; `festival` is the running festival id or null.
- `fest-fireworks`: `festive.bursts` / `sparks` rise at night while the game runs; always 0 under prefers-reduced-motion (`festive.reduced`).
- `fest-crowd`: `festive.crowd` (0–1) multiplies pedestrians.
- `fest-summary`: toast `今年的X来了 N 人，…` on the last day; when tourists attended it may insert `其中游客 N 人。`; `sim.festLast[i]` holds the attendance.
- `event-place`: `#event-place` reads `地点：<street>` when the event has a spot.
- `event-trace`: `sim.traces` entries `{kind, at, until}`; `festive.marks` counts traces drawn in view.
- `event-undo`: Ctrl+Z after an answer restores money, mood and the pending event, and removes the trace.

## How to get to it (user POV)

- Play the demo (opens on 1 September). The chip reads `银杏祭 · 还有 N 天`; 银杏祭 starts on day 62 (3 November).
- Watch the streets around shops, parks and ginkgo trees fill with lanterns and stalls; wait for night to see fireworks.
- City events appear as the 城市小事 alert in the alert strip at month end; click it and pick an answer, then look at the street it names.

## Driving it with control-dreamcity

Preconditions: healthy doctor; `browser open` on the demo; pause with `press --key p` (a festival lasts only ~3.5 s at 1×).

- **Countdown.** `eval --expr 'd => d.setDay(56)'`; `#fest` reads `银杏祭 · 还有 6 天` with class `soon`; `festive.pieces` is 0. The last day of the countdown (`setDay(61)` for 银杏祭) reads `明天是银杏祭`, not `银杏祭 · 还有 1 天`.
- **Festival day.** `eval --expr 'd => d.setDay(63)'`, `look --x 132 --y 128 --zoom 1.6`; `festival` is `ginkgo`, `#fest` reads `银杏祭 · 第 2 天`, `festive.pieces > 5`. Screenshot `festivals/ginkgo-day.png`. Other festivals: yuki day 160, hanami 211, natsu 320 (first year).
- **Compact HUD.** `viewport --width 960 --height 600`: computed style of `#fest`, `#date` and `#clock` is `display: none` even when `#fest` still has text such as `银杏祭 · 还有 62 天`. Restore `viewport --width 1440 --height 900`. Screenshot `festivals/compact-960.png`.
- **Night.** `eval --expr 'd => { d.setWeather("clear"); d.setTime(0.03) }'`, resume (`press --key p`), wait ~1 s, pause; `festive.bursts > 0`. Screenshot `festivals/ginkgo-night.png`.
- **Summary.** Resume at 1× from day 63; `wait --fn '() => /今年的银杏祭来了/.test(document.querySelector("#toast").innerText)' --timeout 20000`. Then `festival` becomes null, `pieces` 0, `sim.festLast[3] > 0`.
- **Event trace.** Paused: `eval --expr 'd => d.queueEvent("market")'` (if another event is already pending, use that dialog — do not hard-code `host`; click a visible `#event-choices [data-choice]`). Click `[data-alert="event"]` if the dialog is not already open, then a choice. Record `camera` before the click; after the answer the camera jumps to the place and a trace appears (`sim.traces`). Do not pan. After ~5s (`GLANCE_MS`), if the camera was left at the jump, it returns to the pre-answer view and `#building-card` is `[hidden]`. Screenshot `festivals/event-trace.png`. `press --key Control+z`: money and the trace go back, and the pending event returns. Esc on the open dialog defers it (toast starts `这件城市小事先放一放`).

## Gotchas

- A new 城市小事 toasts `城市小事「…」：点右上角提醒栏「✧ 城市小事待处理」来处理。` and shows the chip `✧ 城市小事待处理` (`[data-alert="event"]`). Esc on the dialog defers it: `这件城市小事先放一放：点提醒栏「✧ 城市小事待处理」随时回来处理（处理前不会有新的小事）。`. Esc or cancel now queues `updateAlerts` from the dialog's `cancel` listener (`src/main.ts`), so the chip should appear without unpausing. Assert the toast immediately; if the chip is still missing after a short wait, that is a product gap, not a reason to only test the unpaused path.


- Sim days (500 ms at 1×) and the visual day/night cycle (150 s, real time) are separate: `setTime` sets the look, not the sim date. Fireworks need night light (> .35) and an unpaused game; they freeze while paused.
- Decorations are drawn only for the view (re-bucketed every 8 tiles) and at zoom ≥ .3; zoomed far out `pieces` is 0 even during a festival.
- Without shops, parks or the festival's trees in view, a festival can look quiet: liveliness also sets how many street sites get decorated.
- `queueEvent` / `setDay` / `setTime` are test hooks; use them to reach a date, not to stand in for the player's choices.
- With `FESTIVAL.effects=false` (tests only) the sim matches the pre-festival golden fingerprint.
