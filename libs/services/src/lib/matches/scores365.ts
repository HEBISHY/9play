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
    };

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
        // statusGroup (verified live 2026-12-29): 2 upcoming,
        // 3 live (الشوط الأول…), 4 finished. The Arabic status text
        // is the tie-breaker so a group change cannot hide a live
        // match as finished again.
        const statusText = game.statusText ?? '';
        const state: MatchState =
            game.statusGroup === 3 ||
            /الشوط|استراحة|بين الشوطين|الوقت الإضافي|مباشر/.test(statusText)
                ? 'live'
                : game.statusGroup === 4 || /انتهت|انتهى/.test(statusText)
                  ? 'finished'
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
        });
    }
    return matches.sort((a, b) => a.kickoffMs - b.kickoffMs);
}
