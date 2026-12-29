import {
    ChangeDetectionStrategy,
    Component,
    OnDestroy,
    OnInit,
    signal,
} from '@angular/core';

type SplashVariant = 'dark' | 'light';

/** How long to wait for the saved theme to be applied before guessing. */
const THEME_WAIT_MS = 800;
/** Approved entrance: one smooth fade-and-rise, then it leaves. */
const ANIMATION_MS = 1800;
const FADE_MS = 350;
/**
 * Hard stop: the splash must never block the app, whatever happens.
 * Covers the theme wait plus the animation, with load margin.
 */
const SAFETY_TIMEOUT_MS = THEME_WAIT_MS + ANIMATION_MS + 900;

/**
 * Startup splash: the approved 9p symbol over the 9PLAY wordmark and
 * BY ALAA HEBISHY on a clean dark (or light) ground, one smooth
 * fade-and-rise, then it fades away. A click, tap, or any key skips
 * it immediately; it never delays the app behind it.
 */
@Component({
    selector: 'app-splash',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (visible()) {
            <div
                class="splash"
                [class.splash--light]="variant() === 'light'"
                [class.splash--fading]="fading()"
                (click)="dismiss()"
                aria-hidden="true"
            >
                @if (variant(); as current) {
                    <div class="splash-lockup">
                        <img
                            class="splash-symbol"
                            [src]="
                                'assets/icons/9play-symbol-' +
                                current +
                                '-theme.png'
                            "
                            alt=""
                            draggable="false"
                            (error)="dismiss()"
                        />
                        <div class="splash-wordmark">
                            <span class="splash-nine">9</span
                            ><span class="splash-play">PLAY</span>
                        </div>
                        <div class="splash-byline">BY ALAA HEBISHY</div>
                    </div>
                }
            </div>
        }
    `,
    styles: `
        .splash {
            position: fixed;
            inset: 0;
            z-index: 100000;
            display: flex;
            align-items: center;
            justify-content: center;
            /* Clean oceanic dark with a barely-there vertical fall. */
            background: linear-gradient(180deg, #10222e 0%, #0b1a23 100%);
            opacity: 1;
            transition: opacity ${FADE_MS}ms ease;
            user-select: none;
        }
        .splash--light {
            background: linear-gradient(180deg, #f4f9fd 0%, #e8f1f8 100%);
        }
        .splash--fading {
            opacity: 0;
            pointer-events: none;
        }
        .splash-lockup {
            display: flex;
            flex-direction: column;
            align-items: center;
            animation: splash-rise ${ANIMATION_MS}ms
                cubic-bezier(0.22, 0.61, 0.36, 1) both;
        }
        .splash-symbol {
            height: min(300px, 42vh);
            width: auto;
        }
        .splash-wordmark {
            margin-top: 44px;
            font-family: var(--app-font-family, sans-serif);
            font-size: 54px;
            font-weight: 800;
            line-height: 1;
            letter-spacing: 0.01em;
        }
        .splash-nine {
            color: #ffffff;
        }
        .splash--light .splash-nine {
            color: #10222e;
        }
        .splash-play {
            color: #00aff5;
        }
        .splash-byline {
            margin-top: 26px;
            font-family: var(--app-font-family, sans-serif);
            font-size: 17px;
            font-weight: 400;
            letter-spacing: 0.42em;
            /* Optical centering against the trailing letter-spacing. */
            text-indent: 0.42em;
            color: rgba(210, 226, 238, 0.72);
        }
        .splash--light .splash-byline {
            color: rgba(16, 34, 46, 0.62);
        }
        @keyframes splash-rise {
            from {
                opacity: 0;
                transform: translateY(14px);
            }
            to {
                opacity: 1;
                transform: translateY(0);
            }
        }
    `,
})
export class AppSplashComponent implements OnInit, OnDestroy {
    readonly visible = signal(true);
    readonly fading = signal(false);
    readonly variant = signal<SplashVariant | null>(null);

    private themeObserver: MutationObserver | null = null;
    private timers: ReturnType<typeof setTimeout>[] = [];
    private readonly onKeydown = (): void => this.dismiss();

    ngOnInit(): void {
        if (this.prefersReducedMotion()) {
            this.visible.set(false);
            return;
        }
        document.addEventListener('keydown', this.onKeydown);
        this.timers.push(setTimeout(() => this.dismiss(), SAFETY_TIMEOUT_MS));
        this.resolveVariant();
    }

    ngOnDestroy(): void {
        this.cleanup();
    }

    dismiss(): void {
        if (!this.visible() || this.fading()) {
            return;
        }
        this.fading.set(true);
        this.timers.push(
            setTimeout(() => {
                this.visible.set(false);
                this.cleanup();
            }, FADE_MS)
        );
    }

    /**
     * The saved theme is applied asynchronously at startup and lands as a
     * `dark-theme` / `light-theme` class on <body>. Wait briefly for it so
     * the splash matches the app, then fall back to the system preference.
     * Once the variant shows, the entrance runs and dismisses itself.
     */
    private resolveVariant(): void {
        const applied = this.appliedVariant();
        if (applied) {
            this.show(applied);
            return;
        }
        this.themeObserver = new MutationObserver(() => {
            const current = this.appliedVariant();
            if (current) {
                this.stopThemeWatch();
                this.show(current);
            }
        });
        this.themeObserver.observe(document.body, {
            attributes: true,
            attributeFilter: ['class'],
        });
        this.timers.push(
            setTimeout(() => {
                if (!this.variant()) {
                    this.stopThemeWatch();
                    this.show(this.systemPrefersDark() ? 'dark' : 'light');
                }
            }, THEME_WAIT_MS)
        );
    }

    private show(variant: SplashVariant): void {
        if (this.variant() || this.fading()) {
            return;
        }
        this.variant.set(variant);
        this.timers.push(setTimeout(() => this.dismiss(), ANIMATION_MS));
    }

    private appliedVariant(): SplashVariant | null {
        if (document.body.classList.contains('dark-theme')) {
            return 'dark';
        }
        if (document.body.classList.contains('light-theme')) {
            return 'light';
        }
        return null;
    }

    private systemPrefersDark(): boolean {
        return (
            typeof window !== 'undefined' &&
            'matchMedia' in window &&
            window.matchMedia('(prefers-color-scheme: dark)').matches
        );
    }

    private prefersReducedMotion(): boolean {
        return (
            typeof window !== 'undefined' &&
            'matchMedia' in window &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
    }

    private stopThemeWatch(): void {
        this.themeObserver?.disconnect();
        this.themeObserver = null;
    }

    private cleanup(): void {
        document.removeEventListener('keydown', this.onKeydown);
        this.stopThemeWatch();
        for (const timer of this.timers) {
            clearTimeout(timer);
        }
        this.timers = [];
    }
}
