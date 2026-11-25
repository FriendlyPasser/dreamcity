# Language

设置 → **语言** (`#lang`) is a `<select>` with 中文 and English. The choice is a local preference (`localStorage` key `dreamcity.lang`), never part of a city save, and never read by the simulation. Switching it saves the current city, then reloads the page so every label is translated at load. The browser default is English unless the first preferred language is Chinese; this harness pins 中文 on `browser open` unless `--lang en` is passed, so the Chinese labels in the other feature files stay the ones you assert. Month-end reports keep the language they were written in; a city loaded in the other language drops them until the next month end.

## Sub-features

- `lang-select` shows `#lang` in `#drawer-settings` (`label.lang-row` is 语言) with options 中文 (`zh`) and English (`en`). The selected value is `zh` or `en`; `document.documentElement.lang` is `zh-CN` or `en`, matching `localStorage.dreamcity.lang`.
- `lang-switch` changes `#lang` to the other value: the page reloads, `document.documentElement.lang` and `localStorage.dreamcity.lang` match the new choice, and chrome such as `#btn-settings` reads Settings (or 设置 when switching back).
- `lang-not-in-save` leaves city files and IndexedDB records without a language field; only `dreamcity.lang` in `localStorage` holds the preference (other keys are unchanged by the switch).

## How to get to it (user POV)

- Open **设置**. The **语言** row sits under **城市名称**.
- Pick **English** or **中文**. The city saves and the page reloads in that language.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` (this pins 中文). A loaded city is enough; the demo is fine.
- After a reload, wait until `window.dreamcity.ready` (or `doctor` reports ready) before the next click.

- **Default is Chinese.** `click --selector '#btn-settings'`. `#lang` is `zh`; `document.documentElement.lang` is `zh-CN`; `#btn-settings` reads 设置. Screenshot `language/zh-settings.png`.
- **Switch to English.** `select --selector '#lang' --value en` (the command waits for the reload and `dreamcity.ready`). `document.documentElement.lang` is `en`; `localStorage.dreamcity.lang` is `en`; `#btn-settings` reads Settings. Screenshot `language/en-settings.png`.
- **Switch back.** `select --selector '#lang' --value zh` and confirm 设置 and `lang=zh`.
- **Proof.** The two screenshots plus the `lang` / `localStorage` reads above.

## Gotchas

- `addInitScript` only writes `dreamcity.lang` when the key is missing, so a switch-and-reload is not overwritten back to 中文.
- `browser open --lang en` starts the session in English. Leave that off for every other recipe; those files assert Chinese text.
- The language is chosen once per page load. Do not expect labels to change before the reload finishes.
- Player-typed names stay as typed; English uses a Latin face, with the CJK face kept as fallback.
- Do not treat `DREAMCITY_LANG` (unit tests / worker) as a browser proof path.
- A language switch reloads the page. A pending 城市小事 can open `#event-dialog` after `dreamcity.ready` and intercept the next click (settings, `#lang`, tools). The sim also resumes at its previous speed. Dismiss or defer the dialog (Escape defers it) and pause before continuing. Month-end reports and album captions keep the language they were written in.
