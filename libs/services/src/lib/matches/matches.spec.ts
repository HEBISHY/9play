import {
    arabicTeamName,
    displayTeamName,
    espnDateParams,
    groupMatches,
    MATCH_LEAGUES,
    matchDayWindow,
    parseEspnScoreboard,
    reminderDue,
    suggestChannel,
    type FootballMatch,
    type MatchChannel,
} from './matches';
import {
    bundledChannelLogo,
    isHalftime,
    matchBroadcasterChannel,
    rankMatches,
    resolveMatchChannels,
    startsInMinutes,
} from './matches-ranking';

const DAY = matchDayWindow(0, new Date(2026, 11, 28, 12).getTime());
const at = (hour: number) => new Date(2026, 11, 28, hour).getTime();

describe('matches logic', () => {
    it('STRICT: foreign teams English, Arab leagues Arabic', () => {
        expect(displayTeamName('نيوكاسل يونايتد', 'eng', true)).toBe(
            'Newcastle United'
        );
        expect(displayTeamName('Arsenal', 'eng', true)).toBe('Arsenal');
        expect(displayTeamName('Al Ahly', 'egy', true)).toBe('الأهلي');
        expect(displayTeamName('الهلال', 'ksa', true)).toBe('الهلال');
    });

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

    it('STRICT: Saudi searches ثمانية first, then SSC, never Tagesschau', () => {
        const ksa = MATCH_LEAGUES.find((l) => l.id === 'ksa')!;
        const ch = (name: string, streamId: number) => ({
            name,
            icon: '',
            streamId,
            categoryId: '1',
            playlistId: 'p1',
        });
        // Abu Ahmed's exact case: only the German channel matches a
        // substring — no channel is better than a wrong channel.
        expect(
            suggestChannel(ksa, [ch('Tagesschau 24 [DE]', 1)])
        ).toBeNull();
        expect(
            suggestChannel(ksa, [
                ch('Tagesschau 24 [DE]', 1),
                ch('SSC 1 HD', 2),
            ])?.name
        ).toBe('SSC 1 HD');
        expect(
            suggestChannel(ksa, [
                ch('SSC 1 HD', 2),
                ch('ثمانية 1 HD', 3),
            ])?.name
        ).toBe('ثمانية 1 HD');
        expect(ksa.fallbackBroadcaster).toBe('ثمانية');
    });


    it('STRICT: Saudi Watch survives ثمانية spelling variants (2026-12-31)', () => {
        const ch = (name: string, streamId: number) => ({
            name, icon: '', streamId, categoryId: '1', playlistId: 'p1',
        });
        // Subscriptions write Thmanyah many ways; every one is the same
        // Saudi broadcaster, so the Saudi card must get its Watch.
        for (const name of [
            'الثمانية 1 HD',
            'Thamaniah 1 HD',
            'THMANYAH1 HD',
            'Thamaniyah Sports 1',
            'Thamanya 1 Sport HD',
            'Thmanayah 1 HD',
        ]) {
            expect(matchBroadcasterChannel('ثمانية 1', [ch(name, 7)])?.streamId).toBe(7);
        }
        const ksa = MATCH_LEAGUES.find((l) => l.id === 'ksa')!;
        expect(suggestChannel(ksa, [ch('Thamaniah 1 HD', 8)])?.streamId).toBe(8);
        expect(suggestChannel(ksa, [ch('Thamanya 1 Sport HD', 8)])?.streamId).toBe(8);
        expect(bundledChannelLogo('Thmanayah 1 HD', true)).toBe(
            'assets/channel-logos/thmanyah.svg'
        );
        expect(bundledChannelLogo('Thamaniah 1', true)).toBe(
            'assets/channel-logos/thmanyah.svg'
        );
        // A quality number is not a channel number: ON Sport 720 is
        // plain ON Sport, never a different numbered channel.
        expect(
            matchBroadcasterChannel('ON Sport 720', [ch('ON Sport 1 HD', 9)])
                ?.streamId
        ).toBe(9);
    });

    it('STRICT: Egypt Cup always falls back to ON Sport', () => {
        const cup = MATCH_LEAGUES.find((l) => l.id === 'egy-cup');
        expect(cup).toBeDefined();
        expect(cup!.fallbackBroadcaster).toBe('ON Sport');
        expect(
            suggestChannel(cup!, [
                {
                    name: 'ON Sport HD 720',
                    icon: '',
                    streamId: 1,
                    categoryId: '1',
                    playlistId: 'p1',
                },
            ])?.name
        ).toBe('ON Sport HD 720');
        // Every league id the feed can produce has a fallback.
        for (const league of MATCH_LEAGUES) {
            expect(league.fallbackBroadcaster).not.toBe('');
        }
    });

    it('bundles broadcaster logos so they always show', () => {
        expect(bundledChannelLogo('ON Sport')).toBe(
            'assets/channel-logos/on-sport-light-theme.svg'
        );
        expect(bundledChannelLogo('ON Sport MAX')).toBe(
            'assets/channel-logos/on-sport-max-light-theme.svg'
        );
        expect(bundledChannelLogo('أون سبورت بلس')).toBe(
            'assets/channel-logos/on-sport-plus-light-theme.svg'
        );
        expect(bundledChannelLogo('ON Sport', true)).toBe(
            'assets/channel-logos/on-sport.svg'
        );
        expect(bundledChannelLogo('beIN SPORTS 1')).toBe(
            'assets/channel-logos/bein-sports.svg'
        );
        expect(bundledChannelLogo('SSC 1')).toBe(
            'assets/channel-logos/ssc.svg'
        );
        expect(bundledChannelLogo('ثمانية')).toBe(
            'assets/channel-logos/thmanyah-light-theme.svg'
        );
        expect(bundledChannelLogo('ثمانية', true)).toBe(
            'assets/channel-logos/thmanyah.svg'
        );
        // STRICT: dark card gets the light variants, never dark-on-dark.
        expect(bundledChannelLogo('beIN SPORTS 1', true)).toBe(
            'assets/channel-logos/bein-sports-dark-theme.svg'
        );
        expect(bundledChannelLogo('SSC 1', true)).toBe(
            'assets/channel-logos/ssc-dark-theme.svg'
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

describe('STRICT simultaneous channel assignment', () => {
    const kickoffMs = at(22);
    const base = (over: Partial<FootballMatch>): FootballMatch => ({
        id: 'x', leagueId: 'eng', kickoffMs, state: 'upcoming', minute: '',
        homeName: 'أرسنال', awayName: 'فولهام', homeLogo: '', awayLogo: '',
        homeScore: null, awayScore: null, broadcaster: '', commentator: '',
        ...over,
    });
    const chan = (name: string, streamId: number): MatchChannel => ({
        name, icon: '', streamId, categoryId: '1', playlistId: 'p1',
    });

    it('suggestion never takes a channel a simultaneous match claims', () => {
        const assigned = resolveMatchChannels(
            [
                base({ id: 'known', broadcaster: 'beIN SPORTS 1' }),
                base({ id: 'unknown', homeName: 'نيوكاسل', awayName: 'سندرلاند' }),
            ],
            [chan('beIN Sports 1 HD', 1), chan('beIN Sports 5 HD', 5)]
        );
        expect(assigned.get('known')?.streamId).toBe(1);
        expect(assigned.get('unknown')?.streamId).not.toBe(1);
    });

    it('no free channel means no Watch, never a shared channel', () => {
        const assigned = resolveMatchChannels(
            [
                base({ id: 'known', broadcaster: 'beIN SPORTS 1' }),
                base({ id: 'unknown', homeName: 'نيوكاسل', awayName: 'سندرلاند' }),
            ],
            [chan('beIN Sports 1 HD', 1)]
        );
        expect(assigned.get('unknown')).toBeNull();
    });
});
