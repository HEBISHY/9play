import {
    arabicTeamName,
    espnDateParams,
    groupMatches,
    MATCH_LEAGUES,
    matchDayWindow,
    parseEspnScoreboard,
    reminderDue,
    suggestChannel,
    type FootballMatch,
} from './matches';
import {
    bundledChannelLogo,
    isHalftime,
    matchBroadcasterChannel,
    rankMatches,
    startsInMinutes,
} from './matches-ranking';

const DAY = matchDayWindow(0, new Date(2026, 11, 28, 12).getTime());
const at = (hour: number) => new Date(2026, 11, 28, hour).getTime();

describe('matches logic', () => {
    it('builds a local day window', () => {
        expect(DAY.dateKey).toBe('2026-12-28');
        expect(DAY.toMs - DAY.fromMs).toBe(24 * 3600_000);
        for (const d of espnDateParams(DAY.fromMs, DAY.toMs))
            expect(d).toMatch(/^\d{8}$/);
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
            broadcaster: '',
            commentator: '',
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
                icon: '',
            },
            {
                name: 'beIN SPORTS 1 HD',
                streamId: 1,
                categoryId: '1',
                playlistId: 'p',
                icon: '',
            },
            {
                name: 'SSC 1',
                streamId: 3,
                categoryId: '1',
                playlistId: 'p',
                icon: 'ssc.png',
            },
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
            broadcaster: '',
            commentator: '',
        };
        expect(reminderDue(match, at(19), new Set())).toBe(false);
        expect(reminderDue(match, at(20) - 5 * 60_000, new Set())).toBe(true);
        expect(reminderDue(match, at(20) - 5 * 60_000, new Set(['m1']))).toBe(
            false
        );
        expect(reminderDue(match, at(20), new Set())).toBe(false);
    });

    it('matches the broadcaster to the subscription channel by name', () => {
        const channels = [
            {
                name: 'ON Sport 1 HD',
                streamId: 1,
                categoryId: '1',
                playlistId: 'p',
                icon: 'on.png',
            },
            {
                name: 'ON Sport Plus',
                streamId: 2,
                categoryId: '1',
                playlistId: 'p',
                icon: 'onp.png',
            },
            {
                name: 'beIN SPORTS 2',
                streamId: 3,
                categoryId: '1',
                playlistId: 'p',
                icon: 'b2.png',
            },
            {
                name: 'beIN SPORTS 1',
                streamId: 4,
                categoryId: '1',
                playlistId: 'p',
                icon: 'b1.png',
            },
            {
                name: 'ثمانية 1',
                streamId: 5,
                categoryId: '1',
                playlistId: 'p',
                icon: 'th.png',
            },
            {
                name: 'SSC 1 HD',
                streamId: 6,
                categoryId: '1',
                playlistId: 'p',
                icon: 'ssc.png',
            },
        ];
        expect(matchBroadcasterChannel('أون سبورت', channels)?.streamId).toBe(
            1
        );
        expect(
            matchBroadcasterChannel('ON Sport Plus', channels)?.streamId
        ).toBe(2);
        expect(
            matchBroadcasterChannel('بي إن سبورت 1', channels)?.streamId
        ).toBe(4);
        expect(matchBroadcasterChannel('beIN Sports 2', channels)?.icon).toBe(
            'b2.png'
        );
        expect(matchBroadcasterChannel('Thmanyah', channels)?.streamId).toBe(5);
        expect(matchBroadcasterChannel('SSC', channels)?.streamId).toBe(6);
        expect(matchBroadcasterChannel('قناة غير موجودة', channels)).toBeNull();
        expect(matchBroadcasterChannel('', channels)).toBeNull();
    });

    it('matches ON variants and prefers a channel that has a logo', () => {
        const channels = [
            {
                name: 'ONTIME SPORTS MAX HD',
                streamId: 11,
                categoryId: '1',
                playlistId: 'p',
                icon: 'max.png',
            },
            {
                name: 'ON Sport MAX',
                streamId: 12,
                categoryId: '1',
                playlistId: 'p',
                icon: '',
            },
            {
                name: 'أون تايم سبورتس بلس',
                streamId: 13,
                categoryId: '1',
                playlistId: 'p',
                icon: 'plus.png',
            },
            {
                name: 'ON Sport 1',
                streamId: 14,
                categoryId: '1',
                playlistId: 'p',
                icon: '',
            },
            {
                name: 'اون سبورت 1',
                streamId: 15,
                categoryId: '1',
                playlistId: 'p',
                icon: 'on1.png',
            },
        ];
        // MAX broadcaster: MAX channel with a logo, not plain/Plus.
        expect(
            matchBroadcasterChannel('ON Sport MAX', channels)?.streamId
        ).toBe(11);
        expect(matchBroadcasterChannel('أون سبورت ماكس', channels)?.icon).toBe(
            'max.png'
        );
        expect(
            matchBroadcasterChannel('ON Sport Plus', channels)?.streamId
        ).toBe(13);
        // Plain ON Sport: the numbered channel that carries a logo.
        expect(matchBroadcasterChannel('ON Sport', channels)?.streamId).toBe(
            15
        );
    });

    it('opens the HD copy of the broadcaster, never SD while better exists', () => {
        const mk = (name: string, streamId: number) => ({
            name,
            streamId,
            categoryId: '1',
            playlistId: 'p',
            icon: '',
        });
        const channels = [
            mk('beIN SPORTS 1 SD', 21),
            mk('beIN SPORTS 1 4K', 22),
            mk('beIN SPORTS 1 FHD', 23),
            mk('beIN SPORTS 1 HD', 24),
            mk('beIN SPORTS 2 HD', 25),
            mk('ON Sport MAX SD', 26),
            mk('ON Sport MAX 1080', 27),
            mk('ON Sport HD', 28),
            mk('SSC 1 SD', 29),
        ];
        // HD beats FHD, 4K and SD; the channel number stays exact.
        expect(
            matchBroadcasterChannel('beIN SPORTS 1', channels)?.streamId
        ).toBe(24);
        expect(
            matchBroadcasterChannel('beIN SPORTS 2', channels)?.streamId
        ).toBe(25);
        // Variant stays exact: MAX 1080 over MAX SD, not plain HD.
        expect(
            matchBroadcasterChannel('ON Sport MAX', channels)?.streamId
        ).toBe(27);
        // SD only when it is the sole copy.
        expect(matchBroadcasterChannel('SSC', channels)?.streamId).toBe(29);
    });

    it('STRICT: never substitutes a different number or edition', () => {
        const mk = (name: string, streamId: number) => ({
            name, streamId, categoryId: '1', playlistId: 'p', icon: '',
        });
        // Only beIN 2 exists: beIN 1 must resolve to nothing, not to 2.
        expect(matchBroadcasterChannel('beIN Sports 1', [mk('beIN Sports 2 HD', 1)])).toBeNull();
        // Only MAX exists: plain ON Sport must not open MAX, or reverse.
        expect(matchBroadcasterChannel('ON Sport', [mk('ON Sport MAX HD', 2)])).toBeNull();
        expect(matchBroadcasterChannel('ON Sport MAX', [mk('ON Sport HD', 3)])).toBeNull();
        // Unnumbered broadcaster never opens channel 2+.
        expect(matchBroadcasterChannel('beIN Sports', [mk('beIN Sports 2 HD', 4)])).toBeNull();
        // Arabic-Indic digits are the same number.
        expect(matchBroadcasterChannel('بي إن سبورت ١', [mk('beIN Sports 1 HD', 5)])?.streamId).toBe(5);
    });

    it('ranks live and important matches first without a league choice', () => {
        const mk = (
            id: string,
            leagueId: FootballMatch['leagueId'],
            state: FootballMatch['state'],
            kickoffMs: number,
            homeName = 'A'
        ): FootballMatch => ({
            id,
            leagueId,
            state,
            kickoffMs,
            minute: '',
            homeName,
            awayName: 'B',
            homeLogo: '',
            awayLogo: '',
            homeScore: null,
            awayScore: null,
            broadcaster: '',
            commentator: '',
        });
        const now = at(18);
        const ranked = rankMatches(
            [
                mk('fra-late', 'fra', 'upcoming', at(23)),
                mk('egy-live', 'egy', 'live', at(17), 'الأهلي'),
                mk('eng-soon', 'eng', 'upcoming', at(19)),
                mk('egy-done', 'egy', 'finished', at(15)),
            ],
            now
        );
        expect(ranked.map((m) => m.id)).toEqual([
            'egy-live',
            'eng-soon',
            'fra-late',
            'egy-done',
        ]);
    });

    it('bundles broadcaster logos so they always show', () => {
        expect(bundledChannelLogo('ON Sport')).toBe(
            'assets/channel-logos/on-sport.svg'
        );
        expect(bundledChannelLogo('ON Sport MAX')).toBe(
            'assets/channel-logos/on-sport-max.svg'
        );
        expect(bundledChannelLogo('أون سبورت بلس')).toBe(
            'assets/channel-logos/on-sport-plus.svg'
        );
        expect(bundledChannelLogo('beIN SPORTS 1')).toBe(
            'assets/channel-logos/bein-sports.svg'
        );
        expect(bundledChannelLogo('SSC 1')).toBe(
            'assets/channel-logos/ssc.svg'
        );
        expect(bundledChannelLogo('ثمانية')).toBe(
            'assets/channel-logos/thmanyah.svg'
        );
        expect(bundledChannelLogo('قناة أخرى')).toBeNull();
        expect(bundledChannelLogo('')).toBeNull();
    });

    it('detects halftime and starts-soon within two hours', () => {
        const base = {
            id: 'm1',
            leagueId: 'egy' as const,
            kickoffMs: 1_000_000,
            minute: "45'",
            homeName: 'أ',
            awayName: 'ب',
            homeLogo: '',
            awayLogo: '',
            homeScore: 1,
            awayScore: 0,
            broadcaster: '',
            commentator: '',
        };
        expect(
            isHalftime({ ...base, state: 'live', statusText: 'استراحة' })
        ).toBe(true);
        expect(
            isHalftime({ ...base, state: 'live', statusText: 'الشوط الأول' })
        ).toBe(false);
        const upcoming = { ...base, state: 'upcoming' as const };
        expect(startsInMinutes(upcoming, 1_000_000 - 45 * 60_000)).toBe(45);
        expect(startsInMinutes(upcoming, 1_000_000 - 3 * 3600_000)).toBeNull();
        expect(startsInMinutes(upcoming, 1_000_000 + 60_000)).toBeNull();
    });
});
