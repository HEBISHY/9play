import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    afterRenderEffect,
    computed,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslateModule } from '@ngx-translate/core';
import { ArtworkImageService } from '@iptvnator/services';
import {
    SeasonTabsComponent,
    episodePosterCropPosition,
} from '@iptvnator/ui/components';
import type {
    FullscreenEpisodePanelItem,
    FullscreenEpisodePanelSeason,
} from './fullscreen-episode-panel.util';

/**
 * Body of the fullscreen side panel during series playback: the season tabs
 * of the detail page on top, the selected season's episodes underneath.
 *
 * Purely presentational. The inline player stamps it into the panel through
 * `FULLSCREEN_CHANNEL_PANEL`, builds the seasons and relays a click to the
 * host's inline episode flow — the same path the Up Next rail uses, so an
 * episode chosen here keeps fullscreen exactly like a "next episode" does.
 * A season tab click is relayed too, so a host that fetches seasons lazily
 * (Stalker VOD series) or enriches them on demand (TMDB stills) runs the
 * same hook the detail page's tabs run.
 *
 * The selected tab follows the playing episode's season and resets to it
 * whenever playback moves to another season; a tab the user picks holds
 * until then. Opening the panel scrolls the playing row into view.
 */
@Component({
    selector: 'app-fullscreen-episode-panel',
    templateUrl: './fullscreen-episode-panel.component.html',
    styleUrl: './fullscreen-episode-panel.component.scss',
    imports: [
        MatIconModule,
        MatProgressSpinnerModule,
        SeasonTabsComponent,
        TranslateModule,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FullscreenEpisodePanelComponent {
    private readonly artworkImage = inject(ArtworkImageService);
    readonly seasonTabs = viewChild(SeasonTabsComponent);
    readonly seasons = input.required<FullscreenEpisodePanelSeason[]>();
    /** The panel is slid in; the playing row is brought into view on the rise. */
    readonly open = input(false);

    readonly seasonSelected = output<string>();
    readonly episodeSelected = output<FullscreenEpisodePanelItem>();

    /**
     * Stills whose image request failed. A provider URL that 404s (or an
     * offline machine) must not leave a broken-image frame: the row falls
     * back to a crop of the season poster, then the numeral tile.
     */
    readonly failedStills = signal<ReadonlySet<number>>(new Set());
    /**
     * Data URLs the main process fetched for stills/posters Chromium
     * refused directly, keyed by the URL that failed — the same second
     * chance the catalog cards get, before the numeral tile / folded
     * strip take over.
     */
    private readonly fallbackImages = signal<Record<string, string>>({});
    private readonly fallbackInFlight = new Set<string>();

    private readonly list = viewChild<ElementRef<HTMLElement>>('list');

    readonly seasonKeys = computed(() => this.seasons().map(({ key }) => key));
    /** `[seasonKey, episodeId]` of the playing row; primitives, so the scroll
     * effect below re-runs on a real change only, not on every rebuild of the
     * season objects a progress tick causes. */
    private readonly playingRow = computed<[string, number] | null>(() => {
        for (const season of this.seasons()) {
            const playing = season.episodes.find((e) => e.isPlaying);
            if (playing) {
                return [season.key, playing.id];
            }
        }
        return null;
    });
    readonly playingSeasonKey = computed(() => this.playingRow()?.[0] ?? null);
    private readonly playingEpisodeId = computed(
        () => this.playingRow()?.[1] ?? null
    );
    /**
     * The user's pick holds until the playing season changes, when the tab
     * jumps back to the episode on screen (autoplay into a new season).
     */
    readonly selectedSeasonKey = linkedSignal<string | null>(
        () => this.playingSeasonKey() ?? this.seasonKeys()[0] ?? null
    );
    readonly selectedSeason = computed<FullscreenEpisodePanelSeason | null>(
        () => {
            const seasons = this.seasons();
            const selected = this.selectedSeasonKey();
            return (
                seasons.find((season) => season.key === selected) ??
                seasons[0] ??
                null
            );
        }
    );
    private readonly shownSeasonKey = computed(
        () => this.selectedSeason()?.key ?? null
    );
    /**
     * Seasons still loading or not asked for yet: the picker's menu shows no
     * count for them, since their empty list is not a count.
     */
    readonly seasonLoadStates = computed(() => {
        const states: Record<string, 'loading' | 'unloaded'> = {};
        for (const season of this.seasons()) {
            if (season.loadState !== 'loaded') {
                states[season.key] = season.loadState;
            }
        }
        return states;
    });

    readonly episodeCounts = computed(() =>
        countBySeason(this.seasons(), (season) => season.episodes.length)
    );
    /** Season poster URLs whose image request failed; the strip then folds. */
    private readonly failedPosters = signal<ReadonlySet<string>>(new Set());
    /**
     * The season strip above the tabs: the shown season's own poster with
     * its name and episode count. Withheld for one-season series (that
     * poster is the show poster) and for a poster whose image failed.
     */
    readonly seasonStrip = computed<{
        posterUrl: string;
        seasonKey: string;
        episodeCount: number;
    } | null>(() => {
        const season = this.selectedSeason();
        const posterUrl = season?.posterUrl;
        if (
            !season ||
            !posterUrl ||
            this.seasons().length < 2 ||
            this.failedPosters().has(posterUrl)
        ) {
            return null;
        }
        return {
            posterUrl,
            seasonKey: season.key,
            episodeCount: season.episodes.length,
        };
    });
    readonly watchedCounts = computed(() =>
        countBySeason(
            this.seasons(),
            (season) =>
                season.episodes.filter((episode) => episode.watched).length
        )
    );

    constructor() {
        // Re-runs when the panel opens, the shown season changes, or playback
        // moves to another episode — never on a mere progress update, which
        // would yank a list the user is scrolling back to the playing row.
        afterRenderEffect(() => {
            const open = this.open();
            const shown = this.shownSeasonKey();
            const playing = this.playingSeasonKey();
            this.playingEpisodeId();
            if (!open || shown === null || shown !== playing) {
                return;
            }
            untracked(() => this.scrollPlayingRowIntoView());
        });
    }

    onSeasonSelected(seasonKey: string): void {
        this.selectedSeasonKey.set(seasonKey);
        this.seasonSelected.emit(seasonKey);
    }

    /**
     * A season the portal never answered for (its request failed): the tabs
     * do not re-emit an already selected key, so the state row offers the
     * retry, which runs the host's selection hook again.
     */
    retrySeason(seasonKey: string): void {
        this.seasonSelected.emit(seasonKey);
    }

    backToPlaying(): void {
        const playing = this.playingSeasonKey();
        if (playing !== null) {
            this.selectedSeasonKey.set(playing);
        }
    }

    /** The still to render: the fetched data URL once one landed. */
    stillSrc(item: FullscreenEpisodePanelItem): string | null {
        const url = item.thumbnailUrl;
        return url ? (this.fallbackImages()[url] ?? url) : null;
    }

    posterSrc(url: string): string {
        return this.fallbackImages()[url] ?? url;
    }

    onStillError(item: FullscreenEpisodePanelItem, src?: string | null): void {
        const url = src ?? item.thumbnailUrl;
        if (!url) return;
        this.fetchFallback(url, () =>
            this.failedStills.update((failed) => new Set(failed).add(item.id))
        );
    }

    onSeasonPosterError(url: string): void {
        this.fetchFallback(url, (original) =>
            this.failedPosters.update((failed) => new Set(failed).add(original))
        );
    }

    /**
     * First failure of a URL: let the main process fetch the bytes itself
     * (hotlink protection / wrong Content-Type); only a failed fetch — or
     * the data URL itself failing — runs `onGiveUp`.
     */
    private fetchFallback(
        url: string,
        onGiveUp: (originalUrl: string) => void
    ): void {
        if (url.startsWith('data:')) {
            const original = Object.keys(this.fallbackImages()).find(
                (key) => this.fallbackImages()[key] === url
            );
            if (original) {
                this.fallbackImages.update((state) => {
                    const next = { ...state };
                    delete next[original];
                    return next;
                });
            }
            onGiveUp(original ?? url);
            return;
        }
        if (this.fallbackImages()[url] || this.fallbackInFlight.has(url)) {
            return;
        }
        this.fallbackInFlight.add(url);
        void this.artworkImage.fallbackDataUrl(url).then((dataUrl) => {
            this.fallbackInFlight.delete(url);
            if (dataUrl) {
                this.fallbackImages.update((state) => ({
                    ...state,
                    [url]: dataUrl,
                }));
            } else {
                onGiveUp(url);
            }
        });
    }

    hasStill(item: FullscreenEpisodePanelItem): boolean {
        return item.thumbnailUrl !== null && !this.failedStills().has(item.id);
    }

    /**
     * Season poster cropped into a row without a still of its own (the
     * same distinct-per-episode crop as the detail page list), or null
     * when the season has no poster / it failed to load.
     */
    posterFallbackSrc(
        season: FullscreenEpisodePanelSeason,
        item: FullscreenEpisodePanelItem
    ): string | null {
        if (this.hasStill(item) || !season.posterUrl) {
            return null;
        }
        return this.failedPosters().has(season.posterUrl)
            ? null
            : this.posterSrc(season.posterUrl);
    }

    posterCropPosition(item: FullscreenEpisodePanelItem): string {
        return episodePosterCropPosition(item.episodeNumber);
    }

    onEpisodeClick(item: FullscreenEpisodePanelItem): void {
        if (item.isPlaying) {
            return;
        }
        this.episodeSelected.emit(item);
    }

    /**
     * Centers the playing row in the list's own scroll box — unless it is
     * already fully visible, in which case the list stays where the user
     * put it. Written as `scrollTop` math rather than `scrollIntoView` so
     * nothing outside the list — the fullscreen stage, the page — is ever
     * scrolled with it.
     */
    private scrollPlayingRowIntoView(): void {
        const list = this.list()?.nativeElement;
        const row = list?.querySelector<HTMLElement>('[aria-current="true"]');
        if (!list || !row) {
            return;
        }
        const viewTop = list.scrollTop;
        const viewBottom = viewTop + list.clientHeight;
        if (
            row.offsetTop >= viewTop &&
            row.offsetTop + row.offsetHeight <= viewBottom
        ) {
            return;
        }
        list.scrollTop = Math.max(
            0,
            row.offsetTop - list.clientHeight / 2 + row.offsetHeight / 2
        );
    }
}

function countBySeason(
    seasons: readonly FullscreenEpisodePanelSeason[],
    count: (season: FullscreenEpisodePanelSeason) => number
): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const season of seasons) {
        counts[season.key] = count(season);
    }
    return counts;
}
