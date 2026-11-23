# Resident wishes

The **心愿** tab beside the population and milestone in the bottom bar holds up to three small wishes from residents, each about a real place in the city (a home far from a park, a quiet shop, a congested street, a home in workshop smoke, elders who want a nearby clinic or stop, a shrine before a festival) or a system not used yet (farmland, a bridge, buses, expansion, a school / 保育园 / 图书馆), or the industry wish 想买本地做的家具 (see [industry](./industry.md)), a tourist wish (title ends 想见见远道来的客人; hint to build a 火车站 or reach 60 daily tourists — 客运码头 / 机场 also count), or a garbage wish (title ends 想有一辆收运小车; hint to build a street-side 垃圾站 plus a landfill or treatment plant on the same network). The player can take a wish on (接下) or decline it (婉拒); both can be undone with Ctrl+Z. An accepted wish that comes true pays a small reward (money, or a short mood lift), toasts `心愿实现了：…。酬谢 ¥800。「…」` with the existing thanks verbatim (or the mood-lift wording). A wish whose need goes away on its own, or that was never taken on, leaves the list quietly. There is no time limit.

## Sub-features

- `wish-tab` shows `#wish-btn` in `.city-box` with the count in `#wish-count` (hidden while there are no wishes).
- `wish-list` opens `#wish-list` from the tab: one `li[data-wish]` per wish, with title, body, hint, reward, and 接下 / 婉拒 buttons or 进行中.
- `wish-jump` pans the camera to the wish's place when its title (`[data-go]`) is clicked, closes the list, and opens the building card when the wish is about a building.
- `wish-accept` / `wish-decline` are player edits, undone with Ctrl+Z; a declined wish leaves the list and a new one comes only after a while.
- `wish-reward` pays the reward the day an accepted wish comes true: toast `心愿实现了：…`, money or mood up, the resident’s thanks in the same toast.
- `wish-persist` keeps the list, accepted state and decline cooldowns through save / reload.

## How to get to it (user POV)

- Play a day or so in any city with roads; the first wish arrives on its own (in the demo: 「我们想坐公交上班」, because buses are unlocked and no line runs yet).
- Click **心愿** in the bottom-left box.
- Click a title to look at the place; click **接下** or **婉拒**; press **Esc** to close the list.
- Do what the hint says (for the bus wish: two stops and a line); within a day the reward toast appears.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo district. Wait for `wait --fn '() => window.dreamcity.sim.wishes.length > 0' --timeout 30000`, then pause with `click --selector '[data-speed="1"]'`.

- **Tab and list.** `#wish-count` equals `sim.wishes.length`. `click --selector '#wish-btn'`; `#wish-list` is visible and `#wish-items` text has the title, `酬谢 ¥800`, 婉拒 and 接下. Screenshot `wishes/list.png`.
- **Jump.** Record the camera with `eval --expr 'd => JSON.stringify(d.camera)'`. `click --selector '[data-go="1"]'`. The list closes, the camera moved, `#toast` reads `已定位：我们想坐公交上班`, and the building card shows the asking home. Screenshot `wishes/jump.png`.
- **Accept / undo / decline.** Reopen the tab, `click --selector '[data-accept="1"]'`, `settled`: the wish shows `进行中` and `sim.wishes[0].accepted` is true. `press --key Escape`, then `press --key Control+z`: accepted is false again. Declining (`[data-decline="ID"]`) removes it from the list without changing money.
- **Reward.** With the bus wish accepted, follow [bus-lines](./bus-lines.md) (clear 139,121 if a tree stands there; stops at 117,122 and 139,121; line; `#line-save`). Resume at 1× and `wait --fn '() => /心愿实现了/.test(document.querySelector("#toast").innerText)' --timeout 60000`. Money rose by ¥800 over the value right after `#line-save`; the bus wish is gone from `sim.wishes`; the toast includes `酬谢 ¥800` and `「今天坐上了第一班车。窗外的街，看起来有点不一样。」`. Screenshot `wishes/reward.png`. Assert `document.querySelector("#mail-dialog") === null` and no `[data-alert="mail"]` exists.
- **Proof.** `snapshot --path wishes/wishes.json` plus the `sim.wishes` / money reads above.

## Gotchas

- New wishes come at most every 10 days (and 20 days after a decline), so the demo's list grows from one wish on day 1 to three around day 21; do not expect three right away.
- An offered wish that was not accepted pays nothing when its need is met: it is withdrawn quietly. Accept before fixing.
- There is no mailbox or resident-letter queue. In free build money rewards read 一句谢谢 and pay nothing; the thanks still appears on completion.
- Onboarding wishes (farmland, bridge, bus, expansion) are offered once per city. The demo already has farms and a bridge and every block open, so only the bus one appears there.
- Do not use test hooks (`edit`, `setMilestone`) to stand in for play.
