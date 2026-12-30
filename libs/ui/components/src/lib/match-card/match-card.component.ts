import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    arabicTeamName,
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

    readonly match = input.required<FootballMatch>();
    /** Subscription channel matched to the broadcaster, if any. */
    readonly channel = input<MatchChannel | null>(null);
    readonly showReminder = input(false);
    /** Compact stacked card for the dashboard row; wide row otherwise. */
    readonly compact = input(false);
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
        bundledChannelLogo(this.broadcasterLabel())
    );
    readonly halftime = computed(() => isHalftime(this.match()));
    readonly startsIn = computed(() =>
        startsInMinutes(this.match(), Date.now())
    );

    constructor() {
        effect(() => {
            const bundled = this.bundledLogo();
            if (bundled) {
                this.channelLogo.set(bundled);
                return;
            }
            const icon = this.channel()?.icon ?? '';
            this.channelLogo.set(icon);
            if (icon)
                void stripWhiteBox(icon).then((clean) => {
                    if ((this.channel()?.icon ?? '') === icon) {
                        this.channelLogo.set(clean);
                    }
                });
        });
    }
    /**
     * Source broadcaster first; else the suggested subscription
     * channel; else the league fallback (Egypt Cup → ON Sport,
     * Saudi league → SSC) so the card never shows no channel at
     * all. Fallback/suggestion is marked suggested in the template.
     */
    readonly broadcasterLabel = computed(
        () =>
            this.match().broadcaster ||
            this.channel()?.name ||
            MATCH_LEAGUES.find((l) => l.id === this.match().leagueId)
                ?.fallbackBroadcaster ||
            ''
    );
    readonly broadcasterSuggested = computed(
        () => !this.match().broadcaster && !!this.broadcasterLabel()
    );

    teamName(name: string): string {
        return this.isArabic() ? arabicTeamName(name) : name;
    }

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
