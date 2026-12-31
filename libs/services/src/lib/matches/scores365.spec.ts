import { matchDayWindow } from './matches';
import { parseScores365Games, scores365GamesUrl } from './scores365';

describe('365scores parser', () => {
    const window = matchDayWindow(1, new Date(2026, 11, 28, 12).getTime());

    it('builds the games URL for a day', () => {
        expect(scores365GamesUrl('2026-12-29')).toContain(
            'startDate=29%2F12%2F2026'
        );
        // Approved leagues only — the unfiltered feed is ~40x larger.
        expect(scores365GamesUrl('2026-12-29')).toContain('competitions=');
        expect(scores365GamesUrl('2026-12-29')).toContain('553');
        expect(scores365GamesUrl('2026-12-29')).toContain('624');
    });

    it('keeps approved football leagues with Arabic names and logos', () => {
        const payload = {
            games: [
                {
                    id: 1,
                    sportId: 1,
                    competitionId: 552,
                    startTime: '2026-12-29T18:00:00+03:00',
                    statusGroup: 2,
                    homeCompetitor: { id: 10, name: 'الأهلي', score: -1, imageVersion: 3 },
                    awayCompetitor: { id: 11, name: 'الزمالك', score: -1, imageVersion: 2 },
                },
                {
                    id: 2,
                    sportId: 2,
                    competitionId: 552,
                    startTime: '2026-12-29T18:00:00+03:00',
                    statusGroup: 2,
                    homeCompetitor: { id: 12, name: 'سلة أ', score: -1 },
                    awayCompetitor: { id: 13, name: 'سلة ب', score: -1 },
                },
                {
                    id: 3,
                    sportId: 1,
                    competitionId: 9999,
                    startTime: '2026-12-29T18:00:00+03:00',
                    statusGroup: 1,
                    gameTime: 67,
                    homeCompetitor: { id: 14, name: 'أ', score: 2 },
                    awayCompetitor: { id: 15, name: 'ب', score: 1 },
                },
            ],
        };
        const matches = parseScores365Games(payload, window);
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({
            leagueId: 'egy',
            homeName: 'الأهلي',
            awayName: 'الزمالك',
            state: 'upcoming',
            homeScore: null,
        });
        expect(matches[0].homeLogo).toContain('/Competitors/10');
    });

    it('reads live, halftime and stoppage time from the real feed shape', () => {
        const game = (id: number, extra: object) => ({
            id,
            sportId: 1,
            competitionId: 552,
            startTime: '2026-12-29T21:00:00+03:00',
            homeCompetitor: { id: 10, name: 'زد', score: 1 },
            awayCompetitor: { id: 11, name: 'سموحة', score: 0 },
            ...extra,
        });
        const matches = parseScores365Games(
            {
                games: [
                    // Verified live 2026-12-29: statusGroup 3 is live.
                    game(1, {
                        statusGroup: 3,
                        statusText: 'الشوط الأول',
                        gameTime: 34,
                        gameTimeDisplay: "34'",
                    }),
                    game(2, {
                        statusGroup: 3,
                        statusText: 'استراحة',
                        gameTime: 45,
                        gameTimeDisplay: "45'",
                    }),
                    game(3, {
                        statusGroup: 3,
                        statusText: 'الشوط الثاني',
                        gameTime: 93,
                        gameTimeDisplay: "90'+3'",
                    }),
                    game(4, { statusGroup: 4, statusText: 'انتهت' }),
                ],
            },
            matchDayWindow(1, new Date(2026, 11, 28, 12).getTime())
        );
        expect(matches.map((m) => m.state)).toEqual([
            'live',
            'live',
            'live',
            'finished',
        ]);
        expect(matches[0].minute).toBe("34'");
        expect(matches[1].statusText).toBe('استراحة');
        expect(matches[2].minute).toBe("90+3'");
    });

    it('STRICT: Egyptian team in CAF joins, others do not flood', () => {
        const game = (id: number, home: string, away: string) => ({
            id, sportId: 1, competitionId: 624,
            startTime: '2026-12-29T21:00:00+03:00', statusGroup: 2,
            homeCompetitor: { id: 1, name: home, score: -1 },
            awayCompetitor: { id: 2, name: away, score: -1 },
        });
        const matches = parseScores365Games(
            {
                competitions: [{ id: 624, name: 'دوري أبطال أفريقيا' }],
                games: [game(1, 'الأهلي', 'الترجي'), game(2, 'الترجي', 'صن داونز')],
            },
            window
        );
        expect(matches).toHaveLength(1);
        expect(matches[0].leagueName).toBe('دوري أبطال أفريقيا');
    });

    it('STRICT: Arab team in AFC joins, others do not flood', () => {
        const game = (id: number, home: string, away: string) => ({
            id, sportId: 1, competitionId: 623,
            startTime: '2026-12-29T21:00:00+03:00', statusGroup: 2,
            homeCompetitor: { id: 1, name: home, score: -1 },
            awayCompetitor: { id: 2, name: away, score: -1 },
        });
        const matches = parseScores365Games(
            {
                competitions: [{ id: 623, name: 'دوري أبطال آسيا للنخبة' }],
                games: [game(1, 'الهلال', 'بيرسبوليس'), game(2, 'بيرسبوليس', 'كاواساكي')],
            },
            window
        );
        expect(matches).toHaveLength(1);
        expect(matches[0].leagueName).toBe('دوري أبطال آسيا للنخبة');
    });

    it('STRICT: finished after extra time is never still live', () => {
        const payload = { games: [{
            id: 9, sportId: 1, competitionId: 553,
            startTime: '2026-12-29T16:00:00+03:00',
            statusGroup: 4, statusText: 'انتهت بعد الوقت الإضافي',
            gameTimeDisplay: "120'",
            homeCompetitor: { id: 1, name: 'البنك الأهلي', score: 1 },
            awayCompetitor: { id: 2, name: 'بيراميدز', score: 0 },
        }]};
        expect(parseScores365Games(payload, window)[0].state).toBe('finished');
    });
});
