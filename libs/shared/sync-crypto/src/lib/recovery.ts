import {
    assertLength,
    equalBytes,
    frame,
    fromUtf8,
    randomBytes,
    readU64,
    unframe,
    u64be,
    utf8,
} from './bytes';
import {
    headHash,
    verifyManifest,
    type HighWaterMark,
    type ManifestHead,
} from './activity';
import {
    deriveKey,
    openSealed,
    seal,
    signMessage,
    verifyMessage,
    type SealedBox,
} from './crypto';
import {
    verifyDeletionChainThroughAnchor,
    type ApplyVaultTransitionOptions,
    type SignedVaultTransition,
    type VaultDeletionHighWaterMark,
    type VaultLifecycleState,
} from './deletion';
import { verifySigningRotation, type SigningRotation } from './keys';

export interface RecoveryKit {
    /** 128-bit secret. Shown once to the owner; never sent to a server. */
    secret: Uint8Array;
    /** Original checkpoint: the mandatory trust anchor for recovery. */
    checkpoint: SignedCheckpoint;
}

export interface SignedCheckpoint {
    vaultId: string;
    seq: number;
    headHash: Uint8Array;
    merkleRoot: Uint8Array;
    signingEpoch: number;
    signingPublicKey: Uint8Array;
    independentPublicKey: Uint8Array;
    deletionStateSeq: number;
    deletionStateHash: Uint8Array;
    signature: Uint8Array;
}

export interface CreateRecoveryKitOptions {
    vaultId: string;
    signingEpoch: number;
    independentPublicKey: Uint8Array;
    deletionHighWaterMark: VaultDeletionHighWaterMark;
}

function checkpointBytes(cp: Omit<SignedCheckpoint, 'signature'>): Uint8Array {
    return frame([
        utf8('9play-sync/v1/recovery-checkpoint'),
        utf8(cp.vaultId),
        u64be(cp.seq),
        cp.headHash,
        cp.merkleRoot,
        u64be(cp.signingEpoch),
        cp.signingPublicKey,
        cp.independentPublicKey,
        u64be(cp.deletionStateSeq),
        cp.deletionStateHash,
    ]);
}

export function signCheckpoint(
    signingSecretKey: Uint8Array,
    unsigned: Omit<SignedCheckpoint, 'signature'>
): SignedCheckpoint {
    return {
        ...unsigned,
        signature: signMessage(signingSecretKey, checkpointBytes(unsigned)),
    };
}

export function createRecoveryKit(
    signingSecretKey: Uint8Array,
    signingPublicKey: Uint8Array,
    hwm: HighWaterMark,
    options: CreateRecoveryKitOptions
): RecoveryKit {
    if (!options.vaultId) throw new Error('vault id is required');
    if (options.deletionHighWaterMark.vaultId !== options.vaultId) {
        throw new Error('deletion state belongs to another vault');
    }
    assertLength('independent public key', options.independentPublicKey, 32);
    assertLength(
        'deletion state hash',
        options.deletionHighWaterMark.stateHash,
        64
    );
    return {
        secret: randomBytes(16),
        checkpoint: signCheckpoint(signingSecretKey, {
            vaultId: options.vaultId,
            seq: hwm.seq,
            headHash: hwm.headHash,
            merkleRoot: hwm.merkleRoot,
            signingEpoch: options.signingEpoch,
            signingPublicKey,
            independentPublicKey: options.independentPublicKey,
            deletionStateSeq: options.deletionHighWaterMark.stateSeq,
            deletionStateHash: options.deletionHighWaterMark.stateHash,
        }),
    };
}

export function verifyCheckpoint(cp: SignedCheckpoint): boolean {
    return (
        !!cp.vaultId &&
        cp.headHash.length === 64 &&
        cp.merkleRoot.length === 64 &&
        cp.signingPublicKey.length === 32 &&
        cp.independentPublicKey.length === 32 &&
        cp.deletionStateHash.length === 64 &&
        verifyMessage(cp.signingPublicKey, checkpointBytes(cp), cp.signature)
    );
}

/** Newer checkpoint stored encrypted under a key derived from the kit secret. */
export function encryptCheckpoint(
    secret: Uint8Array,
    cp: SignedCheckpoint
): SealedBox {
    assertLength('recovery secret', secret, 16);
    if (!verifyCheckpoint(cp)) throw new Error('invalid recovery checkpoint');
    const key = deriveKey(secret, '9play-sync/v1/recovery-checkpoint-key');
    return seal(
        key,
        frame([checkpointBytes(cp), cp.signature]),
        utf8('recovery-checkpoint')
    );
}

function assertCheckpointPinnedToOriginal(
    original: SignedCheckpoint,
    candidate: SignedCheckpoint,
    rotations: readonly SigningRotation[]
): void {
    if (!verifyCheckpoint(original)) {
        throw new Error('invalid original recovery checkpoint');
    }
    if (
        candidate.vaultId !== original.vaultId ||
        candidate.seq < original.seq ||
        candidate.deletionStateSeq < original.deletionStateSeq ||
        !equalBytes(
            candidate.independentPublicKey,
            original.independentPublicKey
        )
    ) {
        throw new Error('checkpoint does not extend original trust anchor');
    }
    if (
        candidate.seq === original.seq &&
        (!equalBytes(candidate.headHash, original.headHash) ||
            !equalBytes(candidate.merkleRoot, original.merkleRoot))
    ) {
        throw new Error('checkpoint fork at original seq');
    }
    if (
        candidate.deletionStateSeq === original.deletionStateSeq &&
        !equalBytes(candidate.deletionStateHash, original.deletionStateHash)
    ) {
        throw new Error('deletion state fork at original seq');
    }

    let expectedKey = original.signingPublicKey;
    let expectedEpoch = original.signingEpoch;
    for (const rotation of rotations) {
        if (
            !verifySigningRotation(
                rotation,
                expectedEpoch + 1,
                original.independentPublicKey,
                expectedKey
            )
        ) {
            throw new Error('invalid signing-key rotation chain');
        }
        expectedKey = rotation.newPublicKey;
        expectedEpoch = rotation.epoch;
    }
    if (
        candidate.signingEpoch !== expectedEpoch ||
        !equalBytes(candidate.signingPublicKey, expectedKey)
    ) {
        throw new Error('checkpoint signing key is not pinned to original');
    }
}

/**
 * Decrypt a stored checkpoint only against the original kit checkpoint.
 * The original pins vault, signing key (or a verified rotation chain),
 * minimum seq, and deletion-state minimum. Decryption alone is not final
 * acceptance: use acceptEncryptedRecoveryCheckpoint for the connected chain.
 */
export function decryptCheckpoint(
    secret: Uint8Array,
    box: SealedBox,
    originalCheckpoint: SignedCheckpoint,
    rotations: readonly SigningRotation[] = []
): SignedCheckpoint {
    assertLength('recovery secret', secret, 16);
    const key = deriveKey(secret, '9play-sync/v1/recovery-checkpoint-key');
    const plain = openSealed(key, box, utf8('recovery-checkpoint'));
    const [body, signature] = unframe(plain, 2);
    const fields = unframe(body, 10);
    const [
        label,
        vaultIdBytes,
        seqBytes,
        headHashBytes,
        merkleRoot,
        signingEpochBytes,
        signingPublicKey,
        independentPublicKey,
        deletionStateSeqBytes,
        deletionStateHash,
    ] = fields;
    if (
        fromUtf8(label) !== '9play-sync/v1/recovery-checkpoint' ||
        headHashBytes.length !== 64 ||
        merkleRoot.length !== 64 ||
        signingPublicKey.length !== 32 ||
        independentPublicKey.length !== 32 ||
        deletionStateHash.length !== 64 ||
        signature.length !== 64
    ) {
        throw new Error('malformed recovery checkpoint');
    }
    const checkpoint: SignedCheckpoint = {
        vaultId: fromUtf8(vaultIdBytes),
        seq: readU64(seqBytes),
        headHash: headHashBytes,
        merkleRoot,
        signingEpoch: readU64(signingEpochBytes),
        signingPublicKey,
        independentPublicKey,
        deletionStateSeq: readU64(deletionStateSeqBytes),
        deletionStateHash,
        signature,
    };
    if (!verifyCheckpoint(checkpoint)) {
        throw new Error('invalid recovery checkpoint');
    }
    assertCheckpointPinnedToOriginal(originalCheckpoint, checkpoint, rotations);
    return checkpoint;
}

function verifyConnectedChain(
    original: SignedCheckpoint,
    chain: readonly ManifestHead[],
    rotations: readonly SigningRotation[]
): HighWaterMark {
    let currentKey = original.signingPublicKey;
    let currentEpoch = original.signingEpoch;
    let previousSeq = original.seq;
    let previousHash = original.headHash;
    let merkleRoot = original.merkleRoot;
    const pendingRotations = [...rotations];

    const applyRotationsAtCurrentHead = () => {
        for (;;) {
            const index = pendingRotations.findIndex(
                (rotation) =>
                    rotation.epoch === currentEpoch + 1 &&
                    equalBytes(rotation.lastHeadHash, previousHash)
            );
            if (index < 0) return;
            const [rotation] = pendingRotations.splice(index, 1);
            if (
                !verifySigningRotation(
                    rotation,
                    currentEpoch + 1,
                    original.independentPublicKey,
                    currentKey
                )
            ) {
                throw new Error('invalid signing-key rotation chain');
            }
            currentKey = rotation.newPublicKey;
            currentEpoch = rotation.epoch;
        }
    };

    for (const head of chain) {
        applyRotationsAtCurrentHead();
        if (head.seq !== previousSeq + 1) {
            throw new Error(
                head.seq <= previousSeq
                    ? 'recovery rollback detected'
                    : 'recovery chain gap/fork'
            );
        }
        if (!equalBytes(head.previousHeadHash, previousHash)) {
            throw new Error('recovery chain fork detected');
        }
        if (!verifyManifest(currentKey, head)) {
            throw new Error('invalid recovery manifest signature/root');
        }
        previousSeq = head.seq;
        previousHash = headHash(head);
        merkleRoot = head.merkleRoot;
    }
    applyRotationsAtCurrentHead();
    if (pendingRotations.length) {
        throw new Error('signing-key rotation not connected to recovery chain');
    }
    return { seq: previousSeq, headHash: previousHash, merkleRoot };
}

/**
 * Verify recovery from the original checkpoint through a connected signed
 * head chain. Withholding heads newer than the original checkpoint cannot
 * be detected from that fixed checkpoint alone — that limit is explicit.
 */
export function verifyRecoveryChain(
    kit: RecoveryKit,
    chain: readonly ManifestHead[],
    rotations: readonly SigningRotation[] = []
): HighWaterMark {
    if (!verifyCheckpoint(kit.checkpoint)) {
        throw new Error('invalid recovery checkpoint');
    }
    return verifyConnectedChain(kit.checkpoint, chain, rotations);
}

export interface AcceptEncryptedRecoveryOptions {
    rotations?: readonly SigningRotation[];
    /** Deletion-chain evidence to verify, never an asserted HWM. */
    deletionChain?: {
        founding: VaultLifecycleState;
        transitions: readonly SignedVaultTransition[];
        /** Receipt/time proof, verified internally if the chain deletes. */
        deleteOptions?: ApplyVaultTransitionOptions;
    };
}

/**
 * Full encrypted-checkpoint acceptance: decrypt against the original trust
 * anchor, then require a connected signed chain ending exactly at the
 * decrypted checkpoint. If the deletion state changed since the original
 * checkpoint, the caller must supply deletion-chain evidence (founding
 * state and signed transitions); this function verifies that chain itself,
 * requiring it to pass through the deletion state pinned in the original
 * checkpoint (sequence and hash) and to end exactly at the decrypted
 * checkpoint's deletion state. Merely passing an object that claims to be
 * a verified deletion high-water mark proves nothing and is not accepted.
 * The caller's only trust responsibility is the authenticity of the
 * Recovery Kit itself: the original checkpoint and its secret. Everything
 * else supplied here is untrusted data verified cryptographically before
 * acceptance, and no high-water mark is updated before that completes.
 */
export function acceptEncryptedRecoveryCheckpoint(
    kit: RecoveryKit,
    box: SealedBox,
    chain: readonly ManifestHead[],
    options: AcceptEncryptedRecoveryOptions = {}
): {
    checkpoint: SignedCheckpoint;
    highWaterMark: HighWaterMark;
    deletionHighWaterMark: VaultDeletionHighWaterMark;
} {
    const rotations = options.rotations ?? [];
    const checkpoint = decryptCheckpoint(
        kit.secret,
        box,
        kit.checkpoint,
        rotations
    );
    const deletionChanged =
        checkpoint.deletionStateSeq !== kit.checkpoint.deletionStateSeq ||
        !equalBytes(
            checkpoint.deletionStateHash,
            kit.checkpoint.deletionStateHash
        );
    let deletionHighWaterMark: VaultDeletionHighWaterMark = {
        vaultId: checkpoint.vaultId,
        stateSeq: checkpoint.deletionStateSeq,
        stateHash: Uint8Array.from(checkpoint.deletionStateHash),
    };
    if (deletionChanged || options.deletionChain) {
        const evidence = options.deletionChain;
        if (!evidence) {
            throw new Error('deletion state not verified to checkpoint');
        }
        deletionHighWaterMark = verifyDeletionChainThroughAnchor(
            evidence.founding,
            evidence.transitions,
            {
                vaultId: kit.checkpoint.vaultId,
                stateSeq: kit.checkpoint.deletionStateSeq,
                stateHash: kit.checkpoint.deletionStateHash,
            },
            deletionHighWaterMark,
            evidence.deleteOptions ?? {}
        );
    }
    const highWaterMark = verifyConnectedChain(
        kit.checkpoint,
        chain,
        rotations
    );
    if (
        highWaterMark.seq !== checkpoint.seq ||
        !equalBytes(highWaterMark.headHash, checkpoint.headHash) ||
        !equalBytes(highWaterMark.merkleRoot, checkpoint.merkleRoot)
    ) {
        throw new Error('recovery chain does not end at checkpoint');
    }
    return { checkpoint, highWaterMark, deletionHighWaterMark };
}
