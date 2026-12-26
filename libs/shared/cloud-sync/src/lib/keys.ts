/**
 * Vault key derivation for the 9PLAY cloud-sync trial.
 *
 * Identity is the viewing-subscription triple itself (server address +
 * username + password); there is no separate account, email or extra
 * password. The same triple on another device derives the same vault.
 *
 * Construction (format v1):
 *   serverNormalized = normalizeServerAddress(serverUrl)   (PR #28 rules)
 *   salt   = SHA-256(frame("9play-sync/v1/argon2-salt",
 *                          serverNormalized, usernameBytes))[0..16]
 *   master = Argon2id(passwordBytes, salt, m=64MiB, t=3, p=1, out=32)
 *   vaultId   = HKDF-SHA256(master, salt="9play-sync/v1/hkdf",
 *                           info="9play-sync/v1/vault-id", 16)
 *   authToken = HKDF-SHA256(master, ..., info="9play-sync/v1/auth-token", 32)
 *   encKey    = HKDF-SHA256(master, ..., info="9play-sync/v1/vault-encryption", 32)
 *
 * Username/password are exact UTF-8 bytes: never trimmed, so a trailing
 * space is a different identity. Blank/whitespace-only values reject, and
 * severely weak passwords reject based on the trimmed core so surrounding
 * spaces cannot disguise one (PR #28 gate).
 *
 * Honest limit: anyone who knows the triple can derive everything, and the
 * server sees vaultId + authToken. This trial has no VOPRF/OPAQUE, so an
 * attacker who obtains the server database can test password guesses
 * offline at Argon2id cost. That is exactly what the full design exists
 * to prevent; do not treat this trial core as that design.
 */
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { frame, toBase64Url, utf8 } from './bytes';
import {
    assertPasswordNotSeverelyWeak,
    normalizeServerAddress,
} from './normalize';

export const ARGON2_PARAMS = {
    /** 64 MiB, in KiB as @noble/hashes expects. */
    memoryKiB: 64 * 1024,
    iterations: 3,
    parallelism: 1,
    dkLen: 32,
} as const;

export interface VaultKeys {
    /** base64url, 16 bytes. Sent to the server as the vault address. */
    vaultId: string;
    /** base64url, 32 bytes. Sent as the Bearer token; never stored raw server-side. */
    authToken: string;
    /** 32 raw bytes. Never leaves the device. */
    encKey: Uint8Array;
    /** The normalised server address that fed the derivation. */
    serverNormalized: string;
}

export interface CredentialTriple {
    serverUrl: string;
    username: string;
    password: string;
}

export async function deriveVaultKeys(
    triple: CredentialTriple
): Promise<VaultKeys> {
    const { serverUrl, username, password } = triple;
    if (!username.trim() || !password.trim()) {
        throw new Error('username and password are required');
    }
    assertPasswordNotSeverelyWeak(password);
    const serverNormalized = normalizeServerAddress(serverUrl);
    const usernameBytes = utf8(username);
    const passwordBytes = utf8(password);

    const salt = sha256(
        frame([
            utf8('9play-sync/v1/argon2-salt'),
            utf8(serverNormalized),
            usernameBytes,
        ])
    ).slice(0, 16);

    const master = await argon2idAsync(passwordBytes, salt, {
        m: ARGON2_PARAMS.memoryKiB,
        t: ARGON2_PARAMS.iterations,
        p: ARGON2_PARAMS.parallelism,
        dkLen: ARGON2_PARAMS.dkLen,
    });

    const hkdfSalt = utf8('9play-sync/v1/hkdf');
    const expand = (info: string, length: number): Uint8Array =>
        hkdf(sha256, master, hkdfSalt, utf8(info), length);

    return {
        vaultId: toBase64Url(expand('9play-sync/v1/vault-id', 16)),
        authToken: toBase64Url(expand('9play-sync/v1/auth-token', 32)),
        encKey: expand('9play-sync/v1/vault-encryption', 32),
        serverNormalized,
    };
}
