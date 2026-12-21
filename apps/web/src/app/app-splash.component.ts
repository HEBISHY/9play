import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    OnInit,
    signal,
    viewChild,
} from '@angular/core';

type SplashVariant = 'dark' | 'light';

/** How long to wait for the saved theme to be applied before guessing. */
const THEME_WAIT_MS = 800;
/** Hard stop: the splash must never block the app, whatever happens. */
const SAFETY_TIMEOUT_MS = 7000;
const FADE_MS = 450;

/**
 * Startup splash: the approved 9PLAY logo animation, dark or light to
 * match the active theme. Plays once, then fades away. A click, tap, or
 * any key skips it; a load/playback failure dismisses it immediately.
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
                    <video
                        #video
                        class="splash-video"
                        [src]="'assets/splash/9play-splash-' + current + '.mp4'"
                        autoplay
                        playsinline
                        preload="auto"
                        (loadedmetadata)="play()"
                        (ended)="dismiss()"
                        (error)="dismiss()"
                    ></video>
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
            /* Same vertical gradient as the dark video's background. */
            background: linear-gradient(#000c2d, #001555);
            opacity: 1;
            transition: opacity ${FADE_MS}ms ease;
        }
        .splash--light {
            /* Same vertical gradient as the light video's background. */
            background: linear-gradient(#f4f9ff, #d4eafa);
        }
        .splash--fading {
            opacity: 0;
            pointer-events: none;
        }
        .splash-video {
            width: 100%;
            height: 100%;
            object-fit: contain;
        }
    `,
})
export class AppSplashComponent implements OnInit, OnDestroy {
    readonly visible = signal(true);
    readonly fading = signal(false);
    readonly variant = signal<SplashVariant | null>(null);

    private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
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

    /** Try with sound first; if the platform blocks it, play muted. */
    play(): void {
        const video = this.video()?.nativeElement;
        if (!video || this.fading()) {
            return;
        }
        video.muted = false;
        this.attemptPlay(video)?.catch(() => {
            video.muted = true;
            this.attemptPlay(video)?.catch(() => this.dismiss());
        });
    }

    dismiss(): void {
        if (!this.visible() || this.fading()) {
            return;
        }
        this.fading.set(true);
        try {
            this.video()?.nativeElement.pause();
        } catch {
            // Nothing to pause if playback never started.
        }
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
     */
    private resolveVariant(): void {
        const applied = this.appliedVariant();
        if (applied) {
            this.variant.set(applied);
            return;
        }
        this.themeObserver = new MutationObserver(() => {
            const current = this.appliedVariant();
            if (current) {
                this.stopThemeWatch();
                this.variant.set(current);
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
                    this.variant.set(
                        this.systemPrefersDark() ? 'dark' : 'light'
                    );
                }
            }, THEME_WAIT_MS)
        );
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

    private attemptPlay(video: HTMLVideoElement): Promise<void> | undefined {
        try {
            return video.play() ?? undefined;
        } catch {
            return Promise.reject(new Error('playback failed'));
        }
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
