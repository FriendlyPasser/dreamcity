# Proof run

- **When:** 2026-11-08 Asia/Hong_Kong (maintain-verify pass on `ff419d0`)
- **Features:** all nine map entries (welcome-new-city, build-utility-road-zone, save-restore, layers-hud, road-levels, lot-card, terrain-water, map-expansion, bus-lines)
- **Harness:** existing preview at `http://127.0.0.1:5179/` (`ff419d0`) → doctor → browser open --welcome → drive (no second `browser open`; demo via `#start-demo`) → evidence → cleanup
- **Doc fixes this pass:**
  - `lot-card.md` — retail「正好补上」zones are 商业区 / 商住一体区 (not 市场)
  - `save-restore.md` — import does not use `#confirm-dialog` unless the outgoing save fails (重试 / 不保存，继续… / 取消，留在当前城市)
  - `terrain-water.md` — user path is 公交 → 建站; hover tag prefix stays `公交站 ·`
  - `bus-lines.md` — same 建站 label; below 小镇 the 公交 tool stays enabled, only `[data-transit]` tiles get `locked`, hint `公交在居民达到 150 人（小镇）时解锁`
- **Product gaps:** none observed
- **Unreachable:** none
