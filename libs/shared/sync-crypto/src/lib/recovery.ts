import { assertLength, frame, randomBytes, u64be, utf8 } from './bytes';
import { acceptHead, type HighWaterMark, type ManifestHead } from './activity';
import {
    deriveKey,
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
    if (!chain.length || chain[0].seq !== kit.checkpoint.seq + 1) {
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
