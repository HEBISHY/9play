import {
    ChangeDetectionStrategy,
    Component,
    inject,
    input,
    output,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import {
    IsActiveMatchOptions,
    Router,
    RouterLink,
    RouterLinkActive,
} from '@angular/router';
import {
    PortalRailLink,
    PortalRailSection,
} from '@iptvnator/portal/shared/util';

@Component({
    selector: 'app-workspace-shell-rail-links',
    imports: [MatIcon, MatTooltip, RouterLink, RouterLinkActive],
    templateUrl: './workspace-shell-rail-links.component.html',
    styleUrl: './workspace-shell-rail-links.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceShellRailLinksComponent {
    private readonly router = inject(Router);

    readonly links = input<PortalRailLink[]>([]);
    /** Wide rail (Home): name beside the icon. Collapsed: name under it. */
    readonly expanded = input(false);
    /** Translated name; the rail shows several link groups side by side. */
    readonly label = input.required<string>();
    readonly selectedSection = input<
        PortalRailSection | string | null | undefined
    >(null);
    readonly activeClass = input<'active' | 'is-active'>('is-active');
    /** Section whose categories popover is open; its arrow points down. */
    readonly categoriesOpenSection = input<string | null>(null);
    /** Translated "Choose category" for the arrow tooltip/aria label. */
    readonly categoriesLabel = input('Choose category');
    /** The small arrow beside a section: open that section's categories. */
    readonly categoriesRequested = output<{
        link: PortalRailLink;
        origin: HTMLElement;
    }>();
    /** The section itself: open it on all of its categories. */
    readonly sectionSelected = output<PortalRailLink>();

    /**
     * Only sections that actually have a category list get an arrow:
     * Xtream live/movies/series and Stalker live/radio/movies/series.
     * An arrow beside Settings or Search would promise categories that
     * do not exist.
     */
    hasCategories(link: PortalRailLink): boolean {
        const provider = String(link.path[1] ?? '');
        if (provider === 'xtreams') {
            return (
                link.section === 'live' ||
                link.section === 'vod' ||
                link.section === 'series'
            );
        }
        if (provider === 'stalker') {
            return (
                link.section === 'itv' ||
                link.section === 'radio' ||
                link.section === 'vod' ||
                link.section === 'series'
            );
        }
        return false;
    }

    /** A separator precedes the first link of each visual group. */
    isGroupStart(index: number): boolean {
        if (index === 0) return false;
        const links = this.links();
        return (links[index]?.group ?? 0) !== (links[index - 1]?.group ?? 0);
    }

    /**
     * Unified behaviour: pressing the whole row (icon, name or arrow) of
     * a section with branches opens its existing sub-panel in both rail
     * modes; sections without branches navigate directly.
     */
    onSectionClick(link: PortalRailLink, event: Event): void {
        if (!this.hasCategories(link)) {
            this.sectionSelected.emit(link);
            return;
        }
        event.preventDefault();
        this.categoriesRequested.emit({
            link,
            origin: event.currentTarget as HTMLElement,
        });
    }

    /** White line-icon path (24 viewBox, stroke) for known sections. */
    iconPath(link: PortalRailLink): string | null {
        return LINE_ICONS[this.resolveIcon(link)] ?? null;
    }

    onCategoriesArrow(link: PortalRailLink, event: Event): void {
        event.preventDefault();
        event.stopPropagation();
        this.categoriesRequested.emit({
            link,
            origin: event.currentTarget as HTMLElement,
        });
    }

    /** Remote/keyboard: ArrowRight on a section opens its categories. */
    onSectionKeydown(link: PortalRailLink, event: KeyboardEvent): void {
        if (event.key !== 'ArrowRight' || !this.hasCategories(link)) {
            return;
        }
        event.preventDefault();
        const row = (event.currentTarget as HTMLElement).closest(
            '.rail-link-row'
        );
        const arrow = row?.querySelector<HTMLElement>(
            '[data-test-id="rail-categories-arrow"]'
        );
        if (arrow) {
            this.categoriesRequested.emit({ link, origin: arrow });
        }
    }

    resolveIcon(link: PortalRailLink): string {
        const normalizedPath = link.path
            .map((segment) => String(segment))
            .join('/');
        // Only the Sources section itself; placeholder section links also
        // route to Sources but must keep their own section icon.
        if (!link.section && normalizedPath.includes('/workspace/sources')) {
            return 'playlist_play';
        }

        return link.icon;
    }

    isActive(link: PortalRailLink): boolean {
        const selectedSection = this.selectedSection();
        if (selectedSection && link.section) {
            return selectedSection === link.section;
        }

        const commands = link.path.map((segment) => String(segment));
        const tree = this.router.createUrlTree(commands, {
            queryParams: link.queryParams,
        });
        const matchOptions: IsActiveMatchOptions = {
            paths: link.exact ? 'exact' : 'subset',
            // Placeholder links all open Sources and differ only by their
            // `section` param; matching it exactly keeps them inactive
            // there instead of lighting up the whole group.
            queryParams: link.queryParams ? 'exact' : 'ignored',
            fragment: 'ignored',
            matrixParams: 'ignored',
        };
        return this.router.isActive(tree, matchOptions);
    }
}

/** Stroke line icons for the unified rail (white, gold when active). */
const LINE_ICONS: Record<string, string> = {
    dashboard: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1Z',
    live_tv: 'M4 7h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Zm4-4 4 4 4-4',
    movie: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 0v14M16 5v14M3 9h5M3 15h5M16 9h5M16 15h5',
    tv: 'M3 6h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm6 16h6',
    radio: 'M4 10h16a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Zm3-7 10 7M7 16h.01M17 13v4M13.5 13v4',
    new_releases: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Zm7 11 .9 2.6L22.5 17.5l-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9Z',
    favorite: 'M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 6a4.6 4.6 0 0 1 8 3.8c0 5.7-8 10.7-8 10.7Z',
    favorite_border: 'M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 6a4.6 4.6 0 0 1 8 3.8c0 5.7-8 10.7-8 10.7Z',
    play_arrow: 'M7 5.5v13l11-6.5Z',
    search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm4.5 10.5L21 21',
    manage_search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm4.5 10.5L21 21M8.5 11h5M11 8.5v5',
    settings_input_hdmi: 'M3 8h18v8H3Zm4 8v2h10v-2M7 12h10',
    library_books: 'M5 4h4v16H5Zm6 0h4v16h-4Zm6.5.6 3.8 1-4.1 15.4-3.8-1Z',
    playlist_play: 'M4 6h13M4 11h13M4 16h8m4-3 5 3-5 3Z',
    folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
    download: 'M12 4v11m0 0 5-5m-5 5-5-5M4 20h16',
    settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0-6v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1M7.7 16.3l-2.1 2.1',
};
