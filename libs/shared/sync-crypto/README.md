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

The current verified result is in the blocking-fix round below. No real
subscription data was used.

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

Fixed and tested in that round:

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

## Blocking-fix round (PR #28, local only)

Fixed and tested:

- Deletion is a sequential signed state machine. Founding state is
  `stateSeq = 0` and pins the deletion authority. Every transition must be
  exactly `current + 1`, name the previous state hash, and verify under the
  founding authority. Cancelling a quarantine advances the state, so
  replaying the old quarantine signature cannot revive it. Chain
  verification recomputes the founding hash and, when a trusted-device
  high-water mark is supplied, requires the chain to pass through that exact
  state without ending before it.
- Final deletion starts from the server acceptance receipt for the current
  quarantine transition, not from client-chosen time. This library defines
  and verifies the receipt format with a server public key only; it contains
  no server private key and exports no production receipt-issuing operation.
  Deletion requires the exact vault/transition/state binding, a valid
  receipt, and a connected trusted-time chain from `acceptedAtMs` proving
  a full credited 30 days (see the restart/time round below).
- Server-time assessment compares wall-clock movement with monotonic time,
  boot identity, and NTP synchronization/offset. Unexplained future or
  backward jumps, lost NTP, and unaccounted restart time are `suspect` and
  fail closed for final deletion. Jump limits are an operational policy
  derived from NTP offset, expected drift, scheduling/suspend delay, and a
  safety margin; no universal constant is baked into the library. Recovery
  from suspect time is an operator process: repair NTP/host time, record
  the incident, establish a new trusted baseline, never rewrite old
  receipts, and re-accept or restart any quarantine whose receipt was issued
  while time was suspect if 30 trusted days cannot be proved. A malicious
  operator controlling both the clock and receipt keys is outside this
  mechanism; preventing that would need an independent timestamp authority
  or witnesses, which is a separate decision.
- The atomic store requirement is a contract only: conditional update from
  the expected state in one strongly consistent transaction, unique
  `(vaultId, stateSeq)`, identical retry returns `already-applied`, and a
  different transition from the same predecessor returns `conflict`. The
  local CAS test simulates that contract and competing transitions; it does
  not prove atomicity of any real cloud store.
- Recovery Kit acceptance is pinned to the original checkpoint. The
  original is mandatory and pins vault, signing key or a verified rotation
  chain, minimum activity `seq`, the head/Merkle root at equal `seq`,
  independent key, and minimum deletion state. Full acceptance decrypts the
  newer checkpoint against that anchor and requires a connected signed head
  chain ending exactly at the decrypted checkpoint. If deletion state
  changed, deletion-chain evidence verified internally against the
  original checkpoint's deletion anchor is also required (below).
  Fabricated-key, older, same-seq fork, gap/fork, and unpinned-rotation
  checkpoints reject. Withholding updates newer than the last known
  checkpoint cannot be detected from that fixed checkpoint alone.
- Signing-key rotation requires `expectedOldPublicKey` in the type and at
  runtime; omitting it or supplying the wrong length rejects.
- Credential whitespace follows approved option A: username/password are
  never trimmed, and leading/trailing whitespace is part of identity. Blank
  or whitespace-only values reject. Weak-password assessment examines the
  trimmed core only so spaces cannot disguise a weak password, while the
  exact bytes remain unchanged. `AnchorInput` creates the exact UTF-8
  username/password bytes once; anchor framing uses those bytes, and OPAQUE
  client calls take the same credential object and exact password after
  verifying the bytes match. Only the outer server URL input is trimmed.

Verified on the final local candidate in a clean isolated copy with healthy
ownership, Node 24.22.1 and pnpm 10.33.0: default
`pnpm install --frozen-lockfile` succeeded with no `bin-links=false`
committed or added to the clean copy, then `pnpm nx test
shared-sync-crypto` passed 73/73, and `pnpm nx build shared-sync-crypto`
and `pnpm nx lint shared-sync-crypto` passed. These are local synthetic
tests of an isolated core; they do not prove a cloud store, server receipt
issuer, trusted-time deployment, VOPRF+OPAQUE composition, app/SQLite
wiring, or readiness to merge.

## Restart/time and recovery trust-contract round (PR #28, local only)

Fixed and tested:

- Restart time is never proved by a wall-clock increase alone. The old
  unaccounted-restart allowance is gone; a different `bootId` without
  signed downtime evidence is `suspect` and credits zero elapsed time,
  however small the increase, and repeated restarts accumulate nothing.
  Downtime evidence is a verification-only format: signed against a
  pinned attestation public key, bound to the previous trusted sample
  hash and both boot identifiers, with a unique evidence identifier, and
  accepted only with healthy NTP synchronization/offset and a downtime
  interval consistent with the observed samples. Only the evidenced
  duration is credited. This library contains no attestation private key
  and exports no evidence-issuing operation, and no attestation source is
  invented: where none exists, any restart during quarantine makes the
  period unproven, and after time is trustworthy again the quarantine is
  re-accepted with a new receipt for a full new 30 days. Old receipts are
  never rewritten.
- Final-deletion eligibility requires a connected trusted-time chain from
  the acceptance receipt to `trustedNowMs`: monotonic proof within one
  boot or evidenced downtime across a restart, no gaps, no repeated
  evidence identifiers, and at least 30 credited days in total. A suspect
  segment or gap anywhere voids the elapsed claim; arithmetic subtraction
  alone never qualifies. A malicious operator controlling the clock and
  the receipt/attestation keys together remains outside this mechanism;
  preventing that needs an independent timestamp authority or witnesses,
  a separate decision.
- Numeric time input is validated per field and fails closed:
  `wallClockMs`, `acceptedAtMs`, and `trustedNowMs` must be non-negative
  safe integers; `monotonicMs` must be finite and non-negative (fractions
  allowed); `ntpOffsetMs` must be finite and may be negative within
  policy; every `ServerTimePolicy` field must be a non-negative safe
  integer; `ntpSynchronized` must be an explicit boolean and `bootId` a
  non-empty string in both samples. `NaN`, infinities, and other invalid
  values yield `suspect` or deletion refusal, never trusted time. This
  closes a fail-open where `trustedNowMs = NaN` passed the elapsed check.
- Recovery acceptance no longer takes a caller-asserted
  `verifiedDeletionHighWaterMark` object. When the deletion state changed
  since the original checkpoint, the caller supplies deletion-chain
  evidence (founding state and signed transitions) and acceptance
  verifies it internally: the chain must pass through the deletion state
  pinned in the original checkpoint (sequence and hash) and end exactly
  at the decrypted checkpoint's deletion state, and the derived deletion
  high-water mark is returned. An unchanged deletion state needs no
  chain. The caller's only trust responsibility is the authenticity of
  the Recovery Kit itself (original checkpoint and secret); everything
  else supplied is untrusted data verified before acceptance.
- Time assessment moved to `server-time.ts` inside the same library
  (re-exported through `deletion.ts`) and generic frame helpers to
  `bytes.ts`, keeping files within the repository line limit. No
  dependency, app, SQLite, cloud, or protocol-composition change.

Verified locally in the clean isolated copy (Node 24.22.1, pnpm 10.33.0):
`pnpm nx test shared-sync-crypto` passed 79/79 in 4 suites, and
`pnpm nx build shared-sync-crypto`, `pnpm nx lint shared-sync-crypto`,
and Prettier checks on the changed files passed. These are local
synthetic tests of an isolated core; they do not prove a cloud store,
server receipt or downtime-attestation issuer, trusted-time deployment,
VOPRF+OPAQUE composition, app/SQLite wiring, or readiness to merge.
