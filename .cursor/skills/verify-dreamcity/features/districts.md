# District character, name seals and 町名

The **町名** form (`#district-card` / `#district-name` / **保存町名**) appears on the building card of any non-wild building, even when the 32×32 block has no character yet (the placeholder is then 未命名). Saving a name stores it on the city (`sim.districtNames`); an empty save restores the automatic name, or clears the custom name when there is no character. When a block develops a character (学园町, 汤屋老街, 中央商店街, 里山村落, 创科港湾), or already has a saved custom name, a name seal can be drawn on the map, but only while camera zoom is in about 0.35–0.75 (a building-card look at zoom 1.2 will not show it). The saved name can also appear on a postcard.

## Sub-features

- `form`: `#district-card` / `#district-name` (max 16 characters; the input may allow a longer type-in, but the save slices to 16) on any non-wild building card. Placeholder 未命名 when the block has no character.
- `rename`: toast 町名已保存。 Empty + save restores the automatic name, or clears a name when there is none.
- `character`: a developed block gets one of the five kinds and a map seal. This is emergent; a missing seal on the demo is not a product gap.
- `persist`: the name survives a city switch and export/import.
- `postcard`: a framed shot over a named district can print the name under the title. See [photo mode and postcards](./photo-postcard.md).

## How to get to it (user POV)

- Browse any non-wild building (住宅, 商店, 公共设施, …) to see the 町名 form.
- A map seal appears after that 32×32 block has developed a character, or after a custom 町名 is saved, and only at mid zoom (about 0.35–0.75).
- Optionally take a 拍照 over a named district.

## Driving it with control-dreamcity

Preconditions: healthy doctor; any city that already has a non-wild building (the stock demo is enough). Do not require a non-empty `sim.districtNames` before starting — that only means no name has been saved yet, not that the form is unreachable.

- **Card.** `tool --name select`, `click-tile` a non-wild building. `#district-card` and `#district-name` are present (placeholder 未命名 if the block has no character). Fill a name such as `试心町`, submit, `settled`; toast 町名已保存。 and `sim.districtNames` is non-empty. Screenshot the card.
- **Empty restore.** Clear `#district-name` and submit; the custom name is gone. Use `browser fill --selector '#district-name' --value ''` (an empty `--value` is a real empty string — see the harness notes) or, equivalently, set the input to `''` and `requestSubmit()`.
- **Seal.** If `list()` / the map shows a character seal, screenshot it. If the run’s cities have not yet developed a character, record that sub-feature as not yet emerged; do not inject names or treat the form itself as `verified-unreachable`.
- **Proof.** The card, the toast, and `sim.districtNames` after a save.

## Gotchas

- Character and seals are emergent and take a developed 32×32 block. Do not treat a missing seal on a new or demo city as a product gap. A missing `#district-card` on a non-wild building would be a gap. Wild trees and empty lots do not show the form.
- The building card also hosts this form; see [lot and building card](./lot-card.md).
