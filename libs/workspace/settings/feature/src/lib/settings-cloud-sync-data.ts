/**
 * Pure data mapping for the experimental cloud-sync settings section.
 *
 * Collects one Xtream source's personal state into the vault payload
 * allowlist (favorites, watch progress, watch history, hidden/locked
 * categories) and turns a merged payload back into an apply plan for the
 * existing stores. The kids PIN and any TMDB key never enter here: rows
 * are read through narrow structural types that do not carry them, and
 * the payload library rejects forbidden keys again on encrypt.
 *
 * No Angular, no I/O: the facade owns storage/network, this file owns
 * shapes, so it is unit-testable with synthetic rows only.
 */
import {
    type VaultConflict,
    type VaultPayload,
} from '@iptvnator/shared/cloud-sync';

/** Fixed trial service address; configurable in code, not in the UI. */
export const CLOUD_SYNC_SERVICE_URL = 'https://sync.9play-sync.workers.dev';

export interface CloudSyncFavoriteRow {
    xtream_id: number;
    type: string;
    added_at?: string | null;
    position?: number | null;
}

export interface CloudSyncRecentRow {
    xtream_id: number;
    type: string;
    viewed_at?: string | null;
}

export interface CloudSyncPositionRow {
    contentXtreamId: number;
    contentType: 'vod' | 'episode';
    seriesXtreamId?: number;
    seasonNumber?: number;
    episodeNumber?: number;
    positionSeconds: number;
    durationSeconds?: number;
    updatedAt?: string;
}

export interface CloudSyncCategoryRow {
    id: number;
    type: 'live' | 'movies' | 'series';
    xtream_id: number;
    hidden: boolean;
    locked: boolean;
}

export interface CloudSyncCollectedRows {
    favorites: readonly CloudSyncFavoriteRow[];
    recent: readonly CloudSyncRecentRow[];
    positions: readonly CloudSyncPositionRow[];
    categories: readonly CloudSyncCategoryRow[];
}

const CONTENT_TYPES = new Set(['live', 'movie', 'series']);
const CATEGORY_TYPES = new Set(['live', 'movies', 'series']);

function toMillis(value: string | null | undefined): number {
    const parsed = value ? Date.parse(value) : NaN;
    return Number.isFinite(parsed) ? parsed : 0;
}

function categoryKey(type: string, xtreamId: number): string {
    return `${type}:${xtreamId}`;
}

/** Local rows -> vault payload. Only allowlisted fields are produced. */
export function collectVaultPayload(
    rows: CloudSyncCollectedRows
): VaultPayload {
    const favorites = rows.favorites
        .filter((row) => CONTENT_TYPES.has(row.type))
        .map((row) => ({
            id: categoryKey(row.type, row.xtream_id),
            contentType: row.type,
            xtreamId: row.xtream_id,
            ...(row.added_at ? { addedAt: row.added_at } : {}),
            ...(row.position != null ? { position: row.position } : {}),
            updatedAt: toMillis(row.added_at),
        }));

    const watchHistory = rows.recent
        .filter((row) => CONTENT_TYPES.has(row.type))
        .map((row) => ({
            id: categoryKey(row.type, row.xtream_id),
            contentType: row.type,
            xtreamId: row.xtream_id,
            watchedAt: toMillis(row.viewed_at),
        }));

    const watchProgress: NonNullable<VaultPayload['watchProgress']> = {};
    for (const row of rows.positions) {
        const key = categoryKey(row.contentType, row.contentXtreamId);
        watchProgress[key] = {
            contentXtreamId: row.contentXtreamId,
            contentType: row.contentType,
            ...(row.seriesXtreamId != null
                ? { seriesXtreamId: row.seriesXtreamId }
                : {}),
            ...(row.seasonNumber != null
                ? { seasonNumber: row.seasonNumber }
                : {}),
            ...(row.episodeNumber != null
                ? { episodeNumber: row.episodeNumber }
                : {}),
            positionSeconds: row.positionSeconds,
            ...(row.durationSeconds != null
                ? { durationSeconds: row.durationSeconds }
                : {}),
            updatedAt: toMillis(row.updatedAt),
        };
    }

    const hiddenCategories = rows.categories
        .filter((row) => row.hidden)
        .map((row) => categoryKey(row.type, row.xtream_id))
        .sort();
    const lockedCategories = rows.categories
        .filter((row) => row.locked)
        .map((row) => categoryKey(row.type, row.xtream_id))
        .sort();

    return {
        favorites,
        watchHistory,
        watchProgress,
        hiddenCategories,
        lockedCategories,
    };
}

export interface CloudSyncApplyPlan {
    favorites: {
        contentType: 'live' | 'movie' | 'series';
        xtreamId: number;
        addedAt?: string;
        position?: number | null;
    }[];
    history: {
        contentType: 'live' | 'movie' | 'series';
        xtreamId: number;
        viewedAt: string;
    }[];
    positions: CloudSyncPositionRow[];
    hiddenCategories: string[];
    lockedCategories: string[];
}

function asContentType(value: unknown): 'live' | 'movie' | 'series' | null {
    return typeof value === 'string' && CONTENT_TYPES.has(value)
        ? (value as 'live' | 'movie' | 'series')
        : null;
}

function asCategoryKeys(value: string[] | undefined): string[] {
    return (value ?? []).filter((key) => {
        const [type, id] = key.split(':');
        return CATEGORY_TYPES.has(type) && Number.isFinite(Number(id));
    });
}

/**
 * Merged payload -> apply plan for the existing stores. Malformed
 * entries (unknown type, non-numeric id) are skipped, never guessed.
 */
export function buildApplyPlan(payload: VaultPayload): CloudSyncApplyPlan {
    const favorites: CloudSyncApplyPlan['favorites'] = [];
    for (const item of payload.favorites ?? []) {
        const contentType = asContentType(item['contentType']);
        const xtreamId = item['xtreamId'];
        if (!contentType || typeof xtreamId !== 'number') continue;
        favorites.push({
            contentType,
            xtreamId,
            ...(typeof item['addedAt'] === 'string'
                ? { addedAt: item['addedAt'] }
                : {}),
            ...(typeof item['position'] === 'number'
                ? { position: item['position'] }
                : {}),
        });
    }

    // Dedupe by item, newest watchedAt wins. A vault written before
    // history merged by id can carry the same item twice; applying
    // both would collide with the recently-viewed unique index.
    const historyByItem = new Map<
        string,
        CloudSyncApplyPlan['history'][number]
    >();
    for (const item of payload.watchHistory ?? []) {
        const contentType = asContentType(item['contentType']);
        const xtreamId = item['xtreamId'];
        if (!contentType || typeof xtreamId !== 'number') continue;
        const key = categoryKey(contentType, xtreamId);
        const viewedAt = new Date(item.watchedAt || 0).toISOString();
        const existing = historyByItem.get(key);
        if (!existing || viewedAt > existing.viewedAt) {
            historyByItem.set(key, { contentType, xtreamId, viewedAt });
        }
    }
    const history = [...historyByItem.values()].sort((a, b) =>
        a.viewedAt < b.viewedAt ? -1 : a.viewedAt > b.viewedAt ? 1 : 0
    );

    const positions: CloudSyncPositionRow[] = [];
    for (const entry of Object.values(payload.watchProgress ?? {})) {
        const contentXtreamId = entry['contentXtreamId'];
        const contentType = entry['contentType'];
        const positionSeconds = entry['positionSeconds'];
        if (
            typeof contentXtreamId !== 'number' ||
            (contentType !== 'vod' && contentType !== 'episode') ||
            typeof positionSeconds !== 'number'
        ) {
            continue;
        }
        positions.push({
            contentXtreamId,
            contentType,
            ...(typeof entry['seriesXtreamId'] === 'number'
                ? { seriesXtreamId: entry['seriesXtreamId'] }
                : {}),
            ...(typeof entry['seasonNumber'] === 'number'
                ? { seasonNumber: entry['seasonNumber'] }
                : {}),
            ...(typeof entry['episodeNumber'] === 'number'
                ? { episodeNumber: entry['episodeNumber'] }
                : {}),
            positionSeconds,
            ...(typeof entry['durationSeconds'] === 'number'
                ? { durationSeconds: entry['durationSeconds'] }
                : {}),
            updatedAt: new Date(entry.updatedAt || 0).toISOString(),
        });
    }

    return {
        favorites,
        history,
        positions,
        hiddenCategories: asCategoryKeys(payload.hiddenCategories),
        lockedCategories: asCategoryKeys(payload.lockedCategories),
    };
}

export interface CloudSyncPreviewRow {
    field:
        | 'favorites'
        | 'watchProgress'
        | 'watchHistory'
        | 'hiddenCategories'
        | 'lockedCategories';
    local: number;
    remote: number;
}

/** Counts shown before a first link / conflicted merge is confirmed. */
export function buildPreviewRows(
    local: VaultPayload,
    remote: VaultPayload | null
): CloudSyncPreviewRow[] {
    const count = (
        payload: VaultPayload | null,
        field: CloudSyncPreviewRow['field']
    ): number => {
        if (!payload) return 0;
        const value = payload[field];
        if (Array.isArray(value)) return value.length;
        return value ? Object.keys(value).length : 0;
    };
    return (
        [
            'favorites',
            'watchProgress',
            'watchHistory',
            'hiddenCategories',
            'lockedCategories',
        ] as const
    ).map((field) => ({
        field,
        local: count(local, field),
        remote: count(remote, field),
    }));
}

export type CloudSyncConflictChoice = 'local' | 'remote';

/**
 * True only when the user explicitly chose a side for every conflict.
 * The confirm button stays disabled until then; there is no default
 * choice that could look like the user's own decision.
 */
export function allConflictsChosen(
    conflicts: readonly VaultConflict[],
    choices: Readonly<Record<string, CloudSyncConflictChoice>>
): boolean {
    return conflicts.every(
        (conflict) =>
            choices[conflict.field] === 'local' ||
            choices[conflict.field] === 'remote'
    );
}

/**
 * Apply the user's per-conflict choice onto the merged payload. Callers
 * must gate on allConflictsChosen first; a missing choice here keeps the
 * local value (the merge already does that) as a safe fallback only.
 */
export function resolveConflicts(
    merged: VaultPayload,
    conflicts: readonly VaultConflict[],
    choices: Readonly<Record<string, CloudSyncConflictChoice>>
): VaultPayload {
    const resolved: VaultPayload = { ...merged };
    for (const conflict of conflicts) {
        if (choices[conflict.field] !== 'remote') continue;
        resolved[conflict.field] = conflict.remote;
    }
    for (const key of Object.keys(resolved) as (keyof VaultPayload)[]) {
        if (resolved[key] === undefined) delete resolved[key];
    }
    return resolved;
}
