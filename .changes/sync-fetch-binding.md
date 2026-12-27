---
type: fix
area: sync
---

Cloud sync now actually connects from the packaged app: the sync client
stored the browser's fetch function unbound, so Chromium rejected every
request with "Illegal invocation" before it left the app and sync always
reported a connection error. The default fetch is now wrapped so it runs
with the correct receiver.
