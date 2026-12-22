import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    signal,
    untracked,
} from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PlaylistContextFacade } from '@iptvnator/playlist/shared/util';
import {
    injectTranslationTick,
    PortalStatusDetails,
    PortalStatusService,
} from '@iptvnator/services';
import { isXtreamAccountPlaylist } from '@iptvnator/shared/interfaces';
import {
    resolveSubscriptionBadge,
    subscriptionDaysLeftKey,
} from './subscription-badge.util';

/**
 * The active Xtream source's remaining subscription, always in the header
 * beside the source switcher: days left on the first line, the expiry date
 * under it, amber inside the last week and red once expired. Facts come
 * from PortalStatusService's shared cached `get_account_info` check (the
 * same one the switcher and dashboard use), so the badge adds no portal
 * round-trips of its own. Non-Xtream sources and unreported expiries show
 * nothing rather than a guessed number.
 */
@Component({
    selector: 'app-subscription-badge',
    imports: [MatIcon, MatTooltip, TranslatePipe],
    templateUrl: './subscription-badge.component.html',
    styleUrl: './subscription-badge.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SubscriptionBadgeComponent {
    private readonly playlistContext = inject(PlaylistContextFacade);
    private readonly portalStatus = inject(PortalStatusService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly languageTick = injectTranslationTick();

    private readonly details = signal<PortalStatusDetails | null>(null);
    /** Re-read hourly so a long-lived window crosses day boundaries. */
    private readonly nowMs = signal(Date.now());

    readonly view = computed(() =>
        resolveSubscriptionBadge(this.details(), this.nowMs())
    );

    readonly daysLeftKey = computed(() => {
        const view = this.view();
        return view && view.kind !== 'expired'
            ? subscriptionDaysLeftKey(view.daysLeft)
            : null;
    });

    readonly expiryDateLabel = computed(() => {
        this.languageTick();
        const expiresAtSeconds = this.view()?.expiresAtSeconds;
        if (!expiresAtSeconds) {
            return null;
        }
        const date = new Date(expiresAtSeconds * 1000);
        try {
            return new Intl.DateTimeFormat(
                this.translate.currentLang ||
                    this.translate.defaultLang ||
                    'en',
                { year: 'numeric', month: 'long', day: 'numeric' }
            ).format(date);
        } catch {
            return date.toDateString();
        }
    });

    constructor() {
        const clock = setInterval(() => this.nowMs.set(Date.now()), 3_600_000);
        this.destroyRef.onDestroy(() => clearInterval(clock));

        let requestId = 0;
        effect(() => {
            const playlist = this.playlistContext.activePlaylist();
            const request = ++requestId;
            if (!playlist || !isXtreamAccountPlaylist(playlist)) {
                untracked(() => this.details.set(null));
                return;
            }
            // Keep the previous source's badge off the new source while
            // its facts load; the shared cache usually answers at once.
            untracked(() => this.details.set(null));
            void this.portalStatus
                .checkPortalStatusDetails(
                    playlist.serverUrl,
                    playlist.username,
                    playlist.password,
                    { userAgent: playlist.userAgent }
                )
                .then((details) => {
                    if (request === requestId) {
                        this.nowMs.set(Date.now());
                        this.details.set(details);
                    }
                })
                .catch(() => {
                    if (request === requestId) {
                        this.details.set(null);
                    }
                });
        });
    }
}
