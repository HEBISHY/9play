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
    buildPreviewRows,
    CLOUD_SYNC_SERVICE_URL,
    resolveConflicts,
    type CloudSyncCategoryRow,
    type CloudSyncConflictChoice,
    type CloudSyncPreviewRow,
} from './settings-cloud-sync-data';
import {
    cloudSyncErrorKey,
    cloudSyncRecoveryKey,
    cloudSyncStateKey,
    needsPreview,
    parseCloudSyncState,
    type CloudSyncLocalState,
} from './settings-cloud-sync-state';
import {
    applyCloudSyncLocal,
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
    categories: CloudSyncCategoryRow[];
}

/**
 * Experimental cloud sync for one Xtream source at a time.
 *
 * Identity is the subscription triple itself; keys are derived in memory
 * per operation and never stored. Enable/link state and one pre-merge
 * recovery copy live in localStorage, without credentials. A first link
 * (and any later conflict) stops at a preview: nothing merges until the
 * user confirms, and conflicts are chosen explicitly, never silently.
 * Network/quota failures leave local use untouched with a calm message.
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
            this.showMessage(cloudSyncErrorKey(error), true);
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
            this.showMessage(cloudSyncErrorKey(error), true);
        } finally {
            this.busy.set(false);
        }
    }

    private async beginSync(playlist: Playlist): Promise<void> {
        this.busy.set(true);
        this.messageKey.set(null);
        try {
            const keys = await this.deriveKeys(playlist);
            const { payload: localPayload, categories } =
                await collectCloudSyncLocal(this.database, this.positions, playlist._id);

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
                categories,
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
            this.showMessage(cloudSyncErrorKey(error), true);
        } finally {
            this.busy.set(false);
        }
    }

    /**
     * Save a local recovery copy, upload the merged vault, then apply it
     * locally. Either side failing leaves a state the next sync re-merges.
     */
    private async finishSync(
        pending: PendingSync,
        payload: VaultPayload
    ): Promise<void> {
        const { playlist, keys, remoteVersion } = pending;
        localStorage.setItem(
            cloudSyncRecoveryKey(playlist._id),
            JSON.stringify({
                savedAt: Date.now(),
                payload: pending.localPayload,
            })
        );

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
            pending.categories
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

    private showMessage(key: string, isError: boolean): void {
        this.messageKey.set(key);
        this.messageIsError.set(isError);
    }
}
