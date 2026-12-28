/**
 * Football matches schedule (9PLAY round: matches tab inside Live).
 * Pure conversion/filter/matching logic; fetching lives in the route
 * component. Sources verified 2026-12-28: ESPN unofficial scoreboard
 * (no key) for Saudi + big five + Champions League; Egyptian league is
 * NOT served by ESPN (egy.1 → HTTP 400), so it uses the user's own free
 * API-Football key, stored locally only and never synced.
 */

export type MatchLeagueId =
    'egy' | 'ksa' | 'eng' | 'esp' | 'ita' | 'ger' | 'fra' | 'ucl';

export interface MatchLeague {
    readonly id: MatchLeagueId;
    /** ESPN scoreboard slug; null when ESPN does not serve the league. */
    readonly espnSlug: string | null;
    readonly nameAr: string;
    readonly nameEn: string;
    /** Channel-name keywords used to suggest a channel from the subscription. */
    readonly channelKeywords: readonly string[];
}

export const MATCH_LEAGUES: readonly MatchLeague[] = [
    {
        id: 'egy',
        espnSlug: null,
        nameAr: 'الدوري المصري',
        nameEn: 'Egyptian Premier League',
        channelKeywords: ['on sport', 'on time', 'أون سبورت', 'اون سبورت'],
    },
    {
        id: 'ksa',
        espnSlug: 'ksa.1',
        nameAr: 'الدوري السعودي',
        nameEn: 'Saudi Pro League',
        channelKeywords: ['ssc', 'thmanyah', 'ثمانية'],
    },
    {
        id: 'eng',
        espnSlug: 'eng.1',
        nameAr: 'الدوري الإنجليزي',
        nameEn: 'Premier League',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
    },
    {
        id: 'esp',
        espnSlug: 'esp.1',
        nameAr: 'الدوري الإسباني',
        nameEn: 'La Liga',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
    },
    {
        id: 'ita',
        espnSlug: 'ita.1',
        nameAr: 'الدوري الإيطالي',
        nameEn: 'Serie A',
        channelKeywords: ['bein', 'بي ان', 'بي إن', 'abu dhabi', 'أبوظبي'],
    },
    {
        id: 'ger',
        espnSlug: 'ger.1',
        nameAr: 'الدوري الألماني',
        nameEn: 'Bundesliga',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
    },
    {
        id: 'fra',
        espnSlug: 'fra.1',
        nameAr: 'الدوري الفرنسي',
        nameEn: 'Ligue 1',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
    },
    {
        id: 'ucl',
        espnSlug: 'uefa.champions',
        nameAr: 'دوري أبطال أوروبا',
        nameEn: 'Champions League',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
    },
];

export type MatchState = 'live' | 'finished' | 'upcoming';

export interface FootballMatch {
    readonly id: string;
    readonly leagueId: MatchLeagueId;
    readonly kickoffMs: number;
    readonly state: MatchState;
    /** Display minute while live/finished, e.g. "67'" or "90'+4'". */
    readonly minute: string;
    readonly homeName: string;
    readonly awayName: string;
    readonly homeLogo: string;
    readonly awayLogo: string;
    readonly homeScore: number | null;
    readonly awayScore: number | null;
}

export interface MatchGroup {
    readonly league: MatchLeague;
    readonly matches: readonly FootballMatch[];
}

/** Arabic display names for well-known teams; English fallback otherwise. */
const TEAM_NAMES_AR: Readonly<Record<string, string>> = {
    'al-ahly': 'الأهلي',
    'al ahly': 'الأهلي',
    zamalek: 'الزمالك',
    pyramids: 'بيراميدز',
    'al masry': 'المصري',
    'al-masry': 'المصري',
    ismaili: 'الإسماعيلي',
    'al ittihad': 'الاتحاد',
    'al-ittihad': 'الاتحاد',
    'al hilal': 'الهلال',
    'al-hilal': 'الهلال',
    'al nassr': 'النصر',
    'al-nassr': 'النصر',
    'al ahli': 'الأهلي السعودي',
    'al-ahli': 'الأهلي السعودي',
    'al shabab': 'الشباب',
    'al ettifaq': 'الاتفاق',
    'al taawoun': 'التعاون',
    'al fateh': 'الفتح',
    'al raed': 'الرائد',
    'al fayha': 'الفيحاء',
    'al khaleej': 'الخليج',
    'al okhdood': 'الأخدود',
    'al riyadh': 'الرياض',
    'al wehda': 'الوحدة',
    damac: 'ضمك',
    'al hazem': 'الحزم',
    'al najma': 'النجمة',
    neom: 'نيوم',
    'al qadsiah': 'القادسية',
    arsenal: 'أرسنال',
    chelsea: 'تشيلسي',
    liverpool: 'ليفربول',
    'manchester city': 'مانشستر سيتي',
    'manchester united': 'مانشستر يونايتد',
    'tottenham hotspur': 'توتنهام',
    tottenham: 'توتنهام',
    newcastle: 'نيوكاسل',
    'newcastle united': 'نيوكاسل',
    'aston villa': 'أستون فيلا',
    everton: 'إيفرتون',
    'west ham united': 'وست هام',
    brighton: 'برايتون',
    'real madrid': 'ريال مدريد',
    barcelona: 'برشلونة',
    'atlético madrid': 'أتلتيكو مدريد',
    'atletico madrid': 'أتلتيكو مدريد',
    sevilla: 'إشبيلية',
    valencia: 'فالنسيا',
    'real betis': 'ريال بيتيس',
    'real sociedad': 'ريال سوسيداد',
    villarreal: 'فياريال',
    'athletic club': 'أتلتيك بلباو',
    'inter milan': 'إنتر ميلان',
    internazionale: 'إنتر ميلان',
    'ac milan': 'ميلان',
    juventus: 'يوفنتوس',
    napoli: 'نابولي',
    roma: 'روما',
    'as roma': 'روما',
    lazio: 'لاتسيو',
    atalanta: 'أتالانتا',
    'bayern munich': 'بايرن ميونخ',
    'borussia dortmund': 'بوروسيا دورتموند',
    'rb leipzig': 'لايبزيغ',
    'bayer leverkusen': 'باير ليفركوزن',
    'paris saint-germain': 'باريس سان جيرمان',
    'olympique marseille': 'مارسيليا',
    monaco: 'موناكو',
    'as monaco': 'موناكو',
    lille: 'ليل',
    lyon: 'ليون',
    'olympique lyonnais': 'ليون',
};

export function arabicTeamName(englishName: string): string {
    return TEAM_NAMES_AR[englishName.trim().toLowerCase()] ?? englishName;
}

/** Local calendar day window [fromMs, toMs) for a day offset from today. */
export function matchDayWindow(
    dayOffset: number,
    nowMs: number
): { fromMs: number; toMs: number; dateKey: string } {
    const base = new Date(nowMs);
    const start = new Date(
        base.getFullYear(),
        base.getMonth(),
        base.getDate() + dayOffset
    );
    const end = new Date(
        start.getFullYear(),
        start.getMonth(),
        start.getDate() + 1
    );
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
        fromMs: start.getTime(),
        toMs: end.getTime(),
        dateKey: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    };
}

/** ESPN `dates=` range covering a local day in UTC terms (wide, filtered later). */
export function espnDatesParam(fromMs: number, toMs: number): string {
    const fmt = (ms: number) => {
        const d = new Date(ms);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
    };
    return `${fmt(fromMs - 12 * 3600_000)}-${fmt(toMs + 12 * 3600_000)}`;
}

interface EspnCompetitor {
    homeAway?: string;
    score?: string;
    team?: { displayName?: string; logo?: string };
}
interface EspnEvent {
    id?: string;
    date?: string;
    status?: { type?: { state?: string }; displayClock?: string };
    competitions?: { competitors?: EspnCompetitor[] }[];
}

export function parseEspnScoreboard(
    payload: unknown,
    leagueId: MatchLeagueId,
    window: { fromMs: number; toMs: number }
): FootballMatch[] {
    const events = (payload as { events?: EspnEvent[] })?.events;
    if (!Array.isArray(events)) return [];
    const matches: FootballMatch[] = [];
    for (const event of events) {
        const kickoffMs = Date.parse(event.date ?? '');
        if (!Number.isFinite(kickoffMs)) continue;
        if (kickoffMs < window.fromMs || kickoffMs >= window.toMs) continue;
        const competitors = event.competitions?.[0]?.competitors ?? [];
        const home =
            competitors.find((c) => c.homeAway === 'home') ?? competitors[0];
        const away =
            competitors.find((c) => c.homeAway === 'away') ?? competitors[1];
        if (!home?.team?.displayName || !away?.team?.displayName) continue;
        const stateRaw = event.status?.type?.state;
        const state: MatchState =
            stateRaw === 'in'
                ? 'live'
                : stateRaw === 'post'
                  ? 'finished'
                  : 'upcoming';
        const score = (c: EspnCompetitor) => {
            const n = Number(c.score);
            return state === 'upcoming' || !Number.isFinite(n) ? null : n;
        };
        matches.push({
            id: `espn-${leagueId}-${event.id ?? kickoffMs}`,
            leagueId,
            kickoffMs,
            state,
            minute: event.status?.displayClock ?? '',
            homeName: home.team.displayName,
            awayName: away.team.displayName,
            homeLogo: home.team.logo ?? '',
            awayLogo: away.team.logo ?? '',
            homeScore: score(home),
            awayScore: score(away),
        });
    }
    return matches.sort((a, b) => a.kickoffMs - b.kickoffMs);
}

interface ApiFootballFixture {
    fixture?: {
        id?: number;
        date?: string;
        status?: { short?: string; elapsed?: number | null };
    };
    teams?: {
        home?: { name?: string; logo?: string };
        away?: { name?: string; logo?: string };
    };
    goals?: { home?: number | null; away?: number | null };
}

const API_FOOTBALL_LIVE = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE']);
const API_FOOTBALL_DONE = new Set(['FT', 'AET', 'PEN', 'AWD', 'WO']);

export function parseApiFootballFixtures(
    payload: unknown,
    window: { fromMs: number; toMs: number }
): FootballMatch[] {
    const response = (payload as { response?: ApiFootballFixture[] })?.response;
    if (!Array.isArray(response)) return [];
    const matches: FootballMatch[] = [];
    for (const item of response) {
        const kickoffMs = Date.parse(item.fixture?.date ?? '');
        if (!Number.isFinite(kickoffMs)) continue;
        if (kickoffMs < window.fromMs || kickoffMs >= window.toMs) continue;
        const home = item.teams?.home;
        const away = item.teams?.away;
        if (!home?.name || !away?.name) continue;
        const short = item.fixture?.status?.short ?? 'NS';
        const state: MatchState = API_FOOTBALL_LIVE.has(short)
            ? 'live'
            : API_FOOTBALL_DONE.has(short)
              ? 'finished'
              : 'upcoming';
        const elapsed = item.fixture?.status?.elapsed;
        matches.push({
            id: `apifb-egy-${item.fixture?.id ?? kickoffMs}`,
            leagueId: 'egy',
            kickoffMs,
            state,
            minute:
                state === 'live' && elapsed != null
                    ? `${elapsed}'`
                    : state === 'finished'
                      ? "90'"
                      : '',
            homeName: home.name,
            awayName: away.name,
            homeLogo: home.logo ?? '',
            awayLogo: away.logo ?? '',
            homeScore: state === 'upcoming' ? null : (item.goals?.home ?? 0),
            awayScore: state === 'upcoming' ? null : (item.goals?.away ?? 0),
        });
    }
    return matches.sort((a, b) => a.kickoffMs - b.kickoffMs);
}

/** Group matches by league in the approved league order, applying the filter. */
export function groupMatches(
    matches: readonly FootballMatch[],
    filter: MatchLeagueId | 'all'
): MatchGroup[] {
    return MATCH_LEAGUES.filter(
        (league) => filter === 'all' || league.id === filter
    )
        .map((league) => ({
            league,
            matches: matches
                .filter((m) => m.leagueId === league.id)
                .sort((a, b) => a.kickoffMs - b.kickoffMs),
        }))
        .filter((group) => group.matches.length > 0);
}

export interface MatchChannel {
    readonly name: string;
    readonly streamId: number;
    readonly categoryId: string;
    readonly playlistId: string;
}

function fold(value: string): string {
    return value
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
        .trim();
}

/**
 * Suggest a channel for a league from the user's own subscription by name
 * keywords. Approximate by design: returns null rather than guessing when
 * nothing matches, so Watch never opens a wrong channel silently.
 */
export function suggestChannel(
    league: MatchLeague,
    channels: readonly MatchChannel[]
): MatchChannel | null {
    let best: MatchChannel | null = null;
    let bestScore = 0;
    for (const channel of channels) {
        const name = fold(channel.name);
        let score = 0;
        for (const keyword of league.channelKeywords) {
            if (name.includes(fold(keyword))) score += 10;
        }
        if (score === 0) continue;
        // Prefer numbered main channels (… 1) and shorter names.
        if (/(^| )1($| )/.test(name)) score += 3;
        score -= Math.min(2, name.length / 40);
        if (score > bestScore) {
            bestScore = score;
            best = channel;
        }
    }
    return best;
}

/** Reminder fires once, this long before kickoff, while the app is open. */
export const MATCH_REMINDER_LEAD_MS = 10 * 60_000;

export function reminderDue(
    match: FootballMatch,
    nowMs: number,
    alreadyFired: ReadonlySet<string>
): boolean {
    return (
        match.state === 'upcoming' &&
        !alreadyFired.has(match.id) &&
        nowMs >= match.kickoffMs - MATCH_REMINDER_LEAD_MS &&
        nowMs < match.kickoffMs
    );
}
