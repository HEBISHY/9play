import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { TranslateModule } from '@ngx-translate/core';
import { signal } from '@angular/core';
import { MatchesDataService, type FootballMatch } from '@iptvnator/services';
import { MatchesRouteComponent } from './matches-route.component';

const tomorrowMatches: FootballMatch[] = Array.from({ length: 5 }, (_, i) => ({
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
}));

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
    it('STRICT: no day strip — distinctive title and one live-now toggle only', async () => {
        const data = {
            loadDay: jest.fn(async (day: number) => ({
                matches:
                    day === 0
                        ? [liveMatch]
                        : day >= 1
                          ? tomorrowMatches
                          : [
                                {
                                    ...liveMatch,
                                    id: `past-${day}`,
                                    state: 'finished' as const,
                                },
                            ],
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

        // STRICT (owner 2026-12-31): the top day strip is gone —
        // no day chips, no day switching at all.
        expect(
            (component as unknown as Record<string, unknown>)['dayChips']
        ).toBeUndefined();
        expect(
            (component as unknown as Record<string, unknown>)['setDay']
        ).toBeUndefined();

        // STRICT: tomorrow at full strength — all matches, grouped,
        // never a top-3 teaser.
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        expect(component.tomorrowMatches()).toHaveLength(5);
        expect(component.tomorrowGroups()).toHaveLength(2);

        // STRICT: one button activates live-now only; toggling it
        // off brings the full list back.
        expect(component.liveOnly()).toBe(false);
        component.toggleLiveOnly();
        expect(component.liveOnly()).toBe(true);
        expect(component.liveMatches()).toHaveLength(1);
        component.toggleLiveOnly();
        expect(component.liveOnly()).toBe(false);

        // STRICT (365Scores spirit, owner video 2026-12-31): one
        // continuous list — scrolling up loads previous days,
        // scrolling down loads tomorrow and beyond, each day with
        // its name, date and match count heading; a floating
        // «اليوم» button returns to today. No odds anywhere.
        await component.loadMorePast();
        await component.loadMorePast();
        expect(component.pastDays().map((d) => d.offset)).toEqual([-2, -1]);
        expect(component.pastDays()[1].matches).toHaveLength(1);
        await component.loadMoreFuture();
        await component.loadMoreFuture();
        expect(component.futureDays().map((d) => d.offset)).toEqual([2, 3]);
        expect(component.dayLabel(-1)).toContain('MATCHES.YESTERDAY');
        expect(component.dayLabel(0)).toContain('MATCHES.TODAY');
        expect(component.dayLabel(1)).toContain('MATCHES.TOMORROW');
        expect(component.todayCount()).toBe(1);
        expect(typeof component.scrollToToday).toBe('function');
        fixture.destroy();
    });
});
