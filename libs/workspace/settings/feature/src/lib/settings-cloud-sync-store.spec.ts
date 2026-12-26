import type { VaultPayload } from '@iptvnator/shared/cloud-sync';
import type {
    DatabaseService,
    PlaybackPositionService,
} from '@iptvnator/services';
import {
    applyCloudSyncLocal,
    CloudSyncApplyError,
} from './settings-cloud-sync-store';

interface FakeCategory {
    id: number;
    type: 'live' | 'movies' | 'series';
    xtream_id: number;
    hidden: boolean;
    locked: boolean;
}

/** In-memory stand-in with the real stores' replace/insert semantics. */
class FakeStores {
    favorites = new Map<string, Record<string, unknown>>();
    history: { contentType: string; xtreamId: number; viewedAt: string }[] = [];
    positions: Record<string, unknown>[] = [];
    categories: FakeCategory[] = [
        { id: 1, type: 'live', xtream_id: 3, hidden: true, locked: false },
        { id: 2, type: 'movies', xtream_id: 4, hidden: false, locked: true },
        { id: 3, type: 'series', xtream_id: 5, hidden: false, locked: false },
    ];
    failPositionsTimes = 0;
    failLocksTimes = 0;
    private nextFavoriteId = 100;

    seed(payload: VaultPayload): void {
        this.favorites.clear();
        for (const item of payload.favorites ?? []) {
            this.insertFavorite(
                item['contentType'] as string,
                item['xtreamId'] as number
            );
        }
        this.history = (payload.watchHistory ?? []).map((item) => ({
            contentType: item['contentType'] as string,
            xtreamId: item['xtreamId'] as number,
            viewedAt: new Date(item.watchedAt || 0).toISOString(),
        }));
        this.positions = Object.values(payload.watchProgress ?? {}).map(
            (entry) => ({ ...entry })
        );
        for (const row of this.categories) {
            row.hidden = (payload.hiddenCategories ?? []).includes(
                `${row.type}:${row.xtream_id}`
            );
            row.locked = (payload.lockedCategories ?? []).includes(
                `${row.type}:${row.xtream_id}`
            );
        }
    }

    private insertFavorite(type: string, xtreamId: number): void {
        const key = `${type}:${xtreamId}`;
        if (this.favorites.has(key)) return;
        this.nextFavoriteId += 1;
        this.favorites.set(key, {
            favorite_id: this.nextFavoriteId,
            id: this.nextFavoriteId,
            type,
            xtream_id: xtreamId,
            added_at: null,
            position: null,
        });
    }

    readonly database = {
        getFavoritesOrThrow: async () => [...this.favorites.values()],
        removeFromFavorites: async (ref: number | { favoriteId: number }) => {
            const favoriteId = typeof ref === 'number' ? ref : ref.favoriteId;
            for (const [key, row] of this.favorites) {
                if (row['favorite_id'] === favoriteId) {
                    this.favorites.delete(key);
                }
            }
            return true;
        },
        restoreXtreamFavoriteSnapshots: async (
            _playlistId: string,
            items: { contentType: string; xtreamId: number }[]
        ) => {
            for (const item of items) {
                this.insertFavorite(item.contentType, item.xtreamId);
            }
        },
        restoreXtreamUserData: async (
            _playlistId: string,
            _favorites: unknown[],
            history: FakeStores['history']
        ) => {
            this.history = [...history];
            return { success: true, resolvedHistory: [] };
        },
        getAllXtreamCategories: async (
            _playlistId: string,
            type: FakeCategory['type']
        ) => this.categories.filter((row) => row.type === type),
        updateCategoryVisibility: async (ids: number[], hidden: boolean) => {
            for (const row of this.categories) {
                if (ids.includes(row.id)) row.hidden = hidden;
            }
            return true;
        },
        setCategoryLocks: async (
            _playlistId: string,
            type: FakeCategory['type'],
            lockedIds: number[]
        ) => {
            if (this.failLocksTimes > 0) {
                this.failLocksTimes -= 1;
                return false;
            }
            for (const row of this.categories) {
                if (row.type === type) {
                    row.locked = lockedIds.includes(row.xtream_id);
                }
            }
            return true;
        },
    } as unknown as DatabaseService;

    readonly positionService = {
        replaceAllPlaybackPositions: async (
            _playlistId: string,
            items: Record<string, unknown>[]
        ) => {
            if (this.failPositionsTimes > 0) {
                this.failPositionsTimes -= 1;
                throw new Error('positions write failed');
            }
            this.positions = items.map((item) => ({ ...item }));
        },
    } as unknown as PlaybackPositionService;

    snapshot(): unknown {
        return {
            favorites: [...this.favorites.keys()].sort(),
            history: this.history.map(
                (item) => `${item.contentType}:${item.xtreamId}`
            ),
            positions: this.positions
                .map(
                    (item) =>
                        `${item['contentType']}:${item['contentXtreamId']}=${item['positionSeconds']}`
                )
                .sort(),
            hidden: this.categories
                .filter((row) => row.hidden)
                .map((row) => `${row.type}:${row.xtream_id}`),
            locked: this.categories
                .filter((row) => row.locked)
                .map((row) => `${row.type}:${row.xtream_id}`),
        };
    }
}

const preMerge: VaultPayload = {
    favorites: [
        { id: 'movie:101', contentType: 'movie', xtreamId: 101 },
        { id: 'live:7', contentType: 'live', xtreamId: 7 },
    ],
    watchHistory: [
        {
            id: 'movie:101',
            contentType: 'movie',
            xtreamId: 101,
            watchedAt: 1000,
        },
    ],
    watchProgress: {
        'episode:55': {
            contentXtreamId: 55,
            contentType: 'episode',
            positionSeconds: 600,
            updatedAt: 1000,
        },
    },
    hiddenCategories: ['live:3'],
    lockedCategories: ['movies:4'],
};

const merged: VaultPayload = {
    favorites: [
        ...(preMerge.favorites ?? []),
        { id: 'series:9', contentType: 'series', xtreamId: 9 },
    ],
    watchHistory: [
        ...(preMerge.watchHistory ?? []),
        { id: 'live:7', contentType: 'live', xtreamId: 7, watchedAt: 2000 },
    ],
    watchProgress: {
        'episode:55': {
            contentXtreamId: 55,
            contentType: 'episode',
            positionSeconds: 900,
            updatedAt: 2000,
        },
        'vod:60': {
            contentXtreamId: 60,
            contentType: 'vod',
            positionSeconds: 30,
            updatedAt: 2000,
        },
    },
    hiddenCategories: ['series:5'],
    lockedCategories: ['series:5'],
};

describe('applyCloudSyncLocal', () => {
    it('applies exactly and restores the pre-merge state exactly', async () => {
        const stores = new FakeStores();
        stores.seed(preMerge);
        const before = stores.snapshot();

        await applyCloudSyncLocal(
            stores.database,
            stores.positionService,
            'synthetic-playlist',
            merged,
            preMerge
        );
        expect(stores.snapshot()).toEqual({
            favorites: ['live:7', 'movie:101', 'series:9'],
            history: ['movie:101', 'live:7'],
            positions: ['episode:55=900', 'vod:60=30'],
            hidden: ['series:5'],
            locked: ['series:5'],
        });

        // The recovery restore path: same exact apply, back to before.
        await applyCloudSyncLocal(
            stores.database,
            stores.positionService,
            'synthetic-playlist',
            preMerge,
            merged
        );
        expect(stores.snapshot()).toEqual(before);
    });

    it('rolls back in full when a mid-apply step fails', async () => {
        const stores = new FakeStores();
        stores.seed(preMerge);
        const before = stores.snapshot();
        // Favorites and history already changed when positions fail.
        stores.failPositionsTimes = 1;

        const error = await applyCloudSyncLocal(
            stores.database,
            stores.positionService,
            'synthetic-playlist',
            merged,
            preMerge
        ).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(CloudSyncApplyError);
        expect((error as CloudSyncApplyError).rolledBack).toBe(true);
        expect(stores.snapshot()).toEqual(before);
    });

    it('treats a false-returning store operation as failure and rolls back', async () => {
        const stores = new FakeStores();
        stores.seed(preMerge);
        const before = stores.snapshot();
        // Hidden categories already changed when the lock write fails.
        stores.failLocksTimes = 1;

        const error = await applyCloudSyncLocal(
            stores.database,
            stores.positionService,
            'synthetic-playlist',
            merged,
            preMerge
        ).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(CloudSyncApplyError);
        expect((error as CloudSyncApplyError).rolledBack).toBe(true);
        expect(stores.snapshot()).toEqual(before);
    });

    it('reports when the rollback itself does not complete', async () => {
        const stores = new FakeStores();
        stores.seed(preMerge);
        stores.failPositionsTimes = 2;

        const error = await applyCloudSyncLocal(
            stores.database,
            stores.positionService,
            'synthetic-playlist',
            merged,
            preMerge
        ).catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(CloudSyncApplyError);
        expect((error as CloudSyncApplyError).rolledBack).toBe(false);
    });
});
