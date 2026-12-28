/**
 * Merge two decrypted vault payloads (local vs remote).
 *
 * Resolvable fields merge automatically: favorites union by item id,
 * watch progress keeps the newest updatedAt per item, watch history
 * unions and sorts by time with a cap. Fields where silently picking a
 * side could hide or lock content the user did not choose
 * (hidden/locked categories) are NOT resolved here: when they differ
 * they are returned in
 * `conflicts` and the merged payload keeps the local value until the
 * caller asks the user.
 */
import {
    assertVaultPayload,
    VaultItem,
    VaultPayload,
    WatchHistoryEntry,
    WatchProgressEntry,
} from './payload';

/** Newest entries kept after a history union. */
export const WATCH_HISTORY_CAP = 500;

export interface VaultConflict {
    field: 'hiddenCategories' | 'lockedCategories';
    local: string[] | undefined;
    remote: string[] | undefined;
}

export interface MergeResult {
    merged: VaultPayload;
    conflicts: VaultConflict[];
}

function newer<T extends { updatedAt?: number }>(a: T, b: T): T {
    return (b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a;
}

function mergeItems<T extends VaultItem>(
    local: T[] | undefined,
    remote: T[] | undefined
): T[] | undefined {
    if (!local && !remote) return undefined;
    const byId = new Map<string, T>();
    for (const item of [...(local ?? []), ...(remote ?? [])]) {
        const existing = byId.get(item.id);
        byId.set(item.id, existing ? newer(existing, item) : item);
    }
    return [...byId.values()];
}

function mergeProgress(
    local: Record<string, WatchProgressEntry> | undefined,
    remote: Record<string, WatchProgressEntry> | undefined
): Record<string, WatchProgressEntry> | undefined {
    if (!local && !remote) return undefined;
    const out: Record<string, WatchProgressEntry> = { ...(local ?? {}) };
    for (const [id, entry] of Object.entries(remote ?? {})) {
        const existing = out[id];
        out[id] = existing ? newer(existing, entry) : entry;
    }
    return out;
}

function mergeHistory(
    local: WatchHistoryEntry[] | undefined,
    remote: WatchHistoryEntry[] | undefined
): WatchHistoryEntry[] | undefined {
    if (!local && !remote) return undefined;
    // One entry per item id, newest watchedAt wins: the local store
    // keeps a single recently-viewed row per item, so the same item
    // watched on two devices must not survive the merge twice.
    const byId = new Map<string, WatchHistoryEntry>();
    for (const entry of [...(local ?? []), ...(remote ?? [])]) {
        const existing = byId.get(entry.id);
        if (!existing || entry.watchedAt > existing.watchedAt) {
            byId.set(entry.id, entry);
        }
    }
    return [...byId.values()]
        .sort((a, b) => a.watchedAt - b.watchedAt)
        .slice(-WATCH_HISTORY_CAP);
}

function sameStringSet(
    a: string[] | undefined,
    b: string[] | undefined
): boolean {
    const setA = new Set(a ?? []);
    const setB = new Set(b ?? []);
    return setA.size === setB.size && [...setA].every((v) => setB.has(v));
}

export function mergeVaultPayloads(
    local: VaultPayload,
    remote: VaultPayload
): MergeResult {
    assertVaultPayload(local);
    assertVaultPayload(remote);
    const conflicts: VaultConflict[] = [];

    for (const field of ['hiddenCategories', 'lockedCategories'] as const) {
        if (!sameStringSet(local[field], remote[field])) {
            conflicts.push({ field, local: local[field], remote: remote[field] });
        }
    }
    const merged: VaultPayload = {
        favorites: mergeItems(local.favorites, remote.favorites),
        watchProgress: mergeProgress(local.watchProgress, remote.watchProgress),
        watchHistory: mergeHistory(local.watchHistory, remote.watchHistory),
        // Conflicted fields keep the local value until the user decides;
        // unconflicted ones take whichever side has them.
        hiddenCategories: conflicts.some((c) => c.field === 'hiddenCategories')
            ? local.hiddenCategories
            : (local.hiddenCategories ?? remote.hiddenCategories),
        lockedCategories: conflicts.some((c) => c.field === 'lockedCategories')
            ? local.lockedCategories
            : (local.lockedCategories ?? remote.lockedCategories),
    };
    for (const key of Object.keys(merged) as (keyof VaultPayload)[]) {
        if (merged[key] === undefined) delete merged[key];
    }
    return { merged, conflicts };
}
