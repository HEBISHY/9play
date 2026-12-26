/**
 * Merge two decrypted vault payloads (local vs remote).
 *
 * Resolvable fields merge automatically: favorites/playlists/lists union
 * by item id, watch progress keeps the newest updatedAt per item, watch
 * history unions and sorts by time with a cap, last section/category keep
 * the newest. Fields where silently picking a side could hide or lock
 * content the user did not choose (hidden/locked categories, kids flag)
 * are NOT resolved here: when they differ they are returned in
 * `conflicts` and the merged payload keeps the local value until the
 * caller asks the user.
 */
import {
    assertVaultPayload,
    LastSelection,
    VaultItem,
    VaultPayload,
    VaultPlaylist,
    WatchHistoryEntry,
    WatchProgressEntry,
} from './payload';

/** Newest entries kept after a history union. */
export const WATCH_HISTORY_CAP = 500;

export interface VaultConflict {
    field: 'hiddenCategories' | 'lockedCategories' | 'kidsFlag';
    local: string[] | boolean | undefined;
    remote: string[] | boolean | undefined;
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

function mergePlaylists(
    local: VaultPlaylist[] | undefined,
    remote: VaultPlaylist[] | undefined
): VaultPlaylist[] | undefined {
    if (!local && !remote) return undefined;
    const byId = new Map<string, VaultPlaylist>();
    for (const list of [...(local ?? []), ...(remote ?? [])]) {
        const existing = byId.get(list.id);
        if (!existing) {
            byId.set(list.id, list);
            continue;
        }
        const winner = newer(existing, list);
        const items = [
            ...new Set([...(existing.items ?? []), ...(list.items ?? [])]),
        ];
        byId.set(list.id, { ...winner, items });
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
    const byKey = new Map<string, WatchHistoryEntry>();
    for (const entry of [...(local ?? []), ...(remote ?? [])]) {
        byKey.set(`${entry.id}@${entry.watchedAt}`, entry);
    }
    return [...byKey.values()]
        .sort((a, b) => a.watchedAt - b.watchedAt)
        .slice(-WATCH_HISTORY_CAP);
}

function mergeLast(
    local: LastSelection | undefined,
    remote: LastSelection | undefined
): LastSelection | undefined {
    if (!local) return remote;
    if (!remote) return local;
    return newer(local, remote);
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
    if ((local.kidsFlag ?? false) !== (remote.kidsFlag ?? false)) {
        conflicts.push({
            field: 'kidsFlag',
            local: local.kidsFlag,
            remote: remote.kidsFlag,
        });
    }

    const merged: VaultPayload = {
        favorites: mergeItems(local.favorites, remote.favorites),
        playlists: mergePlaylists(local.playlists, remote.playlists),
        lists: mergePlaylists(local.lists, remote.lists),
        watchProgress: mergeProgress(local.watchProgress, remote.watchProgress),
        watchHistory: mergeHistory(local.watchHistory, remote.watchHistory),
        lastSection: mergeLast(local.lastSection, remote.lastSection),
        lastCategory: mergeLast(local.lastCategory, remote.lastCategory),
        // Conflicted fields keep the local value until the user decides;
        // unconflicted ones take whichever side has them.
        hiddenCategories: conflicts.some((c) => c.field === 'hiddenCategories')
            ? local.hiddenCategories
            : (local.hiddenCategories ?? remote.hiddenCategories),
        lockedCategories: conflicts.some((c) => c.field === 'lockedCategories')
            ? local.lockedCategories
            : (local.lockedCategories ?? remote.lockedCategories),
        kidsFlag: conflicts.some((c) => c.field === 'kidsFlag')
            ? local.kidsFlag
            : (local.kidsFlag ?? remote.kidsFlag),
    };
    for (const key of Object.keys(merged) as (keyof VaultPayload)[]) {
        if (merged[key] === undefined) delete merged[key];
    }
    return { merged, conflicts };
}
