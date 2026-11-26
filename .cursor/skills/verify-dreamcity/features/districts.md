# District character, name seals and 町名

When a 32×32 block develops a character (学园町, 汤屋老街, 中央商店街, 里山村落, 创科港湾), a name seal is drawn on the map. Browsing a building in that block shows `#district-card` with **町名** (`#district-name`) and **保存町名**; an empty save restores the automatic name. The name is stored with the city (`sim.districtNames`) and can appear on a postcard.

## Sub-features

- `character`: a developed block gets one of the five kinds and a map seal.
- `rename`: `#district-card` / `#district-name` (max 16); toast 町名已保存。 Empty + save restores the automatic name.
- `persist`: the name survives a city switch and export/import.
- `postcard`: a framed shot over a named district can print the name under the title. See [photo mode and postcards](./photo-postcard.md).

## How to get to it (user POV)

- Browse a building in a block that already has a character.
- Optionally take a 拍照 over that district.

## Driving it with control-dreamcity

Preconditions: a city whose `sim.districtNames` is non-empty, or an imported fixture that already has a characterful block. The stock demo and a fresh 老街的春天 start often have none yet.

- **Card.** `tool --name select`, `click-tile` a building in that block. `#district-card` and `#district-name` are present. Rename, submit, `settled`; toast 町名已保存。 Screenshot the seal and the card.
- **Proof.** The card, the toast, and `sim.districtNames`. If the run’s cities have an empty `districtNames`, report this feature `verified-unreachable` with that prerequisite; do not inject names.

## Gotchas

- Character is emergent and takes a developed 32×32 block. Do not treat a missing card on a new or demo city as a product gap.
- The building card also hosts this form; see [lot and building card](./lot-card.md).
