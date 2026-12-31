/**
 * Football matches schedule (9PLAY). Pure conversion/ranking/matching
 * logic; fetching lives in MatchesDataService. Primary source is the
 * Yallakora match center (no key, carries broadcaster + commentator);
 * ESPN's unofficial scoreboard is the fallback when Yallakora fails or
 * returns nothing. No manual API key anywhere (rejected 2026-12-28).
 */

export type MatchLeagueId =
    | 'egy'
    | 'ksa'
    | 'eng'
    | 'esp'
    | 'ita'
    | 'ger'
    | 'fra'
    | 'ucl'
    | 'egy-cup'
    | 'caf'
    | 'egy-team'
    | 'afc';

export interface MatchLeague {
    readonly id: MatchLeagueId;
    /** ESPN scoreboard slug; null when ESPN does not serve the league. */
    readonly espnSlug: string | null;
    readonly nameAr: string;
    readonly nameEn: string;
    /** Channel-name keywords used to suggest a channel from the subscription.
     * Ordered: earlier keywords are searched first (Saudi: ثمانية, then SSC). */
    readonly channelKeywords: readonly string[];
    /** STRICT fallback broadcaster shown (name + bundled logo) when the
     * source names none and the subscription carries no match — the card
     * is never left without a channel, and Watch is hidden then. */
    readonly fallbackBroadcaster: string;
}

export const MATCH_LEAGUES: readonly MatchLeague[] = [
    {
        id: 'egy',
        espnSlug: null,
        nameAr: 'الدوري المصري',
        nameEn: 'Egyptian Premier League',
        channelKeywords: [
            'on sport',
            'ontime',
            'on time',
            'أون سبورت',
            'اون سبورت',
            'اون تايم',
        ],
        fallbackBroadcaster: 'ON Sport',
    },
    {
        id: 'ksa',
        espnSlug: 'ksa.1',
        nameAr: 'الدوري السعودي',
        nameEn: 'Saudi Pro League',
        channelKeywords: [
            'ثمانية',
            'الثمانية',
            'thmanyah',
            'thamaniah',
            'thamaniyah',
            'thamanya',
            'thmanayah',
            'ssc',
        ],
        fallbackBroadcaster: 'ثمانية',
    },
    {
        id: 'eng',
        espnSlug: 'eng.1',
        nameAr: 'الدوري الإنجليزي',
        nameEn: 'Premier League',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
        fallbackBroadcaster: 'beIN Sports',
    },
    {
        id: 'esp',
        espnSlug: 'esp.1',
        nameAr: 'الدوري الإسباني',
        nameEn: 'La Liga',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
        fallbackBroadcaster: 'beIN Sports',
    },
    {
        id: 'ita',
        espnSlug: 'ita.1',
        nameAr: 'الدوري الإيطالي',
        nameEn: 'Serie A',
        channelKeywords: ['bein', 'بي ان', 'بي إن', 'abu dhabi', 'أبوظبي'],
        fallbackBroadcaster: 'beIN Sports',
    },
    {
        id: 'ger',
        espnSlug: 'ger.1',
        nameAr: 'الدوري الألماني',
        nameEn: 'Bundesliga',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
        fallbackBroadcaster: 'beIN Sports',
    },
    {
        id: 'fra',
        espnSlug: 'fra.1',
        nameAr: 'الدوري الفرنسي',
        nameEn: 'Ligue 1',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
        fallbackBroadcaster: 'beIN Sports',
    },
    {
        id: 'ucl',
        espnSlug: 'uefa.champions',
        nameAr: 'دوري أبطال أوروبا',
        nameEn: 'Champions League',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
        fallbackBroadcaster: 'beIN Sports',
    },
    {
        id: 'egy-cup',
        espnSlug: null,
        nameAr: 'كأس مصر',
        nameEn: 'Egypt Cup',
        channelKeywords: [
            'on sport',
            'ontime',
            'on time',
            'أون سبورت',
            'اون سبورت',
            'اون تايم',
        ],
        fallbackBroadcaster: 'ON Sport',
    },
    {
        id: 'caf',
        espnSlug: null,
        nameAr: 'بطولات أفريقيا',
        nameEn: 'CAF',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
        fallbackBroadcaster: 'beIN Sports',
    },
    {
        id: 'egy-team',
        espnSlug: null,
        nameAr: 'منتخب مصر',
        nameEn: 'Egypt',
        channelKeywords: [
            'on sport',
            'ontime',
            'on time',
            'أون سبورت',
            'اون سبورت',
            'اون تايم',
            'bein',
            'بي ان',
            'بي إن',
        ],
        fallbackBroadcaster: 'ON Sport',
    },
    {
        id: 'afc',
        espnSlug: null,
        nameAr: 'بطولات آسيا',
        nameEn: 'AFC',
        channelKeywords: ['bein', 'بي ان', 'بي إن'],
        fallbackBroadcaster: 'beIN Sports',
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
    /** Broadcaster name as the source states it ('' when unknown). */
    readonly broadcaster: string;
    /** Commentator name as the source states it ('' when unknown). */
    readonly commentator: string;
    /** Source live-phase text, e.g. الشوط الأول / استراحة ('' unknown). */
    readonly statusText?: string;
    /** Competition name as the source states it (group heading). */
    readonly leagueName?: string;
    /** Competition logo from the source feed (''/absent = none). */
    readonly leagueLogo?: string;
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

/**
 * STRICT (2026-12-30): foreign teams are shown in English. Sources
 * state Arabic names, so known Arabic names map back to English;
 * Latin names pass through. Unknown Arabic names stay as stated —
 * never invent a transliteration.
 */
const TEAM_NAMES_EN: Readonly<Record<string, string>> = {
    أرسنال: 'Arsenal',
    تشيلسي: 'Chelsea',
    ليفربول: 'Liverpool',
    'مانشستر سيتي': 'Manchester City',
    'مانشستر يونايتد': 'Manchester United',
    توتنهام: 'Tottenham',
    'توتنهام هوتسبير': 'Tottenham',
    نيوكاسل: 'Newcastle United',
    'نيوكاسل يونايتد': 'Newcastle United',
    'أستون فيلا': 'Aston Villa',
    إيفرتون: 'Everton',
    'وست هام': 'West Ham',
    'وست هام يونايتد': 'West Ham',
    برايتون: 'Brighton',
    'نوتنجهام فورست': 'Nottingham Forest',
    'نوتنغهام فورست': 'Nottingham Forest',
    فولهام: 'Fulham',
    سندرلاند: 'Sunderland',
    'كريستال بالاس': 'Crystal Palace',
    برينتفورد: 'Brentford',
    بورنموث: 'Bournemouth',
    'ليدز يونايتد': 'Leeds United',
    بيرنلي: 'Burnley',
    وولفرهامبتون: 'Wolves',
    'ريال مدريد': 'Real Madrid',
    برشلونة: 'Barcelona',
    'أتلتيكو مدريد': 'Atlético Madrid',
    إشبيلية: 'Sevilla',
    فالنسيا: 'Valencia',
    'ريال بيتيس': 'Real Betis',
    'ريال سوسيداد': 'Real Sociedad',
    فياريال: 'Villarreal',
    'أتلتيك بلباو': 'Athletic Club',
    'إنتر ميلان': 'Inter',
    ميلان: 'AC Milan',
    يوفنتوس: 'Juventus',
    نابولي: 'Napoli',
    روما: 'Roma',
    لاتسيو: 'Lazio',
    أتالانتا: 'Atalanta',
    'بايرن ميونخ': 'Bayern Munich',
    'بوروسيا دورتموند': 'Borussia Dortmund',
    لايبزيغ: 'RB Leipzig',
    'باير ليفركوزن': 'Bayer Leverkusen',
    'باريس سان جيرمان': 'Paris Saint-Germain',
    مارسيليا: 'Marseille',
    موناكو: 'Monaco',
    ليل: 'Lille',
    ليون: 'Lyon',
};

const FOREIGN_LEAGUES: ReadonlySet<MatchLeagueId> = new Set([
    'eng',
    'esp',
    'ita',
    'ger',
    'fra',
    'ucl',
]);

export function englishTeamName(name: string): string {
    const trimmed = name.trim();
    return TEAM_NAMES_EN[trimmed] ?? trimmed;
}

/** Display name: foreign leagues in English, Arab leagues in Arabic. */
export function displayTeamName(
    name: string,
    leagueId: MatchLeagueId,
    arabicUi: boolean
): string {
    if (FOREIGN_LEAGUES.has(leagueId)) return englishTeamName(name);
    return arabicUi ? arabicTeamName(name) : name;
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

/**
 * ESPN `dates=` values covering a local day. A range
 * (`20261229-20261230`) is rejected with HTTP 400 (verified live
 * 2026-12-28 — that broke the fallback in v0.26.56); single dates work,
 * so fetch each UTC day the window touches and filter later.
 */
export function espnDateParams(fromMs: number, toMs: number): string[] {
    const fmt = (ms: number) => {
        const d = new Date(ms);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
    };
    return [
        ...new Set([
            fmt(fromMs - 12 * 3600_000),
            fmt(fromMs),
            fmt(toMs - 1),
            fmt(toMs + 12 * 3600_000),
        ]),
    ];
}

interface EspnCompetitor {
    homeAway?: string;
    score?: string;
    team?: { displayName?: string; logo?: string };
}
interface EspnEvent {
    id?: string;
    date?: string;
    status?: {
        type?: { state?: string; detail?: string; description?: string };
        displayClock?: string;
    };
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
            broadcaster: '',
            commentator: '',
            statusText:
                event.status?.type?.detail ??
                event.status?.type?.description ??
                '',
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
    /** The subscription channel's own stream_icon ('' when none). */
    readonly icon: string;
    readonly streamId: number;
    readonly categoryId: string;
    readonly playlistId: string;
}

export function foldMatchName(value: string): string {
    return value
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
        .trim();
}

/**
 * Stream quality tier read from a channel name, in the owner's
 * preferred order: HD first, then FHD/1080, 4K/UHD, an unmarked
 * channel, and SD last — Watch opens the HD copy of the same channel
 * whenever the subscription carries one.
 */
export function channelQualityTier(name: string): number {
    const folded = ` ${foldMatchName(name)} `;
    if (/(^| )(fhd|full hd|1080p?)( |$)/.test(folded)) return 3;
    if (/(^| )(hd|720p?)( |$)/.test(folded)) return 4;
    if (/(^| )(4k|uhd|2160p?)( |$)/.test(folded)) return 2;
    if (/(^| )(sd|480p?|360p?)( |$)/.test(folded)) return 0;
    return 1;
}

/** Lexicographic key comparison: earlier elements outrank later ones. */
export function isBetterKey(
    key: readonly number[],
    best: readonly number[]
): boolean {
    for (let i = 0; i < key.length; i++) {
        if (key[i] !== best[i]) return key[i] > (best[i] ?? -Infinity);
    }
    return false;
}

/** Whole-word keyword hit; glued digits (SSC1) and glued long
 * network names (beINSPORTS, ONTIME) still count, substrings of a
 * longer word (ssc in Tagesschau) never do. */
export function channelKeywordMatches(name: string, keyword: string): boolean {
    if (!keyword) return false;
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^| )${escaped}(?=$| |\\d)`).test(name)) return true;
    return keyword.length >= 4 && new RegExp(`(^| )${escaped}`).test(name);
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
    let bestKey: readonly number[] = [];
    for (const channel of channels) {
        const name = foldMatchName(channel.name);
        let score = 0;
        league.channelKeywords.forEach((keyword, index) => {
            // STRICT whole-word only: 'ssc' inside 'Tagesschau' is a
            // German news channel, never the Saudi broadcaster.
            // Earlier keywords win (Saudi: ثمانية before SSC).
            if (channelKeywordMatches(name, foldMatchName(keyword))) {
                score = Math.max(
                    score,
                    (league.channelKeywords.length - index) * 10
                );
            }
        });
        if (score === 0) continue;
        // Prefer numbered main channels (… 1).
        if (/(^| )1($| )/.test(name)) score += 3;
        // Identity first, then the highest quality copy of that
        // channel (SD only when nothing better exists), then a logo
        // and shorter names.
        const key = [
            score,
            channelQualityTier(channel.name),
            channel.icon ? 1 : 0,
            -name.length,
        ];
        if (isBetterKey(key, bestKey)) {
            bestKey = key;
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
