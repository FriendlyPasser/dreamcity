# 地方小机场

入口：公共 → 大型 · 客运 → 地方小机场（`[data-service="airport"]`）。都会 8000 人解锁；6×6 正方形空地，一侧临街，每城一座，第二座提示已有坐标；Ctrl+Z 撤销退款。自由建造不受里程碑和费用限制。

## Sub-features

- `airport-place`: 真实选公共、大型、小机场后，在一侧临街的 6×6 空地上落下航站楼。占用是对角 6×6，不是 UI 假成功。再点其它空地只保留一座，并提示已有坐标。可导入 `tourismCity()` 作为不含机场的准备城（河风小城，自由建造），但不要调用 `edit` 放机场，准备城不是建造证明。
- `airport-card`: 浏览航站楼，卡片显示 1500 人/天、精选空运 ≤12 台/天、每台额外 ¥0.48、噪音 12 格及月维护 ¥900（自由建造显示免费）。在首月结算前，或本月才建好的机场，卡片只有「地方小机场」和「暂无上月记录」，要等下一次月末才出现游客 / 空运 / 噪音 / 维护行（见 [lot-card](./lot-card.md) 的 month-books）。游客受到城市吸引力约束，不保证每天满载；空运优先挑本路网已完成出口的电器，不重复生产/出口，不取其它路网的货。
- `airport-look`: 跑道在地面 chunk，航站楼与塔台在后侧，不能把跑道画进建筑 sprite。近景 1.5、远景 .65 都要看得到跑道和后侧建筑，不被覆盖。`setTime` / `setDay` 只可作视觉条件准备，不是建造证明。
- `airport-plane`: 真实点速度 1，等只读 `dreamcity.planes > 0`，再点同一速度暂停；飞机应在跑道上或刚起飞，暂停后保持原位置。不要用 setter 伪造飞机。可用 `setDayMs([Infinity,Infinity,Infinity,Infinity])` 固定 Worker 日历以隔离表现测试，不要把固定日历说成已验证自然长期运行。48 秒表现周期中有降落滑行、停靠和起飞，余下时间留空；与模拟 RNG 无关、不进存档。
- `airport-ledger`: 对外运输维护下有地方小机场条目，游客消费含机场带来的游客；电器空运溢价进入科技园营业额、工业税和出口总额，不是凭空发给市政府一笔货款。

## How to get to it (user POV)

- 经营模式做到都会（8000 人）后，公共 → 大型 · 客运 → 地方小机场，在一侧临街的 6×6 空地上点击落下。
- 自由建造不受里程碑和费用限制，同一入口即可建。
- 用 浏览 点航站楼看卡片；月末结算后才有游客 / 空运 / 维护行。

## Driving it with control-dreamcity

Preconditions: healthy doctor after `launch` → `browser open`. Prefer a 自由建造 city so the tool is unlocked. Do not use `edit` / `setMilestone` as the place path.

- **Place.** `tool --name service`, click 大型 · 客运 then `[data-service="airport"]`. Find a 6×6 frontage with `tile()` (a candidate that is not clear will refuse; one live run failed at 114,121 and succeeded at 90,121). `look` the camera at the origin, then press `H` to hide chrome — `look()` centers the tile, and the bottom `.svc-size` dock can steal the click. `click-tile` the origin, `settled`, and read a tile inside the 6×6 as `kind: "airport"`. A second place is refused and names the existing origin. Screenshot the field. Ctrl+Z undoes and refunds.
- **Card.** Press `H` to show UI, `tool --name select`, click the terminal (not only a runway tile). If this airport was placed this month, the card is 地方小机场 + 暂无上月记录; wait for the next month end before asserting 1500 人/天 and the cargo / noise / upkeep rows.
- **Look / planes / ledger.** Near and far zoom should show the runway on the ground and the terminal behind it. For planes, run at speed 1 until `dreamcity.planes > 0`, then pause; do not forge planes. Ledger rows are under 对外运输维护 after a settlement. `setTime(.5)` / `.02` and `setDay(120)` are visual setup only.
- **Proof.** A real tool + canvas place (tile kind `airport`), the card, and any look / plane / ledger shots. Existing write-up and screenshots also live in `docs/airport-validation.md`. Cleanup when the drive is done; evidence stays under artifacts.

## Gotchas

- 必须先 harness launch → browser open → doctor，完毕 cleanup。准备城不是机场建造证明，公开工具与画布才是。
- `look()` 把目标格放到画面中心，大型设施的底部工具条会挡住点击；先按 H 收起再 `click-tile`。
- 在首月结算前，或本月才建好的机场，浏览卡片只有「地方小机场」和「暂无上月记录」。
- 现有无机场城市在自然弃置建筑时也可能触发旧分析的提示报错，见验收记录。
