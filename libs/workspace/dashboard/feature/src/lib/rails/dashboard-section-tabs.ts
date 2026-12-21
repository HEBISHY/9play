import type { PlaylistMeta } from '@iptvnator/shared/interfaces';

/**
 * One labelled Live / Movies / Series shortcut on the dashboard.
 *
 * The same sections already exist as icon-only links in the sidebar rail,
 * but a beginner cannot tell `live_tv` from `tv` without hovering for a
 * tooltip — so the home page repeats them as plainly labelled buttons.
 * Labels reuse the rail's translation keys, so they follow the UI language
 * (Arabic: البث المباشر / الأفلام / المسلسلات).
 */
export interface DashboardSectionTab {
    readonly id: 'live' | 'movies' | 'series' | 'all';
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
 * With only M3U sources there is a single honest shortcut — all channels —
 * instead of Movies/Series buttons that would lead nowhere.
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
        ],
    };
}
