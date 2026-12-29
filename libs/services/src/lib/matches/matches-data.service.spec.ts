import { TestBed } from '@angular/core/testing';
import { XtreamCatalogFetchService } from '../xtream-catalog-fetch.service';
import {
    enrichBroadcasters,
    isMatchChannelName,
    MatchesDataService,
} from './matches-data.service';
import type { FootballMatch } from './matches';

const match = (over: Partial<FootballMatch>): FootballMatch => ({
    id: 'm1',
    leagueId: 'egy',
    kickoffMs: Date.now() + 3600_000,
    state: 'upcoming',
    minute: '',
    homeName: 'الأهلي',
    awayName: 'الزمالك',
    homeLogo: '',
    awayLogo: '',
    homeScore: null,
    awayScore: null,
    broadcaster: '',
    commentator: '',
    ...over,
});

describe('matches speed: enrichment + channel filter', () => {
    it('enriches broadcaster/commentator by team names', () => {
        const enriched = enrichBroadcasters(
            [match({})],
            [match({ broadcaster: 'ON Sport', commentator: 'معلق' })]
        );
        expect(enriched[0].broadcaster).toBe('ON Sport');
        expect(enriched[0].commentator).toBe('معلق');
    });

    it('keeps only channels that can carry a match', () => {
        expect(isMatchChannelName('beIN Sports 1 HD')).toBe(true);
        expect(isMatchChannelName('أون سبورت')).toBe(true);
        expect(isMatchChannelName('ثمانية 2')).toBe(true);
        expect(isMatchChannelName('ONTIME SPORTS MAX')).toBe(true);
        expect(isMatchChannelName('أون تايم سبورتس')).toBe(true);
        expect(isMatchChannelName('قناة أفلام عربية')).toBe(false);
        expect(isMatchChannelName('News 24')).toBe(false);
    });
});

describe('MatchesDataService sharing/cache', () => {
    let fetchMock: jest.Mock;
    let service: MatchesDataService;

    beforeEach(() => {
        const payload = {
            games: [
                {
                    id: 1,
                    sportId: 1,
                    competitionId: 552,
                    startTime: new Date(Date.now() + 3600_000).toISOString(),
                    statusGroup: 2,
                    homeCompetitor: { id: 10, name: 'الأهلي' },
                    awayCompetitor: { id: 11, name: 'الزمالك' },
                },
            ],
        };
        fetchMock = jest.fn(async (url: string) => ({
            ok: true,
            text: async () =>
                url.includes('365scores')
                    ? JSON.stringify(payload)
                    : '<html></html>',
        }));
        (window as { electron?: unknown }).electron = undefined;
        global.fetch = fetchMock as unknown as typeof fetch;
        TestBed.configureTestingModule({
            providers: [
                MatchesDataService,
                {
                    provide: XtreamCatalogFetchService,
                    useValue: { content: jest.fn(async () => []) },
                },
            ],
        });
        service = TestBed.inject(MatchesDataService);
    });

    it('shares one in-flight request and caches within TTL', async () => {
        const [a, b, c] = await Promise.all([
            service.loadDay(0),
            service.loadDay(0),
            service.loadDay(0),
        ]);
        expect(a.matches).toHaveLength(1);
        expect(b).toBe(a);
        expect(c).toBe(a);
        const callsAfterFirst = fetchMock.mock.calls.length;
        // 365 + Yallakora enrichment only; no ESPN on success.
        expect(callsAfterFirst).toBe(2);
        expect(
            fetchMock.mock.calls.some(([url]) => String(url).includes('espn'))
        ).toBe(false);
        await service.loadDay(0);
        await service.loadDay(0);
        expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
    });
});
