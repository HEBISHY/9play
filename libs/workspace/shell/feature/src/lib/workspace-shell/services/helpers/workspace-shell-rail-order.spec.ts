import { buildPortalRailLinks } from '@iptvnator/portal/shared/util';
import { buildOrderedRailLinks } from './workspace-shell-rail-order';

const translate = (key: string) => key;

function orderedLinks(
    provider: 'xtreams' | 'stalker' | 'playlists',
    overrides: Partial<Parameters<typeof buildOrderedRailLinks>[0]> = {}
) {
    const groups = buildPortalRailLinks({
        provider,
        playlistId: 'source-1',
        supportsDownloads: true,
        workspace: true,
    });
    return buildOrderedRailLinks({
        showDashboard: true,
        isElectron: true,
        supportsDownloads: true,
        contextLinks: [...groups.primary, ...groups.secondary],
        labLinks: [],
        translate,
        ...overrides,
    });
}

describe('buildOrderedRailLinks', () => {
    it('orders an Xtream rail Home, Live, Movies, Series, Radio, …', () => {
        const links = orderedLinks('xtreams');
        expect(links.map((link) => link.tooltip)).toEqual([
            'WORKSPACE.SHELL.RAIL_DASHBOARD',
            'Live TV (this playlist)',
            'Movies (this playlist)',
            'Series (this playlist)',
            'Radio (this playlist)',
            'Recently added (this playlist)',
            'WORKSPACE.SHELL.RAIL_GLOBAL_FAVORITES',
            'WORKSPACE.DASHBOARD.CONTINUE_WATCHING',
            'WORKSPACE.SHELL.RAIL_GLOBAL_RECENT',
            'WORKSPACE.SHELL.RAIL_DOWNLOADS',
            'WORKSPACE.SHELL.RAIL_GLOBAL_SEARCH',
            'WORKSPACE.SHELL.RAIL_CAPTURE',
            'SETTINGS.CARD_PLAYER',
            'WORKSPACE.SHELL.RAIL_SOURCES',
        ]);
        expect(links[4].path).toEqual([
            '/workspace',
            'xtreams',
            'source-1',
            'radio',
        ]);
    });

    it('keeps the same order for Stalker, without Recently added', () => {
        const sections = orderedLinks('stalker').map(
            (link) => link.section ?? link.path.join('/')
        );
        expect(sections.slice(0, 6)).toEqual([
            '/workspace/dashboard',
            'itv',
            'vod',
            'series',
            'radio',
            '/workspace/global-favorites',
        ]);
    });

    it('leaves Movies/Series slots empty for an M3U source', () => {
        const links = orderedLinks('playlists', { isElectron: false });
        expect(
            links.map((link) => link.section ?? link.path.join('/'))
        ).toEqual([
            '/workspace/dashboard',
            'all',
            'radio',
            'groups',
            '/workspace/global-favorites',
            '/workspace/global-recent',
            '/workspace/global-recent',
            '/workspace/downloads',
            '/workspace/capture',
            '/workspace/settings/playback',
            '/workspace/sources',
        ]);
    });

    it('distinguishes Continue watching from Recently viewed', () => {
        const links = orderedLinks('xtreams');
        const continueWatching = links.find(
            (link) => link.queryParams?.['view'] === 'continue'
        );
        const recent = links.find(
            (link) => link.queryParams?.['view'] === 'recent'
        );
        expect(continueWatching?.state).toEqual({
            collectionViewState: { selectedContentType: 'movie' },
        });
        expect(recent?.state).toBeUndefined();
    });

    it('drops Home and Downloads when they are unavailable', () => {
        const links = orderedLinks('xtreams', {
            showDashboard: false,
            supportsDownloads: false,
        });
        expect(
            links.some((link) => link.path.join('/') === '/workspace/dashboard')
        ).toBe(false);
        expect(
            links.some((link) => link.path.join('/') === '/workspace/downloads')
        ).toBe(false);
    });
});
