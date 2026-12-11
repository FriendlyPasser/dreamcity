# Ledger, loans, and austerity

The **资金** chip opens the finance drawer (税率 — including **按富裕程度细分** `#tax-split-r` and **按产业细分** `#tax-split-i` — 分项预算、**补贴与经费** `#funding-policies`、**慢慢付，也记得住** `#installment-plans`、简要 `#ledger` 和月度趋势). The residential master slider `#tax-r` shows the set bracket as `N 点` (commercial / industry sliders stay `N%`). Opening 按富裕程度细分, the 拮据 / 小康 / 宽裕 labels (`#tax-res-poor`, `#tax-res-mid`, `#tax-res-rich`) are the effective rates after the wealth multiplier (default bracket 9: 小康 `5.4%` while the city's residential population is at most 800; the sliders themselves remain the set brackets). Since #340 the residential rate climbs with population: the per-point coefficient goes from 0.006 at ≤ 800 residents to 0.0075 at ≥ 1,200, so default 小康 reads about `6.75%` in a large city. The ledger's 住宅税 row uses the same effective percents in its meta (当前税率 …). From there, **账本明细与预测** opens `#ledger-dialog` (title 收支明细与资金预测): month-to-date and a 6-month cash forecast, expandable income and expense rows, and the **信用金库** where the player can borrow or repay a loan. A cash-risk chip and the **⚠ 财政紧缩中** chip open this same dialog. Three consecutive negative month-ends trigger austerity: no new construction, no new loans, and budget sliders cap at 100%, until month-end money is back to ≥ ¥0. Free build hides the treasury (资金不限，无需借贷).

## Sub-features

- `tax-splits` in the finance drawer: `#tax-split-r` (按富裕程度细分) exposes 拮据 / 小康 / 宽裕 as `[data-tax-res="poor|mid|rich"]`; `#tax-split-i` (按产业细分) exposes 工坊 / 科技园 / 农田 / 林场 as `[data-tax-ind="works|tech|farm|forest"]`. `#tax-r` reads `9 点` at the default bracket; `#tax-res-mid` reads `5.4%`. Expanding 住宅税 in `#ledger-dialog` lists those effective rates (e.g. 小康 5.4% in a small city), not the raw bracket.
- `installments` shows `#installment-option` / `#installment-toggle` / `#installment-price` (分 12 个月付) on the construction bar when a placement costs ≥ ¥2,600 (8% surcharge, 12 months). Checking the box keeps the upfront payment at ¥0; `#cost-tag` can add 分12个月. The finance drawer lists the plan under `#installment-plans` (慢慢付，也记得住) / `#installment-list`. The detailed book has a 工程分期 row (`[data-led-row="installments"]`).
- `reserve-interest` pays monthly interest of 0.2% on money above ¥30,000, capped at ¥200, and shows as 储备金利息 (`[data-led-row="reserveInterest"]`) after a settlement. The short `#ledger` can list this income after a month end.
- `funding-policies` opens `#funding-policies` (summary 补贴与经费) in the finance drawer. The selects are `[data-funding="fare"]` 公交票价 (免费 / 半价 / 原价 / 加价), `festival` 节日经费 (不拨 / 少量 / 充足), the 产业补贴 fieldset (`works` 工坊, `tech` 科技园, `farm` 农田, `forest` 林场, `shops` 商业: 无 / 低 / 高), and `childcare` 育儿补贴 (无 / 低 / 高). Changing a select is a player edit. 公交票款 income and 公交票价补贴 post daily from that day's ridership and fare (每天按当天的客流和票价计入 / 每天按当天的票价计算补贴); the other funding rows still settle at month end (节日经费, 工坊补贴, …). During austerity the selects are disabled and `#funding-status` visible text is `⚠ 紧缩中 · 暂停` (the long sentence 财政紧缩中：公交恢复原价，补贴与经费暂停。 is the element's `title` only)
- `open-ledger` opens `#ledger-dialog` from `#open-ledger` in `#drawer-finance`. The title is 收支明细与资金预测; `#led-mtd` reads 本月进行中; after the first month `#led-forecast` reads 6 个月后预计 (before that, 等待首月结算).
- `expand-row` expands a category with `[data-led-toggle]` (e.g. `roads`): `aria-expanded` becomes `true` and `.led-items` lists the line items (街道 / 小路 / 大道).
- `trends` opens `#trends` in the finance drawer; `[data-trend-span="12"]` is pressed by default (近 1 年) and `[data-trend-span="36"]` switches to 近 3 年.
- `treasury` shows `#treasury-box` in the drawer (`授信 ¥… · 在贷 N 笔`) on a usual city. `#open-treasury` opens the same dialog and scrolls to `#ledger-treasury` (授信额度 / 在贷待还 / 可用额度 / 在贷笔数 `0 / 3 笔`).
- `borrow` clicks `[data-loan-tier="small"]` (小额贷款 +¥5,000, 12 months, monthly 0.5%). Money rises by ¥5,000; `#treasury-count` reads `1 / 3 笔`; a row 小额贷款 #1 appears with 待还 ¥5,000, 剩余 12 期, and **提前还清 ¥5,000**. Medium and large are ¥15,000 / 24 months / 0.8% and ¥40,000 / 36 months / 1.2%. At most 3 loans at once.
- `repay` clicks `[data-loan-repay]` and clears that loan; money returns the remaining principal; the toast reads `已提前还清贷款 #N`.
- `cash-chip` shows `#alerts [data-alert="cash"]` when money is already gone or the forecast says it will run out; the chip opens `#ledger-dialog`, the chip wording is 资金已见底 or 预计 N 个月后（…）资金见底; `#led-forecast .led-warn` uses 资金已见底（≤ ¥0） when already out, so it does not repeat the chip verbatim.
- `austerity` after three negative month-ends shows `#alerts [data-alert="austerity"]` (⚠ 财政紧缩中). The chip opens the dialog, scrolls to the treasury, and `.treasury-austerity` reads `连续 N 个月底资金为负触发财政紧缩`. Loan tier buttons are disabled; budget sliders `max` is `100`; construction hover reads `… · 紧缩中暂停新建` and the toast refuses the edit. It lifts when month-end money is ≥ ¥0.
- `free-hides-treasury` hides `#treasury-box` in free build; `#ledger-treasury .treasury-free` reads `自由建造模式下资金不限，无需借贷。`

## How to get to it (user POV)

- Click the **资金** chip, open **补贴与经费**, and change a fare, festival, industry or childcare policy. Then **账本明细与预测 →**, or **信用金库 ›**.
- Click a **资金见底** or **⚠ 财政紧缩中** reminder chip.
- In the dialog, expand a row, borrow or repay in 信用金库, close with ✕ (`#ledger-close`) or Escape.
- 设置 → ∞ 转为自由建造 hides the treasury.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo district (or any usual city with money). Pause the sim (`[data-speed]` so `state.speed` is 0) before borrowing, so a month end does not start repayment mid-check.

- **Finance drawer and trends.** `click --selector '#hud-money'`. `#drawer-finance` is visible; `#tax-r` matches `N 点`. `click --selector '#tax-split-r summary'`: default `#tax-res-mid` is `5.4%`. `#treasury-box` is visible and `#treasury-sum` matches `授信 ¥… · 在贷 0 笔`. `click --selector '#funding-policies summary'`: `#funding-policies` is open; `[data-funding]` counts 8. Set `[data-funding="fare"]` to `half` (半价); `eval --expr 'd => d.sim.funding.fare'` is `half`. `click --selector '#trends summary'`, then `click --selector '[data-trend-span="36"]'` so that button is `aria-pressed="true"`. Screenshot `ledger/funding.png`.
- **Open the ledger.** `click --selector '#open-ledger'`. `#ledger-dialog` is open; `#ledger-title` is 收支明细与资金预测; `#led-mtd` contains 本月进行中. Close with `click --selector '#ledger-close'`.
- **Treasury and borrow.** `click --selector '#hud-money'`, then `click --selector '#open-treasury'`. `#ledger-treasury` is in view; `#treasury-count` is `0 / 3 笔`; `#treasury-loans-empty` is visible. Record money from `state`. `click --selector '[data-loan-tier="small"]'`. Money is ¥5,000 higher; `#treasury-count` is `1 / 3 笔`; `.treasury-loan-item` contains 小额贷款 #1 and 待还 ¥5,000; the status line reads `已借入小额贷款 ¥5,000`.
- **Repay.** `click --selector '[data-loan-repay="1"]'`. Money is back; `#treasury-count` is `0 / 3 笔`; toast is `已提前还清贷款 #1`. Close the dialog.
- **Free build hides treasury.** From 设置, `click --selector '#go-free'` and confirm `#confirm-choices [data-choice="ok"]`. `click --selector '#hud-money'`: `#treasury-box` is hidden. `click --selector '#open-ledger'`: `.treasury-free` contains `自由建造模式下资金不限，无需借贷。`
- **Proof.** `screenshot --path ledger/treasury.png` with the treasury visible (after a borrow, or empty); `snapshot --path ledger/treasury.json` recording money and `sim.loans`. For austerity, only prove the chip and banner if the city actually has `sim.austerity.active` (three negative month-ends); do not import a crafted save to stand in for play.

## Gotchas

- `#ledger` in the finance drawer is the short month-end summary (住宅税（按收入）, 商业和工业税, 维护, and 贷款利息 / 贷款本金 / 工程分期 / 储备金利息 when those apply). The detailed book is `#ledger-dialog`. Since #357 its 支出明细 can include a 工资 row: the public-facility payroll (60% of budget-adjusted facility maintenance) is moved out of the per-service maintenance rows into that row (demo 银杏街区, 11 月: 工资 −¥912). See [industry](./industry.md) for the trade rows still listed in `#ledger`.
- The first month has no forecast sample: `#led-forecast` reads 等待首月结算, not 6 个月后预计. Speed to day 31 if you need the forecast card.
- Austerity rewrites construction hover and toast on roads, zones, trees, services, stops, track, and expansion. If a recipe asserts a specific refuse string (水面不能建造, 小路太窄, …) and the city is in austerity, the austerity wording wins. Wait until month-end money is ≥ ¥0, or start a new usual city.
- Free-build conversion is one-way. Do it last, or start a fresh city afterwards.
- Do not use `edit` to inject loans or austerity. Borrow and repay through the treasury buttons.
