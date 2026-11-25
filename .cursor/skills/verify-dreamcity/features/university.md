# University (大学, #109 step 2)

新城 / 5000 unlocks a 4×4 square campus under 公共 → 大型. It needs direct street frontage, costs ¥16,000 / ¥600 monthly education-budget upkeep, is undoable and limited to one per city. When open, tech-park appliance capacity is +20%, nearby commercial custom turnover up to +15% within ten tiles. It is not ordinary school capacity.

## Sub-features

- `university-unlock`: disabled before 新城 with 居民 5000 解锁; free build unlocks for free.
- `university-place`: real public button and canvas click, 4×4 footprint and ¥16,000 deducted.
- `university-unique`: second click refuses with original coordinates; undo refunds; rebuild possible.
- `university-card`: 每城一座, 4×4, +20%, 10 格, +15% 距离递减, 月维护 ¥600; frontage removal pauses effects.
- `university-look`: main hall, clock tower, lawn, lit windows/lamps and winter snow.

## How to get to it (user POV)

Grow to 新城 (5000 residents), 公共 → 大型 → 大学, click an empty 4×4 lot next to a street. Browse tool clicks the campus card. Ctrl+Z refunds the construction; 拆除 removes it so another may be built.

## Driving it with control-dreamcity

- Launch your own instance, browser open and healthy doctor. Pause the demo. `eval 'd => d.setMilestone(7)'` is setup only, not proof of reaching the milestone.
- Find an empty street-fronting 4×4 with `tile` (no water, roads, buildings or zones, all open); demo funds suffice. `tool --name service`, `click --selector '[data-size="large"]'`, `click --selector '[data-service="university"]'`, `look` near the lot, `click-tile` top-left, `settled`. Verify opposite footprint corners and money.
- Repeat at another lot: refusal includes original `(x, y)`; Ctrl+Z refunds ¥16,000; rebuild through canvas. Browse tool opens card, check `+20%`, `+15%`, `10 格`, `¥600`.
- Set `setTime(.5)` / `.02` for day/night and `setDay(120)` for winter. Screenshot all three plus the card. Never use `edit` to stand in for building.

## Gotchas

- Visible only under 大型, unlike landmarks. Switching back to 标准 must deselect the campus.
- Bonus uses direct frontage (like neighborhood facilities), not school coverage or a separate operating state. It does not replace schools or educate homes directly.
- Commercial effect is shop/mixed-use turnover (external campus custom), not the global demand bar or household expenditure. Range uses the nearest campus edge, Chebyshev distance, multiplier `1 + .15 * max(0, 1-distance/11)`.
- Research raises capacity, not guaranteed final output: parts and freight still constrain the chain.
- Building cards use the closed 统计月 (see [lot and building card](./lot-card.md)): a building placed this month, or any building before the first month ends, shows only its kind label and `暂无上月记录` until the next close.
