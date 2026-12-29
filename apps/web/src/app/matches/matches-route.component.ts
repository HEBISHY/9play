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
    MATCH_LEAGUES,
    matchBroadcasterChannel,
    matchDayWindow,
    MatchesDataService,
    rankMatches,
    reminderDue,
    suggestChannel,
    type FootballMatch,
    type MatchChannel,
    type MatchLeague,
    type MatchLeagueId,
} from '@iptvnator/services';
import { MatchCardComponent } from '@iptvnator/ui/components';

const CACHE_STORAGE = '9play.matches.cache.v2';
const REMINDERS_STORAGE = '9play.matches.reminders.v1';
const REFRESH_MS = 60_000;

interface MatchesCache {
    readonly savedAtMs: number;
    readonly dayKey: string;
    readonly matches: readonly FootballMatch[];
}

/**
 * `/workspace/matches` — all important matches by default, ranked
 * live/importance/proximity (365Scores-style); no league choice is
 * required and the league chips are an optional secondary filter.
 * Yallakora match center via MatchesDataService (main-process IPC in
 * Electron), ESPN fallback, no manual API key anywhere.
 */
@Component({
    selector: 'app-matches-route',
    imports: [TranslateModule, MatchCardComponent],
    templateUrl: './matches-route.component.html',
    styleUrl: './matches-route.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MatchesRouteComponent implements OnInit {
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly data = inject(MatchesDataService);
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
    readonly notice = signal('');
    readonly tomorrowTop = signal<readonly FootballMatch[]>([]);

    /** Ranked list; an empty league filter falls back to all matches. */
    readonly displayed = computed(() => {
        const ranked = rankMatches(this.matches(), Date.now());
        if (this.filter() === 'all') return ranked;
        const filtered = ranked.filter((m) => m.leagueId === this.filter());
        return filtered.length > 0 ? filtered : ranked;
    });
    readonly filterFellBack = computed(
        () =>
            this.filter() !== 'all' &&
            this.matches().length > 0 &&
            !this.matches().some((m) => m.leagueId === this.filter())
    );
    readonly liveMatches = computed(() =>
        this.displayed().filter((m) => m.state === 'live')
    );
    readonly upcomingMatches = computed(() =>
        this.displayed().filter((m) => m.state === 'upcoming')
    );
    readonly finishedMatches = computed(() =>
        this.displayed().filter((m) => m.state === 'finished')
    );
    readonly hasLive = computed(() =>
        this.matches().some((m) => m.state === 'live')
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

    /** Broadcaster/commentator merged in after first paint. */
    private readonly onEnriched = (
        result: { readonly matches: readonly FootballMatch[] },
        dateKey: string
    ): void => {
        const shown = matchDayWindow(this.day(), Date.now()).dateKey;
        if (!this.loading() && shown === dateKey) {
            this.matches.set(result.matches);
        }
    };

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

    /** Broadcaster's own channel first; league suggestion as fallback. */
    channelFor(match: FootballMatch): MatchChannel | null {
        const byBroadcaster = matchBroadcasterChannel(
            match.broadcaster,
            this.channels()
        );
        if (byBroadcaster) return byBroadcaster;
        const league = MATCH_LEAGUES.find((l) => l.id === match.leagueId);
        return league ? suggestChannel(league, this.channels()) : null;
    }

    watch(match: FootballMatch): void {
        const channel = this.channelFor(match);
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

    private async load(quiet = false): Promise<void> {
        const request = ++this.request;
        if (!quiet) this.loading.set(true);
        const window = matchDayWindow(this.day(), Date.now());
        const dayAtLoad = this.day();
        const result = await this.data.loadDay(
            dayAtLoad,
            quiet,
            this.onEnriched
        );
        if (this.day() === 0) {
            void this.data
                .loadDay(1)
                .then((tomorrow) =>
                    this.tomorrowTop.set(
                        rankMatches(tomorrow.matches, Date.now()).slice(0, 3)
                    )
                )
                .catch(() => this.tomorrowTop.set([]));
        } else {
            this.tomorrowTop.set([]);
        }
        if (request !== this.request) return;
        this.loading.set(false);
        if (!result.failed) {
            this.matches.set(result.matches);
            this.failed.set(false);
            this.staleAtMs.set(null);
            localStorage.setItem(
                CACHE_STORAGE,
                JSON.stringify({
                    savedAtMs: Date.now(),
                    dayKey: window.dateKey,
                    matches: result.matches,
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

    private async loadChannels(): Promise<void> {
        const playlist = this.playlists().find(
            (p) => p.serverUrl && p.username
        );
        this.channels.set(await this.data.loadChannels(playlist));
    }

    private checkReminders(): void {
        const now = Date.now();
        for (const match of this.matches()) {
            if (!this.reminders().has(match.id)) continue;
            if (!reminderDue(match, now, this.firedReminders)) continue;
            this.firedReminders.add(match.id);
            const name = (n: string) =>
                this.isArabic() ? arabicTeamName(n) : n;
            const text = this.translate.instant('MATCHES.REMINDER_SOON', {
                home: name(match.homeName),
                away: name(match.awayName),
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
