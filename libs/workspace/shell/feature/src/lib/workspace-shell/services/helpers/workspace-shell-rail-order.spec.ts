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
        contextLinks: [...groups.primary, ...groups.secondary],
        labLinks: [],
        translate,
        ...overrides,
    });
}

describe('buildOrderedRailLinks', () => {
    it('orders an Xtream rail Home, Live, Matches, Movies, Series, Radio, …', () => {
        const links = orderedLinks('xtreams');
        expect(links.map((link) => link.tooltip)).toEqual([
            'WORKSPACE.SHELL.RAIL_DASHBOARD',
            'Live TV (this playlist)',
            'WORKSPACE.SHELL.RAIL_MATCHES',
            'Movies (this playlist)',
            'Series (this playlist)',
            'Radio (this playlist)',
            'Recently added (this playlist)',
            'WORKSPACE.SHELL.RAIL_GLOBAL_FAVORITES',
            'WORKSPACE.DASHBOARD.CONTINUE_WATCHING',
            'WORKSPACE.SHELL.RAIL_GLOBAL_SEARCH',
            'WORKSPACE.SHELL.RAIL_CAPTURE',
            'WORKSPACE.SHELL.RAIL_SOURCES',
        ]);
        expect(links[5].path).toEqual([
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
        expect(sections.slice(0, 7)).toEqual([
            '/workspace/dashboard',
            'itv',
            '/workspace/matches',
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
            '/workspace/matches',
            'radio',
            'groups',
            '/workspace/global-favorites',
            '/workspace/global-recent',
            '/workspace/capture',
            '/workspace/sources',
        ]);
    });

    it('keeps Continue watching but no Recently viewed, Downloads or Player', () => {
        const links = orderedLinks('xtreams');
        const continueWatching = links.find(
            (link) => link.queryParams?.['view'] === 'continue'
        );
        expect(continueWatching?.state).toEqual({
            collectionViewState: { selectedContentType: 'movie' },
        });
        // Continue watching covers recent items, Downloads lives in the
        // header and Player is a Settings card: none gets a rail slot.
        expect(
            links.some((link) => link.queryParams?.['view'] === 'recent')
        ).toBe(false);
        expect(
            links.some((link) => link.path.join('/') === '/workspace/downloads')
        ).toBe(false);
        expect(
            links.some(
                (link) => link.path.join('/') === '/workspace/settings/playback'
            )
        ).toBe(false);
    });

    it('drops Home when the dashboard is unavailable', () => {
        const links = orderedLinks('xtreams', { showDashboard: false });
        expect(
            links.some((link) => link.path.join('/') === '/workspace/dashboard')
        ).toBe(false);
    });
});
