# Proof run

- **When:** 2026-11-07 Asia/Hong_Kong (maintain-verify pass on `979c834`)
- **Features:** all nine map entries (welcome-new-city, build-utility-road-zone, save-restore, layers-hud, road-levels, lot-card, terrain-water, map-expansion, bus-lines)
- **Harness:** `control-dreamcity` launch (`--mode dev`) → doctor → browser open / open --welcome → drive → evidence → cleanup
- **Doc fixes this pass:**
  - `lot-card.md` — food-gap lines cover retail / farm / mill on any zone;「正好补上 / 会长得更快」only when the lot's zone is the fix
  - `terrain-water.md` — bridge recipe resets `[data-road-level="1"]`; gotcha that road grade persists across cities in the page session
- **Product gaps:** none
- **Unreachable:** none
