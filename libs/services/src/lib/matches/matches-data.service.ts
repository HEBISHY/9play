import { inject, Injectable } from '@angular/core';
import type { PlaylistMeta } from '@iptvnator/shared/interfaces';
import { XtreamCatalogFetchService } from '../xtream-catalog-fetch.service';
import {
    espnDatesParam,
    MATCH_LEAGUES,
    matchDayWindow,
    parseEspnScoreboard,
    type FootballMatch,
    type MatchChannel,
} from './matches';
import { parseYallakoraMatches, yallakoraMatchCenterUrl } from './yallakora';

export interface MatchesDayResult {
    readonly matches: readonly FootballMatch[];
    readonly source: 'yallakora' | 'espn' | 'none';
    /** True only when every source failed (vs. a genuinely empty day). */
    readonly failed: boolean;
}

const FETCH_TIMEOUT_MS = 12_000;
const MAX_TEXT_CHARS = 4_000_000;

/**
 * Shared matches fetching for the matches page and the dashboard
 * section. Yallakora match center first (broadcaster + commentator,
 * no key); ESPN scoreboard as fallback. In Electron the text comes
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
        try {
            const html = await this.fetchText(
                yallakoraMatchCenterUrl(window.dateKey)
            );
            const matches = parseYallakoraMatches(html, window, nowMs);
            if (matches.length > 0) {
                return { matches, source: 'yallakora', failed: false };
            }
        } catch {
            // Fall through to ESPN.
        }
        const settled = await Promise.all(
            MATCH_LEAGUES.filter((league) => league.espnSlug).map(
                async (
                    league
                ): Promise<
                    | { status: 'fulfilled'; value: FootballMatch[] }
                    | { status: 'rejected' }
                > => {
                    try {
                        const url =
                            'https://site.api.espn.com/apis/site/v2/sports/soccer/' +
                            `${league.espnSlug}/scoreboard?dates=${espnDatesParam(window.fromMs, window.toMs)}`;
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
                }
            )
        );
        const matches: FootballMatch[] = [];
        for (const entry of settled) {
            if (entry.status === 'fulfilled') matches.push(...entry.value);
        }
        const anyOk = settled.some((entry) => entry.status === 'fulfilled');
        return {
            matches,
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
                .map(
                    (row): MatchChannel => ({
                        name: String(row['name'] ?? ''),
                        icon: String(row['stream_icon'] ?? ''),
                        streamId: Number(row['stream_id']),
                        categoryId: String(row['category_id'] ?? ''),
                        playlistId: playlist._id,
                    })
                )
                .filter((c) => c.name !== '' && c.streamId > 0);
        } catch {
            // No suggestion is better than a wrong one; Watch explains.
            return [];
        }
    }
}
