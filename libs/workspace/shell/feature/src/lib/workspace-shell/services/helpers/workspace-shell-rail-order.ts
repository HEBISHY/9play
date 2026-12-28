import {
    buildCollectionViewState,
    COLLECTION_VIEW_STATE_KEY,
    PortalRailLink,
    PortalRailSection,
} from '@iptvnator/portal/shared/util';
import { APP_ICONS } from '@iptvnator/ui/components/app-icons';

export interface OrderedRailLinksInput {
    showDashboard: boolean;
    isElectron: boolean;
    /** Translated source-section links (primary + secondary groups). */
    contextLinks: readonly PortalRailLink[];
    /** Enabled lab links, shown after Sources. */
    labLinks: readonly PortalRailLink[];
    translate: (key: string) => string;
    /** Live-matches pill for the Matches link, when any are live. */
    matchesLiveBadge?: string;
}

/**
 * The sidebar's one fixed order, whatever the source kind:
 * Home, Live, Matches, Movies, Series, Radio, Recently added, Favorites,
 * Continue watching, Search, HD TO USB, Sources — then any enabled
 * labs, with Settings pinned below by the rail itself. Recently
 * viewed, Downloads and Player have no rail slot: Continue watching
 * covers recent items, Downloads lives in the header, and Player is a
 * Settings card. Sections a source kind does not have (an M3U list
 * has no Movies/Series) simply leave their slot empty.
 */
export function buildOrderedRailLinks(
    input: OrderedRailLinksInput
): PortalRailLink[] {
    const { translate } = input;
    const bySection = (
        ...sections: PortalRailSection[]
    ): PortalRailLink | undefined =>
        input.contextLinks.find(
            (link) => link.section && sections.includes(link.section)
        );

    const links: (PortalRailLink | undefined)[] = [
        input.showDashboard
            ? {
                  icon: 'dashboard',
                  tooltip: translate('WORKSPACE.SHELL.RAIL_DASHBOARD'),
                  path: ['/workspace/dashboard'],
                  exact: true,
                  group: 0,
              }
            : undefined,
        bySection('live', 'itv', 'all'),
        {
            // Matches sits right after Live, no categories arrow: it is
            // one ranked list, no league choice required.
            icon: 'sports_soccer',
            tooltip: translate('WORKSPACE.SHELL.RAIL_MATCHES'),
            path: ['/workspace/matches'],
            exact: true,
            group: 1,
            badge: input.matchesLiveBadge,
        },
        bySection('vod'),
        bySection('series'),
        bySection('radio'),
        // M3U groups keep their place beside the source's own sections.
        bySection('groups'),
        bySection('recently-added'),
        {
            icon: APP_ICONS.favorite,
            tooltip: translate('WORKSPACE.SHELL.RAIL_GLOBAL_FAVORITES'),
            path: ['/workspace/global-favorites'],
            exact: true,
        },
        {
            // Continue watching is the recently-viewed collection on its
            // movies/series tab, like the dashboard rail's see-all link.
            // The `view` param keeps it from lighting up on the plain
            // recently-viewed page, which has no rail slot of its own.
            icon: 'play_arrow',
            tooltip: translate('WORKSPACE.DASHBOARD.CONTINUE_WATCHING'),
            path: ['/workspace/global-recent'],
            exact: true,
            queryParams: { view: 'continue' },
            state: {
                [COLLECTION_VIEW_STATE_KEY]: buildCollectionViewState({
                    selectedContentType: 'movie',
                }),
            },
        },
        // One Search entry: the global search page on desktop, the
        // source's own search where there is no global one.
        input.isElectron
            ? {
                  icon: 'search',
                  tooltip: translate('WORKSPACE.SHELL.RAIL_GLOBAL_SEARCH'),
                  path: ['/workspace/search'],
                  exact: true,
              }
            : bySection('search'),
        {
            icon: 'settings_input_hdmi',
            tooltip: translate('WORKSPACE.SHELL.RAIL_CAPTURE'),
            path: ['/workspace/capture'],
            exact: true,
        },
        {
            icon: 'library_books',
            tooltip: translate('WORKSPACE.SHELL.RAIL_SOURCES'),
            path: ['/workspace/sources'],
        },
        ...input.labLinks,
    ];

    const groupOf = (link: PortalRailLink): number => {
        if (link.group !== undefined) return link.group;
        switch (link.section) {
            case 'live': case 'itv': case 'all': case 'vod':
            case 'series': case 'radio': case 'groups':
                return 1;
            case 'recently-added': case 'favorites': case 'recent':
            case 'search':
                return 2;
            default:
                return link.path.join('/').includes('capture') ||
                    link.path.join('/').includes('sources')
                    ? 3
                    : 2;
        }
    };
    return links
        .filter((link): link is PortalRailLink => link !== undefined)
        .map((link) => ({ ...link, group: groupOf(link) }));
}
