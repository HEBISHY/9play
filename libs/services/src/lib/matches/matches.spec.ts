import {
    arabicTeamName,
    espnDatesParam,
    groupMatches,
    MATCH_LEAGUES,
    matchDayWindow,
    parseApiFootballFixtures,
    parseEspnScoreboard,
    reminderDue,
    suggestChannel,
    type FootballMatch,
} from './matches';

const DAY = matchDayWindow(0, new Date(2026, 11, 28, 12).getTime());
const at = (hour: number) => new Date(2026, 11, 28, hour).getTime();

describe('matches logic', () => {
    it('builds a local day window', () => {
        expect(DAY.dateKey).toBe('2026-12-28');
        expect(DAY.toMs - DAY.fromMs).toBe(24 * 3600_000);
        expect(espnDatesParam(DAY.fromMs, DAY.toMs)).toMatch(/^\d{8}-\d{8}$/);
    });

    it('parses ESPN live, finished and upcoming events in the window', () => {
        const payload = {
            events: [
                {
                    id: '1',
                    date: new Date(at(20)).toISOString(),
                    status: {
                        type: { state: 'in' },
                        displayClock: "67'",
                    },
                    competitions: [
                        {
                            competitors: [
                                {
                                    homeAway: 'home',
                                    score: '2',
                                    team: {
                                        displayName: 'Al Hilal',
                                        logo: 'h.png',
                                    },
                                },
                                {
                                    homeAway: 'away',
                                    score: '1',
                                    team: { displayName: 'Al Nassr' },
                                },
                            ],
                        },
                    ],
                },
                {
                    id: '2',
                    date: new Date(at(23) + 24 * 3600_000).toISOString(),
                    status: { type: { state: 'pre' } },
                    competitions: [{ competitors: [] }],
                },
            ],
        };
        const matches = parseEspnScoreboard(payload, 'ksa', DAY);
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({
            state: 'live',
            minute: "67'",
            homeScore: 2,
            awayScore: 1,
        });
        expect(arabicTeamName(matches[0].homeName)).toBe('الهلال');
        expect(arabicTeamName('Unknown FC')).toBe('Unknown FC');
    });

    it('parses API-Football Egyptian fixtures', () => {
        const payload = {
            response: [
                {
                    fixture: {
                        id: 9,
                        date: new Date(at(19)).toISOString(),
                        status: { short: '2H', elapsed: 67 },
                    },
                    teams: {
                        home: { name: 'Al Ahly', logo: 'a.png' },
                        away: { name: 'Zamalek' },
                    },
                    goals: { home: 2, away: 1 },
                },
            ],
        };
        const matches = parseApiFootballFixtures(payload, DAY);
        expect(matches[0]).toMatchObject({
            leagueId: 'egy',
            state: 'live',
            minute: "67'",
        });
        expect(arabicTeamName('Al Ahly')).toBe('الأهلي');
    });

    it('groups by league in order and applies the filter', () => {
        const mk = (leagueId: FootballMatch['leagueId']): FootballMatch => ({
            id: leagueId,
            leagueId,
            kickoffMs: at(20),
            state: 'upcoming',
            minute: '',
            homeName: 'A',
            awayName: 'B',
            homeLogo: '',
            awayLogo: '',
            homeScore: null,
            awayScore: null,
        });
        const groups = groupMatches([mk('eng'), mk('egy'), mk('ksa')], 'all');
        expect(groups.map((g) => g.league.id)).toEqual(['egy', 'ksa', 'eng']);
        expect(groupMatches([mk('eng')], 'ksa')).toEqual([]);
    });

    it('suggests a channel by league keywords, null when none match', () => {
        const channels = [
            {
                name: 'beIN SPORTS 2 HD',
                streamId: 2,
                categoryId: '1',
                playlistId: 'p',
            },
            {
                name: 'beIN SPORTS 1 HD',
                streamId: 1,
                categoryId: '1',
                playlistId: 'p',
            },
            { name: 'SSC 1', streamId: 3, categoryId: '1', playlistId: 'p' },
        ];
        const eng = MATCH_LEAGUES.find((l) => l.id === 'eng')!;
        const ksa = MATCH_LEAGUES.find((l) => l.id === 'ksa')!;
        const egy = MATCH_LEAGUES.find((l) => l.id === 'egy')!;
        expect(suggestChannel(eng, channels)?.streamId).toBe(1);
        expect(suggestChannel(ksa, channels)?.streamId).toBe(3);
        expect(suggestChannel(egy, channels)).toBeNull();
    });

    it('reminder fires once inside the lead window', () => {
        const match: FootballMatch = {
            id: 'm1',
            leagueId: 'eng',
            kickoffMs: at(20),
            state: 'upcoming',
            minute: '',
            homeName: 'A',
            awayName: 'B',
            homeLogo: '',
            awayLogo: '',
            homeScore: null,
            awayScore: null,
        };
        expect(reminderDue(match, at(19), new Set())).toBe(false);
        expect(reminderDue(match, at(20) - 5 * 60_000, new Set())).toBe(true);
        expect(reminderDue(match, at(20) - 5 * 60_000, new Set(['m1']))).toBe(
            false
        );
        expect(reminderDue(match, at(20), new Set())).toBe(false);
    });
});
