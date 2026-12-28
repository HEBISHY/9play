import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    OnInit,
    signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { selectAllPlaylistsMeta } from '@iptvnator/m3u-state';
import { buildXtreamNavigationTarget } from '@iptvnator/portal/shared/util';
import {
    arabicTeamName,
    espnDatesParam,
    groupMatches,
    MATCH_LEAGUES,
    matchDayWindow,
    parseApiFootballFixtures,
    parseEspnScoreboard,
    reminderDue,
    suggestChannel,
    XtreamCatalogFetchService,
    type FootballMatch,
    type MatchChannel,
    type MatchLeague,
    type MatchLeagueId,
} from '@iptvnator/services';

/** User's own free API-Football key. Local only: never synced or exported. */
export const API_FOOTBALL_KEY_STORAGE = '9play.matches.apiFootballKey';
const CACHE_STORAGE = '9play.matches.cache.v1';
const REMINDERS_STORAGE = '9play.matches.reminders.v1';
const REFRESH_MS = 60_000;

interface MatchesCache {
    readonly savedAtMs: number;
    readonly dayKey: string;
    readonly matches: readonly FootballMatch[];
}

/**
 * `/workspace/matches` — the Matches tab inside Live (approved concept
 * 2026-12-28). ESPN unofficial scoreboard (no key) for Saudi + big five +
 * Champions League; Egyptian league via the user's free API-Football key
 * because ESPN does not serve it (egy.1 → HTTP 400, verified 2026-12-28).
 */
@Component({
    selector: 'app-matches-route',
    imports: [TranslateModule],
    templateUrl: './matches-route.component.html',
    styleUrl: './matches-route.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MatchesRouteComponent implements OnInit {
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly catalog = inject(XtreamCatalogFetchService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly playlists = inject(Store).selectSignal(
        selectAllPlaylistsMeta
    );

    readonly leagues = MATCH_LEAGUES;
    readonly day = signal(0);
    readonly filter = signal<MatchLeagueId | 'all'>('all');
    readonly matches = signal<readonly FootballMatch[]>([]);
    readonly loading = signal(true);
    readonly staleAtMs = signal<number | null>(null);
    readonly failed = signal(false);
    readonly channels = signal<readonly MatchChannel[]>([]);
    readonly reminders = signal<ReadonlySet<string>>(loadReminders());
    readonly apiKey = signal(
        localStorage.getItem(API_FOOTBALL_KEY_STORAGE) ?? ''
    );
    readonly keyDraft = signal('');
    readonly notice = signal('');

    readonly groups = computed(() =>
        groupMatches(this.matches(), this.filter())
    );
    readonly hasLive = computed(() =>
        this.matches().some((m: FootballMatch) => m.state === 'live')
    );
    readonly isArabic = computed(() =>
        (this.translate.currentLang ?? 'ar').startsWith('ar')
    );
    readonly dateLabel = computed(() => {
        const { fromMs } = matchDayWindow(this.day(), Date.now());
        return new Intl.DateTimeFormat(this.isArabic() ? 'ar-EG' : 'en-GB', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
        }).format(new Date(fromMs));
    });

    private request = 0;
    private timer?: ReturnType<typeof setInterval>;
    private readonly firedReminders = new Set<string>();

    ngOnInit(): void {
        void this.load();
        void this.loadChannels();
        this.timer = setInterval(() => {
            this.checkReminders();
            if (this.hasLive() && this.day() === 0) void this.load(true);
        }, REFRESH_MS);
        this.destroyRef.onDestroy(() => clearInterval(this.timer));
    }

    setDay(day: number): void {
        if (this.day() === day) return;
        this.day.set(day);
        void this.load();
    }

    setFilter(filter: MatchLeagueId | 'all'): void {
        this.filter.set(filter);
    }

    leagueName(league: MatchLeague): string {
        return this.isArabic() ? league.nameAr : league.nameEn;
    }

    teamName(name: string): string {
        return this.isArabic() ? arabicTeamName(name) : name;
    }

    timeLabel(match: FootballMatch): string {
        return new Intl.DateTimeFormat(this.isArabic() ? 'ar-EG' : 'en-GB', {
            hour: 'numeric',
            minute: '2-digit',
        }).format(new Date(match.kickoffMs));
    }

    suggested(match: FootballMatch): MatchChannel | null {
        const league = MATCH_LEAGUES.find(
            (l: MatchLeague) => l.id === match.leagueId
        );
        return league ? suggestChannel(league, this.channels()) : null;
    }

    watch(match: FootballMatch): void {
        const channel = this.suggested(match);
        if (!channel) {
            this.notice.set(
                this.translate.instant('MATCHES.NO_CHANNEL_SUGGESTION')
            );
            return;
        }
        const target = buildXtreamNavigationTarget({
            playlistId: channel.playlistId,
            type: 'live',
            categoryId: channel.categoryId,
            itemId: channel.streamId,
            title: channel.name,
        });
        void this.router.navigate(target.link, { state: target.state });
    }

    toggleReminder(match: FootballMatch): void {
        const next = new Set(this.reminders());
        if (next.has(match.id)) next.delete(match.id);
        else next.add(match.id);
        this.reminders.set(next);
        localStorage.setItem(REMINDERS_STORAGE, JSON.stringify([...next]));
    }

    saveKey(): void {
        const key = this.keyDraft().trim();
        if (!key) return;
        localStorage.setItem(API_FOOTBALL_KEY_STORAGE, key);
        this.apiKey.set(key);
        this.keyDraft.set('');
        void this.load();
    }

    openChannels(): void {
        const playlist = this.playlists().find(
            (p: { serverUrl?: string }) => p.serverUrl
        );
        if (playlist) {
            void this.router.navigate([
                '/workspace/xtreams',
                playlist._id,
                'live',
            ]);
        }
    }

    private async load(quiet = false): Promise<void> {
        const request = ++this.request;
        if (!quiet) this.loading.set(true);
        const window = matchDayWindow(this.day(), Date.now());
        const settle = async (
            job: Promise<FootballMatch[]>
        ): Promise<{ status: string; value?: FootballMatch[] }> => {
            try {
                return { status: 'fulfilled', value: await job };
            } catch {
                return { status: 'rejected' };
            }
        };
        const results = await Promise.all([
            ...([] as Promise<{ status: string; value?: FootballMatch[] }>[]),
            ...MATCH_LEAGUES.filter((l: MatchLeague) => l.espnSlug).map(
                (league: MatchLeague) =>
                    settle(
                        (async () => {
                            const url =
                                'https://site.api.espn.com/apis/site/v2/sports/soccer/' +
                                `${league.espnSlug}/scoreboard?dates=${espnDatesParam(window.fromMs, window.toMs)}`;
                            const response = await fetch(url);
                            if (!response.ok)
                                throw new Error(`ESPN ${response.status}`);
                            return parseEspnScoreboard(
                                await response.json(),
                                league.id,
                                window
                            );
                        })()
                    )
            ),
            settle(this.loadEgyptian(window)),
        ]);
        if (request !== this.request) return;
        const matches: FootballMatch[] = [];
        let anyFailed = false;
        for (const result of results) {
            if (result.status === 'fulfilled' && result.value)
                matches.push(...result.value);
            else anyFailed = true;
        }
        this.loading.set(false);
        if (matches.length > 0 || !anyFailed) {
            this.matches.set(matches);
            this.failed.set(false);
            this.staleAtMs.set(null);
            localStorage.setItem(
                CACHE_STORAGE,
                JSON.stringify({
                    savedAtMs: Date.now(),
                    dayKey: window.dateKey,
                    matches,
                } satisfies MatchesCache)
            );
            return;
        }
        // Source failed: show the last good data with its time, never blank.
        const cache = loadCache(window.dateKey);
        this.matches.set(cache?.matches ?? []);
        this.staleAtMs.set(cache?.savedAtMs ?? null);
        this.failed.set(true);
    }

    private async loadEgyptian(window: {
        fromMs: number;
        toMs: number;
        dateKey: string;
    }): Promise<FootballMatch[]> {
        const key = this.apiKey().trim();
        if (!key) return [];
        const response = await fetch(
            'https://v3.football.api-sports.io/fixtures' +
                `?league=233&season=${new Date(window.fromMs).getFullYear()}` +
                `&date=${window.dateKey}`,
            { headers: { 'x-apisports-key': key } }
        );
        if (!response.ok) throw new Error(`API-Football ${response.status}`);
        return parseApiFootballFixtures(await response.json(), window);
    }

    private async loadChannels(): Promise<void> {
        const playlist = this.playlists().find(
            (p: { serverUrl?: string; username?: string }) =>
                p.serverUrl && p.username
        );
        if (!playlist) return;
        try {
            const content = await this.catalog.content(playlist, 'live');
            this.channels.set(
                content
                    .map((row: Record<string, unknown>): MatchChannel => ({
                        name: String(row['name'] ?? ''),
                        streamId: Number(row['stream_id']),
                        categoryId: String(row['category_id'] ?? ''),
                        playlistId: playlist._id,
                    }))
                    .filter(
                        (c: MatchChannel) => c.name !== '' && c.streamId > 0
                    )
            );
        } catch {
            // No suggestion is better than a wrong one; Watch explains.
            this.channels.set([]);
        }
    }

    private checkReminders(): void {
        const now = Date.now();
        for (const match of this.matches()) {
            if (!this.reminders().has(match.id)) continue;
            if (!reminderDue(match, now, this.firedReminders)) continue;
            this.firedReminders.add(match.id);
            const text = this.translate.instant('MATCHES.REMINDER_SOON', {
                home: this.teamName(match.homeName),
                away: this.teamName(match.awayName),
            });
            this.notice.set(text);
            if (
                'Notification' in window &&
                Notification.permission === 'granted'
            ) {
                new Notification('9PLAY', { body: text });
            }
        }
    }
}

function loadReminders(): ReadonlySet<string> {
    try {
        const parsed: unknown = JSON.parse(
            localStorage.getItem(REMINDERS_STORAGE) ?? '[]'
        );
        return new Set(
            Array.isArray(parsed)
                ? parsed.filter((v): v is string => typeof v === 'string')
                : []
        );
    } catch {
        return new Set();
    }
}

function loadCache(dayKey: string): MatchesCache | null {
    try {
        const parsed = JSON.parse(
            localStorage.getItem(CACHE_STORAGE) ?? 'null'
        ) as MatchesCache | null;
        return parsed?.dayKey === dayKey ? parsed : null;
    } catch {
        return null;
    }
}
