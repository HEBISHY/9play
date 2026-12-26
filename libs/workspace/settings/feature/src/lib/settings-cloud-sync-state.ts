/**
 * Local enable/link state and failure-message mapping for cloud sync.
 * State lives in localStorage per source and never holds credentials.
 */
import {
    assertVaultPayload,
    CloudSyncError,
    type VaultConflict,
    type VaultPayload,
} from '@iptvnator/shared/cloud-sync';

/** Per-source enable/link state, kept locally; never holds credentials. */
export interface CloudSyncLocalState {
    enabled: boolean;
    /** True after the first confirmed merge for this source. */
    linked: boolean;
    lastSyncAt?: number;
    lastVersion?: number;
}

export const CLOUD_SYNC_DEFAULT_STATE: CloudSyncLocalState = {
    enabled: false,
    linked: false,
};

export function cloudSyncStateKey(playlistId: string): string {
    return `9play-cloud-sync:state:${playlistId}`;
}

export function cloudSyncRecoveryKey(playlistId: string): string {
    return `9play-cloud-sync:recovery:${playlistId}`;
}

export function parseCloudSyncState(raw: string | null): CloudSyncLocalState {
    if (!raw) return { ...CLOUD_SYNC_DEFAULT_STATE };
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
            return { ...CLOUD_SYNC_DEFAULT_STATE };
        }
        const record = parsed as Record<string, unknown>;
        return {
            enabled: record['enabled'] === true,
            linked: record['linked'] === true,
            ...(typeof record['lastSyncAt'] === 'number'
                ? { lastSyncAt: record['lastSyncAt'] }
                : {}),
            ...(typeof record['lastVersion'] === 'number'
                ? { lastVersion: record['lastVersion'] }
                : {}),
        };
    } catch {
        return { ...CLOUD_SYNC_DEFAULT_STATE };
    }
}

/** Pre-merge local recovery copy, as stored before a merge applies. */
export interface CloudSyncRecoveryCopy {
    savedAt: number;
    payload: VaultPayload;
}

/**
 * Parse a stored recovery copy. Anything malformed (including a payload
 * outside the vault allowlist) is treated as absent, never applied.
 */
export function parseCloudSyncRecovery(
    raw: string | null
): CloudSyncRecoveryCopy | null {
    if (!raw) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        const record = parsed as Record<string, unknown>;
        if (typeof record['savedAt'] !== 'number') return null;
        assertVaultPayload(record['payload']);
        return { savedAt: record['savedAt'], payload: record['payload'] };
    } catch {
        return null;
    }
}

/** A first link always goes through the preview + confirmation flow. */
export function needsPreview(
    state: CloudSyncLocalState,
    conflicts: readonly VaultConflict[]
): boolean {
    return !state.linked || conflicts.length > 0;
}

/** Calm, user-facing message key for a sync failure; local use continues. */
export function cloudSyncErrorKey(error: unknown): string {
    if (error instanceof CloudSyncError) {
        switch (error.kind) {
            case 'network':
                return 'SETTINGS.CLOUD_SYNC_ERROR_NETWORK';
            case 'rateLimited':
            case 'tooLarge':
                return 'SETTINGS.CLOUD_SYNC_ERROR_QUOTA';
            case 'conflict':
                return 'SETTINGS.CLOUD_SYNC_ERROR_CONFLICT';
            case 'unauthorized':
                return 'SETTINGS.CLOUD_SYNC_ERROR_UNAUTHORIZED';
            default:
                return 'SETTINGS.CLOUD_SYNC_ERROR_SERVER';
        }
    }
    const message = error instanceof Error ? error.message : '';
    if (message.includes('password too weak')) {
        return 'SETTINGS.CLOUD_SYNC_ERROR_WEAK_PASSWORD';
    }
    if (message.includes('invalid server address')) {
        return 'SETTINGS.CLOUD_SYNC_ERROR_SERVER_ADDRESS';
    }
    return 'SETTINGS.CLOUD_SYNC_ERROR_GENERIC';
}
