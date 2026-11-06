# Proof run

- **When:** 2026-11-06 Asia/Hong_Kong (maintain-verify pass on `0490d15`)
- **Features:** all nine map entries (welcome-new-city, build-utility-road-zone, save-restore, layers-hud, road-levels, lot-card, terrain-water, map-expansion, bus-lines)
- **Harness:** `control-dreamcity` launch (preview) → doctor → browser open → drive → evidence → cleanup
- **Outcome:** live pass clean. Doc drifts fixed: toolbar label 浏览 (not 选择); map-expansion no longer claims new city starts paused (`replaceCity` keeps prior speed); save-restore summary mentions edit-idle `saveSoon(1000)`.
- **Evidence:** folders under `artifacts/` (survive cleanup); refreshed screenshots/snapshots where re-driven
- **Stand-in notes:** headless Chromium + SwiftShader on the agent box (not a GPU desktop / Tauri build); production `vite preview`
