# Neighbourhood stories and keepsake plaques

Occupied shops can start a 4-act, cross-year neighbourhood story. `#story-notice` reads **街坊故事有新一幕** (class `chip warn`) when an act is pending, or **街坊故事簿** once endings exist and nothing is pending. Choosing an option goes through `#confirm-dialog`. The last act hangs a gold plaque on the shop card. A full four-act ending is years of play; a short run should play any pending act that is already visible.

## Sub-features

- `notice`: `#story-notice` is hidden until a pending act or an ending exists; it has class `warn` when pending.
- `acts`: title `{店名} · 第 n 幕，共 4 幕`; choices `[data-choice="0"|"1"]`, plus **稍后再看** (`data-choice="cancel"`).
- `progress`: after a choice, that story’s `pending` becomes false and `act` / `wait` advance. A second shop can still keep the chip on 街坊故事有新一幕.
- `plaque`: after the last choice, the building card shows a `.keepsake-badge` (老店铭牌). Not reachable in a short run unless the city already has a final act or an ending.
- `journal`: 街坊故事簿 / 合上故事簿 when endings exist.
- `demolish-confirm`: demolishing a plaque shop asks **要和老店道别吗？**

## How to get to it (user POV)

- Click the **街坊故事有新一幕** chip, or browse a shop that has a pending act.
- Pick a choice, or **稍后再看**.

## Driving it with control-dreamcity

Preconditions: a city that already has `sim.stories` with `pending: true` (the demo 银杏街区 often grows one after a few weeks). Do not inject `sim.stories`.

- **Notice.** `#story-notice` is visible and reads 街坊故事有新一幕. Screenshot `neighborhood-stories/notice.png`.
- **Act.** `click --selector '#story-notice'`. `#confirm-dialog` opens; `#confirm-title` matches `花店 · 第 1 幕，共 4 幕` (name varies). Screenshot `neighborhood-stories/act.png`.
- **Choice.** `click --selector '#confirm-choices [data-choice="0"]'`, `settled`. That story’s `pending` is false. If another shop is still pending, the chip stays on 街坊故事有新一幕.
- **Proof.** The chip, the dialog title/choices, and the updated `sim.stories` entry. Report plaque / 第 4 幕 unreachable unless the city already has them.

## Gotchas

- A natural 4-act wait is years. Play a pending act if the chip is already up; do not use edit injection as proof.
- After a language switch the same dialog is translated (for example `florist · Act 2 of 4`).
- The chip lives in the same `.notices` stack as festival toasts; a compact viewport can also hide other HUD chips, but this button is a separate control.
