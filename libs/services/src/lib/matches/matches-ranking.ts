/**
 * Broadcaster matching + importance ranking for matches (365Scores-style
 * order: live and important first, no league choice required).
 */
import {
    channelKeywordMatches,
    channelQualityTier,
    foldMatchName,
    isBetterKey,
    MATCH_LEAGUES,
    suggestChannel,
    type FootballMatch,
    type MatchChannel,
    type MatchLeagueId,
} from './matches';

/** Arabic-aware name folding for broadcaster/channel matching. */
export function normalizeChannelName(value: string): string {
    return foldMatchName(
        value
            .replace(/[\u0660-\u0669]/g, (d) =>
                String(d.charCodeAt(0) - 0x0660)
            )
            .replace(/[\u06f0-\u06f9]/g, (d) =>
                String(d.charCodeAt(0) - 0x06f0)
            )
            .replace(/[ً-ٰٟ]/g, '')
            .replace(/ـ/g, '')
            .replace(/[إأآ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/ى/g, 'ي')
            .replace(/ؤ/g, 'و')
            .replace(/ئ/g, 'ي')
    )
        // STRICT (2026-12-31 owner screenshot): subscriptions write
        // ثمانية as Thamanya / Thmanayah / Thamaniah… — every spelling
        // folds to one network, or the Saudi card loses Watch and the
        // channel list loses the bundled logo.
        .replace(
            /(^| )(thmanyah|thamanyah|thamaniyah|thamaniah|thamanya|thmanayah|thmaniya|thamania)(?=$| |\d)/g,
            '$1thmanyah'
        );
}

/** The same broadcaster written in Arabic or English in a subscription. */
const BROADCASTER_ALIASES: readonly (readonly string[])[] = [
    // Subscriptions write ON many ways: ON Sport, ONtime Sports,
    // أون تايم سبورتس… all the same network.
    [
        'on sport',
        'on sports',
        'ontime',
        'on time',
        'اون سبورت',
        'اون سبورتس',
        'اون تايم',
    ],
    ['bein', 'بي ان', 'بي ان سبورت', 'bein sports'],
    // STRICT (2026-12-31): subscriptions spell Thmanyah many ways
    // (Thamaniah, الثمانية, THMANYAH1) — all one Saudi broadcaster,
    // or the Saudi card loses its Watch («زر شاهد غايب»).
    [
        'thmanyah',
        'thamanyah',
        'thamaniyah',
        'thamaniah',
        'ثمانيه',
        'الثمانيه',
    ],
    ['ssc', 'ssc sports'],
    ['alkass', 'الكاس'],
    ['abu dhabi sports', 'ابوظبي الرياضيه', 'ad sports'],
    ['dubai sports', 'دبي الرياضيه'],
    ['sharjah sports', 'الشارقه الرياضيه'],
    ['ksa sports', 'السعوديه الرياضيه'],
    ['al rabiaa', 'الرابعه'],
];

function aliasGroupOf(normalized: string): number {
    // Whole-word / glued-network matching (THMANYAH1, beINSPORTS),
    // never a substring of a longer word (ssc in Tagesschau).
    return BROADCASTER_ALIASES.findIndex((group) =>
        group.some((alias) =>
            channelKeywordMatches(normalized, normalizeChannelName(alias))
        )
    );
}

function channelNumber(normalized: string): number | null {
    const match = /(?:^| )(\d{1,2})(?: |$)/.exec(normalized);
    return match ? Number(match[1]) : null;
}

/**
 * The subscription channel that IS the match's broadcaster, matched by
 * normalized Arabic/English name (أون سبورت = ON Sport, بي إن = beIN,
 * ثمانية, SSC…), preferring the same channel number / Plus variant.
 * Null when the broadcaster is unknown or nothing in the subscription
 * carries it — the UI then shows the broadcaster name as text only,
 * never a fake logo.
 */
export function matchBroadcasterChannel(
    broadcaster: string,
    channels: readonly MatchChannel[]
): MatchChannel | null {
    const wanted = normalizeChannelName(broadcaster);
    if (!wanted) return null;
    const group = aliasGroupOf(wanted);
    const number = channelNumber(wanted);
    const variant = (name: string): string =>
        /(^| )(max|ماكس)( |$)/.test(name)
            ? 'max'
            : /(^| )(plus|بلس)( |$)/.test(name)
              ? 'plus'
              : '';
    const wantedVariant = variant(wanted);
    let best: MatchChannel | null = null;
    let bestKey: readonly number[] = [];
    for (const channel of channels) {
        const name = normalizeChannelName(channel.name);
        let score = 0;
        if (group >= 0 && aliasGroupOf(name) === group) score += 20;
        else if (name.includes(wanted) || wanted.includes(name)) score += 12;
        else continue;
        const candidateNumber = channelNumber(name);
        // STRICT IDENTITY: a different explicit number or edition is a
        // different channel, never a fallback. beIN 2 must not open
        // for beIN 1, and plain ON Sport must not open for MAX (or
        // the reverse). An unnumbered copy is unspecified, not wrong,
        // so it stays usable below an exact-number copy.
        if (
            number !== null &&
            candidateNumber !== null &&
            candidateNumber !== number
        )
            continue;
        if (number === null && candidateNumber !== null && candidateNumber > 1)
            continue;
        if (variant(name) !== wantedVariant) continue;
        if (number !== null && candidateNumber === number) score += 8;
        else if (number === null && candidateNumber === 1) score += 3;
        score += 6;
        // Identity (network, number, variant) first; among copies of
        // the same channel the HD copy wins, then FHD, 4K, unmarked,
        // SD last. A stream_icon and shorter names break final ties.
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

const LEAGUE_WEIGHT: Readonly<Record<MatchLeagueId, number>> = {
    egy: 50,
    ucl: 48,
    ksa: 46,
    eng: 44,
    esp: 42,
    ita: 36,
    ger: 34,
    fra: 32,
    'egy-cup': 47,
    caf: 49,
    'egy-team': 49,
    afc: 48,
};

/** Clubs whose matches are "important" regardless of the league slot. */
const BIG_TEAMS = new Set([
    'الأهلي',
    'الزمالك',
    'بيراميدز',
    'الهلال',
    'النصر',
    'الاتحاد',
    'الأهلي السعودي',
    'ريال مدريد',
    'برشلونة',
    'ليفربول',
    'أرسنال',
    'مانشستر سيتي',
    'مانشستر يونايتد',
    'تشيلسي',
    'بايرن ميونخ',
    'باريس سان جيرمان',
    'إنتر ميلان',
    'ميلان',
    'يوفنتوس',
    'al ahly',
    'zamalek',
    'pyramids',
    'al hilal',
    'al nassr',
    'real madrid',
    'barcelona',
    'liverpool',
    'arsenal',
    'manchester city',
    'manchester united',
    'chelsea',
    'bayern munich',
    'paris saint-germain',
]);

/** Abu Ahmed's Egyptian order: Ahly, Zamalek, Pyramids, then the
 * league's top six. The source feed carries no standings table, so
 * the top-six tail is the documented club order below, refreshed
 * when he gives a new order — not invented live standings. */
const EGYPTIAN_ORDER: readonly string[] = [
    'الأهلي', 'الزمالك', 'بيراميدز', 'المصري', 'سيراميكا', 'زد',
    'إنبي', 'سموحة', 'البنك الأهلي',
];

export function matchImportance(match: FootballMatch): number {
    let score = LEAGUE_WEIGHT[match.leagueId];
    for (const name of [match.homeName, match.awayName]) {
        const rank = EGYPTIAN_ORDER.findIndex(
            (team) => name.trim() === team || name.includes(team)
        );
        if (rank >= 0) score += (EGYPTIAN_ORDER.length - rank) * 4;
    }
    for (const name of [match.homeName, match.awayName]) {
        if (
            BIG_TEAMS.has(name.trim()) ||
            BIG_TEAMS.has(name.trim().toLowerCase())
        )
            score += 16;
    }
    return score;
}

/**
 * 365Scores-style order, no league choice needed: live first (most
 * important first), then upcoming by importance tempered by how soon
 * they start, then finished. Used by the matches page default list and
 * the dashboard section alike.
 */
export function rankMatches(
    matches: readonly FootballMatch[],
    nowMs: number
): FootballMatch[] {
    const bucket = (m: FootballMatch) =>
        m.state === 'live' ? 0 : m.state === 'upcoming' ? 1 : 2;
    const score = (m: FootballMatch) => {
        const importance = matchImportance(m);
        if (m.state === 'live') return importance;
        const hours = Math.abs(m.kickoffMs - nowMs) / 3600_000;
        return importance - hours * (m.state === 'upcoming' ? 4 : 2);
    };
    return [...matches].sort(
        (a, b) =>
            bucket(a) - bucket(b) ||
            score(b) - score(a) ||
            a.kickoffMs - b.kickoffMs
    );
}

/**
 * Broadcaster logo bundled with the app (assets/channel-logos), so it
 * always shows even when the subscription has no channel icon.
 * Sources are documented in assets/channel-logos/SOURCES.md.
 * Null for a broadcaster we do not bundle — the card then falls back
 * to the subscription channel icon, then a name badge.
 */
export function bundledChannelLogo(
    broadcaster: string,
    darkTheme = false
): string | null {
    const name = normalizeChannelName(broadcaster);
    if (!name) return null;
    const base = 'assets/channel-logos/';
    if (/(^| )(on|ontime|اون)( |$)/.test(name) || name.includes('ontime')) {
        // STRICT: white lettering vanishes on the light card; the
        // light theme gets the dark-lettering variant, same shape.
        const variant = darkTheme ? '' : '-light-theme';
        if (/(^| )(max|ماكس)( |$)/.test(name))
            return `${base}on-sport-max${variant}.svg`;
        if (/(^| )(plus|بلس)( |$)/.test(name))
            return `${base}on-sport-plus${variant}.svg`;
        return `${base}on-sport${variant}.svg`;
    }
    if (name.includes('bein') || name.includes('بي ان')) {
        // STRICT: the purple wordmark is unreadable on the dark card;
        // the dark theme must get the light variant, never the purple.
        return darkTheme
            ? `${base}bein-sports-dark-theme.svg`
            : `${base}bein-sports.svg`;
    }
    if (/(^| )ssc( |$)/.test(name)) {
        return darkTheme ? `${base}ssc-dark-theme.svg` : `${base}ssc.svg`;
    }
    if (
        /thmanyah|thamanyah|thamaniyah|thamaniah/.test(name) ||
        name.includes('ثمانيه')
    ) {
        // White mark for the dark card, navy mark for the light one.
        return darkTheme
            ? `${base}thmanyah.svg`
            : `${base}thmanyah-light-theme.svg`;
    }
    return null;
}

/** True while the match is in the half-time break. */
export function isHalftime(match: FootballMatch): boolean {
    const text = `${match.statusText ?? ''} ${match.minute}`;
    return /استراحة|بين الشوطين|half[\s-]?time|\bHT\b/i.test(text);
}

/**
 * Minutes until kickoff when the match starts soon (within 2 hours),
 * else null. Drives the "starts in X minutes" label.
 */
export function startsInMinutes(
    match: FootballMatch,
    nowMs: number
): number | null {
    if (match.state !== 'upcoming') return null;
    const diff = match.kickoffMs - nowMs;
    if (diff <= 0 || diff > 2 * 3600_000) return null;
    return Math.max(1, Math.round(diff / 60_000));
}

/** Channel identity ignoring quality copies (beIN Sports 1 HD = 1). */
export function channelIdentity(name: string): string {
    return normalizeChannelName(name)
        .replace(/(^| )(hd|fhd|uhd|4k|sd|1080p?|720p?|2160p?|480p?|360p?)(?=$| )/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

const MATCH_WINDOW_MS = 2 * 3600_000;
function overlaps(a: FootballMatch, b: FootballMatch): boolean {
    return Math.abs(a.kickoffMs - b.kickoffMs) < MATCH_WINDOW_MS;
}

/**
 * STRICT (2026-12-30): two simultaneous matches never share one
 * channel. A source that states the same broadcaster for overlapping
 * matches is wrong for at least one of them, so the claim is kept
 * only for the most important match and cleared (unknown) on the
 * rest — never displayed twice, never guessed.
 */
export function resolveBroadcasterConflicts(
    matches: readonly FootballMatch[]
): FootballMatch[] {
    const claimed: { identity: string; match: FootballMatch }[] = [];
    const cleared = new Set<string>();
    const ordered = [...matches].sort(
        (a, b) => matchImportance(b) - matchImportance(a) || a.kickoffMs - b.kickoffMs
    );
    for (const match of ordered) {
        const identity = channelIdentity(match.broadcaster);
        if (!identity) continue;
        if (claimed.some((c) => c.identity === identity && overlaps(c.match, match))) {
            cleared.add(match.id);
        } else {
            claimed.push({ identity, match });
        }
    }
    if (cleared.size === 0) return [...matches];
    return matches.map((m) =>
        cleared.has(m.id) ? { ...m, broadcaster: '' } : m
    );
}

/**
 * STRICT: assign a subscription channel to every match at once.
 * Exact broadcaster matches claim their channel first; a league
 * suggestion for an unknown broadcaster must never take a channel
 * an overlapping match already claims (that put two simultaneous
 * matches on beIN Sports 1). No free channel = no Watch, never a
 * wrong/shared channel.
 */
export function resolveMatchChannels(
    matches: readonly FootballMatch[],
    channels: readonly MatchChannel[]
): ReadonlyMap<string, MatchChannel | null> {
    const assigned = new Map<string, MatchChannel | null>();
    const claims: { identity: string; match: FootballMatch }[] = [];
    for (const match of matches) {
        const exact = matchBroadcasterChannel(match.broadcaster, channels);
        assigned.set(match.id, exact);
        const identity = channelIdentity(match.broadcaster);
        if (identity) claims.push({ identity, match });
        else if (exact)
            claims.push({ identity: channelIdentity(exact.name), match });
    }
    for (const match of matches) {
        if (assigned.get(match.id)) continue;
        const taken = new Set(
            claims
                .filter((c) => c.match.id !== match.id && overlaps(c.match, match))
                .map((c) => c.identity)
        );
        const free = channels.filter(
            (c) => !taken.has(channelIdentity(c.name))
        );
        const league = MATCH_LEAGUES.find((l) => l.id === match.leagueId);
        const suggested = league ? suggestChannel(league, free) : null;
        assigned.set(match.id, suggested);
        if (suggested)
            claims.push({
                identity: channelIdentity(suggested.name),
                match,
            });
    }
    return assigned;
}
