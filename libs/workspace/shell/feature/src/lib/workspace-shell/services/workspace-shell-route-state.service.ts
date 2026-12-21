import {
    computed,
    DestroyRef,
    inject,
    Injectable,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { TranslateService } from '@ngx-translate/core';
import { filter } from 'rxjs';
import { PlaylistContextFacade } from '@iptvnator/playlist/shared/util';
import {
    buildPortalRailLinks,
    PortalRailLink,
    WorkspaceFavoriteFoldersPanel,
} from '@iptvnator/portal/shared/util';
import { selectAllPlaylistsMeta } from '@iptvnator/m3u-state';
import { APP_ICONS } from '@iptvnator/ui/components/app-icons';
import { isLabEnabled, LAB_DEFINITIONS } from '@iptvnator/shared/interfaces';
import {
    injectTranslationTick,
    RuntimeCapabilitiesService,
    SettingsStore,
} from '@iptvnator/services';
import {
    parseWorkspaceShellRoute,
    WorkspacePortalContext,
    WorkspaceShellContextPanel,
    WorkspaceStartupPreferencesService,
} from '@iptvnator/workspace/shell/util';
import {
    buildRailSectionPlaceholderLinks,
    getProviderFromPlaylist,
    resolveRailSectionContext,
} from './helpers/workspace-shell-route-utils';
import { translateRailLinks } from './helpers/workspace-shell-search-labels';

@Injectable()
export class WorkspaceShellRouteStateService {
    private readonly router = inject(Router);
    private readonly store = inject(Store);
    private readonly playlistContext = inject(PlaylistContextFacade);
    private readonly startupPreferences = inject(
        WorkspaceStartupPreferencesService
    );
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly runtime = inject(RuntimeCapabilitiesService);
    private readonly favoriteFolders = inject(WorkspaceFavoriteFoldersPanel);
    private readonly settingsStore = inject(SettingsStore);

    private readonly languageTick = injectTranslationTick();

    readonly activePlaylist = this.playlistContext.activePlaylist;
    readonly playlists = this.store.selectSignal(selectAllPlaylistsMeta);
    readonly hasNoPlaylists = computed(() => this.playlists().length === 0);

    readonly currentUrl = signal(this.router.url);
    readonly currentRoute = computed(() =>
        parseWorkspaceShellRoute(this.currentUrl())
    );
    readonly currentContext = computed(() => this.currentRoute().context);
    readonly currentSection = computed(() => this.currentRoute().section);
    readonly showDashboard = computed(() =>
        this.startupPreferences.showDashboard()
    );
    readonly workspaceLinks = computed<PortalRailLink[]>(() => {
        this.languageTick();

        const links: PortalRailLink[] = [];

        if (this.showDashboard()) {
            links.push({
                icon: 'dashboard',
                tooltip: this.translateText('WORKSPACE.SHELL.RAIL_DASHBOARD'),
                path: ['/workspace/dashboard'],
                exact: true,
            });
        }

        links.push({
            icon: 'library_books',
            tooltip: this.translateText('WORKSPACE.SHELL.RAIL_SOURCES'),
            path: ['/workspace/sources'],
        });

        links.push({
            icon: 'settings_input_hdmi',
            tooltip: this.translateText('WORKSPACE.SHELL.RAIL_CAPTURE'),
            path: ['/workspace/capture'],
            exact: true,
        });

        if (this.runtime.isElectron) {
            links.push({
                icon: 'search',
                tooltip: this.translateText(
                    'WORKSPACE.SHELL.RAIL_GLOBAL_SEARCH'
                ),
                path: ['/workspace/search'],
                exact: true,
            });
        }

        links.push({
            icon: APP_ICONS.favorite,
            tooltip: this.translateText('HOME.PLAYLISTS.GLOBAL_FAVORITES'),
            path: ['/workspace/global-favorites'],
            exact: true,
        });

        links.push({
            icon: 'history',
            tooltip: this.translateText('WORKSPACE.SHELL.RAIL_GLOBAL_RECENT'),
            path: ['/workspace/global-recent'],
            exact: true,
        });

        // Settings → Labs: a lab's link exists only while the lab is on.
        const labs = this.settingsStore.labs?.();
        for (const lab of LAB_DEFINITIONS) {
            if (!lab.route || !isLabEnabled(labs, lab.id)) continue;
            links.push({
                icon: lab.icon,
                tooltip: this.translateText(lab.railLabelKey ?? lab.titleKey),
                path: [lab.route],
            });
        }

        return links;
    });
    readonly isDashboardRoute = computed(
        () => this.currentRoute().kind === 'dashboard'
    );
    readonly isSourcesRoute = computed(
        () => this.currentRoute().kind === 'sources'
    );
    readonly isSettingsRoute = computed(
        () => this.currentRoute().kind === 'settings'
    );
    readonly isGlobalDownloadsRoute = computed(
        () => this.currentRoute().kind === 'downloads'
    );
    readonly railContext = computed<WorkspacePortalContext | null>(() => {
        const routeContext = this.currentContext();
        if (routeContext) {
            return routeContext;
        }

        const currentRoute = this.currentRoute();
        if (
            currentRoute.kind !== 'dashboard' &&
            currentRoute.kind !== 'sources' &&
            currentRoute.kind !== 'settings' &&
            currentRoute.kind !== 'global-favorites' &&
            currentRoute.kind !== 'global-recent' &&
            currentRoute.kind !== 'global-search' &&
            currentRoute.kind !== 'downloads'
        ) {
            return null;
        }

        const activePlaylist = this.activePlaylist();
        if (!activePlaylist?._id) {
            return null;
        }

        return {
            provider: getProviderFromPlaylist(activePlaylist),
            playlistId: activePlaylist._id,
        };
    });
    readonly dashboardXtreamContext = computed<WorkspacePortalContext | null>(
        () => {
            if (!this.isDashboardRoute()) {
                return null;
            }

            const context = this.railContext();
            if (!context || context.provider !== 'xtreams') {
                return null;
            }

            return context;
        }
    );
    readonly contextPanel = computed<WorkspaceShellContextPanel>(() => {
        const route = this.currentRoute();
        return route.kind === 'global-favorites' && this.favoriteFolders.state()
            ? 'favorite-folders'
            : route.contextPanel;
    });
    readonly showContextPanel = computed(() => this.contextPanel() !== 'none');
    /**
     * Whether the context sidebar would actually render content for the
     * current route. Mirrors the guard conditions in the sidebar's template:
     * the 'sources' variant renders nothing without playlists and the
     * 'category' variant renders nothing without a resolved portal context.
     * Drives the phone drawer toggle in the header — a toggle that opens an
     * empty drawer is worse than no toggle.
     */
    readonly hasContextPanelContent = computed(() => {
        switch (this.contextPanel()) {
            case 'sources':
                return !this.hasNoPlaylists();
            case 'category':
                return (
                    this.currentContext() !== null &&
                    this.currentSection() !== null
                );
            case 'settings':
            case 'collection':
            case 'favorite-folders':
                return true;
            default:
                return false;
        }
    });
    /**
     * The phone drawer toggle must say what the drawer actually holds:
     * categories on portal routes, playlist-type filters on the sources and
     * collection routes, and section navigation on the settings route.
     */
    readonly contextDrawerLabelKeys = computed(() => {
        switch (this.contextPanel()) {
            case 'favorite-folders':
                return (
                    this.favoriteFolders.state()?.drawerLabels ?? {
                        aria: 'WORKSPACE.FAVORITE_FOLDERS.OPEN_FOLDERS',
                        tooltip: 'WORKSPACE.FAVORITE_FOLDERS.CHANNEL_FOLDERS',
                    }
                );
            case 'settings':
                return {
                    aria: 'WORKSPACE.SHELL.CONTEXT_DRAWER_SETTINGS_TOGGLE',
                    tooltip: 'WORKSPACE.SHELL.CONTEXT_DRAWER_SETTINGS_TOOLTIP',
                };
            case 'sources':
            case 'collection':
                return {
                    aria: 'WORKSPACE.SHELL.CONTEXT_DRAWER_FILTERS_TOGGLE',
                    tooltip: 'WORKSPACE.SHELL.CONTEXT_DRAWER_FILTERS_TOOLTIP',
                };
            default:
                return {
                    aria: 'WORKSPACE.SHELL.CONTEXT_DRAWER_CATEGORIES_TOGGLE',
                    tooltip:
                        'WORKSPACE.SHELL.CONTEXT_DRAWER_CATEGORIES_TOOLTIP',
                };
        }
    });
    /**
     * Source behind the rail's section links. Deliberately separate from
     * `railContext` (dashboard/search scope, route-kind gated): the rail
     * shows the same sections on every page — capture, sports and lab
     * pages included — and before the active source is restored.
     */
    readonly railSectionContext = computed<WorkspacePortalContext | null>(() =>
        resolveRailSectionContext(
            this.currentContext(),
            this.activePlaylist(),
            this.playlists()
        )
    );
    readonly railProviderClass = computed(() => {
        const context = this.railSectionContext();
        if (!context) {
            return 'rail-context-region';
        }

        return `rail-context-region rail-context-region--${context.provider}`;
    });
    private readonly contextLinkGroups = computed(() => {
        this.languageTick();

        const context = this.railSectionContext();
        // No source yet: placeholder sections opening Sources, so the
        // rail's icon set is identical before and after one resolves.
        const groups = context
            ? buildPortalRailLinks({
                  provider: context.provider,
                  playlistId: context.playlistId,
                  supportsDownloads: this.runtime.supportsDownloads,
                  workspace: true,
              })
            : buildRailSectionPlaceholderLinks();
        const provider = context?.provider ?? 'xtreams';
        const translate = (
            key: string,
            params?: Record<string, string | number>
        ) => this.translateText(key, params);

        return {
            primary: translateRailLinks(groups.primary, provider, translate),
            secondary: translateRailLinks(
                groups.secondary.filter((link) => link.section !== 'downloads'),
                provider,
                translate
            ),
        };
    });
    readonly primaryContextLinks = computed<PortalRailLink[]>(
        () => this.contextLinkGroups().primary
    );
    readonly secondaryContextLinks = computed<PortalRailLink[]>(
        () => this.contextLinkGroups().secondary
    );
    readonly isDownloadsView = computed(
        () =>
            this.currentSection() === 'downloads' ||
            this.isGlobalDownloadsRoute()
    );

    constructor() {
        this.router.events
            .pipe(
                filter(
                    (event): event is NavigationEnd =>
                        event instanceof NavigationEnd
                ),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe((event) => {
                this.currentUrl.set(event.urlAfterRedirects);
                this.startupPreferences.persistLastRestorablePath(
                    event.urlAfterRedirects
                );
            });
    }

    private translateText(
        key: string,
        params?: Record<string, string | number>
    ): string {
        return this.translate.instant(key, params);
    }
}
