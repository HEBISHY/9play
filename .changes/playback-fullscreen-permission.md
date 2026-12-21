---
type: fix
area: playback
---

Fixed the player's fullscreen button doing nothing on desktop: the
external-input permission handler now also allows the fullscreen
permission Electron requires for requestFullscreen.
