# Lot and building card

With the 浏览 tool (toolbar label; harness `tool --name select`), clicking a building opens its card (name, level, coverage, land value, why it is vacant or not growing). Clicking an empty zoned lot opens a lot card titled `<区> · 空地` that says why the lot is not growing, and, when the lot's road network has residents short of food, one more line naming the gap (missing shops, farms, or workshops) and whether this lot is the fix.

## Sub-features

- `building-card` shows `#building-card` for a clicked building.
- `lot-card` shows `<区> · 空地` plus 为什么不生长 or 可以生长 and one reason line.
- `lot-food` adds the food-gap line for whichever gap is worst on the lot's road network (retail / farm / mill). Retail worst: non-shop zones get `这片路网缺商店，居民买不到足够的食物：附近划商业区`; 商业区 / 商住一体区 get `这片路网的商店不够，居民买不到足够的食物：这块地长出商店正好补上`. Farm worst: most zones get `这片路网缺农田（作物 X / 需要 Y 份）：附近划农业区`; 农业区 gets `这片路网缺作物：农田在这里会长得更快`. Mill worst: most zones get `这片路网缺工坊…：附近划工业区`; 工业区 gets the「工坊在这里会长得更快」form.
- `close` hides the card with Escape or `#card-close`.

## How to get to it (user POV)

- Pick **浏览** on the toolbar, then click a building or an empty zoned tile on the map.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open`; `browser new-city`; `look --x 106 --y 121 --zoom 1.2`.
- For `lot-food`, the road network needs residents and no shops: build the utility and road from [build-utility-road-zone](./build-utility-road-zone.md), but zone only residential.

- **Residents, no shops.** Run `tool --name service`, `click --selector '[data-service="utility"]'`, `click-tile --x 100 --y 125`, `settled`; `tool --name road`, `drag --from 106,126 --to 106,115`, `settled`; `tool --name zoneR`, `drag --from 107,115 --to 109,126`, `settled`. Run `click --selector '[data-speed="3"]'`, `wait --fn '() => window.dreamcity.sim.pop >= 5' --timeout 120000`, then `click --selector '[data-speed="3"]'` to pause.
- **Residential lot card.** Run `tool --name select`, then `click-tile` on a residential tile that `tile` reports with `zone` set and `building: 0` (scan `107–109,115–126` after growth — `--x 107 --y 124` often already has a tree). Read `browser eval --expr '() => document.querySelector("#card-body").innerText'`: it starts with `住宅区 · 空地` (for example `中密度住宅区 · 空地`) and contains `这片路网缺商店`.
- **Commercial lot card.** Run `tool --name zoneC`, `drag --from 104,119 --to 105,122`, `settled`, `tool --name select`, `click-tile --x 105 --y 120`. The card starts with `商业区 · 空地` and contains `长出商店正好补上`.
- **Building card.** `click-tile --x 101 --y 126` (the utility's front tile). The card body starts with `水电站`.
- **Close.** `press --key Escape` or `click --selector '#card-close'`; `#building-card` is `hidden`.
- **Proof.** `screenshot --path lot-card/food-gap.png` and `snapshot --path lot-card/food-gap.json` with the card open, plus the card text from `eval`.

## Gotchas

- Click an empty tile with the **浏览** tool; with a zone tool active the click paints instead of inspecting.
- The food line is absent while the network feeds itself or nobody lives there yet (the demo 银杏街区 feeds itself, so its lots show no food line). A new city with no residents also shows none.
- On a lot with no water/power the reason line is `…没有水电…` and the food line can still follow; assert by substring, not the whole card.
- A building in front can cover the lot you click; `look` the camera at the lot first.
