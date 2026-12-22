---
type: fix
area: capture
---

Picture-in-picture in the external-input (USB/HDMI) player now floats
the video only, exactly like the main player. It retries native PiP
when a capture signal is still locking instead of shrinking the whole
app window into a mini-window.
