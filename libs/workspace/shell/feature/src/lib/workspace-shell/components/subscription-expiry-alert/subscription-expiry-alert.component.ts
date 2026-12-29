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
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PlaylistContextFacade } from '@iptvnator/playlist/shared/util';
import {
    injectTranslationTick,
    PortalStatusDetails,
    PortalStatusService,
} from '@iptvnator/services';
import { isXtreamAccountPlaylist } from '@iptvnator/shared/interfaces';
import { subscriptionDaysLeftKey } from '../workspace-shell-header/subscription-badge/subscription-badge.util';
import {
    readDismissedSubscriptionAlert,
    resolveSubscriptionExpiryAlert,
    subscriptionAlertDismissKey,
    writeDismissedSubscriptionAlert,
} from './subscription-expiry-alert.util';

/**
 * Subscription-expiry alert banner above the content: when the active
 * Xtream source has a week or less left (stronger at three days, the
 * last day, and once expired) it names the source, the days left and
 * the expiry date. Facts come from PortalStatusService's shared cached
 * check — the same one the header badge uses — so the banner adds no
 * provider round-trips. Dismissing hides that threshold for the rest of
 * the local day; a stronger threshold or tomorrow shows it again. The
 * hourly clock re-evaluates a long-lived window across day boundaries
 * from the already-known expiry, without asking the provider again.
 * Styled by the workspace shell's stylesheet (see there why).
 */
@Component({
    selector: 'app-subscription-expiry-alert',
    imports: [MatIcon, TranslatePipe],
    template: `
        @if (view(); as alert) {
            <div
                class="expiry-alert"
                [class.expiry-alert--strong]="
                    alert.threshold === 'three-days' ||
                    alert.threshold === 'last-day'
                "
                [class.expiry-alert--expired]="alert.threshold === 'expired'"
                role="alert"
                data-test-id="subscription-expiry-alert"
            >
                <mat-icon aria-hidden="true">{{
                    alert.threshold === 'expired'
                        ? 'event_busy'
                        : 'warning_amber'
                }}</mat-icon>
                <span class="expiry-alert__text">
                    <strong class="expiry-alert__title">
                        @if (alert.threshold === 'expired') {
                            {{
                                'WORKSPACE.SHELL.SUBSCRIPTION_ALERT_EXPIRED_TITLE'
                                    | translate: { source: sourceName() }
                            }}
                        } @else {
                            {{
                                'WORKSPACE.SHELL.SUBSCRIPTION_ALERT_TITLE'
                                    | translate: { source: sourceName() }
                            }}
                        }
                    </strong>
                    <span class="expiry-alert__detail">
                        @if (alert.daysLeft !== null) {
                            {{
                                daysLeftKey()!
                                    | translate: { days: alert.daysLeft }
                            }}
                        }
                        @if (alert.daysLeft !== null && expiryDateLabel()) {
                            <span aria-hidden="true">·</span>
                        }
                        @if (expiryDateLabel(); as date) {
                            {{
                                (alert.threshold === 'expired'
                                    ? 'WORKSPACE.SHELL.SUBSCRIPTION_EXPIRED_ON'
                                    : 'WORKSPACE.SHELL.SUBSCRIPTION_EXPIRES_ON'
                                ) | translate: { date }
                            }}
                        }
                    </span>
                </span>
                <button
                    class="expiry-alert__dismiss"
                    type="button"
                    data-test-id="subscription-expiry-alert-dismiss"
                    [attr.aria-label]="
                        'WORKSPACE.SHELL.SUBSCRIPTION_ALERT_DISMISS' | translate
                    "
                    (click)="dismiss()"
                >
                    <mat-icon aria-hidden="true">close</mat-icon>
                </button>
            </div>
        }
    `,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SubscriptionExpiryAlertComponent {
    private readonly playlistContext = inject(PlaylistContextFacade);
    private readonly portalStatus = inject(PortalStatusService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly languageTick = injectTranslationTick();

    private readonly details = signal<PortalStatusDetails | null>(null);
    private readonly source = signal<{ id: string; name: string } | null>(null);
    /** Re-read hourly so a long-lived window crosses day boundaries. */
    private readonly nowMs = signal(Date.now());
    private readonly dismissedKey = signal<string | null>(
        readDismissedSubscriptionAlert(safeLocalStorage())
    );

    private readonly alert = computed(() =>
        resolveSubscriptionExpiryAlert(this.details(), this.nowMs())
    );

    readonly view = computed(() => {
        const alert = this.alert();
        const source = this.source();
        if (!alert || !source) {
            return null;
        }
        const key = subscriptionAlertDismissKey(
            source.id,
            alert.threshold,
            this.nowMs()
        );
        return this.dismissedKey() === key ? null : alert;
    });

    readonly sourceName = computed(() => this.source()?.name ?? '');

    readonly daysLeftKey = computed(() => {
        const daysLeft = this.view()?.daysLeft;
        return daysLeft === null || daysLeft === undefined
            ? null
            : subscriptionDaysLeftKey(daysLeft);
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
                untracked(() => {
                    this.details.set(null);
                    this.source.set(null);
                });
                return;
            }
            // Keep the previous source's alert off the new source while
            // its facts load; the shared cache usually answers at once.
            untracked(() => {
                this.details.set(null);
                this.source.set({ id: playlist._id, name: playlist.title });
            });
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

    dismiss(): void {
        const alert = this.alert();
        const source = this.source();
        if (!alert || !source) {
            return;
        }
        const key = subscriptionAlertDismissKey(
            source.id,
            alert.threshold,
            this.nowMs()
        );
        this.dismissedKey.set(key);
        writeDismissedSubscriptionAlert(safeLocalStorage(), key);
    }
}

function safeLocalStorage(): Storage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}
