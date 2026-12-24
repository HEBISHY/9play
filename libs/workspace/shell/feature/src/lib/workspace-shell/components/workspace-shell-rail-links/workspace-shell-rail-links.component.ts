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
        if (normalizedPath.includes('/workspace/sources')) {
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
