# Proof run

- **When:** 2026-11-03 Asia/Hong_Kong (maintain-verify pass on `7a733de`)
- **Features:** all nine map entries (welcome-new-city, build-utility-road-zone, save-restore, layers-hud, road-levels, lot-card, terrain-water, map-expansion, bus-lines)
- **Harness:** `control-dreamcity` launch (preview) → doctor → browser open → drive → evidence → cleanup
- **Outcome:** live pass clean for product behavior; skill docs adjusted for expand-bar prefix, bus-stop-after-bridge tile choice, pause/event click gotchas, empty-lot scan, welcome demo-under-modal
- **Evidence:** folders under `artifacts/` (survive cleanup)
- **Stand-in notes:** headless Chromium + SwiftShader on the agent box (not a GPU desktop / Tauri build); production `vite preview`
