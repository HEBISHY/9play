import { Router } from '@angular/router';
import {
    buildPortalRailLinks,
    COLLECTION_VIEW_STATE_KEY,
    getCollectionViewState,
    PortalRailLink,
} from '@iptvnator/portal/shared/util';
import { WorkspacePortalContext } from '@iptvnator/workspace/shell/util';

export function toQueryString(queryParams: Record<string, unknown>): string {
    const urlSearchParams = new URLSearchParams();

    Object.entries(queryParams).forEach(([key, value]) => {
        if (value == null) {
            return;
        }

        if (Array.isArray(value)) {
            value.forEach((item) => urlSearchParams.append(key, String(item)));
            return;
        }

        urlSearchParams.set(key, String(value));
    });

    return urlSearchParams.toString();
}

export function getRouteQueryParam(
    router: Router,
    currentUrl: string,
    name: string
): string {
    const value = router.parseUrl(currentUrl).queryParams[name];
    return typeof value === 'string' ? value : '';
}

/**
 * The page part of a router URL, without query params or fragment — i.e. the
 * identity of "which page am I on", as opposed to how it is parameterised.
 */
export function getRoutePath(url: string): string {
    return url.split('?')[0].split('#')[0];
}

export function syncSearchQueryParam(
    router: Router,
    currentUrl: string,
    term: string
): boolean {
    const nextTerm = term.trim();
    const currentTerm = getRouteQueryParam(router, currentUrl, 'q');
    if (nextTerm === currentTerm) {
        return false;
    }

    const routePath = getRoutePath(currentUrl);
    const queryParams = {
        ...router.parseUrl(currentUrl).queryParams,
    };

    if (nextTerm.length > 0) {
        queryParams['q'] = nextTerm;
    } else {
        delete queryParams['q'];
    }

    const queryString = toQueryString(queryParams);
    const nextUrl = queryString ? `${routePath}?${queryString}` : routePath;
    // A query replaces this entry, so retain its collection tab and scope.
    // Router bookkeeping and one-shot detail/playback handoffs are not carried.
    const collectionViewState = getCollectionViewState(window.history.state);
    void router.navigateByUrl(nextUrl, {
        replaceUrl: true,
        ...(collectionViewState
            ? { state: { [COLLECTION_VIEW_STATE_KEY]: collectionViewState } }
            : {}),
    });
    return true;
}

export function getProviderFromPlaylist(playlist: {
    serverUrl?: string;
    macAddress?: string;
}): WorkspacePortalContext['provider'] {
    if (playlist.serverUrl) {
        return 'xtreams';
    }
    if (playlist.macAddress) {
        return 'stalker';
    }
    return 'playlists';
}

export interface RailSectionPlaylist {
    _id?: string;
    serverUrl?: string;
    macAddress?: string;
}

/**
 * Which source the rail's section links (Movies, Live TV, Series, …)
 * point at. The rail keeps the same sections on every page, so unlike
 * `railContext` — which scopes dashboard/search and only follows the
 * active source on some routes — this never depends on the page kind:
 * the route's own source wins, then the active source, then the first
 * saved source (startup, before the active one is restored). `null`
 * only when no source exists at all; the rail then shows placeholders.
 */
export function resolveRailSectionContext(
    routeContext: WorkspacePortalContext | null,
    activePlaylist: RailSectionPlaylist | null | undefined,
    playlists: readonly RailSectionPlaylist[]
): WorkspacePortalContext | null {
    if (routeContext) {
        return routeContext;
    }

    const playlist =
        activePlaylist?._id != null && activePlaylist._id !== ''
            ? activePlaylist
            : playlists.find((candidate) => candidate._id);
    if (!playlist?._id) {
        return null;
    }

    return {
        provider: getProviderFromPlaylist(playlist),
        playlistId: playlist._id,
    };
}

/**
 * The section links shown while no source exists (or none has loaded
 * yet), so the rail never gains or loses icons as sources resolve.
 * Same icons and order as an Xtream source; each opens Sources, where
 * a source is added or picked. The `section` query param keeps the
 * links distinct for tracking and active-state matching.
 */
export function buildRailSectionPlaceholderLinks(): {
    primary: PortalRailLink[];
    secondary: PortalRailLink[];
} {
    const groups = buildPortalRailLinks({
        provider: 'xtreams',
        playlistId: '',
        supportsDownloads: false,
        workspace: true,
    });
    const toPlaceholder = (link: PortalRailLink): PortalRailLink => ({
        ...link,
        path: ['/workspace/sources'],
        exact: true,
        queryParams: { section: link.section ?? '' },
    });

    return {
        primary: groups.primary.map(toPlaceholder),
        secondary: groups.secondary.map(toPlaceholder),
    };
}
