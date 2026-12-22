import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatMenuModule, type MatMenuPanel } from '@angular/material/menu';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    getPortalPlaybackProgressPercent,
    isPortalPlaybackInProgress,
    isPortalPlaybackWatched,
} from '@iptvnator/portal/shared/util';
import {
    ArtworkImageService,
    injectTranslationTick,
} from '@iptvnator/services';
import {
    cleanEpisodeTitle,
    PlaybackPositionData,
    XtreamSerieEpisode,
} from '@iptvnator/shared/interfaces';
import { episodeTimeLabel, formatEpisodeAirDate } from './episode-meta.util';
import { SeasonDownloadPresenter } from './season-download-presenter';
import { resolveEpisodeInfo } from './season-watch-toggle.util';

export type EpisodeItemLayout = 'list' | 'grid';

/**
 * Where a poster is cropped for an episode without its own still. The
 * 16:9 thumbnail `object-fit: cover`s the (usually portrait) poster, so
 * moving the crop window down the poster gives each episode a visibly
 * different slice of the same artwork instead of a column of identical
 * posters. Cycles, so neighbouring episodes never share a slice.
 */
const POSTER_CROP_POSITIONS = [
    '50% 12%',
    '38% 36%',
    '62% 58%',
    '50% 84%',
] as const;

export function episodePosterCropPosition(episodeNumber: number): string {
    const index =
        Number.isFinite(episodeNumber) && episodeNumber > 0
            ? Math.floor(episodeNumber) - 1
            : 0;
    return POSTER_CROP_POSITIONS[index % POSTER_CROP_POSITIONS.length];
}

/**
 * One episode of the selected season, as a list row or a grid card.
 *
 * The whole item is one stretched button: a click or Enter plays (resuming
 * from the saved position), Tab lands on it and reveals the actions through
 * `:focus-within`. The actions — mark watched, download, "…" — sit in a
 * reserved slot above that button, so showing them never moves the text.
 * Watched episodes carry a green check on the thumbnail, muted text and a
 * full (green) progress bar; started ones a cyan bar at the watched share
 * and the time left. The episode playing right now carries a visible
 * "Now playing" chip beside its title and a highlighted row. Every
 * episode renders the same row — 16:9 thumbnail, play disc, watched
 * badge/toggle and progress track — whether or not it has a still of its
 * own: without one, a distinct crop of the series/season poster stands
 * in (see `episodePosterCropPosition`), and without any poster a plain
 * placeholder tile keeps the shape.
 *
 * Hosts other than the season container (the offline download detail)
 * reuse it: they hide the watch actions, project
 * facts after the meta (`[episodeItemMeta]`) and actions before "…"
 * (`[episodeItemActions]`), and may hand over their own "…" menu, declared
 * inside the item (`[episodeItemMenu]`) so list rows stay adjacent. Without
 * a provided `SeasonDownloadPresenter` the download action is absent.
 */
@Component({
    selector: 'app-episode-item',
    templateUrl: './episode-item.component.html',
    styleUrl: './episode-item.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        MatIcon,
        MatMenuModule,
        MatProgressSpinner,
        MatTooltip,
        TranslatePipe,
    ],
    host: {
        class: 'episode-item',
        '[class.episode-list-item]': "layout() === 'list'",
        '[class.episode-card]': "layout() === 'grid'",
        '[class.episode-item--watched]': 'watched()',
        '[class.episode-item--in-progress]': 'inProgress()',
        '[class.episode-item--current]': 'current()',
        '[class.episode-item--launching]': 'launching()',
        '[class.episode-item--playing]': 'playing()',
        '[attr.data-episode-id]': 'episode().id',
    },
})
export class EpisodeItemComponent {
    private readonly translate = inject(TranslateService);
    private readonly artworkImage = inject(ArtworkImageService);
    private readonly languageTick = injectTranslationTick();
    readonly downloadPresenter = inject(SeasonDownloadPresenter, {
        optional: true,
    });

    readonly episode = input.required<XtreamSerieEpisode>();
    /**
     * The series name the host already shows, so a provider title that
     * repeats it (`Series S01E01 undefined`) can be cleaned down to the
     * episode's own name.
     */
    readonly seriesTitle = input<string | null>(null);
    readonly layout = input<EpisodeItemLayout>('list');
    readonly position = input<PlaybackPositionData | undefined>(undefined);
    /** Distinct per-episode still available; otherwise the poster crop. */
    readonly showStill = input(true);
    /**
     * Series/season poster: cropped into the thumbnail when the episode
     * has no still of its own (or its still fails to load).
     */
    readonly posterUrl = input<string | null | undefined>(null);
    readonly launching = input(false);
    /** Playing inline or in an external player session. */
    readonly playing = input(false);
    /** The "now playing / continue" row of the season. */
    readonly current = input(false);
    /** Mark watched / unwatched; off where no watch progress is kept. */
    readonly showWatchedToggle = input(true);
    /** The "Episode info" menu entry. */
    readonly showInfoAction = input(true);
    /** Shown instead of `episode_num`, e.g. for an unknown number. */
    readonly numberLabel = input<string | null>(null);
    /** Replaces the built-in "…" menu (play from start, info). */
    readonly moreMenu = input<MatMenuPanel | null>(null);

    readonly played = output<void>();
    readonly restartRequested = output<void>();
    readonly watchedToggled = output<Event>();
    readonly infoRequested = output<Event>();

    readonly info = computed(() => resolveEpisodeInfo(this.episode()));
    readonly watched = computed(() => isPortalPlaybackWatched(this.position()));
    readonly inProgress = computed(() =>
        isPortalPlaybackInProgress(this.position())
    );
    /**
     * How much of the episode was watched, 0–100: a started episode shows
     * its real share, a watched one its (near-)full bar — a manually
     * marked episode reads 100 through `getPortalPlaybackProgressPercent`.
     */
    readonly progressPercent = computed(() =>
        getPortalPlaybackProgressPercent(this.position())
    );
    readonly timeLabel = computed(() =>
        episodeTimeLabel(this.info(), this.position())
    );

    readonly displayNumber = computed(
        () => this.numberLabel() ?? String(this.episode().episode_num)
    );

    /**
     * The episode's own name: provider decorations (series name, SxxEyy
     * code, a literal `undefined` for a missing name) stripped, with
     * "Episode N" when nothing editorial is left; that label is resolved
     * through the translate service on each check, so a language switch
     * re-words it along with the template pipes.
     */
    readonly displayTitle = computed(() => {
        this.languageTick();
        const cleaned = cleanEpisodeTitle(
            this.episode().title,
            this.seriesTitle()
        );
        return (
            cleaned ||
            this.translate.instant('PORTALS.DETAIL.EPISODE_NUMBER', {
                episode: this.episode().episode_num,
            })
        );
    });

    /** Artwork URLs that failed even the main-process fetch. */
    private readonly failedArtwork = signal<ReadonlySet<string>>(new Set());
    /** Data URL fetched by the main process after a direct load failed. */
    private readonly fallbackStill = signal<{
        url: string;
        dataUrl: string;
    } | null>(null);
    private fallbackAttemptedFor: string | null = null;

    /**
     * The thumbnail artwork, in order: the episode's own still (when the
     * host says it is a distinct one), then the poster, then whatever
     * image the provider repeated on the episode. Anything but the first
     * is a poster crop. A candidate that failed to load is skipped, so a
     * broken still falls back to the poster instead of an empty tile.
     * Normalized: protocol-relative / schemeless URLs resolve against
     * file:// and never load as handed over.
     */
    readonly artwork = computed<{ url: string; posterCrop: boolean } | null>(
        () => {
            const episodeImage = this.artworkImage.directUrl(
                this.info()?.movie_image
            );
            const candidates: {
                url: string | null | undefined;
                posterCrop: boolean;
            }[] = [
                {
                    url: this.showStill() ? episodeImage : null,
                    posterCrop: false,
                },
                {
                    url: this.artworkImage.directUrl(this.posterUrl()),
                    posterCrop: true,
                },
                { url: episodeImage, posterCrop: true },
            ];
            const failed = this.failedArtwork();
            const seen = new Set<string>();
            for (const candidate of candidates) {
                if (
                    !candidate.url ||
                    seen.has(candidate.url) ||
                    failed.has(candidate.url)
                ) {
                    continue;
                }
                seen.add(candidate.url);
                const fallback = this.fallbackStill();
                return {
                    url:
                        fallback?.url === candidate.url
                            ? fallback.dataUrl
                            : candidate.url,
                    posterCrop: candidate.posterCrop,
                };
            }
            return null;
        }
    );

    /** Crop window for a poster standing in as this episode's still. */
    readonly posterCropPosition = computed(() =>
        episodePosterCropPosition(this.episode().episode_num)
    );

    /** Read on every check: follows a language switch with the pipes. */
    airDate(): string {
        return formatEpisodeAirDate(
            this.info()?.releasedate,
            this.translate.currentLang || this.translate.defaultLang
        );
    }

    onArtworkError(url: string): void {
        // First failure: let the main process fetch the bytes itself
        // (hotlink protection / wrong Content-Type) before the row
        // gives up on the still.
        if (!url.startsWith('data:') && this.fallbackAttemptedFor !== url) {
            this.fallbackAttemptedFor = url;
            void this.artworkImage.fallbackDataUrl(url).then((dataUrl) => {
                if (dataUrl) {
                    this.fallbackStill.set({ url, dataUrl });
                } else {
                    this.failedArtwork.update((failed) =>
                        new Set(failed).add(url)
                    );
                }
            });
            return;
        }
        const fallback = this.fallbackStill();
        const failedUrl = fallback?.dataUrl === url ? fallback.url : url;
        this.failedArtwork.update((failed) => new Set(failed).add(failedUrl));
    }

    play(): void {
        if (!this.launching()) {
            this.played.emit();
        }
    }
}
