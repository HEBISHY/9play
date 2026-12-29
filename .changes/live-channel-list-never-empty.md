---
type: fix
area: live
highlight: Channel list never empties while channels exist
---

The live channel list no longer shows "no channels found" when a stale,
hidden or quality-variant category — or a stuck search filter — matches
nothing while the subscription has channels. All channels are shown
instead, and a stuck header search is cleared automatically while a
channel is playing.
