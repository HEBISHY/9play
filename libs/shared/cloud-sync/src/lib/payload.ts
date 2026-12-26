/**
 * Encrypted vault payload: one JSON object, strict field allowlist,
 * XChaCha20-Poly1305 with a fresh random 24-byte nonce per write.
 *
 *   AAD = frame("9play-sync/v1/vault-payload", vaultId,
 *               formatVersion=1 (u64be), version (u64be))
 *   uploaded blob = base64(nonce || ciphertext)
 *
 * Binding vaultId + version in the AAD means a blob cannot be replayed
 * into another vault or rolled back to an older version slot without
 * decryption failing. The kids PIN and any TMDB key are local-only and
 * are rejected under any key name, at any nesting depth.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import {
    assertLength,
    concatBytes,
    frame,
    fromBase64,
    fromUtf8,
    randomBytes,
    toBase64,
    u64be,
    utf8,
} from './bytes';

export const VAULT_FORMAT_VERSION = 1;

export interface VaultItem {
    id: string;
    updatedAt?: number;
    [key: string]: unknown;
}

export interface VaultPlaylist {
    id: string;
    name?: string;
    items?: string[];
    updatedAt?: number;
    [key: string]: unknown;
}

export interface WatchProgressEntry {
    updatedAt: number;
    [key: string]: unknown;
}

export interface WatchHistoryEntry {
    id: string;
    watchedAt: number;
    [key: string]: unknown;
}

export interface LastSelection {
    value: string;
    updatedAt: number;
}

export interface VaultPayload {
    favorites?: VaultItem[];
    playlists?: VaultPlaylist[];
    lists?: VaultPlaylist[];
    watchProgress?: Record<string, WatchProgressEntry>;
    watchHistory?: WatchHistoryEntry[];
    lastSection?: LastSelection;
    lastCategory?: LastSelection;
    hiddenCategories?: string[];
    lockedCategories?: string[];
    kidsFlag?: boolean;
}

export const VAULT_PAYLOAD_FIELDS = [
    'favorites',
    'playlists',
    'lists',
    'watchProgress',
    'watchHistory',
    'lastSection',
    'lastCategory',
    'hiddenCategories',
    'lockedCategories',
    'kidsFlag',
] as const;

/**
 * A key is forbidden if its alphanumeric lowercase form mentions a PIN or
 * TMDB anywhere ("kidsPin", "pin_code", "tmdbApiKey", "tmdb_id", ...).
 * This is deliberately strict: a harmless key containing "pin" as a
 * substring (e.g. "pinned") is also rejected rather than risk a renamed
 * PIN slipping through.
 */
function isForbiddenKey(key: string): boolean {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    return normalized.includes('pin') || normalized.includes('tmdb');
}

function assertNoForbiddenKeys(value: unknown, path: string): void {
    if (Array.isArray(value)) {
        value.forEach((entry, i) => assertNoForbiddenKeys(entry, `${path}[${i}]`));
        return;
    }
    if (value && typeof value === 'object') {
        for (const [key, entry] of Object.entries(value)) {
            if (isForbiddenKey(key)) {
                throw new Error(
                    `field not allowed in vault payload: ${path}.${key} (PIN/TMDB stay local)`
                );
            }
            assertNoForbiddenKeys(entry, `${path}.${key}`);
        }
    }
}

/** Throws unless the payload is a plain object using only allowlisted fields. */
export function assertVaultPayload(payload: unknown): asserts payload is VaultPayload {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('vault payload must be an object');
    }
    const allowed = new Set<string>(VAULT_PAYLOAD_FIELDS);
    for (const key of Object.keys(payload)) {
        if (!allowed.has(key)) {
            throw new Error(`field not allowed in vault payload: ${key}`);
        }
    }
    assertNoForbiddenKeys(payload, 'payload');
}

function payloadAad(vaultId: string, version: number): Uint8Array {
    if (!Number.isSafeInteger(version) || version < 0) {
        throw new Error('invalid vault version');
    }
    return frame([
        utf8('9play-sync/v1/vault-payload'),
        utf8(vaultId),
        u64be(VAULT_FORMAT_VERSION),
        u64be(version),
    ]);
}

export function encryptVaultPayload(
    encKey: Uint8Array,
    vaultId: string,
    version: number,
    payload: VaultPayload
): string {
    assertLength('encKey', encKey, 32);
    assertVaultPayload(payload);
    const nonce = randomBytes(24);
    const ciphertext = xchacha20poly1305(
        encKey,
        nonce,
        payloadAad(vaultId, version)
    ).encrypt(utf8(JSON.stringify(payload)));
    return toBase64(concatBytes([nonce, ciphertext]));
}

export function decryptVaultPayload(
    encKey: Uint8Array,
    vaultId: string,
    version: number,
    blob: string
): VaultPayload {
    assertLength('encKey', encKey, 32);
    const bytes = fromBase64(blob);
    if (bytes.length < 24 + 16) {
        throw new Error('vault blob too short');
    }
    const nonce = bytes.slice(0, 24);
    const ciphertext = bytes.slice(24);
    const plaintext = xchacha20poly1305(
        encKey,
        nonce,
        payloadAad(vaultId, version)
    ).decrypt(ciphertext);
    const payload: unknown = JSON.parse(fromUtf8(plaintext));
    assertVaultPayload(payload);
    return payload;
}
