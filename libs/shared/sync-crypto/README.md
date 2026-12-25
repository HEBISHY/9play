# Shared sync crypto (phase 1, local only)

Isolated local core for the private 9PLAY cloud-sync trial. It is not wired
into the application, the existing sync library, or SQLite, and it performs
no network access.

Approved boundaries encoded here:

- `@cloudflare/voprf-ts` is a conditional **client-only** candidate. No
  server VOPRF evaluator is approved or exported; JavaScript constant-time
  behaviour is not guaranteed and a guessing budget does not cure that.
- Rust native is a candidate for later server-evaluator review, not a prior
  approval. WASM is not a constant-time guarantee. Meta `voprf` is not
  approved.
- `@serenity-kit/opaque` 1.1.0 is accepted only under its stated conditions
  and is **not** described as audited at 1.1.0.
- Matching Ristretto255/SHA-512 does not make VOPRF and OPAQUE operationally
  compatible or message-interchangeable. Context and key separation are
  mandatory.
- The non-standard VOPRF+OPAQUE composition remains gated on specialised
  protocol review (or an explicit documented risk acceptance for the private
  trial). This library therefore does not implement vault identity lookup or
  a guessing-budget service.

## Phase 1 result (local, synthetic data only)

Implemented: normalisation v1 and anchor framing, weak-password rejection,
HKDF domain separation, XChaCha20-Poly1305 with AAD, key wrapping, Ed25519
signed activity records and tombstones, signed version manifests with Merkle
root and HWM chain acceptance (rollback/fork/gap rejected), Recovery Kit
checkpoint verification, signing-key and activity-key rotation, founding
deletion authority with a 30-day quarantine, personal/local field allowlists
(PIN and TMDB never sync), a VOPRF client, and an OPAQUE adapter with dummy
records and explicit bounded Argon2id parameters.

Verified locally: 44/44 Jest tests pass, including the RFC 9497
ristretto255-SHA512 VOPRF test vector with proof verification and rejection
of a corrupted proof, and a full synthetic OPAQUE register/login flow with
wrong-password rejection and a dummy record whose login response matches the
real response length. `nx build shared-sync-crypto` and
`nx lint shared-sync-crypto` pass. No real subscription data was used.

## Stopped at security gates (not weakened)

- Vault identity lookup (VOPRF + OPAQUE composition) is **not** implemented:
  the composition is non-standard and needs specialised protocol review or
  explicit documented risk acceptance.
- No server VOPRF evaluator exists or is approved. The client package pulls
  its own optional `@noble/curves@1.5.0` / `@noble/hashes@1.4.0` for its
  noble provider, separate from the core noble 2.5.x line; both are pinned
  in the lockfile with integrity hashes.
- Argon2id parameters are explicit and bounded but not yet measured on the
  weakest target device, which is still undecided; `rfc-recommended` is
  rejected by type.
- A bare host without scheme is rejected; this was an open phase-0 decision
  and is not presented as approved.
- URL-parser equivalence between Electron and TV browsers is unproven and
  must be tested before normalisation v1 is frozen by a first registration.
- Nothing here is wired into the app, existing sync, or SQLite; there is no
  cloud account, connection, measurement, merge, or release in this change.

## Review round (PR #28, local only)

Fixed and tested (61/61 Jest, build and lint pass after a clean
`pnpm install --frozen-lockfile` in an isolated copy; the sandbox needed
`bin-links=false` in that copy's `.npmrc` to avoid an environment chown
EPERM — not committed):

- Unicode paths: NFC canonicalisation, then UTF-8 byte percent-encoding.
  Arabic, CJK and astral characters encode correctly and identically raw
  or percent-encoded; combining/precomposed forms share one identity;
  encoded slash/backslash/controls rejected.
- Ports: only the scheme-default port drops (http:80, https:443).
  http://host:443 and https://host:80 keep their ports and do not collide
  with the bare host. Scheme itself is dropped per the approved plan.
- Recovery Kit path: create kit (128-bit secret + signed checkpoint),
  `encryptCheckpoint` under a key derived from the secret,
  `decryptCheckpoint` (wrong secret/tamper/malformed/bad signature reject),
  `verifyRecoveryChain` at the checkpoint or over a later signed chain.
  Not implemented: server storage/fetch of the encrypted checkpoint,
  periodic checkpoint refresh, kit display/encoding UX, and any use of
  the secret beyond checkpoint decryption (gated composition).
- Record acceptance: `acceptManifestRecords` verifies every record's own
  signature, manifest commitment, duplicate ids and, when supplied,
  ciphertext hashes before content is accepted. Manifest/Merkle alone
  never authorise content.
- Rotation/deletion hardening tests: expected old key, self-independent
  proof rejected, quarantine cancel/early-delete/replay/wrong-vault.

Library compatibility: core noble ciphers 2.5.0 / curves 2.5.2 / hashes
2.5.1 pinned; `@cloudflare/voprf-ts@1.0.0` pulls its own optional noble
curves 1.5.0 / hashes 1.4.0 (lockfile-pinned, separate copies, no shared
state; client-only). No approved candidate was changed.
