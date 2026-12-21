import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    ArtworkImageService,
    injectTranslationTick,
} from '@iptvnator/services';
import type { TmdbEnrichedCastMember } from '@iptvnator/shared/interfaces';
import { smoothScrollBehavior } from '@iptvnator/ui/motion';
import { buildCastCrewEntries, type CastCrewEntry } from './cast-crew.util';
import { DetailRailComponent } from './detail-rail.component';

/** Scrolls the page to the Cast & crew row ("and more" in the credits). */
export function scrollToCastCrewRow(): void {
    document
        .getElementById('detail-cast-crew')
        ?.scrollIntoView({ behavior: smoothScrollBehavior(), block: 'start' });
}

/** How long a failed profile photo stays benched before it is retried. */
export const CAST_CREW_PHOTO_RETRY_MS = 30_000;

/**
 * "Cast & crew" row under the hero: 72px round avatars with the full name
 * and the character (or "Director"), the director first, initials when a
 * person has no photo. A click on a person with a TMDB id opens the actor
 * page through the host; a host without one renders plain entries.
 */
@Component({
    selector: 'app-cast-crew-row',
    imports: [DetailRailComponent, TranslatePipe],
    templateUrl: './cast-crew-row.component.html',
    styleUrl: './cast-crew-row.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CastCrewRowComponent {
    readonly cast = input<readonly TmdbEnrichedCastMember[]>([]);
    readonly directors = input<readonly TmdbEnrichedCastMember[]>([]);
    readonly headingId = input<string | null>('detail-cast-crew');
    /** False when the host has no actor page: nobody becomes a button that does nothing. */
    readonly interactive = input(true);

    readonly personSelected = output<TmdbEnrichedCastMember>();

    private readonly translate = inject(TranslateService);
    private readonly artworkImage = inject(ArtworkImageService);
    private readonly languageTick = injectTranslationTick();

    /** The "Director" role is worded per language: the tick re-runs this. */
    readonly entries = computed<CastCrewEntry[]>(() => {
        this.languageTick();
        return buildCastCrewEntries(
            this.cast(),
            this.directors(),
            this.translate.instant('XTREAM.DIRECTOR')
        );
    });

    /**
     * Profile URLs that just failed to load, benched for a cooldown — the
     * same bench-don't-ban pattern as the dashboard poster artwork: the
     * initials show meanwhile, and one transient failure (network hiccup
     * at startup, slow image host) does not leave a broken avatar, or
     * initials, for the whole session. The photo is retried once the
     * cooldown ends.
     */
    private readonly failedPhotos = signal<Record<string, true>>({});
    private readonly retryTimers = new Map<
        string,
        ReturnType<typeof setTimeout>
    >();
    /**
     * Data URLs the main process fetched for photos Chromium refused
     * directly, keyed by the normalized URL that failed — the same second
     * chance the catalog cards get, before the initials take over.
     */
    private readonly fallbackPhotos = signal<Record<string, string>>({});
    private readonly fallbackInFlight = new Set<string>();

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            for (const timer of this.retryTimers.values()) {
                clearTimeout(timer);
            }
            this.retryTimers.clear();
        });
    }

    photoFor(entry: CastCrewEntry): string | null {
        // Normalized: a protocol-relative or schemeless profile URL
        // resolves against file:// and never loads as handed over.
        const url = this.artworkImage.directUrl(entry.profileUrl);
        if (!url || this.failedPhotos()[url]) {
            return null;
        }
        return this.fallbackPhotos()[url] ?? url;
    }

    markPhotoFailed(url: string): void {
        // The fetched data URL itself failed: bench the original photo.
        if (url.startsWith('data:')) {
            const original = Object.keys(this.fallbackPhotos()).find(
                (key) => this.fallbackPhotos()[key] === url
            );
            if (original) {
                this.fallbackPhotos.update((state) => {
                    const next = { ...state };
                    delete next[original];
                    return next;
                });
                this.benchPhoto(original);
            }
            return;
        }
        if (this.failedPhotos()[url] || this.fallbackInFlight.has(url)) {
            return;
        }
        // First failure: let the main process fetch the bytes itself
        // before the initials take over for the cooldown.
        this.fallbackInFlight.add(url);
        void this.artworkImage.fallbackDataUrl(url).then((dataUrl) => {
            this.fallbackInFlight.delete(url);
            if (dataUrl) {
                this.fallbackPhotos.update((state) => ({
                    ...state,
                    [url]: dataUrl,
                }));
            } else {
                this.benchPhoto(url);
            }
        });
    }

    private benchPhoto(url: string): void {
        if (this.failedPhotos()[url]) {
            return;
        }
        this.failedPhotos.update((failed) => ({ ...failed, [url]: true }));
        this.retryTimers.set(
            url,
            setTimeout(() => {
                this.retryTimers.delete(url);
                this.failedPhotos.update((failed) => {
                    if (!failed[url]) {
                        return failed;
                    }
                    const next = { ...failed };
                    delete next[url];
                    return next;
                });
            }, CAST_CREW_PHOTO_RETRY_MS)
        );
    }

    isClickable(entry: CastCrewEntry): boolean {
        return this.interactive() && !!entry.member.tmdbPersonId;
    }

    select(entry: CastCrewEntry): void {
        if (this.isClickable(entry)) {
            this.personSelected.emit(entry.member);
        }
    }
}
