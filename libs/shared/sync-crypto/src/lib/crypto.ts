import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { argon2id } from '@noble/hashes/argon2.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { assertLength, frame, randomBytes, utf8 } from './bytes';

export const PROFILE = {
    version: 1,
    voprfSuite: 'ristretto255-SHA512',
    voprfMode: 1,
    opaqueMode: 0,
    aead: 'XChaCha20-Poly1305',
    signature: 'Ed25519-strict-rfc8032',
} as const;

/** Domain-separated HKDF-SHA512. Labels are versioned and never reused. */
export function deriveKey(
    ikm: Uint8Array,
    label: string,
    context: Uint8Array = new Uint8Array(),
    length = 32
): Uint8Array {
    if (!/^9play-sync\/v1\/[a-z0-9-]+$/.test(label))
        throw new Error('bad domain label');
    return hkdf(
        sha512,
        ikm,
        utf8('9play-sync/v1'),
        frame([utf8(label), context]),
        length
    );
}

export interface SealedBox {
    version: 1;
    nonce: Uint8Array;
    ciphertext: Uint8Array;
}

export function seal(
    key: Uint8Array,
    plaintext: Uint8Array,
    aad: Uint8Array
): SealedBox {
    assertLength('key', key, 32);
    if (plaintext.length > 16 * 1024 * 1024)
        throw new Error('plaintext too large');
    const nonce = randomBytes(24);
    return {
        version: 1,
        nonce,
        ciphertext: xchacha20poly1305(key, nonce, aad).encrypt(plaintext),
    };
}

export function openSealed(
    key: Uint8Array,
    box: SealedBox,
    aad: Uint8Array
): Uint8Array {
    assertLength('key', key, 32);
    assertLength('nonce', box.nonce, 24);
    return xchacha20poly1305(key, box.nonce, aad).decrypt(box.ciphertext);
}

export function wrapKey(
    wrappingKey: Uint8Array,
    key: Uint8Array,
    aad: Uint8Array
): SealedBox {
    assertLength('wrapped key', key, 32);
    return seal(wrappingKey, key, frame([utf8('9play-sync/v1/key-wrap'), aad]));
}
export function unwrapKey(
    wrappingKey: Uint8Array,
    box: SealedBox,
    aad: Uint8Array
): Uint8Array {
    const key = openSealed(
        wrappingKey,
        box,
        frame([utf8('9play-sync/v1/key-wrap'), aad])
    );
    assertLength('unwrapped key', key, 32);
    return key;
}

export interface SigningKeyPair {
    secretKey: Uint8Array;
    publicKey: Uint8Array;
}
export function generateSigningKeyPair(): SigningKeyPair {
    const secretKey = randomBytes(32);
    return { secretKey, publicKey: ed25519.getPublicKey(secretKey) };
}
export function signMessage(
    secretKey: Uint8Array,
    message: Uint8Array
): Uint8Array {
    assertLength('secret key', secretKey, 32);
    return ed25519.sign(message, secretKey);
}
/** Strict RFC 8032 verification (zip215 disabled) on every side. */
export function verifyMessage(
    publicKey: Uint8Array,
    message: Uint8Array,
    signature: Uint8Array
): boolean {
    if (publicKey.length !== 32 || signature.length !== 64) return false;
    try {
        return ed25519.verify(signature, message, publicKey, { zip215: false });
    } catch {
        return false;
    }
}

export interface Argon2Params {
    memoryKiB: number;
    iterations: number;
    parallelism: number;
}
/** Explicit, bounded parameters; server-supplied excess is rejected. */
export function assertArgon2Params(params: Argon2Params): void {
    const ok =
        params.memoryKiB >= 8 * 1024 &&
        params.memoryKiB <= 256 * 1024 &&
        params.iterations >= 1 &&
        params.iterations <= 10 &&
        params.parallelism >= 1 &&
        params.parallelism <= 8;
    if (!ok) throw new Error('argon2id parameters out of bounds');
}
export function stretchSecret(
    secret: Uint8Array,
    salt: Uint8Array,
    params: Argon2Params
): Uint8Array {
    assertArgon2Params(params);
    assertLength('salt', salt, 16);
    return argon2id(secret, salt, {
        m: params.memoryKiB,
        t: params.iterations,
        p: params.parallelism,
        dkLen: 32,
    });
}
export function hash512(data: Uint8Array): Uint8Array {
    return sha512(data);
}
