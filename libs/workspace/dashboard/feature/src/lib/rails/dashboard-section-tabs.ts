import type { PlaylistMeta } from '@iptvnator/shared/interfaces';

/**
 * One labelled Live / Movies / Series shortcut on the dashboard.
 *
 * The same sections already exist as icon-only links in the sidebar rail,
 * but a beginner cannot tell `live_tv` from `tv` without hovering for a
 * tooltip — so the home page repeats them as plainly labelled buttons.
 * Labels reuse the rail's translation keys, so they follow the UI language
 * (Arabic: البث المباشر / الراديو / الأفلام / المسلسلات).
 */
export interface DashboardSectionTab {
    readonly id: 'live' | 'radio' | 'movies' | 'series' | 'all';
    readonly icon: string;
    readonly labelKey: string;
    readonly link: string[];
}

export interface DashboardSectionTabs {
    /** Display name of the source the tabs open (never a URL/credentials). */
    readonly sourceTitle: string;
    readonly tabs: readonly DashboardSectionTab[];
}

function sourceTitle(playlist: PlaylistMeta): string {
    return playlist.title?.trim() || playlist.filename?.trim() || '';
}

/**
 * Tabs for the most recently used portal source (Xtream/Stalker), which is
 * the only kind that has separate Live/Movies/Series sections. Playlists
 * are expected most-recent-first (the dashboard's `recentPlaylists`).
 * Radio sits beside Live wherever the source kind has a radio section:
 * Stalker portals expose one (`radio`), and an M3U list's radio channels
 * (`radio === 'true'`) get their own filtered view. Xtream has no radio
 * section in the app — its stations arrive as ordinary live categories —
 * so it gets no Radio tab. Playlist metadata does not say whether a given
 * Stalker/M3U source actually carries stations, so (like Movies/Series)
 * the tab is offered for the source kind and the section itself shows its
 * empty state when there are none. With only M3U sources there are no
 * Movies/Series buttons, which would lead nowhere.
 */
export function buildDashboardSectionTabs(
    playlists: readonly PlaylistMeta[]
): DashboardSectionTabs | null {
    const portal = playlists.find(
        (playlist) => playlist.serverUrl || playlist.macAddress
    );
    if (portal) {
        const provider = portal.serverUrl ? 'xtreams' : 'stalker';
        const root = ['/workspace', provider, portal._id];
        return {
            sourceTitle: sourceTitle(portal),
            tabs: [
                {
                    id: 'live',
                    icon: 'live_tv',
                    labelKey: 'WORKSPACE.SHELL.RAIL_LIVE',
                    // Stalker's live section is `itv`, Xtream's is `live`
                    // (same paths the sidebar rail links use).
                    link: [...root, provider === 'stalker' ? 'itv' : 'live'],
                },
                ...(provider === 'stalker'
                    ? [
                          {
                              id: 'radio' as const,
                              icon: 'radio',
                              labelKey: 'WORKSPACE.SHELL.RAIL_RADIO',
                              link: [...root, 'radio'],
                          },
                      ]
                    : []),
                {
                    id: 'movies',
                    icon: 'movie',
                    labelKey: 'WORKSPACE.SHELL.RAIL_MOVIES',
                    link: [...root, 'vod'],
                },
                {
                    id: 'series',
                    icon: 'tv',
                    labelKey: 'WORKSPACE.SHELL.RAIL_SERIES',
                    link: [...root, 'series'],
                },
            ],
        };
    }

    const m3u = playlists[0];
    if (!m3u) return null;
    return {
        sourceTitle: sourceTitle(m3u),
        tabs: [
            {
                id: 'all',
                icon: 'live_tv',
                labelKey: 'WORKSPACE.SHELL.RAIL_ALL_CHANNELS',
                link: ['/workspace', 'playlists', m3u._id, 'all'],
            },
            {
                id: 'radio',
                icon: 'radio',
                labelKey: 'WORKSPACE.SHELL.RAIL_RADIO',
                link: ['/workspace', 'playlists', m3u._id, 'radio'],
            },
        ],
    };
}
