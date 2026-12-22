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
    supportsDownloads: boolean;
    /** Translated source-section links (primary + secondary groups). */
    contextLinks: readonly PortalRailLink[];
    /** Enabled lab links, shown after Sources. */
    labLinks: readonly PortalRailLink[];
    translate: (key: string) => string;
}

/**
 * The sidebar's one fixed order, whatever the source kind:
 * Home, Live, Movies, Series, Radio, Recently added, Favorites,
 * Continue watching, Recently viewed, Downloads, Search, HD TO USB,
 * Player, Sources — then any enabled labs, with Settings pinned below
 * by the rail itself. Sections a source kind does not have (an M3U list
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
              }
            : undefined,
        bySection('live', 'itv', 'all'),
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
            // The `view` params keep this and Recently viewed from both
            // lighting up on the same page.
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
        {
            icon: 'history',
            tooltip: translate('WORKSPACE.SHELL.RAIL_GLOBAL_RECENT'),
            path: ['/workspace/global-recent'],
            exact: true,
            queryParams: { view: 'recent' },
        },
        input.supportsDownloads
            ? {
                  icon: 'download',
                  tooltip: translate('WORKSPACE.SHELL.RAIL_DOWNLOADS'),
                  path: ['/workspace/downloads'],
                  exact: true,
              }
            : undefined,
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
            icon: 'smart_display',
            tooltip: translate('SETTINGS.CARD_PLAYER'),
            path: ['/workspace/settings/playback'],
            exact: true,
        },
        {
            icon: 'library_books',
            tooltip: translate('WORKSPACE.SHELL.RAIL_SOURCES'),
            path: ['/workspace/sources'],
        },
        ...input.labLinks,
    ];

    return links.filter((link): link is PortalRailLink => link !== undefined);
}
