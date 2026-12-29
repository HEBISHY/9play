import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppSplashComponent } from './app-splash.component';

describe('AppSplashComponent', () => {
    let fixture: ComponentFixture<AppSplashComponent>;

    const symbol = (): HTMLImageElement | null =>
        fixture.nativeElement.querySelector('.splash-symbol');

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

    it('shows the dark symbol, wordmark and byline on the dark theme', () => {
        document.body.classList.add('dark-theme');
        create();
        expect(symbol()?.getAttribute('src')).toBe(
            'assets/icons/9play-symbol-dark-theme.png'
        );
        expect(
            fixture.nativeElement.querySelector('.splash-wordmark')
                ?.textContent
        ).toContain('9PLAY');
        expect(
            fixture.nativeElement.querySelector('.splash-byline')?.textContent
        ).toContain('BY ALAA HEBISHY');
        expect(fixture.nativeElement.querySelector('video')).toBeNull();
    });

    it('shows the light symbol on the light theme', () => {
        document.body.classList.add('light-theme');
        create();
        expect(symbol()?.getAttribute('src')).toBe(
            'assets/icons/9play-symbol-light-theme.png'
        );
        expect(
            fixture.nativeElement.querySelector('.splash--light')
        ).not.toBeNull();
    });

    it('waits for the theme, then falls back if it never arrives', async () => {
        create();
        expect(symbol()).toBeNull();

        document.body.classList.add('dark-theme');
        // MutationObserver callbacks are delivered as microtasks.
        await Promise.resolve();
        fixture.detectChanges();
        expect(symbol()?.getAttribute('src')).toContain('dark');
    });

    it('leaves by itself after the entrance animation', () => {
        document.body.classList.add('dark-theme');
        create();
        jest.advanceTimersByTime(1800 + 350);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });

    it('fades out and removes itself on click', () => {
        document.body.classList.add('dark-theme');
        create();
        fixture.nativeElement.querySelector('.splash').click();
        fixture.detectChanges();
        expect(
            fixture.nativeElement.querySelector('.splash--fading')
        ).not.toBeNull();

        jest.advanceTimersByTime(350);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });

    it('skips on any key', () => {
        document.body.classList.add('dark-theme');
        create();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
        jest.advanceTimersByTime(350);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });

    it('dismisses itself if the symbol fails to load', () => {
        document.body.classList.add('light-theme');
        create();
        symbol()?.dispatchEvent(new Event('error'));
        jest.advanceTimersByTime(350);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });

    it('never blocks the app: safety timeout dismisses it', () => {
        document.body.classList.add('dark-theme');
        create();
        jest.advanceTimersByTime(800 + 1800 + 900 + 350);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('.splash')).toBeNull();
    });
});
