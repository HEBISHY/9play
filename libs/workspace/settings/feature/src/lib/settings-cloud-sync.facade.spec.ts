import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { VaultPayload } from '@iptvnator/shared/cloud-sync';
import type { Playlist } from '@iptvnator/shared/interfaces';
import {
    DatabaseService,
    PlaybackPositionService,
    PlaylistsService,
    RuntimeCapabilitiesService,
} from '@iptvnator/services';
import { SettingsCloudSyncFacade } from './settings-cloud-sync.facade';
import { cloudSyncRecoveryKey } from './settings-cloud-sync-state';

const playlist = {
    _id: 'synthetic-playlist',
    title: 'Synthetic source',
    serverUrl: 'https://example.test',
    username: 'synthetic-user',
    password: 'synthetic-password-123',
} as unknown as Playlist;

const preMerge: VaultPayload = {
    favorites: [{ id: 'movie:101', contentType: 'movie', xtreamId: 101 }],
    watchHistory: [],
    watchProgress: {},
    hiddenCategories: [],
    lockedCategories: ['movies:4'],
};

/** Minimal in-memory stores: current local state is the merged state. */
function createStores() {
    const favorites = new Map<string, Record<string, unknown>>([
        [
            'movie:101',
            {
                favorite_id: 1,
                id: 1,
                type: 'movie',
                xtream_id: 101,
                added_at: null,
                position: null,
            },
        ],
        [
            'series:9',
            {
                favorite_id: 2,
                id: 2,
                type: 'series',
                xtream_id: 9,
                added_at: null,
                position: null,
            },
        ],
    ]);
    const categories = [
        { id: 2, type: 'movies', xtream_id: 4, hidden: false, locked: false },
        { id: 3, type: 'series', xtream_id: 5, hidden: true, locked: true },
    ];
    const database = {
        getFavoritesOrThrow: async () => [...favorites.values()],
        getRecentItemsOrThrow: async () => [
            { xtream_id: 9, type: 'series', viewed_at: null },
        ],
        getAllXtreamCategories: async (_id: string, type: string) =>
            categories.filter((row) => row.type === type),
        removeFromFavorites: async (ref: { favoriteId: number }) => {
            for (const [key, row] of favorites) {
                if (row['favorite_id'] === ref.favoriteId) {
                    favorites.delete(key);
                }
            }
            return true;
        },
        restoreXtreamFavoriteSnapshots: async (
            _id: string,
            items: { contentType: string; xtreamId: number }[]
        ) => {
            for (const item of items) {
                const key = `${item.contentType}:${item.xtreamId}`;
                if (!favorites.has(key)) {
                    favorites.set(key, {
                        favorite_id: 100 + item.xtreamId,
                        id: 100 + item.xtreamId,
                        type: item.contentType,
                        xtream_id: item.xtreamId,
                        added_at: null,
                        position: null,
                    });
                }
            }
        },
        restoreXtreamUserData: async () => ({
            success: true,
            resolvedHistory: [],
        }),
        updateCategoryVisibility: async (ids: number[], hidden: boolean) => {
            for (const row of categories) {
                if (ids.includes(row.id)) row.hidden = hidden;
            }
            return true;
        },
        setCategoryLocks: async (
            _id: string,
            type: string,
            lockedIds: number[]
        ) => {
            for (const row of categories) {
                if (row.type === type) {
                    row.locked = lockedIds.includes(row.xtream_id);
                }
            }
            return true;
        },
    };
    let failPositionsTimes = 0;
    const positions = {
        getAllPlaybackPositionsOrThrow: async () => [],
        replaceAllPlaybackPositions: async () => {
            if (failPositionsTimes > 0) {
                failPositionsTimes -= 1;
                throw new Error('positions write failed');
            }
        },
    };
    return {
        favorites,
        categories,
        database,
        positions,
        failNextPositionsWrite: () => {
            failPositionsTimes = 1;
        },
    };
}

describe('SettingsCloudSyncFacade recovery restore', () => {
    let facade: SettingsCloudSyncFacade;
    let stores: ReturnType<typeof createStores>;

    beforeEach(() => {
        localStorage.clear();
        stores = createStores();
        TestBed.configureTestingModule({
            providers: [
                SettingsCloudSyncFacade,
                {
                    provide: PlaylistsService,
                    useValue: { getAllPlaylists: () => of([playlist]) },
                },
                { provide: DatabaseService, useValue: stores.database },
                {
                    provide: PlaybackPositionService,
                    useValue: stores.positions,
                },
                {
                    provide: RuntimeCapabilitiesService,
                    useValue: { supportsXtreamSqliteDataSource: true },
                },
            ],
        });
        facade = TestBed.inject(SettingsCloudSyncFacade);
        facade.sources.set([playlist]);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
    });

    it('exposes a stored recovery copy and restores it exactly', async () => {
        localStorage.setItem(
            cloudSyncRecoveryKey(playlist._id),
            JSON.stringify({ savedAt: 123456, payload: preMerge })
        );
        facade.select(playlist._id);
        expect(facade.recoverySavedAt()).toBe(123456);

        await facade.restoreRecovery();

        // The merged-in favorite is gone, categories are back as before.
        expect([...stores.favorites.keys()]).toEqual(['movie:101']);
        expect(stores.categories).toEqual([
            {
                id: 2,
                type: 'movies',
                xtream_id: 4,
                hidden: false,
                locked: true,
            },
            {
                id: 3,
                type: 'series',
                xtream_id: 5,
                hidden: false,
                locked: false,
            },
        ]);
        expect(facade.messageKey()).toBe('SETTINGS.CLOUD_SYNC_RESTORED');
        expect(facade.messageIsError()).toBe(false);
    });

    it('has no restore path when no recovery copy is stored', async () => {
        facade.select(playlist._id);
        expect(facade.recoverySavedAt()).toBeNull();

        await facade.restoreRecovery();

        expect([...stores.favorites.keys()].sort()).toEqual([
            'movie:101',
            'series:9',
        ]);
        expect(facade.messageKey()).toBeNull();
    });

    it('refuses to confirm a merge until every conflict is chosen', async () => {
        facade.select(playlist._id);
        const conflicts = [
            {
                field: 'hiddenCategories' as const,
                local: [],
                remote: ['live:1'],
            },
            {
                field: 'lockedCategories' as const,
                local: [],
                remote: ['movies:4'],
            },
        ];
        facade.preview.set({ rows: [], conflicts, remoteExists: true });
        const pending = {
            playlist,
            keys: {},
            localPayload: preMerge,
            merged: preMerge,
            conflicts,
            remoteVersion: 1,
        };
        (facade as unknown as { pending: unknown }).pending = pending;

        await facade.confirmPreview({});
        await facade.confirmPreview({ hiddenCategories: 'local' });

        // Still waiting for the user's own choice on the second conflict.
        expect(facade.preview()).not.toBeNull();
        expect((facade as unknown as { pending: unknown }).pending).toBe(
            pending
        );
        expect(facade.busy()).toBe(false);
    });

    it('rolls back and closes the preview when applying the merge fails', async () => {
        facade.select(playlist._id);
        // Local state matches the pre-merge payload for this scenario.
        stores.favorites.delete('series:9');
        stores.categories[0].locked = true;
        stores.categories[1].hidden = false;
        stores.categories[1].locked = false;
        stores.failNextPositionsWrite();
        (facade as unknown as { client: unknown }).client = {
            putVault: async () => ({ version: 2 }),
        };
        const conflicts = [
            {
                field: 'hiddenCategories' as const,
                local: [],
                remote: ['live:1'],
            },
        ];
        facade.preview.set({ rows: [], conflicts, remoteExists: true });
        (facade as unknown as { pending: unknown }).pending = {
            playlist,
            keys: {
                vaultId: 'synthetic-vault-id',
                authToken: 'synthetic-token',
                encKey: new Uint8Array(32),
            },
            localPayload: preMerge,
            merged: {
                ...preMerge,
                favorites: [
                    ...(preMerge.favorites ?? []),
                    { id: 'movie:202', contentType: 'movie', xtreamId: 202 },
                ],
            },
            conflicts,
            remoteVersion: 1,
        };

        await facade.confirmPreview({ hiddenCategories: 'local' });

        expect([...stores.favorites.keys()]).toEqual(['movie:101']);
        expect(facade.preview()).toBeNull();
        expect(facade.messageKey()).toBe(
            'SETTINGS.CLOUD_SYNC_ERROR_APPLY_ROLLED_BACK'
        );
        expect(facade.messageIsError()).toBe(true);
    });
});

describe('cloud sync backup warning text', () => {
    const readSettings = (locale: string): Record<string, string> =>
        JSON.parse(
            readFileSync(
                resolve(
                    process.cwd(),
                    `apps/web/src/assets/i18n/${locale}.json`
                ),
                'utf8'
            )
        )['SETTINGS'] as Record<string, string>;

    it('states backups are manual and local, with no expiry claim', () => {
        const en = readSettings('en');
        const ar = readSettings('ar');
        expect(en['CLOUD_SYNC_DELETE_WARNING_4']).not.toContain('35');
        expect(ar['CLOUD_SYNC_DELETE_WARNING_4']).not.toContain('35');
        expect(en['CLOUD_SYNC_DELETE_WARNING_4']).toContain('manual and local');
        expect(en['CLOUD_SYNC_DELETE_WARNING_4']).toContain(
            'does not automatically delete'
        );
        expect(ar['CLOUD_SYNC_DELETE_WARNING_4']).toContain('يدوية ومحلية');
        expect(ar['CLOUD_SYNC_DELETE_WARNING_4']).toContain('لا يحذف تلقائيًا');
        for (const settings of [en, ar]) {
            expect(settings['CLOUD_SYNC_FIELD_LOCKED_CATEGORIES']).toBeTruthy();
            expect(settings['CLOUD_SYNC_RESTORE']).toBeTruthy();
            expect(settings['CLOUD_SYNC_CONFLICT_CHOOSE_EACH']).toBeTruthy();
        }
    });
});
