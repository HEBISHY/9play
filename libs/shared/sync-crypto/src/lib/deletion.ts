import { assertLength, equalBytes, frame, u64be, utf8 } from './bytes';
import { hash512, signMessage, verifyMessage } from './crypto';

export const QUARANTINE_MS = 30 * 24 * 60 * 60 * 1000;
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

export interface TrustedTimeSample {
    wallClockMs: number;
    monotonicMs: number;
    bootId: string;
    ntpSynchronized: boolean;
    ntpOffsetMs: number;
}

export interface ServerTimePolicy {
    maxFutureJumpMs: number;
    maxBackwardJumpMs: number;
    maxNtpOffsetMs: number;
    maxUnaccountedRestartMs: number;
}

export interface ServerTimeAssessment {
    status: 'trusted' | 'suspect';
    reason: string;
    wallDeltaMs: number;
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
        receipt.transitionHash.length === 64 &&
        receipt.stateHash.length === 64 &&
        Number.isSafeInteger(receipt.acceptedAtMs) &&
        receipt.acceptedAtMs >= 0 &&
        verifyMessage(
            serverReceiptPublicKey,
            serverAcceptanceReceiptBytes(receipt),
            receipt.signature
        )
    );
}

/**
 * Assess server wall-clock movement against monotonic time and NTP state.
 * The jump limit is an operational policy derived from the deployment:
 * maximum NTP offset + expected drift + scheduling/suspend delay + margin.
 * Suspect time fails closed for final deletion. Recovery is an operator
 * process: repair NTP/host time, record the incident, establish a new
 * trusted baseline, and re-accept any quarantine whose receipt was issued
 * while time was suspect. Old receipts are never rewritten.
 */
export function assessServerTime(
    previous: TrustedTimeSample,
    current: TrustedTimeSample,
    policy: ServerTimePolicy
): ServerTimeAssessment {
    const wallDeltaMs = current.wallClockMs - previous.wallClockMs;
    const suspect = (reason: string): ServerTimeAssessment => ({
        status: 'suspect',
        reason,
        wallDeltaMs,
    });
    if (
        !Number.isSafeInteger(current.wallClockMs) ||
        !Number.isSafeInteger(previous.wallClockMs) ||
        !current.bootId ||
        !previous.bootId
    ) {
        return suspect('invalid time sample');
    }
    if (
        !current.ntpSynchronized ||
        Math.abs(current.ntpOffsetMs) > policy.maxNtpOffsetMs
    ) {
        return suspect('NTP not synchronized within policy');
    }
    if (current.bootId === previous.bootId) {
        if (current.monotonicMs < previous.monotonicMs) {
            return suspect('monotonic clock moved backwards');
        }
        const unexplained =
            wallDeltaMs - (current.monotonicMs - previous.monotonicMs);
        if (unexplained > policy.maxFutureJumpMs) {
            return suspect('unexplained future wall-clock jump');
        }
        if (unexplained < -policy.maxBackwardJumpMs) {
            return suspect('unexplained backward wall-clock jump');
        }
    } else {
        if (wallDeltaMs < -policy.maxBackwardJumpMs) {
            return suspect('wall clock moved backwards across restart');
        }
        if (wallDeltaMs > policy.maxUnaccountedRestartMs) {
            return suspect('unaccounted future time across restart');
        }
    }
    return { status: 'trusted', reason: 'within policy', wallDeltaMs };
}

export interface ApplyVaultTransitionOptions {
    quarantineReceipt?: ServerAcceptanceReceipt;
    serverReceiptPublicKey?: Uint8Array;
    trustedNowMs?: number;
    timeAssessment?: ServerTimeAssessment;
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
            options.trustedNowMs === undefined ||
            options.timeAssessment?.status !== 'trusted' ||
            !current.quarantineTransitionHash ||
            receipt.vaultId !== current.vaultId ||
            receipt.stateSeq !== current.stateSeq ||
            !equalBytes(receipt.stateHash, current.stateHash) ||
            !equalBytes(
                receipt.transitionHash,
                current.quarantineTransitionHash
            ) ||
            !verifyServerAcceptanceReceipt(
                options.serverReceiptPublicKey,
                receipt
            ) ||
            receipt.acceptedAtMs > options.trustedNowMs ||
            options.trustedNowMs - receipt.acceptedAtMs < QUARANTINE_MS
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
