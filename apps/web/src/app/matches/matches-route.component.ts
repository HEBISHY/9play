import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    HostListener,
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
export class MatchesRouteComponent implements OnInit {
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

    readonly matches = signal<readonly FootballMatch[]>([]);
    readonly loading = signal(true);
    readonly staleAtMs = signal<number | null>(null);
    readonly failed = signal(false);
    readonly channels = signal<readonly MatchChannel[]>([]);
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
    /** STRICT (owner 2026-12-31): no top day strip at all — a
     * distinctive title and ONE button that activates live-now
     * only. Everything else stays exactly as approved. */
    readonly liveOnly = signal(false);
    toggleLiveOnly(): void {
        this.liveOnly.update((on) => !on);
    }
    /** "Live now" is a fixed section on top, always. */
    readonly liveNow = signal<readonly FootballMatch[]>([]);

    /** STRICT (365Scores spirit, owner video 2026-12-31): ONE
     * continuous list — wheel/scroll up loads previous days
     * (yesterday and beyond), scroll down loads tomorrow and the
     * coming days, each under its day/date/count heading, with a
     * floating «اليوم» button back to today. No odds anywhere. */
    readonly pastDays = signal<readonly MatchDayBlock[]>([]);
    readonly futureDays = signal<readonly MatchDayBlock[]>([]);
    readonly loadingPast = signal(false);
    readonly loadingFuture = signal(false);
    readonly showTodayButton = signal(false);
    private static readonly MAX_DAY_OFFSET = 14;

    readonly todayCount = computed(() => this.matches().length);

    dayLabel(offset: number): string {
        const { fromMs } = matchDayWindow(offset, Date.now());
        const date = new Intl.DateTimeFormat(
            this.isArabic() ? 'ar-EG' : 'en-GB',
            { weekday: 'long', day: 'numeric', month: 'long' }
        ).format(new Date(fromMs));
        const name =
            offset === 0
                ? this.translate.instant('MATCHES.TODAY')
                : offset === 1
                  ? this.translate.instant('MATCHES.TOMORROW')
                  : offset === -1
                    ? this.translate.instant('MATCHES.YESTERDAY')
                    : '';
        return name ? `${name} · ${date}` : date;
    }

    async loadMorePast(): Promise<void> {
        const next = (this.pastDays()[0]?.offset ?? 0) - 1;
        if (
            this.loadingPast() ||
            next < -MatchesRouteComponent.MAX_DAY_OFFSET
        ) {
            return;
        }
        this.loadingPast.set(true);
        const host = this.host.nativeElement;
        const heightBefore = host.scrollHeight;
        const topBefore = host.scrollTop;
        try {
            const result = await this.data.loadDay(next, false, (r) =>
                this.updateDayBlock(next, r.matches)
            );
            if (result.failed) return;
            this.pastDays.update((days) => [
                dayBlock(next, result.matches),
                ...days,
            ]);
            // Keep the reader exactly where they were: the new day
            // lands above, today does not jump.
            requestAnimationFrame(() => {
                host.scrollTop = topBefore + (host.scrollHeight - heightBefore);
            });
        } catch {
            // Keep the list; the next wheel-up retries.
        } finally {
            this.loadingPast.set(false);
        }
    }

    async loadMoreFuture(): Promise<void> {
        const days = this.futureDays();
        const next = (days[days.length - 1]?.offset ?? 1) + 1;
        if (
            this.loadingFuture() ||
            next > MatchesRouteComponent.MAX_DAY_OFFSET
        ) {
            return;
        }
        this.loadingFuture.set(true);
        try {
            const result = await this.data.loadDay(next, false, (r) =>
                this.updateDayBlock(next, r.matches)
            );
            if (result.failed) return;
            this.futureDays.update((list) => [
                ...list,
                dayBlock(next, result.matches),
            ]);
        } catch {
            // Keep the list; the next scroll-down retries.
        } finally {
            this.loadingFuture.set(false);
        }
    }

    private updateDayBlock(
        offset: number,
        matches: readonly FootballMatch[]
    ): void {
        const swap = (days: readonly MatchDayBlock[]) =>
            days.map((d) =>
                d.offset === offset ? dayBlock(offset, matches) : d
            );
        this.pastDays.update(swap);
        this.futureDays.update(swap);
    }

    scrollToToday(): void {
        this.host.nativeElement
            .querySelector('[data-today-anchor]')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    @HostListener('wheel', ['$event'])
    onWheel(event: WheelEvent): void {
        // «لما الف البكره لفوق تجيب السابق أمس وغيره»
        if (
            !this.liveOnly() &&
            event.deltaY < 0 &&
            this.host.nativeElement.scrollTop <= 2
        ) {
            void this.loadMorePast();
        }
    }

    @HostListener('scroll')
    onScroll(): void {
        const host = this.host.nativeElement;
        const anchor = host.querySelector(
            '[data-today-anchor]'
        ) as HTMLElement | null;
        this.showTodayButton.set(
            !!anchor &&
                Math.abs(
                    anchor.getBoundingClientRect().top -
                        host.getBoundingClientRect().top
                ) > 500
        );
        if (this.liveOnly()) return;
        if (host.scrollTop < 400 && this.pastDays().length > 0) {
            void this.loadMorePast();
        }
        if (host.scrollHeight - host.scrollTop - host.clientHeight < 600) {
            void this.loadMoreFuture();
        }
    }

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
    readonly laterGroups = computed(() => groupByLeague(this.laterMatches()));
    readonly finishedGroups = computed(() =>
        groupByLeague(this.finishedMatches())
    );
    readonly isArabic = computed(() =>
        (this.translate.currentLang ?? 'ar').startsWith('ar')
    );

    /** Broadcaster/commentator merged in after first paint. */
    private readonly onEnriched = (
        result: { readonly matches: readonly FootballMatch[] },
        dateKey: string
    ): void => {
        const shown = matchDayWindow(0, Date.now()).dateKey;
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
            void this.load(true);
        }, REFRESH_MS);
        this.destroyRef.onDestroy(() => clearInterval(this.timer));
    }

    /** STRICT: channels assigned to all matches at once, so two
     * simultaneous matches never share one channel. */
    readonly assignedChannels = computed(() =>
        resolveMatchChannels(
            [
                ...this.matches(),
                ...this.liveNow(),
                ...this.tomorrowMatches(),
                ...this.pastDays().reduce<FootballMatch[]>(
                    (all, d) => [...all, ...d.matches],
                    []
                ),
                ...this.futureDays().reduce<FootballMatch[]>(
                    (all, d) => [...all, ...d.matches],
                    []
                ),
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

    /** One-time migration of pre-round-5 match reminder ids. */
    private migrateLegacyReminders(matches: readonly FootballMatch[]): void {
        const raw = localStorage.getItem(LEGACY_REMINDERS_STORAGE);
        if (!raw) return;
        let ids: string[] = [];
        try {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                ids = parsed.filter((v): v is string => typeof v === 'string');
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
        const window = matchDayWindow(0, Date.now());
        const result = await this.data.loadDay(0, quiet, this.onEnriched);
        void this.data
            .loadDay(1, false, (result) => {
                this.tomorrowMatches.set(result.matches);
            })
            .then((tomorrow) => {
                this.tomorrowMatches.set(tomorrow.matches);
            })
            .catch(() => this.tomorrowMatches.set([]));
        if (request !== this.request) return;
        this.loading.set(false);
        if (!result.failed) {
            this.matches.set(result.matches);
            this.migrateLegacyReminders(result.matches);
            this.liveNow.set(result.matches);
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

export interface MatchDayBlock {
    readonly offset: number;
    readonly matches: readonly FootballMatch[];
    readonly groups: MatchLeagueGroup[];
}

function dayBlock(
    offset: number,
    matches: readonly FootballMatch[]
): MatchDayBlock {
    return {
        offset,
        matches,
        groups: groupByLeague(rankMatches(matches, Date.now())),
    };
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
