/** Strict allowlists: a field from one layer must never appear in another. */
export const PERSONAL_SYNC_FIELDS = [
    'favorites',
    'playlists',
    'watchProgress',
    'watchHistory',
    'lastUsage',
    'recentSources',
    'sportsFollows',
    'epgSourceUrls',
    'epgSettings',
    'manualChannelEpgLinks',
    'hiddenCategories',
    'lockedCategories',
    'kids',
] as const;
export const LOCAL_ONLY_FIELDS = [
    'autoRefresh',
    'displayPreferences',
    'playbackSettings',
    'kidsPin',
    'tmdbApiKey',
] as const;

export function assertPersonalSyncPayload(
    payload: Record<string, unknown>
): void {
    const allowed = new Set<string>(PERSONAL_SYNC_FIELDS);
    for (const key of Object.keys(payload)) {
        if (!allowed.has(key))
            throw new Error(`field not allowed in personal sync: ${key}`);
    }
}
export function pickPersonalSyncPayload(
    source: Record<string, unknown>
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of PERSONAL_SYNC_FIELDS) {
        if (key in source) out[key] = source[key];
    }
    assertPersonalSyncPayload(out);
    return out;
}
