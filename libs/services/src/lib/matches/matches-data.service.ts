import { inject, Injectable } from '@angular/core';
import type { PlaylistMeta } from '@iptvnator/shared/interfaces';
import { XtreamCatalogFetchService } from '../xtream-catalog-fetch.service';
import {
    espnDateParams,
    MATCH_LEAGUES,
    matchDayWindow,
    parseEspnScoreboard,
    type FootballMatch,
    type MatchChannel,
    channelKeywordMatches,
} from './matches';
import {
    normalizeChannelName,
    resolveBroadcasterConflicts,
} from './matches-ranking';
import { parseScores365Games, scores365GamesUrl } from './scores365';
import { parseYallakoraMatches, yallakoraMatchCenterUrl } from './yallakora';

export interface MatchesDayResult {
    readonly matches: readonly FootballMatch[];
    readonly source: '365scores' | 'yallakora' | 'espn' | 'none';
    /** True only when every source failed (vs. a genuinely empty day). */
    readonly failed: boolean;
}

const FETCH_TIMEOUT_MS = 12_000;
const MAX_TEXT_CHARS = 4_000_000;
/** Cache lifetimes: live scores move, finished/other days barely do. */
const TTL_LIVE_MS = 45_000;
const TTL_TODAY_MS = 3 * 60_000;
const TTL_OTHER_DAY_MS = 15 * 60_000;
const TTL_CHANNELS_MS = 10 * 60_000;
/** ESPN fallback fan-out cap (7 leagues x up to 2 UTC dates). */
const ESPN_CONCURRENCY = 4;

interface CacheEntry {
    readonly result: MatchesDayResult;
    readonly savedAtMs: number;
    /** Yallakora enrichment already merged into `result`. */
    readonly enriched: boolean;
}

type EnrichedListener = (result: MatchesDayResult, dateKey: string) => void;

/**
 * Shared matches fetching for the matches page, the dashboard section
 * and the sidebar live badge. One in-flight request per day is shared
 * by every caller and results are cached with a TTL, so navigating
 * between home/matches (or the badge timer) never refetches.
 *
 * 365Scores is primary (all leagues incl. Egyptian, no key) and is
 * returned as soon as it lands; Yallakora broadcaster/commentator
 * enrichment merges in afterwards via the optional listener instead
 * of blocking first paint on a full HTML page. Yallakora alone, then
 * ESPN, run only when 365Scores actually fails or returns nothing.
 * In Electron the text comes through the main-process IPC
 * (allowlisted hosts) because a file:// renderer's fetch is
 * CORS-blocked; the web build fetches directly.
 */
@Injectable({ providedIn: 'root' })
export class MatchesDataService {
    private readonly catalog = inject(XtreamCatalogFetchService);
    private readonly cache = new Map<string, CacheEntry>();
    private readonly inflight = new Map<string, Promise<MatchesDayResult>>();
    private readonly listeners = new Map<string, Set<EnrichedListener>>();
    private channelsCache: {
        readonly key: string;
        readonly savedAtMs: number;
        readonly channels: MatchChannel[];
    } | null = null;
    private channelsInflight: Promise<MatchChannel[]> | null = null;

    async loadDay(
        dayOffset: number,
        force = false,
        onEnriched?: EnrichedListener
    ): Promise<MatchesDayResult> {
        const result = await this.loadDayInternal(dayOffset, force, onEnriched);
        if (dayOffset !== 0) return result;
        // STRICT: a match that kicked off yesterday (e.g. 23:00) and is
        // still live after midnight stays in "live now" — merge
        // yesterday's live matches into today, deduplicated.
        const yesterday = await this.loadDayInternal(-1, force, undefined, false);
        const live = yesterday.matches.filter((m) => m.state === 'live');
        if (live.length === 0) return result;
        const seen = new Set(result.matches.map(matchIdentity));
        const extra = live.filter((m) => !seen.has(matchIdentity(m)));
        if (extra.length === 0) return result;
        return {
            ...result,
            matches: [...extra, ...result.matches].sort(
                (a, b) => a.kickoffMs - b.kickoffMs
            ),
        };
    }

    private async loadDayInternal(
        dayOffset: number,
        force = false,
        onEnriched?: EnrichedListener,
        allowEspn = true
    ): Promise<MatchesDayResult> {
        const nowMs = Date.now();
        const window = matchDayWindow(dayOffset, nowMs);
        if (onEnriched) this.addListener(window.dateKey, onEnriched);
        const cached = this.cache.get(window.dateKey);
        if (
            cached &&
            !force &&
            nowMs - cached.savedAtMs < ttlFor(cached, dayOffset, nowMs)
        ) {
            return cached.result;
        }
        const pending = this.inflight.get(window.dateKey);
        if (pending) return pending;
        const request = this.fetchDay(window, nowMs, cached, allowEspn)
            .then((result) => {
                if (!result.failed) {
                    const previous = this.cache.get(window.dateKey);
                    this.cache.set(window.dateKey, {
                        result,
                        savedAtMs: Date.now(),
                        enriched:
                            result.source !== '365scores' ||
                            (previous?.enriched ?? false),
                    });
                }
                return result;
            })
            .finally(() => this.inflight.delete(window.dateKey));
        this.inflight.set(window.dateKey, request);
        return request;
    }

    private addListener(dateKey: string, listener: EnrichedListener): void {
        let set = this.listeners.get(dateKey);
        if (!set) {
            set = new Set();
            this.listeners.set(dateKey, set);
        }
        set.add(listener);
    }

    private async fetchDay(
        window: { fromMs: number; toMs: number; dateKey: string },
        nowMs: number,
        cached: CacheEntry | undefined,
        allowEspn = true
    ): Promise<MatchesDayResult> {
        // On a live refresh the broadcaster/commentator cannot have
        // changed, so reuse the enriched cache and skip Yallakora.
        const reuseEnrichment = cached?.enriched === true;
        const yallakoraPromise = reuseEnrichment
            ? null
            : this.fetchText(yallakoraMatchCenterUrl(window.dateKey))
                  .then((html) => parseYallakoraMatches(html, window, nowMs))
                  .catch(() => [] as FootballMatch[]);
        try {
            const text = await this.fetchText(
                scores365GamesUrl(window.dateKey)
            );
            const matches = parseScores365Games(
                JSON.parse(text) as unknown,
                window
            );
            if (matches.length > 0) {
                if (reuseEnrichment && cached) {
                    return {
                        matches: enrichBroadcasters(
                            matches,
                            cached.result.matches
                        ),
                        source: '365scores',
                        failed: false,
                    };
                }
                const result: MatchesDayResult = {
                    matches,
                    source: '365scores',
                    failed: false,
                };
                // Enrichment lands after first paint; listeners and
                // the cache get the merged result when it arrives.
                void yallakoraPromise?.then((yallakora) => {
                    if (yallakora.length === 0) return;
                    const enriched: MatchesDayResult = {
                        matches: enrichBroadcasters(matches, yallakora),
                        source: '365scores',
                        failed: false,
                    };
                    this.cache.set(window.dateKey, {
                        result: enriched,
                        savedAtMs: Date.now(),
                        enriched: true,
                    });
                    const set = this.listeners.get(window.dateKey);
                    if (set)
                        for (const listener of set)
                            listener(enriched, window.dateKey);
                });
                return result;
            }
        } catch {
            // Fall through to Yallakora, then ESPN.
        }
        const yallakora = yallakoraPromise ? await yallakoraPromise : [];
        if (yallakora.length > 0) {
            return {
                matches: resolveBroadcasterConflicts(yallakora),
                source: 'yallakora',
                failed: false,
            };
        }
        // Yesterday-live merge only: no ESPN fan-out for an empty day.
        if (!allowEspn) return { matches: [], source: 'none', failed: false };
        return this.fetchEspn(window);
    }

    private async fetchEspn(window: {
        fromMs: number;
        toMs: number;
    }): Promise<MatchesDayResult> {
        const jobs: Array<() => Promise<FootballMatch[]>> = [];
        for (const league of MATCH_LEAGUES) {
            if (!league.espnSlug) continue;
            for (const date of espnDateParams(window.fromMs, window.toMs)) {
                const url =
                    'https://site.api.espn.com/apis/site/v2/sports/soccer/' +
                    `${league.espnSlug}/scoreboard?dates=${date}`;
                jobs.push(async () =>
                    parseEspnScoreboard(
                        JSON.parse(await this.fetchText(url)) as unknown,
                        league.id,
                        window
                    )
                );
            }
        }
        const byId = new Map<string, FootballMatch>();
        let anyOk = false;
        let next = 0;
        const worker = async (): Promise<void> => {
            while (next < jobs.length) {
                const job = jobs[next++];
                try {
                    for (const match of await job()) byId.set(match.id, match);
                    anyOk = true;
                } catch {
                    // One league failing must not empty the rest.
                }
            }
        };
        await Promise.all(
            Array.from(
                { length: Math.min(ESPN_CONCURRENCY, jobs.length) },
                () => worker()
            )
        );
        return {
            matches: [...byId.values()].sort(
                (a, b) => a.kickoffMs - b.kickoffMs
            ),
            source: anyOk ? 'espn' : 'none',
            failed: !anyOk,
        };
    }

    private async fetchText(url: string): Promise<string> {
        const bridge = window.electron?.fetchMatchSourceText;
        if (typeof bridge === 'function') {
            return (await bridge(url)).slice(0, MAX_TEXT_CHARS);
        }
        const response = await fetch(url, {
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return (await response.text()).slice(0, MAX_TEXT_CHARS);
    }

    /**
     * The user's live channels that could carry a match (broadcaster
     * aliases / league keywords only), with their stream_icon logos.
     * Cached and shared: the full live catalog is the heaviest fetch
     * on the page and must not repeat per mount/navigation.
     */
    async loadChannels(
        playlist: PlaylistMeta | undefined
    ): Promise<MatchChannel[]> {
        if (!playlist?.serverUrl || !playlist.username) return [];
        const key = `${playlist._id}|${playlist.serverUrl}|${playlist.username}`;
        const cached = this.channelsCache;
        if (
            cached &&
            cached.key === key &&
            Date.now() - cached.savedAtMs < TTL_CHANNELS_MS
        ) {
            return cached.channels;
        }
        if (this.channelsInflight) return this.channelsInflight;
        this.channelsInflight = (async (): Promise<MatchChannel[]> => {
            try {
                const content = await this.catalog.content(playlist, 'live');
                const channels = content
                    .map((row): MatchChannel => ({
                        name: String(row['name'] ?? ''),
                        icon: String(row['stream_icon'] ?? ''),
                        streamId: Number(row['stream_id']),
                        categoryId: String(row['category_id'] ?? ''),
                        playlistId: playlist._id,
                    }))
                    .filter(
                        (c) =>
                            c.name !== '' &&
                            c.streamId > 0 &&
                            isMatchChannelName(c.name)
                    );
                this.channelsCache = {
                    key,
                    savedAtMs: Date.now(),
                    channels,
                };
                return channels;
            } catch {
                // No suggestion is better than a wrong one; Watch explains.
                return cached?.key === key ? cached.channels : [];
            } finally {
                this.channelsInflight = null;
            }
        })();
        return this.channelsInflight;
    }
}

function ttlFor(entry: CacheEntry, dayOffset: number, nowMs: number): number {
    if (
        entry.result.matches.some(
            (m) =>
                m.state === 'live' ||
                // A late kickoff may turn live after midnight; do not let
                // yesterday's long cache hide it from "live now".
                (dayOffset < 0 &&
                    m.state === 'upcoming' &&
                    m.kickoffMs > nowMs - 4 * 3600_000)
        )
    ) {
        return TTL_LIVE_MS;
    }
    return dayOffset === 0 ? TTL_TODAY_MS : TTL_OTHER_DAY_MS;
}

/** Channel names that can carry an approved league's matches. */
const MATCH_CHANNEL_HINTS: readonly string[] = [
    'on sport',
    'on sports',
    'ontime',
    'on time',
    'اون سبورت',
    'اون سبورتس',
    'اون تايم',
    'bein',
    'بي ان',
    'ssc',
    'thmanyah',
    'thamaniah',
    'thamaniyah',
    'thamanya',
    'thmanayah',
    'ثمانيه',
    'الثمانيه',
    'alkass',
    'الكاس',
    'abu dhabi',
    'ابوظبي',
    'ad sports',
    'dubai sports',
    'دبي الرياضيه',
    'sharjah',
    'الشارقه',
    'ksa sports',
    'السعوديه الرياضيه',
    'al rabiaa',
    'الرابعه',
];

export function isMatchChannelName(name: string): boolean {
    const normalized = normalizeChannelName(name);
    // STRICT whole-word: 'ssc' inside 'Tagesschau' must not pass.
    return MATCH_CHANNEL_HINTS.some((hint) =>
        channelKeywordMatches(normalized, normalizeChannelName(hint))
    );
}

function normalizeTeam(name: string): string {
    return name
        .replace(/[ً-ٰٟ]/g, '')
        .replace(/إ|أ|آ/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function editDistance(a: string, b: string): number {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) rows[0][j] = j;
    for (let i = 1; i <= a.length; i++)
        for (let j = 1; j <= b.length; j++)
            rows[i][j] = Math.min(
                rows[i - 1][j] + 1,
                rows[i][j - 1] + 1,
                rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
    return rows[a.length][b.length];
}

/** Same club written differently (نوتنجهام / نوتينجهام فورست). */
function teamSimilar(a: string, b: string): boolean {
    const x = normalizeTeam(a);
    const y = normalizeTeam(b);
    if (!x || !y) return false;
    if (x === y || x.includes(y) || y.includes(x)) return true;
    const longest = Math.max(x.length, y.length);
    return longest >= 5 && editDistance(x, y) <= Math.max(1, longest / 6);
}

/**
 * Copy broadcaster/commentator from Yallakora onto primary matches.
 * STRICT: sources spell clubs differently (365Scores نوتنجهام فورست
 * vs Yallakora نوتينجهام فورست), and an exact-name join silently
 * dropped that match's beIN Sports 5, so the league suggestion put
 * it on beIN Sports 1 beside another simultaneous match. Join by
 * league + kickoff + both clubs similar; then no two simultaneous
 * matches may claim the same broadcaster.
 */
export function enrichBroadcasters(
    matches: readonly FootballMatch[],
    yallakora: readonly FootballMatch[]
): FootballMatch[] {
    if (yallakora.length === 0)
        return resolveBroadcasterConflicts(matches);
    const enriched = matches.map((match) => {
        const hit = yallakora
            .filter(
                (y) =>
                    y.leagueId === match.leagueId &&
                    Math.abs(y.kickoffMs - match.kickoffMs) <= 90 * 60_000 &&
                    teamSimilar(y.homeName, match.homeName) &&
                    teamSimilar(y.awayName, match.awayName)
            )
            .sort(
                (a, b) =>
                    Math.abs(a.kickoffMs - match.kickoffMs) -
                    Math.abs(b.kickoffMs - match.kickoffMs)
            )[0];
        if (!hit || (!hit.broadcaster && !hit.commentator)) return match;
        return {
            ...match,
            broadcaster: match.broadcaster || hit.broadcaster,
            commentator: match.commentator || hit.commentator,
        };
    });
    return resolveBroadcasterConflicts(enriched);
}

/** Identity for cross-day deduplication (ids differ between sources). */
function matchIdentity(match: FootballMatch): string {
    return [
        match.leagueId,
        match.kickoffMs,
        normalizeTeam(match.homeName),
        normalizeTeam(match.awayName),
    ].join('|');
}
