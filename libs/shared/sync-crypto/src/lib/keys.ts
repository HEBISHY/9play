import { equalBytes, frame, toHex, u64be, utf8 } from './bytes';
import {
    hash512,
    openSealed,
    seal,
    signMessage,
    verifyMessage,
    type SealedBox,
} from './crypto';

export interface SigningRotation {
    epoch: number;
    oldPublicKey: Uint8Array;
    newPublicKey: Uint8Array;
    lastHeadHash: Uint8Array;
    oldSignature: Uint8Array;
    /** Independent proof: trusted device or recovery authority signature. */
    independentSignature: Uint8Array;
}
function rotationBytes(
    r: Omit<SigningRotation, 'oldSignature' | 'independentSignature'>
) {
    return frame([
        utf8('9play-sync/v1/signing-rotation'),
        u64be(r.epoch),
        r.oldPublicKey,
        r.newPublicKey,
        r.lastHeadHash,
    ]);
}
/** Old-key signature alone is never enough: an independent proof is required. */
export function createSigningRotation(
    epoch: number,
    oldSecretKey: Uint8Array,
    oldPublicKey: Uint8Array,
    newPublicKey: Uint8Array,
    lastHeadHash: Uint8Array,
    independentSecretKey: Uint8Array
): SigningRotation {
    const unsigned = { epoch, oldPublicKey, newPublicKey, lastHeadHash };
    const bytes = rotationBytes(unsigned);
    return {
        ...unsigned,
        oldSignature: signMessage(oldSecretKey, bytes),
        independentSignature: signMessage(independentSecretKey, bytes),
    };
}
export function verifySigningRotation(
    rotation: SigningRotation,
    expectedEpoch: number,
    independentPublicKey: Uint8Array,
    expectedOldPublicKey: Uint8Array
): boolean {
    if (!expectedOldPublicKey || expectedOldPublicKey.length !== 32) {
        return false;
    }
    const bytes = rotationBytes(rotation);
    return (
        rotation.epoch === expectedEpoch &&
        rotation.lastHeadHash.length === 64 &&
        !equalBytes(rotation.oldPublicKey, rotation.newPublicKey) &&
        // Independent proof must not be the old or new key itself.
        !equalBytes(independentPublicKey, rotation.oldPublicKey) &&
        !equalBytes(independentPublicKey, rotation.newPublicKey) &&
        equalBytes(rotation.oldPublicKey, expectedOldPublicKey) &&
        verifyMessage(rotation.oldPublicKey, bytes, rotation.oldSignature) &&
        verifyMessage(
            independentPublicKey,
            bytes,
            rotation.independentSignature
        )
    );
}

export interface ActivityKeyRing {
    currentEpoch: number;
    keys: ReadonlyMap<number, Uint8Array>;
}
/** Rotate AK: new writes use the new epoch; old records stay readable. */
export function rotateActivityKey(
    ring: ActivityKeyRing,
    newKey: Uint8Array
): ActivityKeyRing {
    const keys = new Map(ring.keys);
    keys.set(ring.currentEpoch + 1, newKey);
    return { currentEpoch: ring.currentEpoch + 1, keys };
}
export function sealRecord(
    ring: ActivityKeyRing,
    plaintext: Uint8Array,
    aad: Uint8Array
) {
    const key = ring.keys.get(ring.currentEpoch);
    if (!key) throw new Error('missing current activity key');
    return { epoch: ring.currentEpoch, box: seal(key, plaintext, aad) };
}
export function openRecord(
    ring: ActivityKeyRing,
    epoch: number,
    box: SealedBox,
    aad: Uint8Array
): Uint8Array {
    const key = ring.keys.get(epoch);
    if (!key) throw new Error('unknown activity key epoch');
    return openSealed(key, box, aad);
}
/** Re-encryption check: count and plaintext hashes must match 100%. */
export function verifyReencryption(
    before: Uint8Array[],
    after: Uint8Array[]
): boolean {
    return (
        before.length === after.length &&
        before.every(
            (plain, i) => toHex(hash512(plain)) === toHex(hash512(after[i]))
        )
    );
}
