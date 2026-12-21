import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
    buildRailSectionPlaceholderLinks,
    resolveRailSectionContext,
    syncSearchQueryParam,
} from './workspace-shell-route-utils';

describe('collection search history', () => {
    let router: Router;
    let navigate: jest.SpyInstance;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideRouter([])] });
        router = TestBed.inject(Router);
        navigate = jest.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    });

    afterEach(() => window.history.replaceState({}, document.title));

    it.each([
        [
            '/workspace/global-favorites',
            'Synthetic',
            '/workspace/global-favorites?q=Synthetic',
        ],
        [
            '/workspace/global-recent?q=Synthetic',
            '',
            '/workspace/global-recent',
        ],
    ])('keeps the collection view when replacing %s', (url, query, target) => {
        window.history.replaceState(
            {
                navigationId: 17,
                '\u0275routerPageId': 9,
                openCollectionDetailItem: { oneShot: true },
                collectionViewState: {
                    selectedContentType: 'series',
                    scope: 'all',
                },
            },
            document.title
        );

        expect(syncSearchQueryParam(router, url, query)).toBe(true);

        expect(navigate).toHaveBeenCalledWith(target, {
            replaceUrl: true,
            state: {
                collectionViewState: {
                    selectedContentType: 'series',
                    scope: 'all',
                },
            },
        });
    });

    it('does not carry unrelated history keys into a catalog query', () => {
        window.history.replaceState(
            { navigationId: 17, openStalkerItem: { id: 'synthetic' } },
            document.title
        );
        syncSearchQueryParam(
            router,
            '/workspace/xtreams/synthetic/vod',
            'Synthetic'
        );
        expect(navigate).toHaveBeenCalledWith(
            '/workspace/xtreams/synthetic/vod?q=Synthetic',
            { replaceUrl: true }
        );
    });
});

describe('rail section context (fixed rail sections)', () => {
    const xtream = { _id: 'pl-1', serverUrl: 'https://example.test' };
    const m3u = { _id: 'pl-2' };

    it('prefers the route source over the active source', () => {
        expect(
            resolveRailSectionContext(
                { provider: 'playlists', playlistId: 'pl-2' },
                xtream,
                [xtream, m3u]
            )
        ).toEqual({ provider: 'playlists', playlistId: 'pl-2' });
    });

    it('keeps the active source on pages without a portal route', () => {
        // Capture/sports/lab pages have no route context; the sections
        // must not disappear there.
        expect(resolveRailSectionContext(null, xtream, [m3u, xtream])).toEqual({
            provider: 'xtreams',
            playlistId: 'pl-1',
        });
    });

    it('falls back to the first saved source before one is active', () => {
        expect(resolveRailSectionContext(null, null, [m3u, xtream])).toEqual({
            provider: 'playlists',
            playlistId: 'pl-2',
        });
        expect(resolveRailSectionContext(null, { _id: '' }, [xtream])).toEqual({
            provider: 'xtreams',
            playlistId: 'pl-1',
        });
    });

    it('is null only when no source exists at all', () => {
        expect(resolveRailSectionContext(null, null, [])).toBeNull();
    });

    it('placeholder sections keep the Xtream icon set and open Sources', () => {
        const groups = buildRailSectionPlaceholderLinks();

        expect(groups.primary.map((link) => link.section)).toEqual([
            'vod',
            'live',
            'series',
        ]);
        expect(groups.secondary.map((link) => link.section)).toEqual([
            'recently-added',
            'search',
        ]);
        for (const link of [...groups.primary, ...groups.secondary]) {
            expect(link.path).toEqual(['/workspace/sources']);
            expect(link.queryParams).toEqual({ section: link.section });
        }
    });
});
