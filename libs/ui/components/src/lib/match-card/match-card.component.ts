import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    displayTeamName,
    bundledChannelLogo,
    isHalftime,
    MATCH_LEAGUES,
    startsInMinutes,
    type FootballMatch,
    type MatchChannel,
} from '@iptvnator/services';

/**
 * One football match card, shared by the matches page and the
 * dashboard section: club logos, score/minute or kickoff, the
 * broadcaster with its bundled logo (assets/channel-logos, always
 * shown), else the subscription channel icon, else a name badge —
 * the commentator when announced, live minute / halftime / stoppage
 * time, "starts in X minutes" when near, and Watch.
 */
@Component({
    selector: 'lib-match-card',
    imports: [TranslateModule],
    templateUrl: './match-card.component.html',
    styleUrl: './match-card.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MatchCardComponent {
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    /**
     * STRICT: the card surface follows the body theme class, so the
     * bundled logo variant must too — dark card, light logo variant.
     * Observed live so a theme switch repaints existing cards.
     */
    readonly darkTheme = signal(
        typeof document !== 'undefined' &&
            document.body.classList.contains('dark-theme')
    );
    /** Team logo URLs that failed to load: hidden, never broken icons. */
    readonly failedTeamLogos = signal<ReadonlySet<string>>(new Set());
    private readonly failedChannelLogo = signal('');
    /** Competition logo failed: hide it, never a broken icon. */
    readonly failedLeagueLogo = signal(false);

    readonly match = input.required<FootballMatch>();
    /** Subscription channel matched to the broadcaster, if any. */
    readonly channel = input<MatchChannel | null>(null);
    readonly showReminder = input(false);
    /** Compact stacked card for the dashboard row; wide row otherwise. */
    readonly compact = input(false);
    /** Grouped lists already head each group with the competition;
     * repeating it inside every card is duplication (2026-12-31). */
    readonly hideLeague = input(false);
    readonly reminderOn = input(false);
    readonly watch = output<FootballMatch>();
    readonly reminderToggled = output<FootballMatch>();

    readonly isArabic = computed(() =>
        (this.translate.currentLang ?? 'ar').startsWith('ar')
    );
    /** Channel logo with any white box removed (see stripWhiteBox). */
    readonly channelLogo = signal('');
    /** Clean same-size name badge when the subscription has no logo. */
    readonly broadcasterShort = computed(() =>
        this.broadcasterLabel()
            .replace(/sports?/gi, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 12)
    );

    /** Bundled broadcaster logo wins; subscription icon is fallback. */
    readonly bundledLogo = computed(() =>
        bundledChannelLogo(this.broadcasterLabel(), this.darkTheme())
    );
    /** Competition name always on the card, source or league table. */
    readonly leagueLabel = computed(
        () =>
            this.match().leagueName ||
            MATCH_LEAGUES.find((l) => l.id === this.match().leagueId)
                ?.nameAr ||
            ''
    );
    readonly halftime = computed(() => isHalftime(this.match()));
    readonly startsIn = computed(() =>
        startsInMinutes(this.match(), Date.now())
    );

    constructor() {
        if (typeof MutationObserver !== 'undefined') {
            const observer = new MutationObserver(() =>
                this.darkTheme.set(
                    document.body.classList.contains('dark-theme')
                )
            );
            observer.observe(document.body, {
                attributes: true,
                attributeFilter: ['class'],
            });
            this.destroyRef.onDestroy(() => observer.disconnect());
        }
        effect(() => {
            const bundled = this.bundledLogo();
            if (bundled) {
                this.channelLogo.set(
                    bundled === this.failedChannelLogo() ? '' : bundled
                );
                return;
            }
            const icon = this.channel()?.icon ?? '';
            this.channelLogo.set(
                icon === this.failedChannelLogo() ? '' : icon
            );
            if (icon)
                void stripWhiteBox(icon).then((clean) => {
                    if ((this.channel()?.icon ?? '') === icon) {
                        this.channelLogo.set(clean);
                    }
                });
        });
    }
    readonly broadcasterLabel = computed(
        () =>
            this.match().broadcaster ||
            this.channel()?.name ||
            // STRICT: never a card without a channel — Egypt Cup is
            // ON Sport, Saudi is ثمانية, even when the source is silent
            // and the subscription carries neither (name + logo only,
            // Watch hidden in the template then).
            MATCH_LEAGUES.find((l) => l.id === this.match().leagueId)
                ?.fallbackBroadcaster ||
            ''
    );

    /** STRICT: a failed channel logo becomes the name badge. */
    onChannelLogoError(): void {
        this.failedChannelLogo.set(this.channelLogo());
        this.channelLogo.set('');
    }

    onTeamLogoError(url: string): void {
        this.failedTeamLogos.update((failed) => new Set(failed).add(url));
    }

    teamName(name: string): string {
        return displayTeamName(name, this.match().leagueId, this.isArabic());
    }

    /**
     * STRICT (2026-12-30): the broadcaster logo IS the channel name;
     * only what the logo lacks is printed beside it — the number
     * (beIN Sports 4 -> "4") or variant (ON Sport MAX -> "MAX").
     * No logo, no suffix: the name badge carries the full name.
     */
    readonly broadcasterSuffix = computed(() => {
        if (!this.channelLogo()) return '';
        const label = this.broadcasterLabel();
        // STRICT (2026-12-31): the bundled ON Sport MAX/PLUS logo
        // already prints the variant — never repeat MAX beside it.
        const logoCarriesVariant = /on-sport-(max|plus)/.test(
            this.channelLogo()
        );
        const variant = logoCarriesVariant
            ? undefined
            : label.match(/\b(MAX|PLUS|PREMIUM)\b/i)?.[1];
        // STRICT (2026-12-31): a quality number is not a channel
        // number — «ON Sport 720» prints nothing beside the logo,
        // never «720» (owner screenshot).
        const cleaned = label.replace(
            /\b(480|720|1080|2160)p?\b/gi,
            ' '
        );
        const number = cleaned.match(
            /(\d{1,2})\s*(?:HD|FHD|4K|SD)?\s*$/i
        )?.[1];
        return [variant?.toUpperCase(), number].filter(Boolean).join(' ');
    });

    timeLabel(): string {
        return new Intl.DateTimeFormat(this.isArabic() ? 'ar-EG' : 'en-GB', {
            hour: 'numeric',
            minute: '2-digit',
        }).format(new Date(this.match().kickoffMs));
    }
}

/** Processed logos by source URL, shared across cards. */
const logoCache = new Map<string, Promise<string>>();

/**
 * Many subscription channel logos (beIN especially) are a dark mark on
 * a solid white box. On the dark card that reads as a white sticker,
 * so near-white pixels are made transparent on a canvas. Logos that
 * are already transparent, fail to load, or taint the canvas (CORS)
 * keep their original URL; the CSS shows them without a white box.
 */
function stripWhiteBox(url: string): Promise<string> {
    const cached = logoCache.get(url);
    if (cached) return cached;
    const job = new Promise<string>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            try {
                const scale = Math.min(1, 160 / Math.max(img.width, 1));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(img.width * scale));
                canvas.height = Math.max(1, Math.round(img.height * scale));
                const ctx = canvas.getContext('2d');
                if (!ctx) return resolve(url);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                const data = ctx.getImageData(
                    0,
                    0,
                    canvas.width,
                    canvas.height
                );
                const px = data.data;
                // Only strip when the corners really are an opaque
                // near-white box; transparent logos stay untouched.
                const corner = (x: number, y: number) => {
                    const i = (y * canvas.width + x) * 4;
                    return (
                        px[i + 3] > 200 &&
                        px[i] > 235 &&
                        px[i + 1] > 235 &&
                        px[i + 2] > 235
                    );
                };
                const w = canvas.width - 1;
                const h = canvas.height - 1;
                if (
                    !corner(0, 0) ||
                    !corner(w, 0) ||
                    !corner(0, h) ||
                    !corner(w, h)
                ) {
                    return resolve(url);
                }
                for (let i = 0; i < px.length; i += 4) {
                    const min = Math.min(px[i], px[i + 1], px[i + 2]);
                    if (min > 200) {
                        // Fade alpha as pixels approach pure white so
                        // anti-aliased edges stay clean on dark.
                        px[i + 3] = Math.round((px[i + 3] * (255 - min)) / 55);
                    }
                }
                ctx.putImageData(data, 0, 0);
                resolve(canvas.toDataURL('image/png'));
            } catch {
                resolve(url);
            }
        };
        img.onerror = () => resolve(url);
        img.src = url;
    });
    logoCache.set(url, job);
    return job;
}
