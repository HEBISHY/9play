import { assertLength, equalBytes, frame, u64be, utf8 } from './bytes';
import { hash512, signMessage, verifyMessage } from './crypto';
import {
    assessQuarantineElapsed,
    isNonNegativeSafeInteger,
    type QuarantineTimeSegment,
    type ServerTimePolicy,
} from './server-time';

export * from './server-time';

export type VaultState = 'active' | 'quarantined' | 'deleted';
export type VaultDeletionAction = 'quarantine' | 'cancel' | 'delete';

export interface VaultLifecycleState {
    vaultId: string;
    stateSeq: number;
    stateHash: Uint8Array;
    state: VaultState;
    /** Established at vault creation; a later holder cannot self-promote. */
    authorityPublicKey: Uint8Array;
    /** Hash of the accepted quarantine transition while quarantined. */
    quarantineTransitionHash: Uint8Array | null;
}

export interface VaultDeletionHighWaterMark {
    vaultId: string;
    stateSeq: number;
    stateHash: Uint8Array;
}

export interface SignedVaultTransition {
    vaultId: string;
    action: VaultDeletionAction;
    stateSeq: number;
    previousStateHash: Uint8Array;
    authorityPublicKey: Uint8Array;
    signature: Uint8Array;
}

/**
 * Server acceptance receipt format. This client/shared library only defines
 * and verifies receipts with the server public key; it contains no server
 * private key and exports no production receipt-issuing operation.
 */
export interface ServerAcceptanceReceipt {
    vaultId: string;
    transitionHash: Uint8Array;
    stateSeq: number;
    stateHash: Uint8Array;
    acceptedAtMs: number;
    signature: Uint8Array;
}

/**
 * Atomic store contract for a future service. A real implementation must
 * update only if the stored state still equals `expected`, in one strongly
 * consistent transaction, with a unique (vaultId, stateSeq) constraint.
 * Local simulations of this contract do not prove cloud-store atomicity.
 */
export interface VaultStateCasStore {
    compareAndSwapVaultState(
        expected: VaultDeletionHighWaterMark,
        next: VaultLifecycleState,
        transition: SignedVaultTransition
    ): Promise<'applied' | 'already-applied' | 'conflict'>;
}

function assertVaultId(vaultId: string): void {
    if (!vaultId) throw new Error('vault id is required');
}

function stateHash(parts: readonly Uint8Array[]): Uint8Array {
    return hash512(frame([utf8('9play-sync/v1/vault-state'), ...parts]));
}

export function createVaultLifecycle(
    vaultId: string,
    authorityPublicKey: Uint8Array
): VaultLifecycleState {
    assertVaultId(vaultId);
    assertLength('deletion authority public key', authorityPublicKey, 32);
    return {
        vaultId,
        stateSeq: 0,
        stateHash: stateHash([
            utf8(vaultId),
            u64be(0),
            utf8('active'),
            authorityPublicKey,
            new Uint8Array(),
        ]),
        state: 'active',
        authorityPublicKey: Uint8Array.from(authorityPublicKey),
        quarantineTransitionHash: null,
    };
}

export function vaultDeletionHighWaterMark(
    state: VaultLifecycleState
): VaultDeletionHighWaterMark {
    return {
        vaultId: state.vaultId,
        stateSeq: state.stateSeq,
        stateHash: Uint8Array.from(state.stateHash),
    };
}

function transitionBytes(
    transition: Omit<SignedVaultTransition, 'signature'>
): Uint8Array {
    return frame([
        utf8('9play-sync/v1/vault-transition'),
        utf8(transition.vaultId),
        utf8(transition.action),
        u64be(transition.stateSeq),
        transition.previousStateHash,
        transition.authorityPublicKey,
    ]);
}

export function vaultTransitionHash(
    transition: SignedVaultTransition
): Uint8Array {
    return hash512(frame([transitionBytes(transition), transition.signature]));
}

export function signVaultTransition(
    authoritySecretKey: Uint8Array,
    current: VaultLifecycleState,
    action: VaultDeletionAction
): SignedVaultTransition {
    const unsigned = {
        vaultId: current.vaultId,
        action,
        stateSeq: current.stateSeq + 1,
        previousStateHash: Uint8Array.from(current.stateHash),
        authorityPublicKey: Uint8Array.from(current.authorityPublicKey),
    };
    return {
        ...unsigned,
        signature: signMessage(authoritySecretKey, transitionBytes(unsigned)),
    };
}

export function serverAcceptanceReceiptBytes(
    receipt: Omit<ServerAcceptanceReceipt, 'signature'>
): Uint8Array {
    return frame([
        utf8('9play-sync/v1/server-acceptance-receipt'),
        utf8(receipt.vaultId),
        receipt.transitionHash,
        u64be(receipt.stateSeq),
        receipt.stateHash,
        u64be(receipt.acceptedAtMs),
    ]);
}

export function verifyServerAcceptanceReceipt(
    serverReceiptPublicKey: Uint8Array,
    receipt: ServerAcceptanceReceipt
): boolean {
    return (
        !!receipt &&
        typeof receipt.vaultId === 'string' &&
        receipt.vaultId.length > 0 &&
        receipt.transitionHash instanceof Uint8Array &&
        receipt.transitionHash.length === 64 &&
        receipt.stateHash instanceof Uint8Array &&
        receipt.stateHash.length === 64 &&
        isNonNegativeSafeInteger(receipt.stateSeq) &&
        isNonNegativeSafeInteger(receipt.acceptedAtMs) &&
        receipt.signature instanceof Uint8Array &&
        receipt.signature.length === 64 &&
        serverReceiptPublicKey instanceof Uint8Array &&
        serverReceiptPublicKey.length === 32 &&
        verifyMessage(
            serverReceiptPublicKey,
            serverAcceptanceReceiptBytes(receipt),
            receipt.signature
        )
    );
}

export interface ApplyVaultTransitionOptions {
    quarantineReceipt?: ServerAcceptanceReceipt;
    serverReceiptPublicKey?: Uint8Array;
    /** Must be a non-negative safe integer and the end of the time chain. */
    trustedNowMs?: number;
    /** Connected trusted-time chain from the receipt to trustedNowMs. */
    quarantineTimeChain?: readonly QuarantineTimeSegment[];
    serverTimePolicy?: ServerTimePolicy;
    downtimeAttestationPublicKey?: Uint8Array;
}

/**
 * Apply one signed transition to a state obtained from a verified chain,
 * trusted-device HWM, or the future atomic store. Passing a caller-asserted
 * state does not make it trusted; persistence must use the CAS contract so
 * competing transitions from the same predecessor cannot both be accepted.
 */
export function applyVaultTransition(
    current: VaultLifecycleState,
    transition: SignedVaultTransition,
    options: ApplyVaultTransitionOptions = {}
): VaultLifecycleState {
    if (
        transition.vaultId !== current.vaultId ||
        transition.stateSeq !== current.stateSeq + 1 ||
        !equalBytes(transition.previousStateHash, current.stateHash) ||
        !equalBytes(
            transition.authorityPublicKey,
            current.authorityPublicKey
        ) ||
        !verifyMessage(
            current.authorityPublicKey,
            transitionBytes(transition),
            transition.signature
        )
    ) {
        throw new Error('vault transition does not extend trusted state');
    }

    let nextState: VaultState;
    let quarantineTransitionHash: Uint8Array | null;
    if (transition.action === 'quarantine' && current.state === 'active') {
        nextState = 'quarantined';
        quarantineTransitionHash = vaultTransitionHash(transition);
    } else if (
        transition.action === 'cancel' &&
        current.state === 'quarantined'
    ) {
        nextState = 'active';
        quarantineTransitionHash = null;
    } else if (
        transition.action === 'delete' &&
        current.state === 'quarantined'
    ) {
        const receipt = options.quarantineReceipt;
        if (
            !receipt ||
            !options.serverReceiptPublicKey ||
            !isNonNegativeSafeInteger(options.trustedNowMs) ||
            !options.quarantineTimeChain ||
            !options.serverTimePolicy ||
            !current.quarantineTransitionHash ||
            receipt.vaultId !== current.vaultId ||
            receipt.stateSeq !== current.stateSeq ||
            !(receipt.stateHash instanceof Uint8Array) ||
            !equalBytes(receipt.stateHash, current.stateHash) ||
            !(receipt.transitionHash instanceof Uint8Array) ||
            !equalBytes(
                receipt.transitionHash,
                current.quarantineTransitionHash
            ) ||
            !verifyServerAcceptanceReceipt(
                options.serverReceiptPublicKey,
                receipt
            ) ||
            assessQuarantineElapsed(
                receipt,
                options.quarantineTimeChain,
                options.serverTimePolicy,
                options.trustedNowMs,
                options.downtimeAttestationPublicKey
            ).status !== 'trusted'
        ) {
            throw new Error(
                'final deletion requires trusted quarantine receipt and elapsed quarantine'
            );
        }
        nextState = 'deleted';
        quarantineTransitionHash = current.quarantineTransitionHash;
    } else {
        throw new Error(
            `invalid vault transition ${current.state} -> ${transition.action}`
        );
    }

    return {
        vaultId: current.vaultId,
        stateSeq: transition.stateSeq,
        stateHash: stateHash([
            utf8(current.vaultId),
            u64be(transition.stateSeq),
            transition.previousStateHash,
            utf8(transition.action),
            utf8(nextState),
            current.authorityPublicKey,
            quarantineTransitionHash ?? new Uint8Array(),
        ]),
        state: nextState,
        authorityPublicKey: Uint8Array.from(current.authorityPublicKey),
        quarantineTransitionHash,
    };
}

/**
 * Verify a complete signed deletion-state chain from the founding state.
 * If a trusted-device HWM is supplied, the chain must pass through that
 * exact state and must not end before it, preventing rollback and forks.
 */
export function verifyVaultDeletionChain(
    founding: VaultLifecycleState,
    transitions: readonly SignedVaultTransition[],
    highWaterMark?: VaultDeletionHighWaterMark,
    deleteOptions: ApplyVaultTransitionOptions = {}
): VaultLifecycleState {
    if (founding.stateSeq !== 0 || founding.state !== 'active') {
        throw new Error('deletion chain must start at founding state');
    }
    const expectedFounding = createVaultLifecycle(
        founding.vaultId,
        founding.authorityPublicKey
    );
    if (
        founding.quarantineTransitionHash !== null ||
        !equalBytes(founding.stateHash, expectedFounding.stateHash)
    ) {
        throw new Error('invalid founding deletion state');
    }
    let current = founding;
    let sawHighWaterMark =
        !highWaterMark ||
        (highWaterMark.vaultId === current.vaultId &&
            highWaterMark.stateSeq === 0 &&
            equalBytes(highWaterMark.stateHash, current.stateHash));
    for (const transition of transitions) {
        current = applyVaultTransition(
            current,
            transition,
            transition.action === 'delete' ? deleteOptions : {}
        );
        if (
            highWaterMark &&
            current.stateSeq === highWaterMark.stateSeq &&
            equalBytes(current.stateHash, highWaterMark.stateHash)
        ) {
            sawHighWaterMark = true;
        }
    }
    if (
        highWaterMark &&
        (highWaterMark.vaultId !== current.vaultId ||
            current.stateSeq < highWaterMark.stateSeq ||
            !sawHighWaterMark)
    ) {
        throw new Error('deletion state rollback or fork detected');
    }
    return current;
}

/**
 * Verify deletion-chain evidence through a pinned anchor state and derive
 * the resulting high-water mark. The evidence is untrusted data: the chain
 * must pass through the exact anchor (sequence and hash) and end exactly
 * at the expected final state, so a caller-asserted mark proves nothing.
 */
export function verifyDeletionChainThroughAnchor(
    founding: VaultLifecycleState,
    transitions: readonly SignedVaultTransition[],
    anchor: VaultDeletionHighWaterMark,
    expectedFinal: VaultDeletionHighWaterMark,
    deleteOptions: ApplyVaultTransitionOptions = {}
): VaultDeletionHighWaterMark {
    let finalState: VaultLifecycleState;
    try {
        finalState = verifyVaultDeletionChain(
            founding,
            transitions,
            anchor,
            deleteOptions
        );
    } catch {
        throw new Error('deletion state not verified to checkpoint');
    }
    if (
        finalState.vaultId !== expectedFinal.vaultId ||
        finalState.stateSeq !== expectedFinal.stateSeq ||
        !equalBytes(finalState.stateHash, expectedFinal.stateHash)
    ) {
        throw new Error('deletion state not verified to checkpoint');
    }
    return vaultDeletionHighWaterMark(finalState);
}
