/**
 * 365Scores web feed (primary matches source, no key, no user step).
 * Verified live 2026-12-28: GET webws.365scores.com/web/games/ with
 * langId=27 returns Arabic names for all approved leagues including
 * the Egyptian league, with score, minute and competitor logos.
 * Broadcaster/commentator are not in this feed; Yallakora enriches
 * those by team-name match in MatchesDataService.
 */
import type { FootballMatch, MatchLeagueId, MatchState } from './matches';

/** 365Scores competition ids for the approved leagues (sportId 1). */
export const SCORES365_COMPETITIONS: Readonly<Record<number, MatchLeagueId>> =
    {
        552: 'egy',
        649: 'ksa',
        7: 'eng',
        11: 'esp',
        17: 'ita',
        25: 'ger',
        35: 'fra',
        572: 'ucl',
        // Egypt Cup (553), CAF Champions League (624) and CAF
        // Confederation Cup (627): verified live 2026-12-30. Any
        // Egyptian team playing anywhere joins the list.
        553: 'egy-cup',
        624: 'caf',
        627: 'caf',
        // AFC Champions League Elite (623) + AFC Champions League Two
        // (568): verified live 2026-12-30. Arab teams only.
        623: 'afc',
        568: 'afc',
    };

/** Egyptian clubs + national team (Arabic source names). */
const EGYPTIAN_TEAMS: readonly string[] = [
    'الأهلي', 'الزمالك', 'بيراميدز', 'المصري', 'الإسماعيلي', 'الاتحاد السكندري',
    'سموحة', 'إنبي', 'زد', 'سيراميكا', 'البنك الأهلي', 'فاركو', 'طلائع الجيش',
    'غزل المحلة', 'حرس الحدود', 'مودرن سبورت', 'الجونة', 'بتروجيت',
    'كهرباء الإسماعيلية', 'وادي دجلة', 'المقاولون', 'منتخب مصر', 'مصر',
];

/** Arab clubs in Asian competitions (Arabic source names). */
const ARAB_TEAMS: readonly string[] = [
    'الهلال', 'النصر', 'الاتحاد', 'الأهلي السعودي', 'القادسية', 'التعاون',
    'الشباب', 'الاتفاق', 'الفتح', 'الفيحاء', 'السد', 'الدحيل', 'الريان',
    'الغرافة', 'العربي القطري', 'الوكرة', 'العين', 'الشارقة', 'الوحدة',
    'شباب الأهلي', 'الوصل', 'الجزيرة', 'بني ياس', 'العربي الكويتي',
    'القادسية الكويتي', 'الكويت', 'المحرق', 'الرفاع', 'الفيصلي الأردني',
    'الوحدات', 'الحسين إربد', 'الزوراء', 'الشرطة', 'القوة الجوية',
    'الطلبة', 'دهوك', 'زاخو',
];

export function hasArabTeam(home: string, away: string): boolean {
    return [home, away].some((name) =>
        ARAB_TEAMS.some((team) => name.trim() === team || name.includes(team))
    );
}

export function hasEgyptianTeam(home: string, away: string): boolean {
    return [home, away].some((name) =>
        EGYPTIAN_TEAMS.some(
            (team) => name.trim() === team || name.includes(team)
        )
    );
}

export function scores365GamesUrl(dateKey: string): string {
    const [year, month, day] = dateKey.split('-');
    const date = `${day}/${month}/${year}`;
    const params = new URLSearchParams({
        appTypeId: '5',
        langId: '27',
        timezoneName: 'Asia/Riyadh',
        userCountryId: '1',
        startDate: date,
        endDate: date,
        // Approved leagues only: unfiltered this feed is ~730 KB of
        // every sport/league; filtered it is ~18 KB (measured live
        // 2026-12-29). Do not add sports=1 — combined with
        // competitions the feed ignores the league filter again.
        competitions: Object.keys(SCORES365_COMPETITIONS).join(','),
    });
    return `https://webws.365scores.com/web/games/?${params.toString()}`;
}

interface Scores365Competitor {
    id?: number;
    name?: string;
    score?: number;
    imageVersion?: number;
}

interface Scores365Game {
    id?: number;
    sportId?: number;
    competitionId?: number;
    startTime?: string;
    statusGroup?: number;
    statusText?: string;
    shortStatusText?: string;
    gameTime?: number;
    gameTimeDisplay?: string;
    homeCompetitor?: Scores365Competitor;
    awayCompetitor?: Scores365Competitor;
}

function logoOf(competitor: Scores365Competitor): string {
    if (!competitor.id) return '';
    const version = competitor.imageVersion ?? 1;
    return (
        'https://imagecache.365scores.com/image/upload/' +
        'f_png,w_48,h_48,c_limit,q_auto:eco,dpr_2,' +
        `d_Competitors:default1.png/v${version}/Competitors/${competitor.id}`
    );
}

export function parseScores365Games(
    payload: unknown,
    window: { fromMs: number; toMs: number }
): FootballMatch[] {
    const games = (payload as { games?: Scores365Game[] })?.games;
    if (!Array.isArray(games)) return [];
    const competitionNames = new Map<number, string>(
        (
            (payload as { competitions?: { id?: number; name?: string }[] })
                .competitions ?? []
        )
            .filter((c) => c.id !== undefined && c.name)
            .map((c) => [c.id as number, c.name as string])
    );
    const matches: FootballMatch[] = [];
    for (const game of games) {
        if (game.sportId !== 1) continue;
        const leagueId =
            game.competitionId !== undefined
                ? SCORES365_COMPETITIONS[game.competitionId]
                : undefined;
        if (!leagueId) continue;
        const kickoffMs = Date.parse(game.startTime ?? '');
        if (!Number.isFinite(kickoffMs)) continue;
        if (kickoffMs < window.fromMs || kickoffMs >= window.toMs) continue;
        const home = game.homeCompetitor;
        const away = game.awayCompetitor;
        if (!home?.name || !away?.name) continue;
        // Continental/cup slots: only Egyptian teams, no flooding.
        if (
            (leagueId === 'caf' || leagueId === 'egy-team') &&
            !hasEgyptianTeam(home.name, away.name)
        )
            continue;
        if (leagueId === 'afc' && !hasArabTeam(home.name, away.name))
            continue;
        // statusGroup (verified live 2026-12-29): 2 upcoming,
        // 3 live (الشوط الأول…), 4 finished. The Arabic status text
        // is the tie-breaker so a group change cannot hide a live
        // match as finished again.
        const statusText = game.statusText ?? '';
        // STRICT (2026-12-31 «مباريات انتهت ولسه شغالة»): finished
        // wins first — «انتهت بعد الوقت الإضافي» contains a live word
        // but the match is over, never still running at 120'.
        const state: MatchState =
            game.statusGroup === 4 || /انتهت|انتهى|نهاية/.test(statusText)
                ? 'finished'
                : game.statusGroup === 3 ||
                    /الشوط|استراحة|بين الشوطين|الوقت الإضافي|مباشر/.test(
                        statusText
                    )
                  ? 'live'
                  : 'upcoming';
        const score = (c: Scores365Competitor) =>
            state === 'upcoming' ||
            typeof c.score !== 'number' ||
            c.score < 0
                ? null
                : c.score;
        const minute =
            state === 'live'
                ? // Stoppage time stays 90+3, never 90'+3'.
                  (game.gameTimeDisplay || '').replace(/'(?=\+)/, '') ||
                  (typeof game.gameTime === 'number' && game.gameTime > 0
                      ? `${Math.floor(game.gameTime)}'`
                      : '')
                : '';
        matches.push({
            id: `365-${leagueId}-${game.id ?? kickoffMs}`,
            leagueId,
            kickoffMs,
            state,
            minute,
            homeName: home.name,
            awayName: away.name,
            homeLogo: logoOf(home),
            awayLogo: logoOf(away),
            homeScore: score(home),
            awayScore: score(away),
            broadcaster: '',
            commentator: '',
            statusText,
            leagueName:
                game.competitionId !== undefined
                    ? competitionNames.get(game.competitionId)
                    : undefined,
            leagueLogo:
                game.competitionId !== undefined
                    ? 'https://imagecache.365scores.com/image/upload/' +
                      'f_png,w_48,h_48,c_limit,q_auto:eco,dpr_2,' +
                      `d_Competitions:default1.png/v1/Competitions/${game.competitionId}`
                    : undefined,
        });
    }
    return matches.sort((a, b) => a.kickoffMs - b.kickoffMs);
}
