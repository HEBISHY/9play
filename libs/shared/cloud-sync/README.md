# @iptvnator/shared/cloud-sync (trial)

Client crypto core for the 9PLAY cloud-sync **trial**. Identity is the
viewing-subscription triple itself (server address + username + password):
the same triple on another device derives the same vault. No separate
account, email or extra password.

## Pieces

- `deriveVaultKeys({serverUrl, username, password})` — normalises the
  server address (PR #28 rules), rejects blank/whitespace-only credentials
  and severely weak passwords, then Argon2id (64 MiB, t=3, p=1) +
  HKDF-SHA256 domain separation into `vaultId` (base64url, 16 B),
  `authToken` (base64url, 32 B) and `encKey` (32 raw bytes, device-only).
  Username/password bytes are exact UTF-8, never trimmed.
- `encryptVaultPayload` / `decryptVaultPayload` — one JSON object, strict
  field allowlist of exactly the five fields the trial collects and
  applies (`favorites`, `watchProgress`, `watchHistory`,
  `hiddenCategories`, `lockedCategories`). Playlists/lists, last
  section/category and the kids flag are not synced in this phase and
  are rejected like any unknown field. XChaCha20-Poly1305, fresh
  24-byte nonce
  per write, AAD binds vault id + format version + vault version.
  Uploaded form is `base64(nonce || ciphertext)`. A kids PIN or TMDB key
  is rejected under any key name at any depth; they stay local.
- `mergeVaultPayloads(local, remote)` — unions favorites by id, newest
  watch progress, capped sorted history union. Differing hidden/locked
  categories are returned as `conflicts` (merged keeps local) instead of
  being silently resolved. No conflict is ever raised for a field that
  is not synced.
- `CloudSyncClient(baseUrl)` — `getVault` / `putVault` (CAS
  `expectedVersion`) / `deleteVault` against
  `{baseUrl}/v1/vaults/{vaultId}` with `Authorization: Bearer <authToken>`;
  typed errors: `notFound`, `conflict` (with `currentVersion`),
  `unauthorized`, `tooLarge`, `rateLimited`, `network`, `server`,
  `invalidResponse`. The server side is not part of this library.

## Honest limits

- This is a trial core, **not** the full design in PR #28. There is no
  VOPRF/OPAQUE, no signed records, no recovery kit, no deletion state
  machine and no trusted-time proof here.
- Anyone who knows the triple derives everything. The server sees
  `vaultId` + `authToken` and the ciphertext. If the server database
  leaks, password guesses can be tested offline at Argon2id cost — the
  weak-password gate only blocks the worst passwords.
- Changing the subscription password (or the server address spelling
  beyond normalisation) means a different vault; nothing migrates data.
- Argon2id timing measured on a dev machine says nothing about the
  weakest real TV/phone; measure there before shipping parameters.
- Merge conflicts need a user decision in the app; this library only
  reports them.
