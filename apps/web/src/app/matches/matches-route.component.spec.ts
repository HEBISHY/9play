import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { TranslateModule } from '@ngx-translate/core';
import { signal } from '@angular/core';
import { MatchesDataService, type FootballMatch } from '@iptvnator/services';
import { MatchesRouteComponent } from './matches-route.component';

const liveMatch: FootballMatch = {
    id: 'live-1',
    leagueId: 'eng',
    kickoffMs: Date.now() - 3600_000,
    state: 'live',
    minute: "67'",
    homeName: 'أ',
    awayName: 'ب',
    homeLogo: '',
    awayLogo: '',
    homeScore: 1,
    awayScore: 0,
    broadcaster: '',
    commentator: '',
};

describe('MatchesRouteComponent live-now section', () => {
    it('STRICT: live now stays on top whatever day shortcut is selected', async () => {
        const data = {
            loadDay: jest.fn(async (day: number) => ({
                matches: day === 0 ? [liveMatch] : [],
                source: '365scores' as const,
                failed: false,
            })),
            loadChannels: jest.fn(async () => []),
        };
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), MatchesRouteComponent],
            providers: [
                { provide: Router, useValue: { navigate: jest.fn() } },
                {
                    provide: Store,
                    useValue: { selectSignal: () => signal([]) },
                },
                { provide: MatchesDataService, useValue: data },
            ],
        })
            .overrideComponent(MatchesRouteComponent, {
                set: { template: '<div></div>' },
            })
            .compileComponents();
        const fixture = TestBed.createComponent(MatchesRouteComponent);
        fixture.detectChanges();
        await Promise.resolve();
        await Promise.resolve();
        const component = fixture.componentInstance;
        expect(component.liveMatches()).toHaveLength(1);

        component.setDay(1);
        await Promise.resolve();
        await Promise.resolve();
        expect(component.day()).toBe(1);
        expect(component.liveMatches()).toHaveLength(1);

        component.setDay(-1);
        await Promise.resolve();
        await Promise.resolve();
        expect(component.liveMatches()).toHaveLength(1);
        fixture.destroy();
    });
});
