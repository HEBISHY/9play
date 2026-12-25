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
