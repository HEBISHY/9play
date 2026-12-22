import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { SeasonDownloadCoordinator } from '@iptvnator/portal/shared/data-access';
import { XtreamSerieEpisode } from '@iptvnator/shared/interfaces';
import { DownloadsService } from '@iptvnator/services';
import { SeasonContainerComponent } from './season-container.component';

// Loading skeletons and the one unified episode row of the season
// container, decided from the episode data (see episode-meta-state.util.ts).

const SERIES_POSTER = 'https://img.test/series.jpg';

function createEpisode(
    id: number,
    info: Record<string, unknown> = {}
): XtreamSerieEpisode {
    return {
        id: String(id),
        episode_num: id,
        title: `Episode ${id}`,
        container_extension: 'mp4',
        info,
        custom_sid: '',
        added: '',
        season: 1,
        direct_source: '',
    } as XtreamSerieEpisode;
}

/** A Stalker-like season: every "still" is the series poster, no plots. */
const undescribedSeason = () => ({
    '1': [1, 2, 3].map((id) =>
        createEpisode(id, { movie_image: SERIES_POSTER })
    ),
});

describe('SeasonContainerComponent metadata state', () => {
    let fixture: ComponentFixture<SeasonContainerComponent>;
    let component: SeasonContainerComponent;

    const setRequiredInputs = (
        seasons: Record<string, XtreamSerieEpisode[]>
    ) => {
        fixture.componentRef.setInput('seasons', seasons);
        fixture.componentRef.setInput('seriesId', 20);
        fixture.componentRef.setInput('playlistId', 'playlist-1');
    };
    const all = (selector: string): HTMLElement[] =>
        Array.from(fixture.nativeElement.querySelectorAll(selector));

    beforeEach(async () => {
        localStorage.clear();
        await TestBed.configureTestingModule({
            imports: [
                NoopAnimationsModule,
                SeasonContainerComponent,
                TranslateModule.forRoot(),
            ],
            providers: [
                {
                    provide: DownloadsService,
                    useValue: {
                        isAvailable: signal(false),
                        hasAuthoritativeDownloadList: signal(false),
                        hasLoadedDownloads: signal(false),
                        downloads: signal([]),
                    },
                },
                { provide: MatDialog, useValue: { open: jest.fn() } },
                SeasonDownloadCoordinator,
                { provide: MatSnackBar, useValue: { open: jest.fn() } },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(SeasonContainerComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('seriesPosterUrl', SERIES_POSTER);
    });

    afterEach(() => localStorage.clear());

    it('renders the unified rows with poster crops when no still or plot exists', () => {
        setRequiredInputs(undescribedSeason());
        fixture.detectChanges();

        expect(component.metaState()).toBe('full');
        expect(all('app-episode-item')).toHaveLength(3);
        expect(all('.episode-item__thumb')).toHaveLength(3);
        const crops = all('[data-testid="episode-poster-fallback"]');
        expect(crops).toHaveLength(3);
        // Each episode crops a different slice of the series poster.
        expect(
            new Set(
                crops.map(
                    (img) => (img as HTMLImageElement).style.objectPosition
                )
            ).size
        ).toBe(3);
        expect(all('.episode-item__play-disc')).toHaveLength(3);
        expect(all('[data-testid="episode-progress"]')).toHaveLength(3);
        expect(all('[data-testid="episode-watched-toggle"]')).toHaveLength(3);
        expect(all('mat-button-toggle-group')).toHaveLength(1);
        expect(all('.play-random-episode')).toHaveLength(1);
    });

    it('honours the saved grid view even without stills or plots', () => {
        component.setViewMode('grid');
        setRequiredInputs(undescribedSeason());
        fixture.detectChanges();

        expect(all('.episodes-grid')).toHaveLength(1);
        expect(all('app-episode-item.episode-card')).toHaveLength(3);
        expect(all('.episode-item__thumb')).toHaveLength(3);
    });

    it('treats a still that repeats the season cover as missing', () => {
        fixture.componentRef.setInput('seasonPosters', {
            '1': 'https://img.test/season-1.jpg',
        });
        setRequiredInputs({
            '1': [
                createEpisode(1, {
                    movie_image: 'https://img.test/season-1.jpg',
                }),
                createEpisode(2, { movie_image: SERIES_POSTER }),
            ],
        });
        fixture.detectChanges();

        expect(component.metaState()).toBe('full');
        // The season cover is the poster cropped into both rows.
        const crops = all(
            '[data-testid="episode-poster-fallback"]'
        ) as HTMLImageElement[];
        expect(crops.map((img) => img.getAttribute('src'))).toEqual([
            'https://img.test/season-1.jpg',
            'https://img.test/season-1.jpg',
        ]);
    });

    it('keeps full rows with a poster crop when only some stills are missing', () => {
        setRequiredInputs({
            '1': [
                createEpisode(1, { movie_image: 'https://img.test/e1.jpg' }),
                createEpisode(2, { movie_image: SERIES_POSTER }),
            ],
        });
        fixture.detectChanges();

        expect(component.metaState()).toBe('full');
        expect(all('.episode-item__thumb')).toHaveLength(2);
        expect(all('.episode-item__thumb--poster')).toHaveLength(1);
        expect(all('.view-toggle')).toHaveLength(1);
    });

    it('keeps full rows and the grid toggle for a lone episode still', () => {
        // No plots, one genuine still among three episodes: the UI contract
        // keeps full rows when only some stills are missing.
        setRequiredInputs({
            '1': [
                createEpisode(1, { movie_image: 'https://img.test/e1.jpg' }),
                createEpisode(2),
                createEpisode(3),
            ],
        });
        fixture.detectChanges();

        expect(component.metaState()).toBe('full');
        expect(all('.episode-item__thumb')).toHaveLength(3);
        expect(all('.episode-item__thumb--poster')).toHaveLength(2);
        expect(all('.view-toggle')).toHaveLength(1);
    });

    it('renders a season the provider already describes at once, metadata or not', () => {
        fixture.componentRef.setInput('metadataLoading', true);
        setRequiredInputs({
            '1': [1, 2].map((id) =>
                createEpisode(id, {
                    plot: `Plot ${id}`,
                    movie_image: `https://img.test/e${id}.jpg`,
                })
            ),
        });
        fixture.detectChanges();

        expect(component.metaState()).toBe('full');
        expect(all('[data-testid="episode-skeleton"]')).toHaveLength(0);
        expect(all('app-episode-item')).toHaveLength(2);
    });

    it('shows one skeleton row per episode while the metadata loads, then the rows', () => {
        fixture.componentRef.setInput('metadataLoading', true);
        setRequiredInputs(undescribedSeason());
        fixture.detectChanges();

        // Not settled from the provider list alone.
        expect(component.metaState()).toBe('loading');
        expect(all('[data-testid="episode-skeleton"]')).toHaveLength(3);
        expect(all('app-episode-item')).toHaveLength(0);

        fixture.componentRef.setInput('seasons', {
            '1': [1, 2, 3].map((id) =>
                createEpisode(id, {
                    plot: `Plot ${id}`,
                    movie_image: `https://img.test/e${id}.jpg`,
                })
            ),
        });
        fixture.componentRef.setInput('metadataLoading', false);
        fixture.detectChanges();

        expect(component.metaState()).toBe('full');
        expect(all('[data-testid="episode-skeleton"]')).toHaveLength(0);
        expect(all('app-episode-item')).toHaveLength(3);
        expect(all('.episode-item__thumb--poster')).toHaveLength(0);
    });

    it('renders unified poster-crop rows after the metadata answered with nothing', () => {
        fixture.componentRef.setInput('metadataLoading', true);
        setRequiredInputs(undescribedSeason());
        fixture.detectChanges();
        expect(component.metaState()).toBe('loading');

        fixture.componentRef.setInput('metadataLoading', false);
        fixture.detectChanges();
        expect(component.metaState()).toBe('full');
        expect(all('.episode-item__thumb')).toHaveLength(3);
    });

    it('reserves the action row only in skeleton list rows', () => {
        fixture.componentRef.setInput('metadataLoading', true);
        setRequiredInputs(undescribedSeason());
        fixture.detectChanges();

        expect(all('.episode-skeleton__actions')).toHaveLength(3);

        component.setViewMode('grid');
        fixture.detectChanges();
        expect(all('.episode-skeleton__actions')).toHaveLength(0);
    });

    it('follows the saved grid view with skeleton cards', () => {
        component.setViewMode('grid');
        fixture.componentRef.setInput('metadataLoading', true);
        setRequiredInputs(undescribedSeason());
        fixture.detectChanges();

        expect(all('app-episode-skeleton.episodes-grid')).toHaveLength(1);
        expect(all('.episode-skeleton--card')).toHaveLength(3);
    });
    it('shows an empty season instead of skeletons while metadata is pending', () => {
        // A host never enriches (and so never settles) a season without
        // episodes: its pending flag would otherwise hold skeletons forever.
        fixture.componentRef.setInput('metadataLoading', true);
        setRequiredInputs({ '1': [] });
        fixture.detectChanges();

        expect(component.metaState()).not.toBe('loading');
        expect(all('[data-testid="episode-skeleton"]')).toHaveLength(0);
        expect(fixture.nativeElement.textContent).toContain(
            'PORTALS.SEASON_EMPTY'
        );
    });

    it('stops waiting for metadata after the cap and renders the provider rows', () => {
        jest.useFakeTimers();
        try {
            fixture.componentRef.setInput('metadataLoading', true);
            setRequiredInputs(undescribedSeason());
            fixture.detectChanges();
            expect(component.metaState()).toBe('loading');

            jest.advanceTimersByTime(3999);
            fixture.detectChanges();
            expect(component.metaState()).toBe('loading');

            jest.advanceTimersByTime(1);
            fixture.detectChanges();
            expect(component.metaState()).toBe('full');
            expect(all('[data-testid="episode-skeleton"]')).toHaveLength(0);
            expect(all('.episode-item')).toHaveLength(3);
        } finally {
            jest.useRealTimers();
        }
    });
});
