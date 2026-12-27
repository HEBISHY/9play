---
type: fix
area: cloud-sync
---

The cloud-sync service now answers the packaged app's CORS preflight for its opaque `null` origin, so the first sync from the Windows app can connect instead of reporting the service unreachable. Vault protection is unchanged: the derived bearer token and client-side encryption still gate every read and write.
