/**
 * Reads/writes one Xtream source's personal state through the existing
 * desktop stores.
 *
 * Applying a payload is an exact replace of the synced fields
 * (favorites, watch history, watch progress, hidden/locked categories),
 * not a union: favorites the payload does not list are removed, so the
 * same path serves a merge, the pre-merge recovery restore, and the
 * rollback after a failed apply.
 *
 * The stores are separate IPC operations with no shared transaction, so
 * applyCloudSyncLocal takes the pre-apply local payload as a rollback
 * snapshot: if any step fails, the snapshot is re-applied in full and
 * the caller is told whether that rollback completed. Local data is
 * never silently left half-applied.
 */
import type { VaultPayload } from '@iptvnator/shared/cloud-sync';
import type {
    DatabaseService,
    PlaybackPositionService,
} from '@iptvnator/services';
import {
    buildApplyPlan,
    collectVaultPayload,
} from './settings-cloud-sync-data';

/** A local apply failed; `rolledBack` says if the snapshot was restored. */
export class CloudSyncApplyError extends Error {
    // Assigned manually instead of the Error options argument
    // (ES2022), which the web production build's es2018 lib rejects.
    readonly cause: unknown;

    constructor(
        readonly rolledBack: boolean,
        cause: unknown
    ) {
        super(
            rolledBack
                ? 'cloud sync local apply failed; previous local data restored'
                : 'cloud sync local apply failed and rollback did not complete'
        );
        this.name = 'CloudSyncApplyError';
        this.cause = cause;
    }
}

export async function collectCloudSyncLocal(
    database: DatabaseService,
    positionService: PlaybackPositionService,
    playlistId: string
): Promise<VaultPayload> {
    const [favorites, recent, positions, live, movies, series] =
        await Promise.all([
            database.getFavoritesOrThrow(playlistId),
            database.getRecentItemsOrThrow(playlistId),
            positionService.getAllPlaybackPositionsOrThrow(playlistId),
            database.getAllXtreamCategories(playlistId, 'live'),
            database.getAllXtreamCategories(playlistId, 'movies'),
            database.getAllXtreamCategories(playlistId, 'series'),
        ]);
    return collectVaultPayload({
        favorites,
        recent,
        positions,
        categories: [...live, ...movies, ...series],
    });
}

/**
 * Replace the local synced fields with `payload`. On any failure the
 * `rollbackPayload` snapshot (the local state from before this apply)
 * is re-applied in full; the thrown CloudSyncApplyError reports whether
 * that rollback completed so the UI can tell the user exactly that.
 */
export async function applyCloudSyncLocal(
    database: DatabaseService,
    positionService: PlaybackPositionService,
    playlistId: string,
    payload: VaultPayload,
    rollbackPayload: VaultPayload
): Promise<void> {
    try {
        await applyExact(database, positionService, playlistId, payload);
    } catch (error) {
        try {
            await applyExact(
                database,
                positionService,
                playlistId,
                rollbackPayload
            );
        } catch {
            throw new CloudSyncApplyError(false, error);
        }
        throw new CloudSyncApplyError(true, error);
    }
}

let restoreSequence = 0;

async function applyExact(
    database: DatabaseService,
    positionService: PlaybackPositionService,
    playlistId: string,
    payload: VaultPayload
): Promise<void> {
    const plan = buildApplyPlan(payload);

    // Favorites: remove rows the payload does not list first (the
    // backup-restore path only inserts), then insert the missing ones.
    // A unique restore id per apply keeps the favorites-restore receipt
    // from suppressing re-insertion of a favorite deleted since an
    // earlier identical restore.
    const wanted = new Set(
        plan.favorites.map((item) => `${item.contentType}:${item.xtreamId}`)
    );
    const current = await database.getFavoritesOrThrow(playlistId);
    for (const row of current) {
        if (wanted.has(`${row.type}:${row.xtream_id}`)) continue;
        const ref =
            row.favorite_id != null
                ? { favoriteId: row.favorite_id }
                : row.id != null
                  ? row.id
                  : null;
        if (ref === null) {
            throw new Error('favorite row has no removable reference');
        }
        if (!(await database.removeFromFavorites(ref, playlistId))) {
            throw new Error('removing a favorite failed');
        }
    }
    restoreSequence += 1;
    await database.restoreXtreamFavoriteSnapshots(
        playlistId,
        plan.favorites,
        `cloud-sync:${Date.now()}:${restoreSequence}`
    );

    // History replaces wholesale; favorites stay as applied above.
    const historyResult = await database.restoreXtreamUserData(
        playlistId,
        [],
        plan.history
    );
    if (historyResult?.success === false) {
        throw new Error('restoring watch history failed');
    }

    await positionService.replaceAllPlaybackPositions(
        playlistId,
        plan.positions
    );

    // Hidden categories diff against freshly read rows, so a rollback
    // also undoes visibility changes a failed apply already made.
    // concat instead of Array.prototype.flat (ES2019), which the web
    // production build's es2018 lib does not declare.
    const categoryGroups = await Promise.all([
        database.getAllXtreamCategories(playlistId, 'live'),
        database.getAllXtreamCategories(playlistId, 'movies'),
        database.getAllXtreamCategories(playlistId, 'series'),
    ]);
    const categories = categoryGroups[0].concat(
        categoryGroups[1],
        categoryGroups[2]
    );
    const hidden = new Set(plan.hiddenCategories);
    const toHide: number[] = [];
    const toShow: number[] = [];
    for (const row of categories) {
        const shouldHide = hidden.has(`${row.type}:${row.xtream_id}`);
        if (shouldHide && !row.hidden) toHide.push(row.id);
        if (!shouldHide && row.hidden) toShow.push(row.id);
    }
    if (
        toHide.length &&
        !(await database.updateCategoryVisibility(toHide, true, true))
    ) {
        throw new Error('hiding categories failed');
    }
    if (
        toShow.length &&
        !(await database.updateCategoryVisibility(toShow, false, true))
    ) {
        throw new Error('showing categories failed');
    }

    for (const type of ['live', 'movies', 'series'] as const) {
        const lockedIds = plan.lockedCategories
            .filter((key) => key.startsWith(`${type}:`))
            .map((key) => Number(key.slice(type.length + 1)));
        if (!(await database.setCategoryLocks(playlistId, type, lockedIds))) {
            throw new Error('setting category locks failed');
        }
    }
}
