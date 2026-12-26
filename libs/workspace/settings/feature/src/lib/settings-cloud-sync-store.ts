/**
 * Reads/writes one Xtream source's personal state through the existing
 * desktop stores. Favorites/history go through the backup-restore path
 * (union already computed by the merge), positions replace atomically,
 * hidden/locked categories apply by provider category id.
 */
import type { VaultPayload } from '@iptvnator/shared/cloud-sync';
import type {
    DatabaseService,
    PlaybackPositionService,
} from '@iptvnator/services';
import {
    buildApplyPlan,
    collectVaultPayload,
    type CloudSyncCategoryRow,
} from './settings-cloud-sync-data';

export async function collectCloudSyncLocal(
    database: DatabaseService,
    positionService: PlaybackPositionService,
    playlistId: string
): Promise<{
    payload: VaultPayload;
    categories: CloudSyncCategoryRow[];
}> {
    const [favorites, recent, positions, live, movies, series] =
        await Promise.all([
            database.getFavoritesOrThrow(playlistId),
            database.getRecentItemsOrThrow(playlistId),
            positionService.getAllPlaybackPositionsOrThrow(playlistId),
            database.getAllXtreamCategories(playlistId, 'live'),
            database.getAllXtreamCategories(playlistId, 'movies'),
            database.getAllXtreamCategories(playlistId, 'series'),
        ]);
    const categories = [...live, ...movies, ...series];
    return {
        payload: collectVaultPayload({
            favorites,
            recent,
            positions,
            categories,
        }),
        categories,
    };
}

export async function applyCloudSyncLocal(
    database: DatabaseService,
    positionService: PlaybackPositionService,
    playlistId: string,
    payload: VaultPayload,
    categories: CloudSyncCategoryRow[]
): Promise<void> {
    const plan = buildApplyPlan(payload);
    await database.restoreXtreamUserData(
        playlistId,
        plan.favorites,
        plan.history
    );
    await positionService.replaceAllPlaybackPositions(playlistId, plan.positions);

    const hidden = new Set(plan.hiddenCategories);
    const toHide: number[] = [];
    const toShow: number[] = [];
    for (const row of categories) {
        const shouldHide = hidden.has(`${row.type}:${row.xtream_id}`);
        if (shouldHide && !row.hidden) toHide.push(row.id);
        if (!shouldHide && row.hidden) toShow.push(row.id);
    }
    if (toHide.length) {
        await database.updateCategoryVisibility(toHide, true, true);
    }
    if (toShow.length) {
        await database.updateCategoryVisibility(toShow, false, true);
    }

    for (const type of ['live', 'movies', 'series'] as const) {
        const lockedIds = plan.lockedCategories
            .filter((key) => key.startsWith(`${type}:`))
            .map((key) => Number(key.slice(type.length + 1)));
        await database.setCategoryLocks(playlistId, type, lockedIds);
    }
}
