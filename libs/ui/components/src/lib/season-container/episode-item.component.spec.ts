import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatMenuModule } from '@angular/material/menu';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import {
    PlaybackPositionData,
    XtreamSerieEpisode,
} from '@iptvnator/shared/interfaces';
import {
    EpisodeItemComponent,
    episodePosterCropPosition,
} from './episode-item.component';
import { SeasonDownloadPresenter } from './season-download-presenter';

const episode = (info: Record<string, unknown> = {}): XtreamSerieEpisode =>
    ({
        id: '101',
        episode_num: 3,
        title: 'Episode 3',
        container_extension: 'mp4',
        info: { plot: 'A plot', duration_secs: 2760, ...info },
        custom_sid: '',
        added: '',
        season: 1,
        direct_source: '',
    }) as XtreamSerieEpisode;

const position = (positionSeconds: number): PlaybackPositionData => ({
    contentXtreamId: 101,
    contentType: 'episode',
    positionSeconds,
    durationSeconds: 2760,
});

describe('EpisodeItemComponent', () => {
    let fixture: ComponentFixture<EpisodeItemComponent>;
    const el = () => fixture.nativeElement as HTMLElement;
    const q = (selector: string) => el().querySelector(selector);

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [
                EpisodeItemComponent,
                NoopAnimationsModule,
                TranslateModule.forRoot(),
            ],
            providers: [
                {
                    provide: SeasonDownloadPresenter,
                    useValue: { presentationVisible: () => false },
                },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(EpisodeItemComponent);
        fixture.componentRef.setInput('episode', episode());
    });

    it('renders an unstarted list row: number, runtime, empty progress track', () => {
        fixture.detectChanges();

        expect(el().classList).toContain('episode-list-item');
        expect(q('.episode-item__number')?.textContent?.trim()).toBe('3');
        expect(q('.episode-item__meta')?.textContent).toContain(
            'PORTALS.DETAIL.DURATION_MINUTES'
        );
        expect(q('.episode-item__badge')).toBeNull();
        // The track is always there; untouched means an empty fill and
        // no percent label. No artwork: the placeholder tile keeps the
        // 16:9 shape with the play disc on it.
        expect(
            (q('.episode-item__progress i') as HTMLElement).style.width
        ).toBe('0%');
        expect(q('[data-testid="episode-progress-percent"]')).toBeNull();
        expect(q('.episode-item__thumb--placeholder')).not.toBeNull();
        expect(q('.episode-item__thumb-number')?.textContent?.trim()).toBe('3');
        expect(q('.episode-item__play-disc')).not.toBeNull();
        expect(q('[data-testid="episode-watched-toggle"]')).not.toBeNull();
    });

    it('shows the bar and the time left for a started episode', () => {
        fixture.componentRef.setInput('position', position(900));
        fixture.detectChanges();

        expect(el().classList).toContain('episode-item--in-progress');
        expect(
            (q('.episode-item__progress i') as HTMLElement).style.width
        ).toBe('33%');
        expect(q('.episode-item__meta')?.textContent).toContain(
            'WORKSPACE.DASHBOARD.REMAINING_MINUTES'
        );
        expect(
            q('[data-testid="episode-progress-percent"]')?.textContent?.trim()
        ).toBe('33%');
        expect(q('.episode-item__badge')).toBeNull();
    });

    it('marks a watched episode with the badge and a full watched bar', () => {
        fixture.componentRef.setInput('position', position(2700));
        fixture.detectChanges();

        expect(el().classList).toContain('episode-item--watched');
        expect(q('[data-testid="episode-watched-badge"]')).not.toBeNull();
        const bar = q('[data-testid="episode-progress"]');
        expect(bar?.classList).toContain('episode-item__progress--watched');
        expect((bar?.querySelector('i') as HTMLElement).style.width).toBe(
            '98%'
        );
        expect(
            q('[data-testid="episode-progress-percent"]')?.textContent?.trim()
        ).toBe('98%');
        const toggle = q('[data-testid="episode-watched-toggle"]');
        expect(toggle?.getAttribute('aria-pressed')).toBe('true');
        expect(toggle?.classList).toContain(
            'episode-item__watched-toggle--watched'
        );
    });

    it('plays from the stretched target, but not while launching', () => {
        const played = jest.fn();
        fixture.componentInstance.played.subscribe(played);
        fixture.detectChanges();

        const target = q('[data-testid="episode-play-target"]') as HTMLElement;
        expect(target.tagName).toBe('BUTTON');
        target.click();
        expect(played).toHaveBeenCalledTimes(1);

        fixture.componentRef.setInput('launching', true);
        fixture.detectChanges();
        target.click();
        expect(played).toHaveBeenCalledTimes(1);
        expect(target.getAttribute('aria-disabled')).toBe('true');
    });

    it('names the playing episode with a now-playing chip beside its title', () => {
        fixture.detectChanges();
        expect(q('[data-testid="episode-now-playing"]')).toBeNull();

        fixture.componentRef.setInput('playing', true);
        fixture.detectChanges();

        expect(el().classList).toContain('episode-item--playing');
        const chip = q('[data-testid="episode-now-playing"]');
        expect(chip).not.toBeNull();
        expect(chip?.textContent).toContain('PORTALS.DETAIL.NOW_PLAYING');
        expect(chip?.closest('.episode-item__title-row')).not.toBeNull();
    });

    it('emits the watched toggle without playing', () => {
        const played = jest.fn();
        const toggled = jest.fn();
        fixture.componentInstance.played.subscribe(played);
        fixture.componentInstance.watchedToggled.subscribe(toggled);
        fixture.detectChanges();

        (q('[data-testid="episode-watched-toggle"]') as HTMLElement).click();

        expect(toggled).toHaveBeenCalledTimes(1);
        expect(played).not.toHaveBeenCalled();
    });

    it('keeps the actions in the DOM for every row (reserved slot)', () => {
        fixture.detectChanges();
        expect(q('.episode-item__actions')).not.toBeNull();
        expect(q('[data-testid="episode-more-button"]')).not.toBeNull();
    });

    it('renders a grid card with a number chip instead of the number column', () => {
        fixture.componentRef.setInput('layout', 'grid');
        fixture.detectChanges();

        expect(el().classList).toContain('episode-card');
        expect(q('.episode-item__number')).toBeNull();
        expect(q('.episode-item__chip')?.textContent?.trim()).toBe('3');
    });

    it('crops the repeated poster when the season has no distinct stills', () => {
        fixture.componentRef.setInput(
            'episode',
            episode({ movie_image: 'poster.jpg' })
        );
        fixture.componentRef.setInput('showStill', false);
        fixture.detectChanges();

        const img = q(
            '[data-testid="episode-poster-fallback"]'
        ) as HTMLImageElement;
        expect(img).not.toBeNull();
        expect(img.getAttribute('src')).toBe('poster.jpg');
        // Episode 3 gets its own crop window of the poster.
        expect(img.style.objectPosition).toBe('62% 58%');
        expect(q('.episode-item__thumb--poster')).not.toBeNull();
    });

    it('crops the series poster into an episode with no image at all', () => {
        fixture.componentRef.setInput('showStill', false);
        fixture.componentRef.setInput(
            'posterUrl',
            'https://img.test/series-poster.jpg'
        );
        fixture.detectChanges();

        const img = q(
            '[data-testid="episode-poster-fallback"]'
        ) as HTMLImageElement;
        expect(img.getAttribute('src')).toBe(
            'https://img.test/series-poster.jpg'
        );
        expect(img.style.objectPosition).toBe(episodePosterCropPosition(3));
    });

    it('gives neighbouring episodes different poster crops', () => {
        const positions = [1, 2, 3, 4].map(episodePosterCropPosition);
        expect(new Set(positions).size).toBe(4);
        expect(episodePosterCropPosition(5)).toBe(positions[0]);
        expect(episodePosterCropPosition(0)).toBe(positions[0]);
    });

    it('falls back to the poster crop when the still itself fails', async () => {
        fixture.componentRef.setInput(
            'episode',
            episode({ movie_image: 'broken-still.jpg' })
        );
        fixture.componentRef.setInput('posterUrl', 'poster.jpg');
        fixture.detectChanges();
        q('.episode-item__thumb img')?.dispatchEvent(new Event('error'));
        await Promise.resolve();
        await Promise.resolve();
        fixture.detectChanges();

        const img = q(
            '[data-testid="episode-poster-fallback"]'
        ) as HTMLImageElement;
        expect(img?.getAttribute('src')).toBe('poster.jpg');
    });

    it('leaves a failed still out', async () => {
        fixture.componentRef.setInput(
            'episode',
            episode({ movie_image: 'broken.jpg' })
        );
        fixture.detectChanges();
        q('.episode-item__thumb img')?.dispatchEvent(new Event('error'));
        // The main-process fetch is tried first; it cannot help a
        // relative path, so the still then leaves.
        await Promise.resolve();
        await Promise.resolve();
        fixture.detectChanges();

        expect(q('.episode-item__thumb img')).toBeNull();
        expect(q('.episode-item__thumb--placeholder')).not.toBeNull();
        expect(q('[data-testid="episode-progress"]')).not.toBeNull();
    });

    it('restores a refused still via the main-process fetch, normalized', async () => {
        const dataUrl = 'data:image/jpeg;base64,AAAA';
        const fetchArtworkImage = jest.fn().mockResolvedValue(dataUrl);
        const originalElectron = window.electron;
        window.electron = { fetchArtworkImage } as never;
        try {
            fixture.componentRef.setInput(
                'episode',
                episode({
                    movie_image: '//images.example.test/stills/e3.jpg',
                })
            );
            fixture.detectChanges();
            const img = () =>
                q('.episode-item__thumb img') as HTMLImageElement | null;
            expect(img()?.getAttribute('src')).toBe(
                'https://images.example.test/stills/e3.jpg'
            );

            img()?.dispatchEvent(new Event('error'));
            await Promise.resolve();
            await Promise.resolve();
            fixture.detectChanges();

            expect(fetchArtworkImage).toHaveBeenCalledWith(
                'https://images.example.test/stills/e3.jpg'
            );
            expect(img()?.getAttribute('src')).toBe(dataUrl);
        } finally {
            window.electron = originalElectron;
        }
    });

    it('cleans a provider title that repeats the series and code, with a literal undefined', () => {
        fixture.componentRef.setInput('seriesTitle', 'Harbor Lights');
        fixture.componentRef.setInput('episode', {
            ...episode(),
            title: 'Harbor Lights S01E03 undefined',
        });
        fixture.detectChanges();

        expect(q('.episode-item__title')?.textContent?.trim()).toBe(
            'PORTALS.DETAIL.EPISODE_NUMBER'
        );
        expect(el().textContent).not.toContain('undefined');
    });

    it('keeps the editorial episode name behind the decorations', () => {
        fixture.componentRef.setInput('seriesTitle', 'Harbor Lights');
        fixture.componentRef.setInput('episode', {
            ...episode(),
            title: 'Harbor Lights - S01E03 - The Storm',
        });
        fixture.detectChanges();

        expect(q('.episode-item__title')?.textContent?.trim()).toBe(
            'The Storm'
        );
    });
    describe('episode without a still or plot', () => {
        beforeEach(() => {
            fixture.componentRef.setInput(
                'episode',
                episode({ plot: '', movie_image: '' })
            );
            fixture.componentRef.setInput('showStill', false);
            fixture.componentRef.setInput('posterUrl', 'poster.jpg');
        });

        it('renders the same unified row: thumbnail, play, toggle, progress', () => {
            fixture.detectChanges();

            expect(q('.episode-item__thumb')).not.toBeNull();
            expect(q('[data-testid="episode-poster-fallback"]')).not.toBeNull();
            expect(q('.episode-item__description')).toBeNull();
            expect(q('.episode-item__number')?.textContent?.trim()).toBe('3');
            expect(q('.episode-item__play-disc')).not.toBeNull();
            expect(q('[data-testid="episode-watched-toggle"]')).not.toBeNull();
            expect(q('[data-testid="episode-more-button"]')).not.toBeNull();
            expect(
                (q('.episode-item__progress i') as HTMLElement).style.width
            ).toBe('0%');
        });

        it('puts the watched badge on the thumbnail, with its full bar', () => {
            fixture.componentRef.setInput('position', position(2760));
            fixture.detectChanges();

            expect(
                q('.episode-item__thumb [data-testid="episode-watched-badge"]')
            ).not.toBeNull();
            const bar = q('[data-testid="episode-progress"]');
            expect(bar?.classList).toContain('episode-item__progress--watched');
            expect((bar?.querySelector('i') as HTMLElement).style.width).toBe(
                '100%'
            );
        });

        it('shows the cyan share and percent for a started episode', () => {
            fixture.componentRef.setInput('position', position(900));
            fixture.detectChanges();

            expect(
                (q('.episode-item__progress i') as HTMLElement).style.width
            ).toBe('33%');
            expect(
                q(
                    '[data-testid="episode-progress-percent"]'
                )?.textContent?.trim()
            ).toBe('33%');
            expect(q('[data-testid="episode-watched-badge"]')).toBeNull();
        });

        it('shows the start spinner in the play disc while launching', () => {
            fixture.componentRef.setInput('launching', true);
            fixture.detectChanges();

            expect(
                q('.episode-item__play-disc mat-progress-spinner')
            ).not.toBeNull();
            expect(q('.episode-item__number')?.textContent?.trim()).toBe('3');
        });
    });
});

@Component({
    imports: [EpisodeItemComponent, MatMenuModule],
    template: `
        <app-episode-item
            [episode]="episode"
            [showWatchedToggle]="false"
            [showInfoAction]="false"
            numberLabel="?"
            [moreMenu]="hostMenu"
        >
            <span episodeItemMeta class="host-meta">1.2 GB</span>
            <button episodeItemActions type="button" class="host-action">
                play
            </button>
            <mat-menu episodeItemMenu #hostMenu="matMenu">
                <button mat-menu-item class="host-menu-item">Reveal</button>
            </mat-menu>
        </app-episode-item>
    `,
})
class OfflineHostComponent {
    readonly episode = episode();
}

describe('EpisodeItemComponent hosted outside the season container', () => {
    let fixture: ComponentFixture<OfflineHostComponent>;
    const q = (selector: string) =>
        (fixture.nativeElement as HTMLElement).querySelector(selector);

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [
                OfflineHostComponent,
                NoopAnimationsModule,
                TranslateModule.forRoot(),
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(OfflineHostComponent);
        fixture.detectChanges();
    });

    it('works without a download presenter and hides the watch actions', () => {
        expect(q('[data-testid="episode-watched-toggle"]')).toBeNull();
        expect(q('.download-btn')).toBeNull();
        expect(q('.episode-item__number')?.textContent?.trim()).toBe('?');
        expect(
            q('[data-testid="episode-play-target"]')?.getAttribute('aria-label')
        ).toBe('XTREAM.PLAY_EPISODE: Episode 3');
    });

    it('projects facts after the meta and actions before the menu button', () => {
        expect(q('.episode-item__title-row .host-meta')?.textContent).toBe(
            '1.2 GB'
        );
        const actions = q('.episode-item__actions');
        expect(actions?.firstElementChild?.classList).toContain('host-action');
        expect(
            actions
                ?.querySelector('.host-action')
                ?.nextElementSibling?.getAttribute('data-testid')
        ).toBe('episode-more-button');
    });

    it('opens the host menu instead of the built-in one', async () => {
        (q('[data-testid="episode-more-button"]') as HTMLElement).click();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(document.querySelector('.host-menu-item')).not.toBeNull();
        expect(
            document.querySelector('[data-testid="episode-info-button"]')
        ).toBeNull();
    });
});
