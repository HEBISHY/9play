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
} from './matches';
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

/**
 * Shared matches fetching for the matches page and the dashboard
 * section. 365Scores first (all leagues incl. Egyptian, no key),
 * enriched with Yallakora broadcaster/commentator; Yallakora alone,
 * then ESPN, as fallbacks so the page does not empty. In Electron the text comes
 * through the main-process IPC (allowlisted hosts) because a file://
 * renderer's fetch is CORS-blocked; the web build fetches directly.
 */
@Injectable({ providedIn: 'root' })
export class MatchesDataService {
    private readonly catalog = inject(XtreamCatalogFetchService);
    private readonly cache = new Map<string, MatchesDayResult>();

    async loadDay(dayOffset: number, force = false): Promise<MatchesDayResult> {
        const nowMs = Date.now();
        const window = matchDayWindow(dayOffset, nowMs);
        const cached = this.cache.get(window.dateKey);
        if (cached && !force) return cached;
        const result = await this.fetchDay(window, nowMs);
        if (!result.failed) this.cache.set(window.dateKey, result);
        return result;
    }

    private async fetchDay(
        window: { fromMs: number; toMs: number; dateKey: string },
        nowMs: number
    ): Promise<MatchesDayResult> {
        // Yallakora carries broadcaster/commentator; fetch it alongside
        // the primary feed and enrich by team-name match.
        const yallakoraPromise = this.fetchText(
            yallakoraMatchCenterUrl(window.dateKey)
        )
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
                const enriched = enrichBroadcasters(
                    matches,
                    await yallakoraPromise
                );
                return {
                    matches: enriched,
                    source: '365scores',
                    failed: false,
                };
            }
        } catch {
            // Fall through to Yallakora, then ESPN.
        }
        const yallakora = await yallakoraPromise;
        if (yallakora.length > 0) {
            return { matches: yallakora, source: 'yallakora', failed: false };
        }
        // No Array.prototype.flatMap: the production web lib is es2018.
        type EspnResult =
            | { status: 'fulfilled'; value: FootballMatch[] }
            | { status: 'rejected' };
        const requests: Array<Promise<EspnResult>> = [];
        for (const league of MATCH_LEAGUES) {
            if (!league.espnSlug) continue;
            for (const date of espnDateParams(window.fromMs, window.toMs)) {
                requests.push(
                    (async (): Promise<EspnResult> => {
                        try {
                            const url =
                                'https://site.api.espn.com/apis/site/v2/sports/soccer/' +
                                `${league.espnSlug}/scoreboard?dates=${date}`;
                            const text = await this.fetchText(url);
                            return {
                                status: 'fulfilled',
                                value: parseEspnScoreboard(
                                    JSON.parse(text) as unknown,
                                    league.id,
                                    window
                                ),
                            };
                        } catch {
                            return { status: 'rejected' };
                        }
                    })()
                );
            }
        }
        const settled = await Promise.all(requests);
        const byId = new Map<string, FootballMatch>();
        for (const entry of settled) {
            if (entry.status === 'fulfilled') {
                for (const match of entry.value) byId.set(match.id, match);
            }
        }
        const anyOk = settled.some((entry) => entry.status === 'fulfilled');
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

    /** The user's live channels with their own stream_icon logos. */
    async loadChannels(
        playlist: PlaylistMeta | undefined
    ): Promise<MatchChannel[]> {
        if (!playlist?.serverUrl || !playlist.username) return [];
        try {
            const content = await this.catalog.content(playlist, 'live');
            return content
                .map((row): MatchChannel => ({
                    name: String(row['name'] ?? ''),
                    icon: String(row['stream_icon'] ?? ''),
                    streamId: Number(row['stream_id']),
                    categoryId: String(row['category_id'] ?? ''),
                    playlistId: playlist._id,
                }))
                .filter((c) => c.name !== '' && c.streamId > 0);
        } catch {
            // No suggestion is better than a wrong one; Watch explains.
            return [];
        }
    }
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

/** Copy broadcaster/commentator from Yallakora onto primary matches. */
export function enrichBroadcasters(
    matches: readonly FootballMatch[],
    yallakora: readonly FootballMatch[]
): FootballMatch[] {
    if (yallakora.length === 0) return [...matches];
    return matches.map((match) => {
        const hit = yallakora.find(
            (y) =>
                y.leagueId === match.leagueId &&
                normalizeTeam(y.homeName) === normalizeTeam(match.homeName) &&
                normalizeTeam(y.awayName) === normalizeTeam(match.awayName)
        );
        if (!hit || (!hit.broadcaster && !hit.commentator)) return match;
        return {
            ...match,
            broadcaster: match.broadcaster || hit.broadcaster,
            commentator: match.commentator || hit.commentator,
        };
    });
}
