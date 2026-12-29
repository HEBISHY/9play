---
type: fix
scope: playback,matches
---

Quality switching no longer touches the channel list (category, search,
queue or scroll), so another channel can be picked from the same list
immediately. "Live now" is a fixed section on top of the matches page
and home whatever day shortcut is selected, and a match that kicked
off yesterday at 23:00 stays live after midnight (yesterday's live
matches merge into today, deduplicated).
