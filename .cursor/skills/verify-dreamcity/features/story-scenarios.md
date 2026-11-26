# Story scenarios

The new-city dialog has a second tab, **故事剧本**. It offers five pre-built scripts. Each start is already a playable town (homes, jobs, services, a starting treasury). A HUD chip tracks **剧本 n/2**; opening it shows the script title, the introduction, and the two goals. Finishing both leaves the city open. Goal completion is a long play and is not required of a short verification run.

## Sub-features

- `scenario-tab` shows the 开局类别 tablist: `#regular-tab` **常规开局** and `#scenario-tab` **故事剧本**. The script tab reveals `#scenario-start` and hides 玩法 / 地形.
- `picker` lists `input[name="new-scenario"]` values `smoke` 煤烟散去之后, `islands` 潮声群岛, `academy` 银杏学园都市, `spring` 老街的春天, `harbor` 坡道上的海港町. `#scenario-intro` and `#scenario-preview-goals` (two `<li>`) update with the selection.
- `start` clicks `#start-scenario` **开始剧本** (Enter on `#new-name` also starts the script when this tab is selected). A blank name becomes the script name. `dreamcity.sim.scenario` is the id; `sim.scenarioStage` starts at 0. The start toast is the first goal’s text, not the empty-land 一片新的… line.
- `hud` shows `#open-scenario` as **剧本 1/2** (then **剧本 2/2**). It opens `#scenario-dialog` (`#scenario-title`, `#scenario-summary`, `#scenario-goals`, `#scenario-close`).
- `complete` after both goals changes the summary to 剧本完成，这座城的故事还可以继续。 The city stays playable. This is a long scripted play; report it unreachable rather than using test setters.
- `playable-start` is a town that already has population and services (not an empty 经营 map).

## How to get to it (user POV)

- On 欢迎 / 我的城市, click **故事剧本**, pick a script, click **开始剧本**.
- In the city, click the **剧本 n/2** chip to reread the goals.

## Driving it with control-dreamcity

Preconditions: healthy doctor; `browser open`.

- **Tab and start.** `browser new-city --scenario spring`. Returns `scenario: "spring"`, a city name 老街的春天, `pop > 0`, and `mode: "scenario"`. `#open-scenario` is visible and reads 剧本 1/2. The toast is the first goal. Screenshot `story-scenarios/spring-start.png`.
- **Dialog.** `click --selector '#open-scenario'`. `#scenario-dialog` opens; `#scenario-title` is 老街的春天; `#scenario-summary` introduces the script; `#scenario-goals` lists two items (the current step may be marked `aria-current="step"`). Screenshot `story-scenarios/spring-dialog.png`. Close with `#scenario-close`.
- **Other scripts.** Repeat with `--scenario smoke|islands|academy|harbor` if you need the other starting towns. Do not combine `--scenario` with `--mode` / `--preset` / `--challenge`.
- **Proof.** The `new-city` return, the chip text, and the dialog screenshot. Do not treat `setMilestone` or injected `sim.scenarioStage` as proof of finishing a goal.

## Gotchas

- Until the CLI is used, the 故事剧本 tab must be selected by hand; 地形 / 玩法 radios live only on 常规开局.
- Regular `new-city` (no `--scenario`) clicks `#regular-tab` first so a previous script tab does not hide 地形.
- Completing both goals in a live run is long. Prove the tab, the start, and the chip/dialog; report goal completion unreachable.
- Starting cities are already playable; do not assert `pop === 0` or the empty-land toast.
