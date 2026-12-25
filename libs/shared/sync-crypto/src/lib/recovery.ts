import { assertLength, frame, randomBytes, u64be, utf8 } from './bytes';
import { acceptHead, type HighWaterMark, type ManifestHead } from './activity';
import {
    deriveKey,
    openSealed,
    seal,
    signMessage,
    verifyMessage,
    type SealedBox,
} from './crypto';

export interface RecoveryKit {
    /** 128-bit secret. Shown once to the owner; never sent to a server. */
    secret: Uint8Array;
    checkpoint: SignedCheckpoint;
}
export interface SignedCheckpoint {
    seq: number;
    headHash: Uint8Array;
    merkleRoot: Uint8Array;
    signingPublicKey: Uint8Array;
    signature: Uint8Array;
}

function checkpointBytes(cp: Omit<SignedCheckpoint, 'signature'>): Uint8Array {
    return frame([
        utf8('9play-sync/v1/recovery-checkpoint'),
        u64be(cp.seq),
        cp.headHash,
        cp.merkleRoot,
        cp.signingPublicKey,
    ]);
}
export function createRecoveryKit(
    signingSecretKey: Uint8Array,
    signingPublicKey: Uint8Array,
    hwm: HighWaterMark
): RecoveryKit {
    const unsigned = {
        seq: hwm.seq,
        headHash: hwm.headHash,
        merkleRoot: hwm.merkleRoot,
        signingPublicKey,
    };
    return {
        secret: randomBytes(16),
        checkpoint: {
            ...unsigned,
            signature: signMessage(signingSecretKey, checkpointBytes(unsigned)),
        },
    };
}
export function verifyCheckpoint(cp: SignedCheckpoint): boolean {
    return verifyMessage(
        cp.signingPublicKey,
        checkpointBytes(cp),
        cp.signature
    );
}

/** Newer checkpoint stored encrypted under a key derived from the kit secret. */
export function encryptCheckpoint(
    secret: Uint8Array,
    cp: SignedCheckpoint
): SealedBox {
    assertLength('recovery secret', secret, 16);
    const key = deriveKey(secret, '9play-sync/v1/recovery-checkpoint-key');
    return seal(
        key,
        frame([checkpointBytes(cp), cp.signature]),
        utf8('recovery-checkpoint')
    );
}

function unframe(data: Uint8Array, expected: number): Uint8Array[] {
    const fields: Uint8Array[] = [];
    let offset = 0;
    while (offset < data.length) {
        if (offset + 4 > data.length) throw new Error('truncated frame');
        const length = new DataView(
            data.buffer,
            data.byteOffset + offset,
            4
        ).getUint32(0, false);
        offset += 4;
        if (offset + length > data.length) throw new Error('truncated frame');
        fields.push(data.slice(offset, offset + length));
        offset += length;
    }
    if (fields.length !== expected) throw new Error('unexpected frame fields');
    return fields;
}

/**
 * Decrypt a stored checkpoint with the kit secret and verify its signature
 * before returning it. Wrong secret, tampering, malformed framing or a bad
 * signature all reject; nothing is trusted from decryption alone.
 */
export function decryptCheckpoint(
    secret: Uint8Array,
    box: SealedBox
): SignedCheckpoint {
    assertLength('recovery secret', secret, 16);
    const key = deriveKey(secret, '9play-sync/v1/recovery-checkpoint-key');
    const plain = openSealed(key, box, utf8('recovery-checkpoint'));
    const [body, signature] = unframe(plain, 2);
    const [label, seqBytes, headHash, merkleRoot, signingPublicKey] = unframe(
        body,
        5
    );
    if (
        new TextDecoder().decode(label) !==
            '9play-sync/v1/recovery-checkpoint' ||
        seqBytes.length !== 8 ||
        headHash.length !== 64 ||
        merkleRoot.length !== 64 ||
        signingPublicKey.length !== 32 ||
        signature.length !== 64
    ) {
        throw new Error('malformed recovery checkpoint');
    }
    const seqBig = new DataView(
        seqBytes.buffer,
        seqBytes.byteOffset,
        8
    ).getBigUint64(0, false);
    if (seqBig > BigInt(Number.MAX_SAFE_INTEGER))
        throw new Error('checkpoint seq out of range');
    const checkpoint: SignedCheckpoint = {
        seq: Number(seqBig),
        headHash,
        merkleRoot,
        signingPublicKey,
        signature,
    };
    if (!verifyCheckpoint(checkpoint))
        throw new Error('invalid recovery checkpoint');
    return checkpoint;
}

/**
 * Verify recovery: checkpoint signature, then a connected signed head chain
 * from the checkpoint to the presented head. Anything older than the
 * checkpoint is rejected. Withholding heads newer than the checkpoint cannot
 * be detected from a fixed checkpoint alone — that limit is explicit.
 */
export function verifyRecoveryChain(
    kit: RecoveryKit,
    chain: readonly ManifestHead[]
): HighWaterMark {
    if (!verifyCheckpoint(kit.checkpoint))
        throw new Error('invalid recovery checkpoint');
    if (!chain.length) {
        // Recovery exactly at the checkpoint is valid; withholding newer
        // heads remains undetectable from a fixed checkpoint (explicit).
        return {
            seq: kit.checkpoint.seq,
            headHash: kit.checkpoint.headHash,
            merkleRoot: kit.checkpoint.merkleRoot,
        };
    }
    if (chain[0].seq !== kit.checkpoint.seq + 1) {
        throw new Error('recovery chain does not start after checkpoint');
    }
    return acceptHead(
        kit.checkpoint.signingPublicKey,
        {
            seq: kit.checkpoint.seq,
            headHash: kit.checkpoint.headHash,
            merkleRoot: kit.checkpoint.merkleRoot,
        },
        chain
    );
}
