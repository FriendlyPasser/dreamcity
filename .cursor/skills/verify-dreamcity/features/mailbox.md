# Resident mailbox

The ✉ chip in the reminder bar is the mailbox. Residents occasionally send a short, read-only letter about something that already happened in the city. Each letter is signed with a street address; clicking the signature or 「看这个地址」pans the camera there. Letters do not change mood, money, or growth.

## Sub-features

- `mail-chip` shows `#alerts [data-alert="mail"]` once a letter has arrived (`✉ N 封未读`, then `✉ 信箱` after they are read).
- `mail-read` opens `#mail-dialog` from the chip, lists recent letters, and shows the sender, date and body.
- `mail-locate` pans the camera to the signed address when `#mail-from` or `#mail-locate` is clicked, then closes the dialog.
- `mail-persist` keeps the mailbox through save / reload (the same letters, already-read state included).

## How to get to it (user POV)

- Wait for a city event that writes a letter (a newly built park or shop after a day passes, the first snow of winter, a new bridge, the first bus line, a longer commute, a food shortage, or a street that does not reach the map edge, or fiscal austerity). Industry letters (`imports`, `hiring`) also arrive in this same mailbox; see [industry](./industry.md).
- Click **✉ 封未读** or **✉ 信箱** in the top-right reminder bar.
- Click the signature or **看这个地址**.
- Press **Esc** to close the mailbox.

## Driving it with control-dreamcity

Preconditions:

- Healthy doctor; `browser open` on the demo district (or any city with at least one occupied, addressed home).
- The simulation can be paused after the letter arrives.

- **A new park.** Pause if the city is running (`click --selector '[data-speed="1"]'` when it is the active speed). Choose the public-service tool, place a **街心公园** on a roadside lot that did not already have one. Resume at 1× and wait until the next day. `#alerts [data-alert="mail"]` becomes visible and the toast mentions a letter; `#toast` contains `收到一封来自`.
- **Open the mailbox.** `click --selector '[data-alert="mail"]'`. `#mail-dialog` is visible; `#mail-from` matches `·` (street and surname); `#mail-body` is non-empty and has no `！` / `？`.
- **Locate.** Record the camera with `eval --expr 'd => JSON.stringify(d.camera)'` (`state` has no camera field). `click --selector '#mail-locate'`. Dialog hidden; camera has moved; the building card or the highlight is at the signed address.
- **Reopen.** The chip now reads `✉ 信箱`. Click it again; the same letter is still listed and already read. `press --key Escape` closes the dialog.
- **Proof.** `screenshot --path mailbox/letter.png` with the dialog open; `screenshot --path mailbox/located.png` after locate; `snapshot --path mailbox/letter.json` recording `sim.letters`.
- **Persistence (optional).** After a letter is read, use the save / city-switch path from [save-restore](./save-restore.md), reopen the same city, and confirm the mailbox chip is present and the letter still marked read.

## Gotchas

- Existing shops and parks in the demo do not write letters when the district is first opened; only a park or shop that appears afterwards does. The first snow of winter is the other reliable demo path, but it is months away from a September start.
- Letters are at most one or two a month and never auto-pop a modal. If the chip does not appear after a day, check that the new building actually placed and that a day has ticked (`sim.day`).
- The soft-event chip (`✧ 城市小事待处理`) is a different thing: it still needs a choice and can change mood. Do not treat it as the mailbox.
- Do not use the `queueLetter` test hook to stand in for play.
