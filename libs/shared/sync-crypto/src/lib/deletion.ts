import { frame, u64be, utf8 } from './bytes';
import { signMessage, verifyMessage } from './crypto';

export const QUARANTINE_MS = 30 * 24 * 60 * 60 * 1000;
export type VaultState = 'active' | 'quarantined' | 'deleted';
export interface DeletionAuthority {
    /** Established at vault creation; a later holder cannot self-promote. */
    publicKey: Uint8Array;
    establishedAtSeq: number;
}
export interface VaultLifecycle {
    state: VaultState;
    authority: DeletionAuthority;
    quarantineStartedAt: number | null;
}

function deletionBytes(
    action: string,
    vaultId: string,
    at: number
): Uint8Array {
    return frame([
        utf8(`9play-sync/v1/vault-${action}`),
        utf8(vaultId),
        u64be(at),
    ]);
}
export function signDeletionAction(
    secretKey: Uint8Array,
    action: 'quarantine' | 'cancel' | 'delete',
    vaultId: string,
    at: number
): Uint8Array {
    return signMessage(secretKey, deletionBytes(action, vaultId, at));
}

/**
 * Deletion requires the authority established at creation (or its recovery
 * secret proof, verified by the caller). A trusted device created by a second
 * holder of the same subscription data has no deletion authority.
 */
export function transitionVault(
    lifecycle: VaultLifecycle,
    action: 'quarantine' | 'cancel' | 'delete',
    vaultId: string,
    at: number,
    authoritySignature: Uint8Array
): VaultLifecycle {
    if (
        !verifyMessage(
            lifecycle.authority.publicKey,
            deletionBytes(action, vaultId, at),
            authoritySignature
        )
    ) {
        throw new Error('deletion authority not proven');
    }
    if (action === 'quarantine' && lifecycle.state === 'active') {
        return { ...lifecycle, state: 'quarantined', quarantineStartedAt: at };
    }
    if (action === 'cancel' && lifecycle.state === 'quarantined') {
        return { ...lifecycle, state: 'active', quarantineStartedAt: null };
    }
    if (
        action === 'delete' &&
        lifecycle.state === 'quarantined' &&
        lifecycle.quarantineStartedAt !== null &&
        at - lifecycle.quarantineStartedAt >= QUARANTINE_MS
    ) {
        return { ...lifecycle, state: 'deleted' };
    }
    throw new Error(`invalid vault transition ${lifecycle.state} -> ${action}`);
}
