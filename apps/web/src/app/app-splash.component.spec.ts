import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppSplashComponent } from './app-splash.component';

describe('AppSplashComponent', () => {
    let fixture: ComponentFixture<AppSplashComponent>;

    const video = (): HTMLVideoElement | null =>
        fixture.nativeElement.querySelector('video');

    const create = (): void => {
        fixture = TestBed.createComponent(AppSplashComponent);
        fixture.detectChanges();
    };

    beforeEach(async () => {
        jest.useFakeTimers();
        document.body.className = '';
        await TestBed.configureTestingModule({
            imports: [AppSplashComponent],
        }).compileComponents();
    });

    afterEach(() => {
        fixture?.destroy();
        jest.useRealTimers();
        document.body.className = '';
        jest.restoreAllMocks();
    });

    it('plays the dark animation when the dark theme is applied', () => {
        document.body.classList.add('dark-theme');
        create();
        expect(video()?.getAttribute('src')).toBe(
            'assets/splash/9play-splash-dark.mp4'
        );
    });

    it('plays the light animation when the light theme is applied', () => {
        document.body.classList.add('light-theme');
        create();
        expect(video()?.getAttribute('src')).toBe(
            'assets/splash/9play-splash-light.mp4'
        );
    });

    it('waits for the theme, then falls back if it never arrives', async () => {
        create();
        expect(video()).toBeNull();

        document.body.classList.add('dark-theme');
        // MutationObserver callbacks are delivered as microtasks.
        await Promise.resolve();
        fixture.detectChanges();
        expect(video()?.getAttribute('src')).toContain('dark');
    });

    it('fades out and removes itself on click', () => {
        document.body.classList.add('dark-theme');
        create();
        fixture.nativeElement.querySelector('.splash').click();
        fixture.detectChanges();
        expect(
            fixture.nativeElement.querySelector('.splash--fading')
        ).not.toBeNull();

        jest.advanceTimersByTime(450);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });

    it('skips on any key and on video error', () => {
        document.body.classList.add('dark-theme');
        create();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
        jest.advanceTimersByTime(450);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });

    it('dismisses itself if the video fails to load', () => {
        document.body.classList.add('light-theme');
        create();
        video()?.dispatchEvent(new Event('error'));
        jest.advanceTimersByTime(450);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });

    it('falls back to muted playback when sound autoplay is blocked', async () => {
        const play = jest
            .spyOn(HTMLMediaElement.prototype, 'play')
            .mockRejectedValueOnce(new Error('blocked'))
            .mockResolvedValue(undefined);
        document.body.classList.add('dark-theme');
        create();

        video()?.dispatchEvent(new Event('loadedmetadata'));
        await Promise.resolve();
        await Promise.resolve();

        expect(play).toHaveBeenCalledTimes(2);
        expect(video()?.muted).toBe(true);
        expect(fixture.componentInstance.visible()).toBe(true);
    });

    it('never blocks the app: safety timeout dismisses it', () => {
        document.body.classList.add('dark-theme');
        create();
        jest.advanceTimersByTime(7000 + 450);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });
});
