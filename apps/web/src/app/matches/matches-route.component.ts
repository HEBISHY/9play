import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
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
    buildMatchReminder,
    MATCH_LEAGUES,
    resolveMatchChannels,
    matchDayWindow,
    MatchesDataService,
    rankMatches,
    REMINDER_LEAD_OPTIONS_MINUTES,
    RemindersService,
    type FootballMatch,
    type MatchChannel,
} from '@iptvnator/services';
import { MatchCardComponent } from '@iptvnator/ui/components';

const CACHE_STORAGE = '9play.matches.cache.v2';
const LEGACY_REMINDERS_STORAGE = '9play.matches.reminders.v1';
const REFRESH_MS = 60_000;

interface MatchesCache {
    readonly savedAtMs: number;
    readonly dayKey: string;
    readonly matches: readonly FootballMatch[];
}

/**
 * `/workspace/matches` — all important matches by default, ranked
 * live/importance/proximity (365Scores-style); no league choice is
 * required; league names are not shown at all.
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
export class MatchesRouteComponent implements OnInit, AfterViewInit {
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly data = inject(MatchesDataService);
    private readonly remindersService = inject(RemindersService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly host = inject(ElementRef<HTMLElement>);
    /** Competition logos that failed: hidden, never broken icons. */
    readonly failedLeagueLogos = signal<ReadonlySet<string>>(new Set());
    onLeagueLogoError(url: string): void {
        this.failedLeagueLogos.update((set) => new Set(set).add(url));
    }
    private readonly playlists = inject(Store).selectSignal(
        selectAllPlaylistsMeta
    );

    readonly day = signal(0);
    readonly matches = signal<readonly FootballMatch[]>([]);
    readonly loading = signal(true);
    readonly staleAtMs = signal<number | null>(null);
    readonly failed = signal(false);
    readonly channels = signal<readonly MatchChannel[]>([]);
    readonly leadOptions = REMINDER_LEAD_OPTIONS_MINUTES;
    readonly leadMinutes = this.remindersService.leadMinutes;
    readonly reminders = computed(
        () => new Set(this.remindersService.reminders().map((r) => r.id))
    );
    readonly notice = signal('');
    /** STRICT: tomorrow at full strength, same as today — every
     * match, league-grouped, enriched, never a top-3 teaser. */
    readonly tomorrowMatches = signal<readonly FootballMatch[]>([]);
    readonly tomorrowGroups = computed(() =>
        groupByLeague(rankMatches(this.tomorrowMatches(), Date.now()))
    );
    /** 365Scores pattern: a horizontally scrollable strip of days
     * (a week back, a week ahead) instead of yesterday/today/
     * tomorrow buttons. */
    readonly dayChips = computed<readonly DayChip[]>(() => {
        const locale = this.isArabic() ? 'ar-EG' : 'en-GB';
        const weekday = new Intl.DateTimeFormat(locale, {
            weekday: 'short',
        });
        const date = new Intl.DateTimeFormat(locale, {
            day: 'numeric',
            month: 'short',
        });
        return Array.from({ length: 15 }, (_, i) => i - 7).map(
            (offset) => {
                const { fromMs } = matchDayWindow(offset, Date.now());
                const when = new Date(fromMs);
                return {
                    offset,
                    weekday: weekday.format(when),
                    date: date.format(when),
                    isToday: offset === 0,
                };
            }
        );
    });
    /** STRICT: "live now" is a fixed section on top, whatever day
     * shortcut is selected; yesterday/today/tomorrow only navigate. */
    readonly liveNow = signal<readonly FootballMatch[]>([]);

    /** Every important match, ranked; no league names or filter. */
    readonly displayed = computed(() =>
        rankMatches(this.matches(), Date.now())
    );
    readonly liveMatches = computed(() =>
        rankMatches(this.liveNow(), Date.now()).filter(
            (m) => m.state === 'live'
        )
    );
    // 365Scores pattern: live first always, then upcoming/finished in
    // clear chronological order inside their sections.
    readonly upcomingMatches = computed(() =>
        this.displayed()
            .filter((m) => m.state === 'upcoming')
            .sort((a, b) => a.kickoffMs - b.kickoffMs)
    );
    /** Starting within 2 hours: its own "starts soon" section. */
    readonly soonMatches = computed(() => {
        const now = Date.now();
        return this.upcomingMatches()
            .filter((m) => m.kickoffMs - now <= 2 * 3600_000)
            .sort((a, b) => a.kickoffMs - b.kickoffMs);
    });
    readonly laterMatches = computed(() => {
        const soon = new Set(this.soonMatches().map((m) => m.id));
        return this.upcomingMatches().filter((m) => !soon.has(m.id));
    });
    readonly finishedMatches = computed(() =>
        this.displayed()
            .filter((m) => m.state === 'finished')
            .sort((a, b) => b.kickoffMs - a.kickoffMs)
    );
    readonly hasLive = computed(() => this.liveMatches().length > 0);
    /** 365Scores grouping: competition heading over its matches. */
    readonly liveGroups = computed(() => groupByLeague(this.liveMatches()));
    readonly soonGroups = computed(() => groupByLeague(this.soonMatches()));
    readonly laterGroups = computed(() =>
        groupByLeague(this.laterMatches())
    );
    readonly finishedGroups = computed(() =>
        groupByLeague(this.finishedMatches())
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

    ngOnInit(): void {
        void this.load();
        void this.loadLiveNow();
        void this.loadChannels();
        this.timer = setInterval(() => {
            // Real minute/halftime/stoppage and "starts in" need a
            // refresh every minute while anything is live or near.
            void this.loadLiveNow(true);
            if (this.day() === 0) void this.load(true);
        }, REFRESH_MS);
        this.destroyRef.onDestroy(() => clearInterval(this.timer));
    }

    ngAfterViewInit(): void {
        this.scrollSelectedDayIntoView();
    }

    setDay(day: number): void {
        if (this.day() === day) return;
        this.day.set(day);
        this.scrollSelectedDayIntoView();
        void this.load();
    }

    private scrollSelectedDayIntoView(): void {
        requestAnimationFrame(() => {
            this.host.nativeElement
                .querySelector(`[data-day-offset="${this.day()}"]`)
                ?.scrollIntoView({
                    behavior: 'smooth',
                    inline: 'center',
                    block: 'nearest',
                });
        });
    }

    /** STRICT: channels assigned to all matches at once, so two
     * simultaneous matches never share one channel. */
    readonly assignedChannels = computed(() =>
        resolveMatchChannels(
            [
                ...this.matches(),
                ...this.liveNow(),
                ...this.tomorrowMatches(),
            ],
            this.channels()
        )
    );

    channelFor(match: FootballMatch): MatchChannel | null {
        return this.assignedChannels().get(match.id) ?? null;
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
        const channel = this.channelFor(match);
        const target = channel
            ? buildXtreamNavigationTarget({
                  playlistId: channel.playlistId,
                  type: 'live',
                  categoryId: channel.categoryId,
                  itemId: channel.streamId,
                  title: channel.name,
              })
            : null;
        const enabled = this.remindersService.toggle(
            buildMatchReminder(
                match,
                channel,
                channel && target
                    ? {
                          link: target.link,
                          state: target.state,
                          channelName: channel.name,
                      }
                    : undefined,
                this.isArabic()
            )
        );
        this.notice.set(
            this.translate.instant(
                enabled ? 'REMINDERS.ENABLED' : 'REMINDERS.DISABLED'
            )
        );
    }

    setLead(event: Event): void {
        this.remindersService.setLeadMinutes(
            Number((event.target as HTMLSelectElement).value)
        );
    }

    /** One-time migration of pre-round-5 match reminder ids. */
    private migrateLegacyReminders(matches: readonly FootballMatch[]): void {
        const raw = localStorage.getItem(LEGACY_REMINDERS_STORAGE);
        if (!raw) return;
        let ids: string[] = [];
        try {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                ids = parsed.filter(
                    (v): v is string => typeof v === 'string'
                );
            }
        } catch {
            ids = [];
        }
        for (const match of matches) {
            if (
                ids.includes(match.id) &&
                match.state === 'upcoming' &&
                !this.remindersService.has(match.id)
            ) {
                this.toggleReminder(match);
            }
        }
        localStorage.removeItem(LEGACY_REMINDERS_STORAGE);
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
                .loadDay(1, false, (result) => {
                    if (this.day() === 0) {
                        this.tomorrowMatches.set(result.matches);
                    }
                })
                .then((tomorrow) => {
                    if (this.day() === 0) {
                        this.tomorrowMatches.set(tomorrow.matches);
                    }
                })
                .catch(() => this.tomorrowMatches.set([]));
        } else {
            this.tomorrowMatches.set([]);
        }
        if (request !== this.request) return;
        this.loading.set(false);
        if (!result.failed) {
            this.matches.set(result.matches);
            this.migrateLegacyReminders(result.matches);
            if (dayAtLoad === 0) this.liveNow.set(result.matches);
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

    private async loadLiveNow(quiet = false): Promise<void> {
        try {
            const result = await this.data.loadDay(0, quiet);
            if (!result.failed) this.liveNow.set(result.matches);
        } catch {
            // Keep the last live section rather than blanking it.
        }
    }

    private async loadChannels(): Promise<void> {
        const playlist = this.playlists().find(
            (p) => p.serverUrl && p.username
        );
        this.channels.set(await this.data.loadChannels(playlist));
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

export interface DayChip {
    readonly offset: number;
    readonly weekday: string;
    readonly date: string;
    readonly isToday: boolean;
}

export interface MatchLeagueGroup {
    readonly name: string;
    readonly matches: readonly FootballMatch[];
}

export function groupByLeague(
    matches: readonly FootballMatch[]
): MatchLeagueGroup[] {
    const groups = new Map<string, FootballMatch[]>();
    for (const match of matches) {
        const name =
            match.leagueName ||
            MATCH_LEAGUES.find((l) => l.id === match.leagueId)?.nameAr ||
            '';
        const list = groups.get(name) ?? [];
        list.push(match);
        groups.set(name, list);
    }
    return [...groups.entries()].map(([name, list]) => ({
        name,
        matches: list,
    }));
}
