import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
    assertPasswordNotSeverelyWeak,
    CloudSyncClient,
    CloudSyncError,
    decryptVaultPayload,
    deriveVaultKeys,
    encryptVaultPayload,
    mergeVaultPayloads,
    type VaultConflict,
    type VaultKeys,
    type VaultPayload,
} from '@iptvnator/shared/cloud-sync';
import type { Playlist } from '@iptvnator/shared/interfaces';
import {
    DatabaseService,
    PlaybackPositionService,
    PlaylistsService,
    RuntimeCapabilitiesService,
} from '@iptvnator/services';
import {
    allConflictsChosen,
    buildPreviewRows,
    CLOUD_SYNC_SERVICE_URL,
    resolveConflicts,
    type CloudSyncConflictChoice,
    type CloudSyncPreviewRow,
} from './settings-cloud-sync-data';
import {
    cloudSyncErrorKey,
    cloudSyncRecoveryKey,
    cloudSyncStateKey,
    needsPreview,
    parseCloudSyncRecovery,
    parseCloudSyncState,
    type CloudSyncLocalState,
} from './settings-cloud-sync-state';
import {
    applyCloudSyncLocal,
    CloudSyncApplyError,
    collectCloudSyncLocal,
} from './settings-cloud-sync-store';

export interface CloudSyncPreview {
    rows: CloudSyncPreviewRow[];
    conflicts: VaultConflict[];
    remoteExists: boolean;
}

interface PendingSync {
    playlist: Playlist;
    keys: VaultKeys;
    localPayload: VaultPayload;
    merged: VaultPayload;
    conflicts: VaultConflict[];
    remoteVersion: number;
}

/**
 * Experimental cloud sync for one Xtream source at a time.
 *
 * Identity is the subscription triple itself; keys are derived in memory
 * per operation and never stored. Enable/link state and one pre-merge
 * recovery copy live in localStorage, without credentials; the recovery
 * copy can be restored from this page, returning local data to how it
 * was before that merge. A first link (and any later conflict) stops at
 * a preview: nothing merges until the user confirms, and every conflict
 * needs an explicit choice first. A failed local apply rolls back to
 * the pre-merge snapshot and says so. Network/quota failures leave
 * local use untouched with a calm message.
 */
@Injectable()
export class SettingsCloudSyncFacade {
    private readonly playlists = inject(PlaylistsService);
    private readonly database = inject(DatabaseService);
    private readonly positions = inject(PlaybackPositionService);
    private readonly runtime = inject(RuntimeCapabilitiesService);
    private readonly client = new CloudSyncClient(CLOUD_SYNC_SERVICE_URL);

    /** Desktop SQLite stores only; the browser build is not wired yet. */
    readonly supported = this.runtime.supportsXtreamSqliteDataSource;

    readonly sources = signal<Playlist[]>([]);
    readonly selectedId = signal<string | null>(null);
    readonly state = signal<CloudSyncLocalState>({
        enabled: false,
        linked: false,
    });
    readonly busy = signal(false);
    readonly messageKey = signal<string | null>(null);
    readonly messageIsError = signal(false);
    readonly preview = signal<CloudSyncPreview | null>(null);
    readonly confirmingDelete = signal(false);
    /** When the stored pre-merge recovery copy was saved, if one exists. */
    readonly recoverySavedAt = signal<number | null>(null);

    private pending: PendingSync | null = null;

    readonly selected = computed(
        () =>
            this.sources().find((source) => source._id === this.selectedId()) ??
            null
    );

    async load(): Promise<void> {
        if (!this.supported) return;
        try {
            const all = await firstValueFrom(this.playlists.getAllPlaylists());
            const xtream = all.filter(
                (playlist) =>
                    playlist.serverUrl &&
                    playlist.username &&
                    playlist.password &&
                    !playlist.macAddress
            );
            this.sources.set(xtream);
            const preferred =
                [...xtream].sort((a, b) =>
                    (b.lastUsage ?? '').localeCompare(a.lastUsage ?? '')
                )[0] ?? null;
            this.select(preferred?._id ?? null);
        } catch {
            this.showMessage('SETTINGS.CLOUD_SYNC_ERROR_GENERIC', true);
        }
    }

    select(playlistId: string | null): void {
        this.selectedId.set(playlistId);
        this.preview.set(null);
        this.pending = null;
        this.confirmingDelete.set(false);
        this.messageKey.set(null);
        this.state.set(
            playlistId
                ? parseCloudSyncState(
                      localStorage.getItem(cloudSyncStateKey(playlistId))
                  )
                : { enabled: false, linked: false }
        );
        this.recoverySavedAt.set(
            playlistId
                ? (parseCloudSyncRecovery(
                      localStorage.getItem(cloudSyncRecoveryKey(playlistId))
                  )?.savedAt ?? null)
                : null
        );
    }

    /** Turning on starts the link flow; turning off is local only. */
    async toggleEnabled(enabled: boolean): Promise<void> {
        const playlist = this.selected();
        if (!playlist || this.busy()) return;
        if (!enabled) {
            this.saveState({ ...this.state(), enabled: false });
            this.preview.set(null);
            this.pending = null;
            this.showMessage('SETTINGS.CLOUD_SYNC_DISABLED', false);
            return;
        }
        await this.beginSync(playlist);
    }

    async syncNow(): Promise<void> {
        const playlist = this.selected();
        if (!playlist || this.busy()) return;
        await this.beginSync(playlist);
    }

    cancelPreview(): void {
        this.preview.set(null);
        this.pending = null;
        if (!this.state().linked) {
            this.saveState({ ...this.state(), enabled: false });
        }
    }

    async confirmPreview(
        choices: Record<string, CloudSyncConflictChoice>
    ): Promise<void> {
        const pending = this.pending;
        if (!pending || this.busy()) return;
        // No default choice: every conflict needs the user's own pick.
        if (!allConflictsChosen(pending.conflicts, choices)) return;
        const resolved = resolveConflicts(
            pending.merged,
            pending.conflicts,
            choices
        );
        this.busy.set(true);
        try {
            await this.finishSync(pending, resolved);
            this.preview.set(null);
            this.pending = null;
        } catch (error) {
            if (error instanceof CloudSyncApplyError) {
                // The vault may already hold the merge; confirming again
                // would upload against a stale version. Close the
                // preview so the next sync re-merges from fresh state.
                this.preview.set(null);
                this.pending = null;
            }
            this.showSyncError(error);
        } finally {
            this.busy.set(false);
        }
    }

    /**
     * Restore the stored pre-merge recovery copy onto this device,
     * exactly replacing the synced local fields. The cloud vault is
     * untouched; a later sync merges again. A failed restore rolls
     * back to the local state from just before the restore.
     */
    async restoreRecovery(): Promise<void> {
        const playlist = this.selected();
        if (!playlist || this.busy() || this.preview()) return;
        const recovery = parseCloudSyncRecovery(
            localStorage.getItem(cloudSyncRecoveryKey(playlist._id))
        );
        if (!recovery) {
            this.recoverySavedAt.set(null);
            return;
        }
        this.busy.set(true);
        this.messageKey.set(null);
        try {
            const current = await collectCloudSyncLocal(
                this.database,
                this.positions,
                playlist._id
            );
            await applyCloudSyncLocal(
                this.database,
                this.positions,
                playlist._id,
                recovery.payload,
                current
            );
            this.showMessage('SETTINGS.CLOUD_SYNC_RESTORED', false);
        } catch (error) {
            this.showSyncError(error);
        } finally {
            this.busy.set(false);
        }
    }

    requestDelete(): void {
        this.confirmingDelete.set(true);
    }

    cancelDelete(): void {
        this.confirmingDelete.set(false);
    }

    /** Immediate vault deletion; the provider subscription is untouched. */
    async confirmDelete(): Promise<void> {
        const playlist = this.selected();
        if (!playlist || this.busy()) return;
        this.busy.set(true);
        try {
            const keys = await this.deriveKeys(playlist);
            try {
                await this.client.deleteVault(keys.vaultId, keys.authToken);
            } catch (error) {
                // Already gone is the desired end state.
                if (
                    !(error instanceof CloudSyncError) ||
                    error.kind !== 'notFound'
                ) {
                    throw error;
                }
            }
            localStorage.removeItem(cloudSyncStateKey(playlist._id));
            this.state.set({ enabled: false, linked: false });
            this.confirmingDelete.set(false);
            this.preview.set(null);
            this.pending = null;
            this.showMessage('SETTINGS.CLOUD_SYNC_DELETED', false);
        } catch (error) {
            this.showSyncError(error);
        } finally {
            this.busy.set(false);
        }
    }

    private async beginSync(playlist: Playlist): Promise<void> {
        this.busy.set(true);
        this.messageKey.set(null);
        try {
            const keys = await this.deriveKeys(playlist);
            const localPayload = await collectCloudSyncLocal(
                this.database,
                this.positions,
                playlist._id
            );

            let remotePayload: VaultPayload | null = null;
            let remoteVersion = 0;
            try {
                const remote = await this.client.getVault(
                    keys.vaultId,
                    keys.authToken
                );
                remoteVersion = remote.version;
                remotePayload = decryptVaultPayload(
                    keys.encKey,
                    keys.vaultId,
                    remote.version,
                    remote.payload
                );
            } catch (error) {
                if (
                    !(error instanceof CloudSyncError) ||
                    error.kind !== 'notFound'
                ) {
                    throw error;
                }
            }

            const { merged, conflicts } = remotePayload
                ? mergeVaultPayloads(localPayload, remotePayload)
                : { merged: localPayload, conflicts: [] as VaultConflict[] };
            const pending: PendingSync = {
                playlist,
                keys,
                localPayload,
                merged,
                conflicts,
                remoteVersion,
            };

            if (needsPreview(this.state(), conflicts)) {
                this.pending = pending;
                this.preview.set({
                    rows: buildPreviewRows(localPayload, remotePayload),
                    conflicts,
                    remoteExists: remotePayload !== null,
                });
                return;
            }
            await this.finishSync(pending, merged);
        } catch (error) {
            this.showSyncError(error);
        } finally {
            this.busy.set(false);
        }
    }

    /**
     * Save a local recovery copy, upload the merged vault, then apply it
     * locally with the pre-merge payload as rollback snapshot. A failed
     * local apply restores the pre-merge local data and reports it; the
     * uploaded vault simply re-merges on the next sync.
     */
    private async finishSync(
        pending: PendingSync,
        payload: VaultPayload
    ): Promise<void> {
        const { playlist, keys, remoteVersion } = pending;
        const savedAt = Date.now();
        localStorage.setItem(
            cloudSyncRecoveryKey(playlist._id),
            JSON.stringify({ savedAt, payload: pending.localPayload })
        );
        this.recoverySavedAt.set(savedAt);

        const nextVersion = remoteVersion + 1;
        const blob = encryptVaultPayload(
            keys.encKey,
            keys.vaultId,
            nextVersion,
            payload
        );
        const { version } = await this.client.putVault(
            keys.vaultId,
            keys.authToken,
            remoteVersion,
            blob
        );

        await applyCloudSyncLocal(
            this.database,
            this.positions,
            playlist._id,
            payload,
            pending.localPayload
        );
        this.saveState({
            enabled: true,
            linked: true,
            lastSyncAt: Date.now(),
            lastVersion: version,
        });
        this.showMessage('SETTINGS.CLOUD_SYNC_DONE', false);
    }

    private async deriveKeys(playlist: Playlist): Promise<VaultKeys> {
        // Weak-password gate runs before any derivation or network call.
        assertPasswordNotSeverelyWeak(playlist.password ?? '');
        return deriveVaultKeys({
            serverUrl: playlist.serverUrl ?? '',
            username: playlist.username ?? '',
            password: playlist.password ?? '',
        });
    }

    private saveState(state: CloudSyncLocalState): void {
        this.state.set(state);
        const playlistId = this.selectedId();
        if (playlistId) {
            localStorage.setItem(
                cloudSyncStateKey(playlistId),
                JSON.stringify(state)
            );
        }
    }

    private showSyncError(error: unknown): void {
        // Log the underlying cause (message only, never payloads or
        // credentials) so a failed apply is diagnosable from the log
        // instead of only the calm user-facing message.
        const cause =
            error instanceof CloudSyncApplyError ? error.cause : error;
        console.error(
            '[cloud-sync] sync failed:',
            cause instanceof Error ? cause.message : String(cause)
        );
        if (error instanceof CloudSyncApplyError) {
            this.showMessage(
                error.rolledBack
                    ? 'SETTINGS.CLOUD_SYNC_ERROR_APPLY_ROLLED_BACK'
                    : 'SETTINGS.CLOUD_SYNC_ERROR_APPLY_ROLLBACK_FAILED',
                true
            );
            return;
        }
        this.showMessage(cloudSyncErrorKey(error), true);
    }

    private showMessage(key: string, isError: boolean): void {
        this.messageKey.set(key);
        this.messageIsError.set(isError);
    }
}
