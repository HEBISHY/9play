import {
    assertVaultPayload,
    CloudSyncError,
    mergeVaultPayloads,
} from '@iptvnator/shared/cloud-sync';
import {
    buildApplyPlan,
    buildPreviewRows,
    collectVaultPayload,
    resolveConflicts,
} from './settings-cloud-sync-data';
import {
    cloudSyncErrorKey,
    needsPreview,
    parseCloudSyncState,
} from './settings-cloud-sync-state';

const rows = {
    favorites: [
        {
            xtream_id: 101,
            type: 'movie',
            added_at: '2026-01-01T00:00:00.000Z',
            position: 2,
        },
        { xtream_id: 7, type: 'live', added_at: null, position: null },
        { xtream_id: 9, type: 'unknown-kind' },
    ],
    recent: [
        {
            xtream_id: 101,
            type: 'movie',
            viewed_at: '2026-01-02T00:00:00.000Z',
        },
    ],
    positions: [
        {
            contentXtreamId: 55,
            contentType: 'episode' as const,
            seriesXtreamId: 12,
            seasonNumber: 1,
            episodeNumber: 3,
            positionSeconds: 600,
            durationSeconds: 2700,
            updatedAt: '2026-01-03T00:00:00.000Z',
        },
    ],
    categories: [
        {
            id: 1,
            type: 'live' as const,
            xtream_id: 3,
            hidden: true,
            locked: false,
        },
        {
            id: 2,
            type: 'movies' as const,
            xtream_id: 4,
            hidden: false,
            locked: true,
        },
        {
            id: 3,
            type: 'series' as const,
            xtream_id: 5,
            hidden: true,
            locked: true,
        },
    ],
};

describe('collectVaultPayload', () => {
    it('collects only allowlisted fields and drops unknown types', () => {
        const payload = collectVaultPayload(rows);
        expect(() => assertVaultPayload(payload)).not.toThrow();
        expect(payload.favorites).toHaveLength(2);
        expect(payload.favorites?.[0]).toMatchObject({
            id: 'movie:101',
            contentType: 'movie',
            xtreamId: 101,
            position: 2,
        });
        expect(payload.watchHistory).toHaveLength(1);
        expect(Object.keys(payload.watchProgress ?? {})).toEqual([
            'episode:55',
        ]);
        expect(payload.hiddenCategories).toEqual(['live:3', 'series:5']);
        expect(payload.lockedCategories).toEqual(['movies:4', 'series:5']);
        const serialized = JSON.stringify(payload).toLowerCase();
        expect(serialized).not.toContain('tmdb');
        expect(serialized).not.toContain('"pin"');
    });
});

describe('buildApplyPlan', () => {
    it('round-trips a collected payload back to store shapes', () => {
        const plan = buildApplyPlan(collectVaultPayload(rows));
        expect(plan.favorites).toEqual([
            {
                contentType: 'movie',
                xtreamId: 101,
                addedAt: '2026-01-01T00:00:00.000Z',
                position: 2,
            },
            { contentType: 'live', xtreamId: 7 },
        ]);
        expect(plan.history).toEqual([
            {
                contentType: 'movie',
                xtreamId: 101,
                viewedAt: '2026-01-02T00:00:00.000Z',
            },
        ]);
        expect(plan.positions).toEqual([
            {
                contentXtreamId: 55,
                contentType: 'episode',
                seriesXtreamId: 12,
                seasonNumber: 1,
                episodeNumber: 3,
                positionSeconds: 600,
                durationSeconds: 2700,
                updatedAt: '2026-01-03T00:00:00.000Z',
            },
        ]);
        expect(plan.hiddenCategories).toEqual(['live:3', 'series:5']);
        expect(plan.lockedCategories).toEqual(['movies:4', 'series:5']);
    });

    it('skips malformed remote entries instead of guessing', () => {
        const plan = buildApplyPlan({
            favorites: [
                { id: 'x', contentType: 'bogus', xtreamId: 1 },
                { id: 'y', contentType: 'movie', xtreamId: 'nope' },
            ],
            hiddenCategories: ['live:3', 'bogus:1', 'live:abc'],
        });
        expect(plan.favorites).toEqual([]);
        expect(plan.hiddenCategories).toEqual(['live:3']);
    });
});

describe('preview and conflicts', () => {
    it('counts local vs remote for the preview', () => {
        const local = collectVaultPayload(rows);
        const preview = buildPreviewRows(local, {
            favorites: [{ id: 'movie:1' }],
            hiddenCategories: [],
        });
        expect(preview).toEqual([
            { field: 'favorites', local: 2, remote: 1 },
            { field: 'watchProgress', local: 1, remote: 0 },
            { field: 'watchHistory', local: 1, remote: 0 },
            { field: 'hiddenCategories', local: 2, remote: 0 },
        ]);
        expect(buildPreviewRows(local, null)[0].remote).toBe(0);
    });

    it('keeps local on unresolved conflicts, applies explicit remote choice', () => {
        const local = collectVaultPayload(rows);
        const { merged, conflicts } = mergeVaultPayloads(local, {
            hiddenCategories: ['live:99'],
            lockedCategories: ['movies:4', 'series:5'],
        });
        expect(conflicts.map((c) => c.field)).toEqual(['hiddenCategories']);
        expect(
            resolveConflicts(merged, conflicts, {}).hiddenCategories
        ).toEqual(['live:3', 'series:5']);
        expect(
            resolveConflicts(merged, conflicts, {
                hiddenCategories: 'remote',
            }).hiddenCategories
        ).toEqual(['live:99']);
    });
});

describe('enable state', () => {
    it('parses stored state and defaults safely on garbage', () => {
        expect(parseCloudSyncState(null)).toEqual({
            enabled: false,
            linked: false,
        });
        expect(parseCloudSyncState('not json')).toEqual({
            enabled: false,
            linked: false,
        });
        expect(
            parseCloudSyncState(
                JSON.stringify({
                    enabled: true,
                    linked: true,
                    lastSyncAt: 123,
                    lastVersion: 4,
                    password: 'must-not-survive',
                })
            )
        ).toEqual({
            enabled: true,
            linked: true,
            lastSyncAt: 123,
            lastVersion: 4,
        });
    });

    it('requires preview on first link and on conflicts only', () => {
        const conflict = [
            {
                field: 'hiddenCategories' as const,
                local: [],
                remote: ['live:1'],
            },
        ];
        expect(needsPreview({ enabled: false, linked: false }, [])).toBe(true);
        expect(needsPreview({ enabled: true, linked: true }, [])).toBe(false);
        expect(needsPreview({ enabled: true, linked: true }, conflict)).toBe(
            true
        );
    });
});

describe('cloudSyncErrorKey', () => {
    it('maps failures to calm message keys', () => {
        expect(cloudSyncErrorKey(new CloudSyncError('network', 'down'))).toBe(
            'SETTINGS.CLOUD_SYNC_ERROR_NETWORK'
        );
        expect(
            cloudSyncErrorKey(new CloudSyncError('rateLimited', 'slow down'))
        ).toBe('SETTINGS.CLOUD_SYNC_ERROR_QUOTA');
        expect(
            cloudSyncErrorKey(new Error('password too weak for cloud sync'))
        ).toBe('SETTINGS.CLOUD_SYNC_ERROR_WEAK_PASSWORD');
        expect(cloudSyncErrorKey(new Error('boom'))).toBe(
            'SETTINGS.CLOUD_SYNC_ERROR_GENERIC'
        );
    });
});
