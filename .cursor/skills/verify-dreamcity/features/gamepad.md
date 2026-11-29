# Gamepad and Steam Deck

A connected standard-mapping gamepad shows `#gamepad-cursor` and `#gamepad-hints` (L 光标, R 平移, RT+R 缩放, LB/RB 切换工具, A 确认, B 取消). The cursor snaps to tiles; A confirms a build, B cancels a draft. Steam Deck uses the same standard map — there is no separate Deck chrome.

## Sub-features

- `overlay`: hints and cursor appear once the pad is active (stick beyond the dead zone, or a button) and hide when the pad disconnects, when mouse / keyboard / wheel / blur or an open dialog / photo / album / celebration takes over, or when the document is hidden — not merely because sticks and buttons have been released while the pad stays connected.
- `move-confirm-cancel`: left stick moves the cursor; A confirms, B cancels.
- `tools`: LB/RB cycle tools.
- `zoom`: RT + right stick.

## How to get to it (user POV)

- Plug in a standard gamepad or a Steam Deck and move a stick or press a button.

## Driving it with control-dreamcity

Preconditions: a physical standard-mapping controller. This harness session has none.

- **Unreachable here.** Report `verified-unreachable` with prerequisite “physical standard-mapping gamepad or Steam Deck”. Keyboard and mouse already cover every action (tools, confirm, cancel, wheel zoom).
- There is no `control-dreamcity` command to stub `navigator.getGamepads`. The product e2e (`e2e/gamepad.spec.ts`) stubs a pad; that is not this harness’s live path.

## Gotchas

- No Deck-only UI to miss; if the overlay never appears, the pad is missing or not standard-mapping, not a missing feature.
- Do not treat a unit or e2e stub as live proof in this skill.
