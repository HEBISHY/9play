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
 * One episode of the selected season, as a list row or a grid card.
 *
 * The whole item is one stretched button: a click or Enter plays (resuming
 * from the saved position), Tab lands on it and reveals the actions through
 * `:focus-within`. The actions — mark watched, download, "…" — sit in a
 * reserved slot above that button, so showing them never moves the text.
 * Watched episodes carry a green check on the thumbnail, muted text and a
 * full (green) progress bar; started ones a cyan bar at the watched share
 * and the time left. The episode playing right now carries a visible
 * "Now playing" chip beside its title and a highlighted row. A season
 * without any stills or plots renders `bare` rows: no thumbnail, no
 * description, the check and a 72px bar inline after the meta.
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
        '[class.episode-item--bare]': 'bare()',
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
    /** Distinct per-episode still available; otherwise a dimmed fallback. */
    readonly showStill = input(true);
    readonly launching = input(false);
    /** Playing inline or in an external player session. */
    readonly playing = input(false);
    /** The "now playing / continue" row of the season. */
    readonly current = input(false);
    /**
     * The season has neither stills nor plots: a 44px row without a
     * thumbnail or description, the watched check or progress inline.
     */
    readonly bare = input(false);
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

    private readonly failedStill = signal<string | null>(null);
    /** Data URL fetched by the main process after a direct load failed. */
    private readonly fallbackStill = signal<{
        url: string;
        dataUrl: string;
    } | null>(null);
    private fallbackAttemptedFor: string | null = null;
    readonly stillUrl = computed(() => {
        // Normalized: protocol-relative / schemeless stills resolve
        // against file:// and never load as handed over.
        const url = this.artworkImage.directUrl(this.info()?.movie_image);
        if (!url || url === this.failedStill()) {
            return null;
        }
        const fallback = this.fallbackStill();
        return fallback?.url === url ? fallback.dataUrl : url;
    });

    /** Read on every check: follows a language switch with the pipes. */
    airDate(): string {
        return formatEpisodeAirDate(
            this.info()?.releasedate,
            this.translate.currentLang || this.translate.defaultLang
        );
    }

    onStillError(url: string): void {
        // First failure: let the main process fetch the bytes itself
        // (hotlink protection / wrong Content-Type) before the row
        // gives up on the still.
        if (!url.startsWith('data:') && this.fallbackAttemptedFor !== url) {
            this.fallbackAttemptedFor = url;
            void this.artworkImage.fallbackDataUrl(url).then((dataUrl) => {
                if (dataUrl) {
                    this.fallbackStill.set({ url, dataUrl });
                } else {
                    this.failedStill.set(url);
                }
            });
            return;
        }
        const fallback = this.fallbackStill();
        this.failedStill.set(fallback?.dataUrl === url ? fallback.url : url);
    }

    play(): void {
        if (!this.launching()) {
            this.played.emit();
        }
    }
}
