# 9PLAY cloud-sync trial tools

Server side of the cloud-sync trial: a Cloudflare Worker + D1 opaque
vault store (`worker/`) and an encrypted D1 backup tool (`backup/`).
The client contract lives in `libs/shared/cloud-sync/src/lib/client.ts`;
this document records how the server implements it and every decision
where the client was silent.

A live trial deployment exists (see "Deployment parity" below). This
directory itself holds no secrets: the D1 `database_id` in
`wrangler.toml` is a public identifier, and the Worker needs no secret
bindings.

## API contract (as implemented)

All vault routes require `Authorization: Bearer <authToken>`
(base64url, 43 chars for the real 32-byte token; 16–256 accepted).
`vaultId` is base64url (22 chars for the real 16-byte id; 16–64
accepted). The payload is the opaque base64 blob from
`encryptVaultPayload` (`base64(nonce || ciphertext)`); the server never
sees plaintext, the encryption key, or the subscription triple.

| Route | Success | Errors |
| --- | --- | --- |
| `GET /v1/vaults/{vaultId}` | `200 {version, payload}` | `404`, `401`, `429` |
| `PUT /v1/vaults/{vaultId}` body `{expectedVersion, payload}` | `200 {version}` | `404`, `401`, `409 {currentVersion}`, `413`, `429`, `400` |
| `DELETE /v1/vaults/{vaultId}` | `204` (immediate, hard delete) | `404`, `401`, `429` |
| `GET /healthz` | `200 {ok: true}` | `405` for other methods |

Decisions where `client.ts` was silent:

- **Creation** is `PUT` with `expectedVersion: 0` on a missing vault;
  it creates version 1. The first writer claims the `vaultId`.
- `PUT` with `expectedVersion > 0` on a missing vault returns
  `409 {currentVersion: 0}` so the client re-reads and retries as a
  create.
- **No existence oracle:** a wrong token on an existing vault returns
  the byte-identical `404 {error: "not_found"}` as a missing vault, on
  GET, PUT, and DELETE. `401` is only for a missing/malformed
  `Authorization` header, which reveals nothing about any vault.
  (Client consequence: `unauthorized` means "header problem", while a
  wrong-token vault looks `notFound`.)
- Malformed input (bad JSON, non-integer/negative `expectedVersion`,
  non-base64 or sub-40-byte payload, bad `vaultId` shape) returns
  `400 {error: "bad_request"}`.
- Unknown routes return the same generic `404`; wrong methods `405`.
- All responses carry `Cache-Control: no-store`.
- **CORS, narrowly:** the packaged Electron app loads its renderer with
  `loadFile()`, so renderer `fetch()` carries the serialized opaque
  origin `null` and Chromium preflights the `Authorization` header.
  Exactly that origin is allowed — never `*`. Preflights on vault
  routes (`OPTIONS` with `Origin: null`) get `204` with
  `Access-Control-Allow-Origin: null`, allow-methods
  `GET, PUT, DELETE`, allow-headers `Authorization, Content-Type`, and
  `Vary: Origin, Access-Control-Request-Method,
  Access-Control-Request-Headers`; they carry no token, consume no
  rate-limit budget, and never touch D1. Every response to an
  `Origin: null` request, errors included, carries
  `Access-Control-Allow-Origin: null` and `Vary: Origin`. Any other
  origin gets no grant, so browsers block it from reading responses.
  Honest limit, stated plainly: this grant is **not** specific to
  the 9PLAY app. CORS here allows **every** source whose origin is
  opaque and serializes to `null` — the packaged Electron renderer,
  local `file://` pages, `data:` documents, and sandboxed iframes
  (without `allow-same-origin`) embedded in any external website all
  present the identical `Origin: null` and all receive the same CORS
  grant. This was verified in Chromium (2026-12-27): an external
  page's sandboxed iframe got the preflight grant and could read
  response bodies. `null` is not an identity and CORS is not vault
  protection; it only controls which browser contexts may read
  responses. What such a page can do **without** the token: send
  requests and read the generic responses — `GET /healthz` → `200`,
  missing/malformed token → `401`, wrong token → the same `404` as a
  missing vault (no existence oracle) — and claim a previously unused
  `vaultId` with a token of its own, subject to the rate limits.
  What it **cannot** do without the token: read, overwrite, or
  delete an existing vault (verified from that same sandboxed
  context: wrong-token GET/PUT/DELETE all returned `404` and the
  vault stayed intact; only presenting the correct token returned
  the ciphertext). Protection remains the bearer token derived from
  the subscription password plus client-side encryption the server
  cannot undo. No cookies are used and no credentialed CORS mode is
  enabled.
- Internal failures return `500 {error: "internal"}` with no detail.

## Storage and security properties

- One D1 row per vault (`worker/schema.sql`): `vault_id` (primary key),
  `auth_hash` = SHA-256 hex of the auth token (the raw token is never
  stored), `payload` (base64 ciphertext as sent), integer `version`,
  `updated_at` (epoch ms of last write).
- Token check is a constant-time comparison of the stored digest
  against `SHA-256(presented token)`; the comparison also runs against
  a zero digest when the vault is missing, so timing does not reveal
  existence.
- Writes are atomic compare-and-swap: create uses
  `INSERT ... ON CONFLICT DO NOTHING`, update uses a single
  `UPDATE ... WHERE vault_id = ? AND version = ? AND auth_hash = ?`,
  delete uses `DELETE ... WHERE vault_id = ? AND auth_hash = ?`.
  A stale writer gets `409` with the current version; there is no
  check-then-write race.
- **Payload limit:** 1 MiB decoded (base64 length and decoded size both
  checked; whole-body cap is the base64 cap + 4 KiB). Over the limit:
  `413`. Exactly 1 MiB is accepted (covered by a test).
- **Rate limits:** fixed 60-second windows counted in D1 (shared across
  isolates, unlike isolate memory): per IP 120/min, per vault 300/min
  by default; override with `RATE_LIMIT_IP_PER_MIN` /
  `RATE_LIMIT_VAULT_PER_MIN` vars in `wrangler.toml`. Over the limit:
  `429` with `Retry-After: 60`. The vault limit is deliberately higher
  than the IP limit so one IP cannot exhaust a victim vault's bucket
  and lock its owner out. IP comes from `CF-Connecting-IP` (set by
  Cloudflare's edge, not spoofable by clients); outside Cloudflare all
  callers share an `unknown` bucket and only the per-vault limit
  separates them. Counter rows older than one hour are pruned
  opportunistically when a fresh IP window opens. Note the counters
  store client IPs in D1 for up to ~1 hour.
- **Logging:** the Worker contains no logging calls at all, so auth
  tokens and payloads cannot reach Worker logs. Error bodies never
  echo request data.
- Honest limit (from `keys.ts`): this trial has no VOPRF/OPAQUE. Anyone
  who obtains the D1 database can test subscription-password guesses
  offline at Argon2id cost. That is why backups are encrypted (below)
  and why this must not be presented as the full design.

## Deployment parity

The live trial deployment, as published:

- Worker **`sync`** at <https://sync.9play-sync.workers.dev> (the URL
  the app points at, `CLOUD_SYNC_SERVICE_URL`).
- It was published by pasting code logically equivalent to
  `worker/src/index.js` into the Cloudflare dashboard editor —
  whitespace reformatting only, no logic change. It was **not**
  published with `wrangler deploy` from this directory.
- D1 database **`9play-sync`**, id
  `c4b73e50-15c4-4d97-be43-095809206d24` (a public identifier, not a
  secret; also recorded in `worker/wrangler.toml`), bound to the
  Worker as `DB`.
- Verified against the live service at publish time:
  `GET /healthz` returned `{"ok":true}`, and a synthetic end-to-end
  cloud test passed 9/9.
- Deployed versions (dashboard, Source: Dashboard, 2026-12-26 UTC):
  active version **`f48012c2`** at 11:40:04, described "Added D1
  binding"; before it `bb0a4e22` at 11:39:44 (the pasted code), and
  `9b9bc3f6` at 11:38:12 (the default template the dashboard
  required first). The `DB` → D1: `9play-sync` binding is still
  shown in the Worker's settings.

Does the active version `f48012c2` combine the required code with
the `9play-sync` D1 binding? Yes — behaviourally proven, as
follows. The dashboard version sequence is: `9b9bc3f6` (default
template) → `bb0a4e22` (the pasted code) → `f48012c2` (Active,
"Added D1 binding"), i.e. the binding version came after and on
top of the code version, and adding a binding in the dashboard
creates a new version of the same Worker rather than replacing its
code. The `DB` → D1: `9play-sync` binding is shown in the Worker's
settings. After the binding, `GET /healthz` returned `{"ok":true}`
and a synthetic end-to-end cloud test passed 9/9 over the full
contract (create, get, stale-CAS `409`, wrong-token `404`, update,
delete) — every one of those vault operations reads or writes D1
through the `DB` binding, so they could not have passed unless the
active version held both the code and the binding together.

Limits of that proof, stated plainly: this is logical/behavioural
equivalence, not byte-for-byte identity with any commit of PR #29.
The dashboard editor reformatted whitespace during the paste, and
the deployed version has never been compared byte-for-byte against
`worker/src/index.js` in this repository, so no claim of literal
identity with the PR source is made or should be inferred. Reproducing the deployment from source is therefore:
paste `worker/src/index.js` into a Worker named `sync`, bind D1
`9play-sync` (id above) as `DB`, and re-run the `/healthz` and
synthetic checks; or, equivalently, `wrangler deploy` with the
committed `wrangler.toml` (which now carries the same `database_id`)
— but that route has not been the one used so far, and switching to
it is a separate, explicit decision, not something to do silently.

`wrangler.toml` contains no secrets and no `account_id`. The Worker
needs no secret bindings.

## Encrypted backup (`backup/backup.mjs`)

A D1 export contains every vault's auth-hash + ciphertext, so it is
encrypted at rest with XChaCha20-Poly1305 (`@noble/ciphers`, the same
library the client payload uses) under a 32-byte key from a local key
file the operator chooses. The tool never generates a key and never
prints key material.

Generate the key **outside any repository**:

```sh
openssl rand 32 > ~/9play-sync-backup.key && chmod 600 ~/9play-sync-backup.key
```

Key file formats accepted: 32 raw bytes, 64 hex chars, or base64 of 32
bytes. The tool warns if the key file sits inside this repo tree.

The Cloudflare dashboard offers no Export action for a D1 database
(checked 2026-12-26: Metrics, More actions, Explore Data, Time
Travel and Settings). A real export therefore goes through
`wrangler d1 export` or the API with an operator token; neither has
been run against the live database yet, and no API token has been
created for it — the operator deferred that test on 2026-12-26.

**Restore-test status — temporary local test only.** What has been
exercised so far is a local stand-in: a realistic D1-export-shaped
file generated from `worker/schema.sql` with synthetic test vaults,
run through encrypt → verify → decrypt (byte-identical) → trial
import into SQLite → reading the test vaults back — PASS. That is a
temporary test of the tool, **not** a test against the real
database. Exporting the real `9play-sync` D1 and restoring from
that export has **not** been done yet. Completing that real
export-and-restore test is a precondition before opening the trial
to family and friends; until then the backup path must be treated
as unproven against the live database.

```sh
# Export the live D1, then encrypt + verify + prune to newest 4:
npx wrangler d1 export 9play-sync --remote --output export.sql
node backup/backup.mjs encrypt --in export.sql \
    --key-file ~/9play-sync-backup.key --out-dir ~/backups/9play-sync \
    [--keep 4] [--delete-raw]

node backup/backup.mjs verify  --in <backup.9pbk> --key-file ~/9play-sync-backup.key
node backup/backup.mjs decrypt --in <backup.9pbk> --key-file ~/9play-sync-backup.key \
    --out export.sql [--force]
```

- File format v1: magic `9PBK`, version byte, header length, header
  JSON `{format, version, createdAt, nonce}` (24-byte random nonce,
  base64), then ciphertext. AAD is
  `utf8("9play-sync/v1/backup\n" + createdAt)`, so editing the header
  date breaks decryption. The manifest
  `{createdAt, vaultCount, sha256, byteLength}` is **inside** the
  ciphertext, ahead of the raw export bytes.
- **Triple verification** on every decrypt/verify, and as a read-back
  check immediately after encrypting: (1) Poly1305 tag, (2) manifest
  SHA-256 + byte length + vault count against the decrypted export,
  (3) trial import of the export into in-memory SQLite with a live
  `COUNT(*)` on `vaults`. Encryption refuses an export that does not
  import cleanly or has no `vaults` table, so an unrestorable backup
  is never written. Plaintext is written only after all checks pass.
- Retention: after a verified encrypt, only the newest 4
  `9play-sync-backup-*.9pbk` files in `--out-dir` are kept
  (`--keep N` to change); unrelated files are never touched.
- Backups are manual and local: an operator runs this tool and the
  files live wherever the operator puts them. Deleting a vault from
  D1 does not automatically delete any backup files that already
  exist, so a deleted vault can still be present in an older backup
  until the operator removes or prunes that file.
- `--delete-raw` deletes the raw export only after the encrypted file
  has been written **and** read back and fully verified. Without the
  flag the raw export is left alone. On any failure the raw export is
  untouched and no backup remains.
- Backup and restored files are written with mode `0600`.

## Tests

```sh
cd tools/cloud-sync
npm install   # local only: @noble/ciphers 2.5.0 (same version as repo root)
npm test      # node --test, worker + backup suites
```

Worker tests run the real Worker code against a fake D1 binding backed
by in-memory SQLite (`node:sqlite`), so the actual SQL executes —
including CAS updates and `ON CONFLICT` upserts. They cover
create/get, digest-only storage, CAS success, stale-CAS `409`,
re-create `409`, missing-vault `409 {currentVersion: 0}`, wrong-token
404-indistinguishability, `401` header cases, delete-then-404 and
re-claim, the 1 MiB boundary (`413` above, accepted at exactly
1 MiB), malformed-input `400`s, per-IP and per-vault `429`s, and
routing/`no-store`.

Backup tests use a synthetic D1 export and cover the full
encrypt → decrypt cycle with byte-identical restore, manifest
hash/count, no plaintext markers in ciphertext, single-byte tamper
failure, header-date tamper failure (AAD), wrong-key failure,
refusal of non-importable exports, key-file formats, keep-4 pruning,
and the CLI cycle including `--delete-raw`, keep-raw default, and
failure leaving the raw export untouched.

Not tested here: a real `wrangler d1 export` file's exact dialect
against the trial import. The dashboard has no D1 Export action
(checked 2026-12-26), no API token has been created, and the
operator deferred the real export test; the backup tool is so far
exercised only against the temporary local stand-in described under
"Encrypted backup" above. The real export-and-restore test remains
outstanding and is a precondition before opening the trial to family
and friends. Also not tested:
concurrent-writer races against live D1 (the SQL is atomic, but only
single-threaded SQLite exercised it locally; the live synthetic check
was 9/9, see "Deployment parity"), and rate-limit window rollover
over real time.
