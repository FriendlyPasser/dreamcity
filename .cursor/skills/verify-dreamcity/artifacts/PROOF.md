# Proof run

- **When:** 2026-11-04 Asia/Hong_Kong (maintain-verify pass on `87e9070`; no product change since `7a733de`)
- **Features:** all nine map entries (welcome-new-city, build-utility-road-zone, save-restore, layers-hud, road-levels, lot-card, terrain-water, map-expansion, bus-lines)
- **Harness:** `control-dreamcity` launch (preview) → doctor → browser open → drive → evidence → cleanup
- **Outcome:** live pass clean for product behavior. Harness fix: `browser open --welcome` returned before `#welcome` opened, so the Escape check in welcome-new-city read `open: false` before the dialog was even up (a false failure). It now waits for the dialog; re-driven twice with `open: true` after Escape.
- **Evidence:** folders under `artifacts/` (survive cleanup)
- **Stand-in notes:** headless Chromium + SwiftShader on the agent box (not a GPU desktop / Tauri build); production `vite preview`
