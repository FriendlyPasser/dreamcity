# Background music and soundscape

设置 has **总音量** `#volume`, **音乐** `#music-volume` (default 70%) and **音效** `#effects-volume`. The ♪ `#sound` button / **M** mutes the master (toasts `已静音。` / `声音已打开。`). Music is a procedural score. A zoom-aware street soundscape turns on at closer zooms (shop beds, school cues, and so on) and fades when zoomed out.

## Sub-features

- `sliders`: the three ranges; labels include `#volume-v`. Moving `#volume` while muted unmutes. Defaults on a fresh profile: master 50%, music 70%, effects 100%.
- `mute`: `#sound` / M; `dreamcity.muted` follows; `#sound` `aria-pressed` is `false` when muted.
- `score`: music runs when not muted and master × music > 0. Do not treat a particular pitch as proof; prove the slider and that sound is allowed.
- `soundscape-zoom`: with the sim running and unmuted, `dreamcity.soundscape.active` is false and `zoomGain` is 0 at zoom 0.5; at zoom 1.15 on a lived-in city it is active with `zoomGain > 0`. Zooming out returns to 0.

## How to get to it (user POV)

- Open **设置** for the three sliders. Click ♪ (or press M) to mute.
- Zoom the camera in on a busy street to hear the soundscape.

## Driving it with control-dreamcity

Preconditions: healthy doctor; the demo or 老街的春天 is enough for the soundscape. Keep the city unmuted.

- **Sliders.** `click --selector '#btn-settings'`. Read `#volume`, `#music-volume`, `#effects-volume` and `#daynight`. Screenshot `city-audio/settings.png`.
- **Soundscape.** Unpause (`[data-speed="1"]`). `look --x 128 --y 128 --zoom 0.5`: `soundscape.active` is false, `zoomGain` is 0. `look --zoom 1.15`: `active` is true and `zoomGain > 0` (shop beds may be non-zero on the demo). Pause when finished.
- **Proof.** The slider values and the two `soundscape` reads. A paused city will not spin the soundscape up.

## Gotchas

- `musicVolume` / `effectsVolume` are not on `window.dreamcity`; read the inputs.
- `soundscape` stays inactive while the sim is paused, even at a close zoom.
- Two-finger pinch zoom has no harness command; wheel / `look --zoom` is the live zoom path.
