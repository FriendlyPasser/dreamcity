# Proof run

- **When:** 2026-10-31 Asia/Hong_Kong
- **Feature:** `features/build-utility-road-zone.md`
- **Harness:** `control-dreamcity` launch (preview) → doctor → browser open → drive → evidence → cleanup
- **Outcome:** utility placed (1), road at (106,118), zone at (108,120) with home, growth to 5 buildings / pop 19
- **Evidence:** `artifacts/build-utility-road-zone/` (survived cleanup)
- **Stand-in notes:** headless Chromium + SwiftShader on the agent box (not a GPU desktop / Tauri build); production `vite preview` rather than a cold VM image
