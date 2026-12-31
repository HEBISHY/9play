import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { TranslateModule } from '@ngx-translate/core';
import { signal } from '@angular/core';
import { MatchesDataService, type FootballMatch } from '@iptvnator/services';
import { MatchesRouteComponent } from './matches-route.component';

const tomorrowMatches: FootballMatch[] = Array.from(
    { length: 5 },
    (_, i) => ({
        id: `tomorrow-${i}`,
        leagueId: i < 3 ? 'egy' : 'ksa',
        leagueName: i < 3 ? 'الدوري المصري' : 'الدوري السعودي',
        kickoffMs: Date.now() + (i + 20) * 3600_000,
        state: 'upcoming' as const,
        minute: '',
        homeName: 'أ',
        awayName: 'ب',
        homeLogo: '',
        awayLogo: '',
        homeScore: null,
        awayScore: null,
        broadcaster: '',
        commentator: '',
    })
);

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
                matches: day === 0 ? [liveMatch] : day === 1 ? tomorrowMatches : [],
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

        // STRICT: tomorrow at full strength — all matches, grouped,
        // never a top-3 teaser; and a 365Scores day strip of 15
        // chips centred on today replaces the three day buttons.
        component.setDay(0);
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        expect(component.tomorrowMatches()).toHaveLength(5);
        expect(component.tomorrowGroups()).toHaveLength(2);
        const chips = component.dayChips();
        expect(chips).toHaveLength(15);
        expect(chips[0].offset).toBe(-7);
        expect(chips[7]).toMatchObject({ offset: 0, isToday: true });
        expect(chips[14].offset).toBe(7);

        component.setDay(-1);
        await Promise.resolve();
        await Promise.resolve();
        expect(component.liveMatches()).toHaveLength(1);
        fixture.destroy();
    });
});
