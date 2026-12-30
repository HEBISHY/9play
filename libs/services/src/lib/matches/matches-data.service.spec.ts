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

    it('STRICT: club spelled differently still gets its channel (beIN 5, not suggested beIN 1)', () => {
        const kickoffMs = Date.now() + 3600_000;
        const enriched = enrichBroadcasters(
            [
                match({
                    id: 'new', leagueId: 'eng', kickoffMs,
                    homeName: 'نيوكاسل يونايتد', awayName: 'نوتنجهام فورست',
                }),
                match({
                    id: 'ful', leagueId: 'eng', kickoffMs,
                    homeName: 'فولهام', awayName: 'أرسنال',
                }),
            ],
            [
                match({
                    id: 'yk1', leagueId: 'eng', kickoffMs,
                    homeName: 'نيوكاسل', awayName: 'نوتينجهام فورست',
                    broadcaster: 'beIN SPORTS 5',
                }),
                match({
                    id: 'yk2', leagueId: 'eng', kickoffMs,
                    homeName: 'فولهام', awayName: 'أرسنال',
                    broadcaster: 'beIN SPORTS 1',
                }),
            ]
        );
        expect(enriched[0].broadcaster).toBe('beIN SPORTS 5');
        expect(enriched[1].broadcaster).toBe('beIN SPORTS 1');
    });

    it('STRICT: simultaneous matches never claim the same broadcaster', () => {
        const kickoffMs = Date.now() + 3600_000;
        const enriched = enrichBroadcasters(
            [
                match({ id: 'a', leagueId: 'eng', kickoffMs, homeName: 'أرسنال', awayName: 'فولهام', broadcaster: 'beIN SPORTS 1' }),
                match({ id: 'b', leagueId: 'eng', kickoffMs, homeName: 'نيوكاسل', awayName: 'سندرلاند', broadcaster: 'beIN SPORTS 1' }),
            ],
            []
        );
        const claims = enriched.map((m) => m.broadcaster).filter(Boolean);
        expect(claims).toEqual(['beIN SPORTS 1']);
    });

    it('keeps only channels that can carry a match', () => {
        expect(isMatchChannelName('beIN Sports 1 HD')).toBe(true);
        expect(isMatchChannelName('أون سبورت')).toBe(true);
        expect(isMatchChannelName('ثمانية 2')).toBe(true);
        expect(isMatchChannelName('ONTIME SPORTS MAX')).toBe(true);
        expect(isMatchChannelName('أون تايم سبورتس')).toBe(true);
        expect(isMatchChannelName('قناة أفلام عربية')).toBe(false);
        expect(isMatchChannelName('News 24')).toBe(false);
        // STRICT: 'ssc' inside Tagesschau is not SSC.
        expect(isMatchChannelName('Tagesschau 24 [DE]')).toBe(false);
        expect(isMatchChannelName('SSC1 HD')).toBe(true);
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
        // Today + yesterday (live-after-midnight merge), 365 + Yallakora each; no ESPN.
        expect(callsAfterFirst).toBe(4);
        expect(
            fetchMock.mock.calls.some(([url]) => String(url).includes('espn'))
        ).toBe(false);
        await service.loadDay(0);
        await service.loadDay(0);
        expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
    });

    it('STRICT: yesterday 23:00 live match stays in today after midnight', async () => {
        const now = new Date();
        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        yesterday.setHours(23, 0, 0, 0);
        const fmt = (d: Date) =>
            `${String(d.getDate()).padStart(2, '0')}%2F${String(d.getMonth() + 1).padStart(2, '0')}%2F${d.getFullYear()}`;
        fetchMock.mockImplementation(async (url: string) => ({
            ok: true,
            text: async () => {
                if (!url.includes('365scores')) return '<html></html>';
                const live = url.includes(`startDate=${fmt(yesterday)}`);
                return JSON.stringify({
                    games: [
                        {
                            id: live ? 9 : 1,
                            sportId: 1,
                            competitionId: 7,
                            startTime: live
                                ? yesterday.toISOString()
                                : new Date(Date.now() + 3600_000).toISOString(),
                            statusGroup: live ? 3 : 2,
                            statusText: live ? 'الشوط الثاني' : '',
                            homeCompetitor: { id: 10, name: 'أ' },
                            awayCompetitor: { id: 11, name: 'ب' },
                        },
                    ],
                });
            },
        }));
        const result = await service.loadDay(0);
        const liveMatches = result.matches.filter((m) => m.state === 'live');
        expect(liveMatches).toHaveLength(1);
        expect(liveMatches[0].kickoffMs).toBe(yesterday.getTime());
        // No duplicate of the same match.
        expect(
            result.matches.filter((m) => m.id === liveMatches[0].id)
        ).toHaveLength(1);
    });
});
