#!/usr/bin/env bash
# Prove build-utility-road-zone end-to-end. Verification-only. Leaves artifacts/; cleans processes.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
BIN="$ROOT/.cursor/skills/verify-dreamcity/bin"
ART="$ROOT/.cursor/skills/verify-dreamcity/artifacts/build-utility-road-zone"
export PATH="$BIN:$PATH"
export DREAMCITY_ROOT="$ROOT"

mkdir -p "$ART"
control-dreamcity cleanup >/dev/null 2>&1 || true
control-dreamcity launch
control-dreamcity doctor
control-dreamcity browser open
control-dreamcity doctor
control-dreamcity browser new-city
control-dreamcity browser look --x 106 --y 121 --zoom 1.2
control-dreamcity browser tool --name service
control-dreamcity browser click --selector '[data-service="utility"]'
control-dreamcity browser click-tile --x 100 --y 125
control-dreamcity browser settled
control-dreamcity browser eval --expr 'd => d.list().filter(b => b.kind === "utility").length' | tee "$ART/utility-count.json"
control-dreamcity browser tool --name road
control-dreamcity browser drag --from 106,126 --to 106,115
control-dreamcity browser settled
control-dreamcity browser tile --x 106 --y 118 | tee "$ART/road-tile.json"
control-dreamcity browser tool --name zoneR
control-dreamcity browser drag --from 107,115 --to 109,126
control-dreamcity browser tool --name zoneC
control-dreamcity browser drag --from 103,116 --to 105,122
control-dreamcity browser settled
control-dreamcity browser tile --x 108 --y 120 | tee "$ART/zone-tile.json"
control-dreamcity browser state | tee "$ART/state-before-grow.json"
control-dreamcity browser click --selector '[data-speed="3"]'
control-dreamcity browser wait --fn '() => window.dreamcity.list().filter(b => b.kind !== "utility").length >= 2' --timeout 90000
control-dreamcity browser click --selector '[data-speed="3"]'
control-dreamcity browser settled
control-dreamcity browser state | tee "$ART/state-after-grow.json"
control-dreamcity browser snapshot --path build-utility-road-zone/grown.json
control-dreamcity browser screenshot --path build-utility-road-zone/grown.png
control-dreamcity cleanup
test -f "$ART/grown.png"
test -f "$ART/grown.json"
test -f "$ART/road-tile.json"
echo "PROOF_OK evidence at $ART"
