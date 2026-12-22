import type { PlaylistMeta } from '@iptvnator/shared/interfaces';
import { buildDashboardSectionTabs } from './dashboard-section-tabs';

const playlist = (overrides: Partial<PlaylistMeta>): PlaylistMeta =>
    ({
        _id: 'source-1',
        title: 'Synthetic Source',
        importDate: '2026-01-01T00:00:00.000Z',
        autoRefresh: false,
        ...overrides,
    }) as PlaylistMeta;

describe('buildDashboardSectionTabs', () => {
    it('labels Live, Movies, Series and Radio for an Xtream source', () => {
        const result = buildDashboardSectionTabs([
            playlist({ serverUrl: 'https://provider.example.test' }),
        ]);

        expect(result?.sourceTitle).toBe('Synthetic Source');
        expect(result?.tabs.map((tab) => tab.id)).toEqual([
            'live',
            'movies',
            'series',
            'radio',
        ]);
        expect(result?.tabs.map((tab) => tab.labelKey)).toEqual([
            'WORKSPACE.SHELL.RAIL_LIVE',
            'WORKSPACE.SHELL.RAIL_MOVIES',
            'WORKSPACE.SHELL.RAIL_SERIES',
            'WORKSPACE.SHELL.RAIL_RADIO',
        ]);
        expect(result?.tabs.map((tab) => tab.link)).toEqual([
            ['/workspace', 'xtreams', 'source-1', 'live'],
            ['/workspace', 'xtreams', 'source-1', 'vod'],
            ['/workspace', 'xtreams', 'source-1', 'series'],
            ['/workspace', 'xtreams', 'source-1', 'radio'],
        ]);
    });

    it('uses the Stalker itv section for live and adds its radio section', () => {
        const result = buildDashboardSectionTabs([
            playlist({ macAddress: '00:1A:79:00:00:01' }),
        ]);

        expect(result?.tabs.map((tab) => tab.id)).toEqual([
            'live',
            'movies',
            'series',
            'radio',
        ]);
        expect(result?.tabs[0].link).toEqual([
            '/workspace',
            'stalker',
            'source-1',
            'itv',
        ]);
        expect(result?.tabs[3]).toEqual(
            expect.objectContaining({
                icon: 'radio',
                labelKey: 'WORKSPACE.SHELL.RAIL_RADIO',
                link: ['/workspace', 'stalker', 'source-1', 'radio'],
            })
        );
    });

    it('prefers the most recent portal source over a newer M3U list', () => {
        const result = buildDashboardSectionTabs([
            playlist({ _id: 'm3u-1', url: 'https://example.test/list.m3u' }),
            playlist({
                _id: 'xtream-1',
                serverUrl: 'https://provider.example.test',
            }),
        ]);

        expect(result?.tabs).toHaveLength(4);
        expect(result?.tabs[0].link).toContain('xtream-1');
    });

    it('offers all-channels and radio when every source is M3U', () => {
        const result = buildDashboardSectionTabs([
            playlist({ url: 'https://example.test/list.m3u' }),
        ]);

        expect(result?.tabs).toEqual([
            expect.objectContaining({
                id: 'all',
                link: ['/workspace', 'playlists', 'source-1', 'all'],
            }),
            expect.objectContaining({
                id: 'radio',
                icon: 'radio',
                labelKey: 'WORKSPACE.SHELL.RAIL_RADIO',
                link: ['/workspace', 'playlists', 'source-1', 'radio'],
            }),
        ]);
    });

    it('returns null without sources', () => {
        expect(buildDashboardSectionTabs([])).toBeNull();
    });
});
